import { FALLBACK_STICKER_SPEC, STICKER_SPEC_JSON_SCHEMA, normalizeStickerSpec } from "./sticker-spec.mjs";

const SYSTEM_INSTRUCTION =
  "Create a compact specification for a Telegram TGS animated sticker. " +
  "Do not create Lottie JSON. Do not use copyrighted characters. " +
  "Prefer simple vector mascot designs. Use only flat colors and simple shapes. " +
  "Use gold_ticket for golden tickets, treasure_chest for opening chests, electric_angry for angry electric reactions, and celebration for prize/finale moments. " +
  "Choose effect=auto unless the prompt clearly asks for hearts, sparkles, motion lines, tears, sleep marks, or steam.";

let cachedClientPromise = null;

async function getClient() {
  if (!cachedClientPromise) {
    cachedClientPromise = import("openai").then((mod) => {
      const OpenAI = mod.default || mod.OpenAI;
      const apiKey = String(process.env.OPENAI_API_KEY || "").trim();

      if (!apiKey) {
        const error = new Error("OPENAI_API_KEY is not configured");
        error.statusCode = 500;
        error.code = "OPENAI_KEY_MISSING";
        throw error;
      }

      return new OpenAI({ apiKey });
    });
  }

  return cachedClientPromise;
}

function getModelName() {
  const value = String(process.env.OPENAI_MODEL || "").trim();
  return value || "gpt-5.5";
}

function tryParseJson(text) {
  if (typeof text !== "string") return null;

  const trimmed = text.trim();

  if (!trimmed) return null;

  try {
    return JSON.parse(trimmed);
  } catch {
    // The Responses API sometimes wraps content in code fences; try to extract.
    const match = /```(?:json)?\s*([\s\S]*?)```/.exec(trimmed);

    if (match) {
      try {
        return JSON.parse(match[1]);
      } catch {
        return null;
      }
    }

    return null;
  }
}

// Extract the structured-output payload regardless of which Responses API
// shape the SDK returns (varies between SDK minor versions).
function extractStructuredPayload(response) {
  if (!response || typeof response !== "object") return null;

  if (response.output_parsed && typeof response.output_parsed === "object") {
    return response.output_parsed;
  }

  if (typeof response.output_text === "string") {
    const parsed = tryParseJson(response.output_text);

    if (parsed) return parsed;
  }

  const output = Array.isArray(response.output) ? response.output : [];

  for (const item of output) {
    const content = Array.isArray(item?.content) ? item.content : [];

    for (const part of content) {
      if (part?.parsed && typeof part.parsed === "object") {
        return part.parsed;
      }

      if (typeof part?.text === "string") {
        const parsed = tryParseJson(part.text);

        if (parsed) return parsed;
      }
    }
  }

  return null;
}

/**
 * Calls OpenAI Responses API with strict JSON-schema structured output.
 * Always returns a normalized, renderable StickerSpec — even on API failure.
 */
export async function generateStickerSpec(prompt, { fallbackAction, fallbackMood } = {}) {
  const safePrompt = String(prompt ?? "").trim().slice(0, 800);

  if (!safePrompt) {
    return normalizeStickerSpec(FALLBACK_STICKER_SPEC, { fallbackAction, fallbackMood });
  }

  let client;

  try {
    client = await getClient();
  } catch (error) {
    return normalizeStickerSpec(FALLBACK_STICKER_SPEC, { fallbackAction, fallbackMood });
  }

  const model = getModelName();

  try {
    const response = await client.responses.create({
      model,
      input: [
        {
          role: "system",
          content: [{ type: "input_text", text: SYSTEM_INSTRUCTION }],
        },
        {
          role: "user",
          content: [{ type: "input_text", text: safePrompt }],
        },
      ],
      text: {
        format: {
          type: "json_schema",
          name: STICKER_SPEC_JSON_SCHEMA.name,
          schema: STICKER_SPEC_JSON_SCHEMA.schema,
          strict: STICKER_SPEC_JSON_SCHEMA.strict,
        },
      },
    });

    const parsed = extractStructuredPayload(response);

    if (!parsed) {
      return normalizeStickerSpec(FALLBACK_STICKER_SPEC, { fallbackAction, fallbackMood });
    }

    return normalizeStickerSpec(parsed, { fallbackAction, fallbackMood });
  } catch (error) {
    if (process.env.NODE_ENV !== "production") {
      console.warn("[tgs/openai] generateStickerSpec failed, using fallback:", error?.message);
    }
    return normalizeStickerSpec(FALLBACK_STICKER_SPEC, { fallbackAction, fallbackMood });
  }
}
