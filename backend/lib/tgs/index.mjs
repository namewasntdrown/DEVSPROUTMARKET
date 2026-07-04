// Aggregator entry — single import point for the API layer.

export { generateStickerSpec } from "./openai-sticker-spec.mjs";
export { normalizeStickerSpec, assertValidStickerSpec, FALLBACK_STICKER_SPEC, ACTIONS, MOODS, EFFECTS } from "./sticker-spec.mjs";
export { buildLottieFromSpec } from "./lottie-builder.mjs";
export { validateLottieForTelegram, assertLottieForTelegram } from "./validate-tgs.mjs";
export { lottieToTgsBuffer, getTelegramTgsMaxBytes } from "./compress-tgs.mjs";
export { convertRawLottieJsonToTgs, parseLottieJsonBuffer } from "./convert-raw-json-to-tgs.mjs";
export { getTgsMotionLibrary } from "./motion-library.mjs";
export {
  getRecraftStatus,
  buildRecraftStickerPlan,
  generateRecraftStickerArt,
  analyzeSvgForRig,
} from "./recraft-provider.mjs";
export {
  buildLottieFromSvg,
  buildPuppetLottieFromPartsSvg,
  buildSemanticRiggedLottieFromSvg,
  buildRiggedLottieFromPartsSvg,
  parsePuppetSheetSvg,
  parsePartsSheetSvg,
  parseSvgToLottieShapeGroups,
  partsSvgToTgsBuffer,
  puppetSvgToTgsBuffer,
  semanticSvgToTgsBuffer,
  summarizePartsRig,
  summarizePuppetRig,
  summarizeSemanticSvgTgs,
  summarizeSvgTgs,
  svgToTgsBuffer,
} from "./svg-tgs-compiler.mjs";
export {
  buildVisualLottieFromSvg,
  summarizeVisualSvgTgs,
  visualSvgToTgsBuffer,
} from "./visual-svg-tgs-compiler.mjs";

import { generateStickerSpec } from "./openai-sticker-spec.mjs";
import { buildLottieFromSpec } from "./lottie-builder.mjs";
import { assertLottieForTelegram } from "./validate-tgs.mjs";
import { lottieToTgsBuffer } from "./compress-tgs.mjs";
import { normalizeStickerSpec } from "./sticker-spec.mjs";

/**
 * End-to-end pipeline: prompt → spec → Lottie → validated → gzipped .tgs.
 * Always returns a buffer; the OpenAI step has its own fallback so the
 * caller never has to handle generation errors separately.
 */
export async function generateTgsFromPrompt(prompt, { action, mood, effect, specOverride } = {}) {
  const baseSpec = specOverride
    ? normalizeStickerSpec({ ...specOverride, effect: effect ?? specOverride.effect }, { fallbackAction: action, fallbackMood: mood })
    : await generateStickerSpec(prompt, { fallbackAction: action, fallbackMood: mood });

  const spec = action || mood || effect
    ? normalizeStickerSpec({
        ...baseSpec,
        action: action ?? baseSpec.action,
        effect: effect ?? baseSpec.effect,
        character: { ...baseSpec.character, mood: mood ?? baseSpec.character.mood },
      })
    : baseSpec;

  const lottie = buildLottieFromSpec(spec);
  assertLottieForTelegram(lottie);
  return {
    buffer: lottieToTgsBuffer(lottie),
    spec,
  };
}
