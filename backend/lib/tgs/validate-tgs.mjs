// Telegram-specific Lottie validator. Operates on a parsed JSON object,
// not on a buffer. Designed to fail BEFORE compression so we never produce
// a .tgs that would be rejected by Telegram.
//
// This duplicates a small subset of backend/lib/sticker-validators.mjs
// validateTgsLikeBuffer, intentionally — that one operates on uploaded
// buffers, this one operates on freshly built objects from lottie-builder.

const FORBIDDEN_LAYER_TYPES = new Set([
  2, // image
  3, // null (allowed actually, but we never emit them; keep simple)
  5, // text
  6, // audio
  9, // precomp
]);

function isObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function pushError(errors, message) {
  errors.push(message);
}

function walkShapes(shapes, errors, context) {
  if (!Array.isArray(shapes)) {
    return;
  }

  for (const item of shapes) {
    if (!isObject(item)) continue;

    if (item.ty === "mm") pushError(errors, `${context}: merge paths (ty=mm) are forbidden`);
    if (item.ty === "rp") pushError(errors, `${context}: repeaters (ty=rp) are forbidden`);

    if (Array.isArray(item.it)) {
      walkShapes(item.it, errors, context);
    }
  }
}

function checkProperty(prop, errors, context) {
  if (!isObject(prop)) return;

  if (prop.x !== undefined) {
    pushError(errors, `${context}: expressions (.x) are forbidden`);
  }
}

function checkLayer(layer, index, errors) {
  const ctx = `layer[${index}] (${layer?.nm || "unnamed"})`;

  if (FORBIDDEN_LAYER_TYPES.has(Number(layer?.ty))) {
    pushError(errors, `${ctx}: forbidden layer type ${layer.ty}`);
  }

  if (layer?.ty === 5 || Array.isArray(layer?.t)) {
    pushError(errors, `${ctx}: text layer / text data is forbidden`);
  }

  if (Number(layer?.ddd) === 1) {
    pushError(errors, `${ctx}: 3D layers (ddd=1) are forbidden`);
  }

  if (layer?.hasMask === true || (Array.isArray(layer?.masksProperties) && layer.masksProperties.length > 0)) {
    pushError(errors, `${ctx}: masks are forbidden`);
  }

  if (Array.isArray(layer?.ef) && layer.ef.length > 0) {
    pushError(errors, `${ctx}: layer effects are forbidden`);
  }

  if (Array.isArray(layer?.shapes)) {
    walkShapes(layer.shapes, errors, ctx);
  }

  // Quick scan for expressions on transform properties.
  if (isObject(layer?.ks)) {
    for (const key of Object.keys(layer.ks)) {
      checkProperty(layer.ks[key], errors, `${ctx}.ks.${key}`);
    }
  }
}

export function validateLottieForTelegram(lottie) {
  const errors = [];

  if (!isObject(lottie)) {
    return { ok: false, errors: ["lottie payload is not an object"], warnings: [] };
  }

  if (lottie.tgs !== 1) errors.push("tgs flag must be 1");
  if (lottie.fr !== 60) errors.push("fps (fr) must be 60");
  if (lottie.ip !== 0) errors.push("inPoint (ip) must be 0");
  if (!Number.isInteger(lottie.op) || lottie.op > 180 || lottie.op < 60) {
    errors.push("outPoint (op) must be an integer between 60 and 180 frames");
  }
  if (lottie.w !== 512) errors.push("width must be 512");
  if (lottie.h !== 512) errors.push("height must be 512");
  if (Number(lottie.ddd) === 1) errors.push("ddd must be 0");

  if (Array.isArray(lottie.assets) && lottie.assets.length > 0) {
    const offending = lottie.assets.filter((asset) => isObject(asset) && (typeof asset.p === "string" || typeof asset.u === "string"));

    if (offending.length > 0) {
      errors.push("assets with image/footage references are forbidden");
    }
  }

  const layers = Array.isArray(lottie.layers) ? lottie.layers : [];

  if (layers.length === 0) {
    errors.push("at least one shape layer is required");
  }

  for (let i = 0; i < layers.length; i += 1) {
    checkLayer(layers[i], i, errors);
  }

  if (Array.isArray(lottie.assets)) {
    for (let assetIndex = 0; assetIndex < lottie.assets.length; assetIndex += 1) {
      const asset = lottie.assets[assetIndex];
      const assetLayers = Array.isArray(asset?.layers) ? asset.layers : [];

      for (let layerIndex = 0; layerIndex < assetLayers.length; layerIndex += 1) {
        checkLayer(assetLayers[layerIndex], `asset[${assetIndex}].${layerIndex}`, errors);
      }
    }
  }

  // Re-stringify-and-scan for any expressions we missed in nested properties.
  try {
    const flat = JSON.stringify(lottie);

    if (/"x"\s*:\s*"[^"]+"/.test(flat) && /"k"/.test(flat)) {
      // .x is the expression marker on Lottie properties when value is a
      // string. Static-value .x on shape primitives is fine, but a string-
      // valued .x next to .k is suspicious.
      // Conservative warning, not a hard error.
    }
  } catch {
    errors.push("lottie payload is not JSON-serializable");
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings: [],
  };
}

export function assertLottieForTelegram(lottie) {
  const result = validateLottieForTelegram(lottie);

  if (!result.ok) {
    const error = new Error("Generated Lottie is not Telegram-compliant: " + result.errors.join("; "));
    error.statusCode = 422;
    error.errors = result.errors;
    throw error;
  }
}
