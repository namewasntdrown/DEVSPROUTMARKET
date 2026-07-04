// Recraft vector-art provider for the sticker generation pipeline.
// The TGS compiler stays deterministic; Recraft is responsible for producing
// attractive source SVG art that we can analyze, split into parts, and animate.

const RECRAFT_API_BASE_URL = "https://external.api.recraft.ai/v1";
const MAX_PROMPT_CHARS = 1200;
const MAX_SVG_ANALYZE_CHARS = 2 * 1024 * 1024;

export const RECRAFT_MODELS = Object.freeze({
  recraftv4_pro_vector: {
    id: "recraftv4_pro_vector",
    label: "Recraft V4 Pro Vector",
    kind: "vector",
    estimatedUsdPerImage: 0.30,
  },
});

const PACK_PRESETS = Object.freeze([
  { id: "ticket", action: "gold_ticket", mood: "happy", effect: "sparkles", phrase: "one horizontal rectangular golden ticket stub, perforated short sides, curled corners, embossed border, floating, no face, no character, not round" },
  { id: "chest", action: "treasure_chest", mood: "surprised", effect: "sparkles", phrase: "one treasure chest object only, lid open, warm golden glow, a few coins and gems rising from inside, no character holding it" },
  { id: "hero", action: "wave", mood: "happy", effect: "motion_lines", phrase: "main cute mascot hero from the pack theme waving hello with one hand, cheerful face, full body visible" },
  { id: "electric", action: "electric_angry", mood: "angry", effect: "auto", phrase: "main cute mascot from the pack theme getting comically angry with lightning energy, clenched pose, expressive face" },
  { id: "prize", action: "celebration", mood: "happy", effect: "sparkles", phrase: "main cute mascot from the pack theme celebrating a prize with confetti, trophy or medal, joyful finale pose" },
  { id: "love", action: "heart_hug", mood: "love", effect: "hearts", phrase: "main cute mascot from the pack theme hugging a big heart, warm affectionate ending, soft smile" },
]);

function getToken() {
  return String(process.env.RECRAFT_API_TOKEN || process.env.RECRAFT_API_KEY || "").trim();
}

function getBaseUrl() {
  return String(process.env.RECRAFT_API_BASE_URL || RECRAFT_API_BASE_URL).replace(/\/+$/, "");
}

function getDefaultModel() {
  return "recraftv4_pro_vector";
}

function normalizeModel(model) {
  return getDefaultModel();
}

function cleanPrompt(value, fallback = "cute premium Telegram sticker mascot") {
  const prompt = String(value ?? "").replace(/\s+/g, " ").trim();
  return (prompt || fallback).slice(0, MAX_PROMPT_CHARS);
}

function pickInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function estimateUsd(model, imageCount) {
  const selected = RECRAFT_MODELS[normalizeModel(model)];
  return Number((selected.estimatedUsdPerImage * imageCount).toFixed(3));
}

function buildStyleBlock() {
  return [
    "premium Telegram sticker SVG",
    "large centered subject on transparent background",
    "bold readable silhouette, clean thick outline, polished cute cartoon vector style",
    "flat colors with small tasteful highlights, no readable text, no logo, no watermark",
    "all objects fully inside square canvas, no cropped ears, hands, tail, props, or effects",
    "avoid tiny details, complex gradients, filters, raster texture",
  ].join(". ");
}

function buildIdentityBlock() {
  return [
    "Pack continuity is mandatory",
    "Every mascot sticker uses the same mascot identity: species, head shape, eyes, mouth, outfit, colors, proportions, outline",
    "Do not change animal type, outfit, palette, or drawing style between stickers",
    "Object-only stickers use the same palette, outline, and highlight style as the mascot",
  ].join(". ");
}

export function buildRecraftFinalPrompt(input = {}) {
  const subject = cleanPrompt(input.subject || input.prompt);
  const action = cleanPrompt(input.actionPhrase || input.action || "friendly sticker pose");
  const presetId = String(input.presetId || input.preset?.id || "");
  const objectOnly = presetId === "ticket" || presetId === "chest";
  const style = buildStyleBlock();
  const identity = objectOnly
    ? "Use only the pack palette, outline, and highlight style as visual continuity. Do not draw the mascot, face, body, hands, clothing, or any character"
    : buildIdentityBlock();

  return cleanPrompt(
    [
      "Create exactly one finished SVG sticker, not a sheet and not multiple variants.",
      objectOnly ? `Style reference only, do not draw its subject: ${subject}.` : `Pack theme: ${subject}.`,
      `Main image: ${action}.`,
      "Draw only this slot; no unrelated story items.",
      `${identity}.`,
      `${style}.`,
    ].join(" "),
  );
}

export function buildRecraftPartsPrompt(input = {}) {
  const subject = cleanPrompt(input.subject || input.prompt);
  const style = buildStyleBlock();

  return cleanPrompt(
    [
      `Create a vector puppet parts sheet of the same mascot design: ${subject}.`,
      "Separate isolated parts with empty space between them.",
      "Use a fixed 3x3 layout with no text labels: top row head_shell_without_eyes_or_mouth, eyes_pair, mouth; middle row left_arm_only, body_torso_only_without_arms, right_arm_only; bottom row left_leg_only, right_leg_only, tail_or_small_prop.",
      "Do not draw an assembled full character anywhere on the sheet.",
      "Do not duplicate limbs: the body cell must not contain arms, hands, legs, tail, eyes, or mouth.",
      "Do not duplicate face: the head cell must not contain eyes or mouth.",
      "Every part must be fully visible, isolated, centered in its own cell, and not touching other parts.",
      "Keep colors, outline weight, face style, and proportions consistent with the finished character.",
      `${style}. No assembled pose, no background.`,
    ].join(" "),
  );
}

export function buildRecraftStickerPlan(input = {}) {
  const model = normalizeModel(input.model);
  const count = pickInt(input.count, 1, 6, 3);
  const mode = ["final", "parts", "both", "pack", "visual_pack"].includes(input.mode) ? input.mode : "both";
  const subject = cleanPrompt(input.prompt || input.subject);
  const requestedPresetId = String(input.presetId || input.slotId || input.preset || "").trim().toLowerCase();
  const requestedAction = String(input.action || "").trim().toLowerCase();
  const requestedPreset = PACK_PRESETS.find((preset) => (
    preset.id === requestedPresetId
    || preset.action === requestedAction
  ));
  const presets = requestedPreset
    ? [requestedPreset]
    : PACK_PRESETS.slice(0, count);

  const prompts = [];

  if (mode === "pack" || mode === "visual_pack") {
    for (const preset of presets) {
      prompts.push({
        kind: "final",
        preset,
        prompt: buildRecraftFinalPrompt({ subject, actionPhrase: preset.phrase, presetId: preset.id }),
      });
    }
  }

  if (mode === "pack") {
    prompts.push({
      kind: "parts",
      preset: null,
      prompt: buildRecraftPartsPrompt({ subject }),
    });
  } else {
    if (mode === "final" || mode === "both") {
      prompts.push({
        kind: "final",
        preset: presets[0],
        prompt: buildRecraftFinalPrompt({ subject, actionPhrase: presets[0]?.phrase, presetId: presets[0]?.id }),
      });
    }

    if (mode === "parts" || mode === "both") {
      prompts.push({
        kind: "parts",
        preset: null,
        prompt: buildRecraftPartsPrompt({ subject }),
      });
    }
  }

  return {
    provider: "recraft",
    model,
    configured: Boolean(getToken()),
    mode,
    count,
    estimatedImages: prompts.length,
    estimatedUsd: estimateUsd(model, prompts.length),
    prompts,
    recommendedPipeline: mode === "visual_pack"
      ? [
          "Generate six final SVG stickers for visual quality",
          "Convert each SVG with visual-parity Lottie import",
          "Apply OnMint motion/effect preset",
          "Validate and compress to Telegram .tgs",
        ]
      : [
          "Generate final SVG for visual quality",
          "Generate parts-sheet SVG for animation rig",
          "Analyze SVG and split visible parts into rig.json",
          "Apply OnMint motion/effect preset",
          "Validate and compress to Telegram .tgs",
        ],
  };
}

function decodeBase64Text(value) {
  const raw = String(value || "").trim();
  const commaIndex = raw.indexOf(",");
  const base64 = raw.startsWith("data:") && commaIndex !== -1 ? raw.slice(commaIndex + 1) : raw;
  return Buffer.from(base64, "base64").toString("utf8");
}

function pickAssetUrl(item) {
  return typeof item?.url === "string" ? item.url : "";
}

async function fetchTextWithLimit(url, maxBytes = MAX_SVG_ANALYZE_CHARS) {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Failed to download Recraft asset: HTTP ${response.status}`);
  }

  const arrayBuffer = await response.arrayBuffer();

  if (arrayBuffer.byteLength > maxBytes) {
    throw new Error("Downloaded Recraft asset is too large");
  }

  return {
    text: Buffer.from(arrayBuffer).toString("utf8"),
    contentType: response.headers.get("content-type") || "",
  };
}

async function callRecraftGenerations({ prompt, model, n = 1, responseFormat = "b64_json", size = "1:1" }) {
  const token = getToken();

  if (!token) {
    const error = new Error("RECRAFT_API_TOKEN is not configured");
    error.statusCode = 503;
    throw error;
  }

  const response = await fetch(`${getBaseUrl()}/images/generations`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: normalizeModel(model),
      prompt: cleanPrompt(prompt),
      n: pickInt(n, 1, 6, 1),
      size,
      response_format: responseFormat === "url" ? "url" : "b64_json",
    }),
  });

  const text = await response.text();
  let payload = null;

  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const message = payload?.error?.message || payload?.message || text || `Recraft API error ${response.status}`;
    const error = new Error(message);
    error.statusCode = response.status || 502;
    throw error;
  }

  return payload;
}

async function mapWithConcurrency(items, limit, mapper) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      results[currentIndex] = await mapper(items[currentIndex], currentIndex);
    }
  }

  const workerCount = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

export async function generateRecraftStickerArt(input = {}) {
  const plan = buildRecraftStickerPlan(input);
  const dryRun = input.dryRun === true || !getToken();

  if (dryRun) {
    return {
      dryRun: true,
      reason: getToken() ? "dryRun requested" : "RECRAFT_API_TOKEN is not configured",
      plan,
      assets: [],
    };
  }

  const responseFormat = input.responseFormat === "url" ? "url" : "b64_json";
  const assetGroups = await mapWithConcurrency(plan.prompts, 3, async (promptEntry) => {
    const payload = await callRecraftGenerations({
      prompt: promptEntry.prompt,
      model: plan.model,
      responseFormat,
      n: 1,
      size: String(input.size || "1:1"),
    });

    const data = Array.isArray(payload?.data) ? payload.data : [];
    const promptAssets = [];

    for (let index = 0; index < data.length; index += 1) {
      const item = data[index];
      let svg = "";
      let url = pickAssetUrl(item);
      let contentType = "";

      if (typeof item?.b64_json === "string") {
        svg = decodeBase64Text(item.b64_json);
        contentType = svg.trimStart().startsWith("<svg") ? "image/svg+xml" : "text/plain";
      } else if (url) {
        const downloaded = await fetchTextWithLimit(url);
        svg = downloaded.text;
        contentType = downloaded.contentType;
      }

      promptAssets.push({
        kind: promptEntry.kind,
        preset: promptEntry.preset,
        index,
        url,
        contentType,
        svg,
        analysis: svg ? analyzeSvgForRig(svg) : null,
      });
    }

    return promptAssets;
  });

  return {
    dryRun: false,
    plan,
    assets: assetGroups.flat(),
  };
}

function countMatches(text, pattern) {
  return (text.match(pattern) || []).length;
}

function extractNumericAttr(svg, name) {
  const match = new RegExp(`${name}\\s*=\\s*["']([^"']+)["']`, "i").exec(svg);
  if (!match) return null;
  const num = Number(String(match[1]).replace(/px$/i, ""));
  return Number.isFinite(num) ? num : null;
}

function extractViewBox(svg) {
  const match = /viewBox\s*=\s*["']([^"']+)["']/i.exec(svg);
  if (!match) return null;
  const values = match[1].trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
  return values.length === 4 ? values : null;
}

function detectNamedParts(svg) {
  const ids = [];
  const partNames = ["head", "body", "arm", "left_arm", "right_arm", "leg", "tail", "eye", "eyes", "mouth", "hand"];
  const attrPattern = /\b(?:id|class|inkscape:label)\s*=\s*["']([^"']+)["']/gi;
  let match = null;

  while ((match = attrPattern.exec(svg)) !== null) {
    const value = match[1].toLowerCase();
    for (const part of partNames) {
      if (value.includes(part) && !ids.includes(part)) {
        ids.push(part);
      }
    }
  }

  return ids;
}

export function analyzeSvgForRig(svgInput) {
  const svg = String(svgInput || "");

  if (!svg.trim()) {
    return {
      ok: false,
      score: 0,
      errors: ["SVG is empty"],
      warnings: [],
    };
  }

  if (svg.length > MAX_SVG_ANALYZE_CHARS) {
    return {
      ok: false,
      score: 0,
      errors: ["SVG is too large for server-side analysis"],
      warnings: [],
    };
  }

  const trimmed = svg.trimStart();
  const width = extractNumericAttr(svg, "width");
  const height = extractNumericAttr(svg, "height");
  const viewBox = extractViewBox(svg);
  const pathCount = countMatches(svg, /<path\b/gi);
  const groupCount = countMatches(svg, /<g\b/gi);
  const imageCount = countMatches(svg, /<image\b/gi);
  const textCount = countMatches(svg, /<text\b/gi);
  const maskCount = countMatches(svg, /<mask\b|<clipPath\b/gi);
  const filterCount = countMatches(svg, /<filter\b|filter\s*=/gi);
  const gradientCount = countMatches(svg, /<linearGradient\b|<radialGradient\b/gi);
  const namedParts = detectNamedParts(svg);
  const errors = [];
  const warnings = [];

  if (!trimmed.startsWith("<svg")) errors.push("Input does not start with an SVG root");
  if (imageCount > 0) errors.push("SVG contains raster <image> elements");
  if (textCount > 0) warnings.push("SVG contains text elements; convert them to paths before TGS");
  if (maskCount > 0) warnings.push("SVG contains masks or clip paths; TGS compiler should simplify or reject them");
  if (filterCount > 0) warnings.push("SVG contains filters; Telegram TGS cannot use SVG filters directly");
  if (gradientCount > 6) warnings.push("Many gradients detected; prefer flatter vector art for small TGS size");
  if (pathCount > 260) warnings.push("High path count; auto-conversion to TGS may be heavy");
  if (namedParts.length < 4) warnings.push("Few semantic part names detected; use a parts-sheet prompt or auto-cut by spacing");

  let score = 100;
  score -= imageCount * 35;
  score -= textCount * 8;
  score -= maskCount * 10;
  score -= filterCount * 12;
  score -= Math.max(0, pathCount - 160) * 0.18;
  score -= namedParts.length < 4 ? 18 : 0;
  score = Math.max(0, Math.min(100, Math.round(score)));

  return {
    ok: errors.length === 0,
    score,
    bytes: Buffer.byteLength(svg, "utf8"),
    dimensions: {
      width,
      height,
      viewBox,
      square: (width && height && Math.abs(width - height) < 1) || (viewBox && Math.abs(viewBox[2] - viewBox[3]) < 1) || false,
    },
    counts: {
      paths: pathCount,
      groups: groupCount,
      images: imageCount,
      text: textCount,
      masksOrClipPaths: maskCount,
      filters: filterCount,
      gradients: gradientCount,
    },
    namedParts,
    errors,
    warnings,
    recommendation: namedParts.length >= 4
      ? "Use semantic groups directly for rig anchors."
      : "Prefer a separate parts-sheet generation, then auto-cut spatially separated components.",
  };
}

export function getRecraftStatus() {
  const model = getDefaultModel();

  return {
    configured: Boolean(getToken()),
    baseUrl: getBaseUrl(),
    defaultModel: model,
    models: Object.values(RECRAFT_MODELS),
    docs: {
      apiReference: "https://www.recraft.ai/docs/api-reference/getting-started",
      imageGeneration: "https://www.recraft.ai/docs/api-reference/endpoints",
      pricing: "https://www.recraft.ai/docs/api-reference/pricing",
    },
    env: {
      token: "RECRAFT_API_TOKEN",
      model: "RECRAFT_MODEL",
      baseUrl: "RECRAFT_API_BASE_URL",
    },
  };
}
