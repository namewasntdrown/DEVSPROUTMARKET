// Compact, deterministic TGS sticker specification.
// The OpenAI model produces THIS shape (not raw Lottie). The Lottie builder
// then deterministically renders these specs into safe Telegram-compliant
// vector animations.

export const CHARACTER_TYPES = ["cat", "bear", "blob", "ghost", "custom"];
export const MOODS = ["happy", "laughing", "angry", "love", "sleepy", "surprised", "sad"];
export const ACTIONS = [
  "gold_ticket",
  "treasure_chest",
  "wave",
  "bounce",
  "laugh",
  "thumbs_up",
  "angry_puff",
  "electric_angry",
  "heart_hug",
  "celebration",
  "sleepy_hug",
  "idle",
];
export const EFFECTS = [
  "auto",
  "none",
  "hearts",
  "sparkles",
  "motion_lines",
  "tears",
  "zzz",
  "steam",
];
export const INTENSITIES = ["low", "medium", "high"];

const HEX_COLOR_RE = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

function pickEnum(value, allowed, fallback) {
  const normalized = String(value ?? "").trim().toLowerCase();
  return allowed.includes(normalized) ? normalized : fallback;
}

function pickHex(value, fallback) {
  const normalized = String(value ?? "").trim();
  return HEX_COLOR_RE.test(normalized) ? normalized : fallback;
}

function pickInt(value, min, max, fallback) {
  const num = Number(value);

  if (!Number.isFinite(num)) {
    return fallback;
  }

  return Math.max(min, Math.min(max, Math.round(num)));
}

function pickString(value, maxLen, fallback) {
  const str = String(value ?? "").trim();

  if (!str) {
    return fallback;
  }

  return str.slice(0, maxLen);
}

// Reference JSON Schema used to brief the OpenAI Responses API. Kept narrow
// on purpose so the model cannot drift into unsupported Lottie features.
export const STICKER_SPEC_JSON_SCHEMA = {
  name: "TgsStickerSpec",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["character", "action", "effect", "style", "animation"],
    properties: {
      character: {
        type: "object",
        additionalProperties: false,
        required: ["type", "description", "mood", "mainColor", "outlineColor", "accentColor"],
        properties: {
          type: { type: "string", enum: CHARACTER_TYPES },
          description: { type: "string", maxLength: 240 },
          mood: { type: "string", enum: MOODS },
          mainColor: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
          outlineColor: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
          accentColor: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
        },
      },
      action: { type: "string", enum: ACTIONS },
      effect: { type: "string", enum: EFFECTS },
      style: {
        type: "object",
        additionalProperties: false,
        required: ["lineWidth", "flatVector", "simpleShapes"],
        properties: {
          lineWidth: { type: "number", minimum: 4, maximum: 20 },
          flatVector: { type: "boolean", const: true },
          simpleShapes: { type: "boolean", const: true },
        },
      },
      animation: {
        type: "object",
        additionalProperties: false,
        required: ["durationFrames", "fps", "loop", "intensity"],
        properties: {
          durationFrames: { type: "integer", minimum: 60, maximum: 180 },
          fps: { type: "integer", const: 60 },
          loop: { type: "boolean", const: true },
          intensity: { type: "string", enum: INTENSITIES },
        },
      },
    },
  },
  strict: true,
};

// A safe-by-construction fallback when the model is unreachable or returns
// something nonsensical. Renders a friendly mint blob waving hello.
export const FALLBACK_STICKER_SPEC = Object.freeze({
  character: {
    type: "blob",
    description: "Cute mint mascot blob with a soft round body and friendly eyes.",
    mood: "happy",
    mainColor: "#7DD3C0",
    outlineColor: "#1F2937",
    accentColor: "#FFE3A3",
  },
  action: "wave",
  effect: "auto",
  style: {
    lineWidth: 8,
    flatVector: true,
    simpleShapes: true,
  },
  animation: {
    durationFrames: 120,
    fps: 60,
    loop: true,
    intensity: "medium",
  },
});

/**
 * Sanitizes any user/AI-supplied value into a strictly valid StickerSpec.
 * Never throws — always produces a renderable spec by replacing invalid
 * fields with defaults from FALLBACK_STICKER_SPEC.
 */
export function normalizeStickerSpec(input, { fallbackAction, fallbackMood } = {}) {
  const raw = input && typeof input === "object" ? input : {};
  const character = raw.character && typeof raw.character === "object" ? raw.character : {};
  const style = raw.style && typeof raw.style === "object" ? raw.style : {};
  const animation = raw.animation && typeof raw.animation === "object" ? raw.animation : {};

  const fallback = FALLBACK_STICKER_SPEC;
  const action = pickEnum(raw.action ?? fallbackAction, ACTIONS, fallback.action);
  const effect = pickEnum(raw.effect, EFFECTS, fallback.effect);
  const mood = pickEnum(character.mood ?? fallbackMood, MOODS, fallback.character.mood);

  return {
    character: {
      type: pickEnum(character.type, CHARACTER_TYPES, fallback.character.type),
      description: pickString(character.description, 240, fallback.character.description),
      mood,
      mainColor: pickHex(character.mainColor, fallback.character.mainColor),
      outlineColor: pickHex(character.outlineColor, fallback.character.outlineColor),
      accentColor: pickHex(character.accentColor, fallback.character.accentColor),
    },
    action,
    effect,
    style: {
      lineWidth: pickInt(style.lineWidth, 4, 20, fallback.style.lineWidth),
      flatVector: true,
      simpleShapes: true,
    },
    animation: {
      durationFrames: pickInt(animation.durationFrames, 60, 180, fallback.animation.durationFrames),
      fps: 60,
      loop: true,
      intensity: pickEnum(animation.intensity, INTENSITIES, fallback.animation.intensity),
    },
  };
}

/**
 * Strict validator that THROWS on the first failure. Useful for tests and
 * for catching API/code regressions. Production paths should call
 * normalizeStickerSpec instead, which always returns a valid object.
 */
export function assertValidStickerSpec(spec) {
  const errors = [];
  const character = spec?.character;

  if (!character || !CHARACTER_TYPES.includes(character.type)) {
    errors.push("character.type must be one of " + CHARACTER_TYPES.join(", "));
  }

  if (!character || !MOODS.includes(character.mood)) {
    errors.push("character.mood must be one of " + MOODS.join(", "));
  }

  for (const key of ["mainColor", "outlineColor", "accentColor"]) {
    if (!character || !HEX_COLOR_RE.test(String(character[key] || ""))) {
      errors.push(`character.${key} must be a hex color`);
    }
  }

  if (!ACTIONS.includes(spec?.action)) {
    errors.push("action must be one of " + ACTIONS.join(", "));
  }

  if (!EFFECTS.includes(spec?.effect)) {
    errors.push("effect must be one of " + EFFECTS.join(", "));
  }

  const style = spec?.style;

  if (!style || style.flatVector !== true || style.simpleShapes !== true) {
    errors.push("style.flatVector and style.simpleShapes must be true");
  }

  if (!style || !Number.isFinite(style.lineWidth) || style.lineWidth < 4 || style.lineWidth > 20) {
    errors.push("style.lineWidth must be between 4 and 20");
  }

  const animation = spec?.animation;

  if (!animation || animation.fps !== 60) {
    errors.push("animation.fps must be 60");
  }

  if (!animation || animation.loop !== true) {
    errors.push("animation.loop must be true");
  }

  if (!animation || !Number.isInteger(animation.durationFrames)
      || animation.durationFrames < 60 || animation.durationFrames > 180) {
    errors.push("animation.durationFrames must be an integer between 60 and 180");
  }

  if (!animation || !INTENSITIES.includes(animation.intensity)) {
    errors.push("animation.intensity must be one of " + INTENSITIES.join(", "));
  }

  if (errors.length > 0) {
    const error = new Error("Invalid StickerSpec: " + errors.join("; "));
    error.statusCode = 400;
    error.errors = errors;
    throw error;
  }
}
