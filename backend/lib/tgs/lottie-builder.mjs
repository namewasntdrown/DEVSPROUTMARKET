// Deterministic Lottie/Bodymovin builder for Telegram TGS stickers.
//
// All shapes are built from a small library of helpers below. Output is
// flat-vector and stays inside the 512×512 canvas. The builder NEVER emits:
//   - text layers (ty: 5)
//   - image / footage / precomp layers
//   - 3D layers (ddd: 1)
//   - masks (hasMask, masksProperties)
//   - merge paths ("ty": "mm")
//   - repeaters ("ty": "rp")
//   - effects (layer.ef)
//   - expressions (.x on properties)
//
// The output dictionary key order isn't guaranteed but Telegram's renderer
// (rlottie) does not depend on key order.

const CANVAS = { width: 512, height: 512, cx: 256, cy: 256 };

// ---------- Color & property helpers ----------

export function colorHexToLottieRGBA(hex) {
  const value = String(hex || "").trim();
  const match = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(value);

  if (!match) {
    return [0, 0, 0, 1];
  }

  const r = parseInt(match[1].slice(0, 2), 16) / 255;
  const g = parseInt(match[1].slice(2, 4), 16) / 255;
  const b = parseInt(match[1].slice(4, 6), 16) / 255;
  const a = match[2] ? parseInt(match[2], 16) / 255 : 1;

  return [round(r), round(g), round(b), round(a)];
}

function round(value, decimals = 4) {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

// Static scalar property: { a: 0, k: <value> }
export function staticValue(value) {
  return { a: 0, k: value };
}

// Static multi-dim property
export function staticVec(values) {
  return { a: 0, k: values };
}

const DEFAULT_EASE_IN = { x: [0.3], y: [1] };
const DEFAULT_EASE_OUT = { x: [0.7], y: [0] };

// Animated property with keyframes. Each keyframe { t, v, h?, i?, o? } is
// converted into a Lottie-shaped frame. The default cubic handles give motion
// real weight without relying on expressions or unsupported AE effects.
export function animatedValue(keyframes) {
  if (!Array.isArray(keyframes) || keyframes.length < 2) {
    throw new Error("animatedValue requires at least 2 keyframes");
  }

  const frames = keyframes.map((kf, index) => {
    const isLast = index === keyframes.length - 1;
    const value = Array.isArray(kf.v) ? kf.v : [kf.v];
    const next = keyframes[index + 1];
    const frame = {
      t: kf.t,
      s: value,
    };

    if (kf.h === 1 || kf.h === true) {
      frame.h = 1;
    } else if (!isLast && next) {
      frame.i = kf.i ?? DEFAULT_EASE_IN;
      frame.o = kf.o ?? DEFAULT_EASE_OUT;
    } else {
      frame.h = 1; // hold last keyframe
    }

    return frame;
  });

  return { a: 1, k: frames };
}

// ---------- Transform groups ----------

export function makeLayerTransform({ position = [256, 256], anchor = [0, 0], scale = [100, 100], rotation = 0, opacity = 100 } = {}) {
  return {
    o: staticValue(opacity),
    r: staticValue(rotation),
    p: staticVec(position),
    a: staticVec(anchor),
    s: staticVec(scale),
  };
}

export function animatedLayerTransform({ position, anchor = [0, 0], scale, rotation, opacity = 100 } = {}) {
  return {
    o: typeof opacity === "object" ? opacity : staticValue(opacity),
    r: typeof rotation === "object" ? rotation : staticValue(rotation ?? 0),
    p: typeof position === "object" ? position : staticVec(position ?? [256, 256]),
    a: staticVec(anchor),
    s: typeof scale === "object" ? scale : staticVec(scale ?? [100, 100]),
  };
}

// Shape-group transform (different from layer transform — uses 'p', 's', 'r', 'o', 'a')
export function makeGroupTransform({ position = [0, 0], scale = [100, 100], rotation = 0, opacity = 100, anchor = [0, 0] } = {}) {
  return {
    ty: "tr",
    p: typeof position === "object" && !Array.isArray(position) ? position : staticVec(position),
    a: staticVec(anchor),
    s: typeof scale === "object" && !Array.isArray(scale) ? scale : staticVec(scale),
    r: typeof rotation === "object" ? rotation : staticValue(rotation),
    o: typeof opacity === "object" ? opacity : staticValue(opacity),
    sk: staticValue(0),
    sa: staticValue(0),
    nm: "Transform",
  };
}

// ---------- Shape primitives ----------

export function makeEllipse({ size, position = [0, 0] } = {}) {
  return {
    ty: "el",
    s: staticVec(size),
    p: staticVec(position),
    nm: "Ellipse",
  };
}

export function makeRect({ size, position = [0, 0], roundness = 0 } = {}) {
  return {
    ty: "rc",
    s: staticVec(size),
    p: staticVec(position),
    r: staticValue(roundness),
    nm: "Rect",
  };
}

// Bezier path. Vertices are given as [x, y] pairs; tangents default to zero
// for sharp corners.
export function makePath({ closed = true, vertices }) {
  const path = makePathValue({ closed, vertices });

  return {
    ty: "sh",
    ks: {
      a: 0,
      k: path,
    },
    nm: "Path",
  };
}

function point([x, y]) {
  return [round(x, 3), round(y, 3)];
}

function makePathValue({ closed = true, vertices, inTangents, outTangents }) {
  const v = vertices.map(point);
  const i = (inTangents ?? vertices.map(() => [0, 0])).map(point);
  const o = (outTangents ?? vertices.map(() => [0, 0])).map(point);

  return { c: closed, v, i, o };
}

function makeEllipsePathValue({ center = [0, 0], size = [24, 28], squeeze = 1 }) {
  const [cx, cy] = center;
  const rx = size[0] / 2;
  const ry = Math.max(1.2, (size[1] / 2) * squeeze);
  const c = 0.5522847498;

  return makePathValue({
    closed: true,
    vertices: [
      [cx, cy - ry],
      [cx + rx, cy],
      [cx, cy + ry],
      [cx - rx, cy],
    ],
    inTangents: [
      [-rx * c, 0],
      [0, -ry * c],
      [rx * c, 0],
      [0, ry * c],
    ],
    outTangents: [
      [rx * c, 0],
      [0, ry * c],
      [-rx * c, 0],
      [0, -ry * c],
    ],
  });
}

function makeHeartPathValue({ center = [0, 0], size = 28, squeeze = 1 }) {
  const [cx, cy] = center;
  const s = size / 28;

  return makePathValue({
    closed: true,
    vertices: [
      [cx, cy + 14 * s * squeeze],
      [cx - 18 * s, cy - 2 * s],
      [cx - 9 * s, cy - 16 * s * squeeze],
      [cx, cy - 7 * s],
      [cx + 9 * s, cy - 16 * s * squeeze],
      [cx + 18 * s, cy - 2 * s],
    ],
    inTangents: [
      [8 * s, -6 * s],
      [-6 * s, -8 * s],
      [-9 * s, 0],
      [-5 * s, -7 * s],
      [-9 * s, 0],
      [0, -9 * s],
    ],
    outTangents: [
      [-8 * s, -6 * s],
      [0, -9 * s],
      [9 * s, 0],
      [5 * s, -7 * s],
      [9 * s, 0],
      [6 * s, -8 * s],
    ],
  });
}

function makeAnimatedPath({ name = "AnimatedPath", keyframes }) {
  if (!Array.isArray(keyframes) || keyframes.length < 2) {
    throw new Error("makeAnimatedPath requires at least 2 keyframes");
  }

  const frames = keyframes.map((kf, index) => {
    const isLast = index === keyframes.length - 1;
    const frame = {
      t: kf.t,
      s: [kf.path],
    };

    if (!isLast) {
      frame.e = [keyframes[index + 1].path];
      frame.i = kf.i ?? DEFAULT_EASE_IN;
      frame.o = kf.o ?? DEFAULT_EASE_OUT;
    }

    return frame;
  });

  return {
    ty: "sh",
    ks: { a: 1, k: frames },
    nm: name,
  };
}

export function makeFill(color, opacity = 100) {
  return {
    ty: "fl",
    c: staticVec(colorHexToLottieRGBA(color)),
    o: staticValue(opacity),
    r: 1,
    nm: "Fill",
  };
}

export function makeStroke(color, width, opacity = 100) {
  return {
    ty: "st",
    c: staticVec(colorHexToLottieRGBA(color)),
    o: staticValue(opacity),
    w: staticValue(width),
    lc: 2, // round line cap
    lj: 2, // round line join
    ml: 4,
    nm: "Stroke",
  };
}

// Wrap a shape primitive + fill + (optional) stroke + transform in a shape group.
export function makeShapeGroup({ name = "Group", shapes, fillColor, strokeColor, strokeWidth = 0, fillOpacity = 100, strokeOpacity = 100, transform = {} }) {
  const items = [...shapes];

  if (fillColor) {
    items.push(makeFill(fillColor, fillOpacity));
  }

  if (strokeColor && strokeWidth > 0) {
    items.push(makeStroke(strokeColor, strokeWidth, strokeOpacity));
  }

  items.push(makeGroupTransform(transform));

  return {
    ty: "gr",
    it: items,
    nm: name,
  };
}

// Build a shape layer (Lottie ty:4) holding a list of shape groups.
export function makeShapeLayer({ name, shapes, transform = {}, ip = 0, op, parent, ind } = {}) {
  return {
    ddd: 0,
    ...(ind !== undefined ? { ind } : {}),
    ty: 4,
    nm: name,
    sr: 1,
    ks: animatedLayerTransform(transform),
    ao: 0,
    shapes,
    ip,
    op,
    st: 0,
    bm: 0,
    ...(parent !== undefined ? { parent } : {}),
  };
}

function assignLayerIndices(layers) {
  return layers.map((layer, index) => ({
    ...layer,
    ind: index + 1,
  }));
}

function parentLayersToBody(layers, childNames = []) {
  const body = layers.find((layer) => layer.nm === "CharacterBody");
  if (!body?.ind) return layers;

  const names = new Set(childNames);
  return layers.map((layer) => (names.has(layer.nm)
    ? { ...layer, parent: body.ind }
    : layer));
}

// ---------- Convenience keyframe builders ----------

// Bouncy y-axis bounce — character moves up/down a few pixels.
export function bouncePositionKeyframes({ duration, base = [256, 256], amplitude = 14 }) {
  const t = (ratio) => Math.round(duration * ratio);
  return animatedValue([
    { t: 0, v: [base[0], base[1]] },
    { t: t(0.1), v: [base[0], base[1]], h: 1 },
    { t: t(0.14), v: [base[0], base[1] + Math.max(2, amplitude * 0.18)] },
    { t: t(0.28), v: [base[0], base[1] - amplitude] },
    { t: t(0.42), v: [base[0], base[1] + Math.max(2, amplitude * 0.12)] },
    { t: t(0.5), v: [base[0], base[1]] },
    { t: t(0.6), v: [base[0], base[1]], h: 1 },
    { t: t(0.64), v: [base[0], base[1] + Math.max(2, amplitude * 0.16)] },
    { t: t(0.78), v: [base[0], base[1] - amplitude * 0.72] },
    { t: t(0.92), v: [base[0], base[1] + Math.max(1, amplitude * 0.08)] },
    { t: duration, v: [base[0], base[1]] },
  ]);
}

export function squashStretchScaleKeyframes({ duration, intensity = 8 }) {
  const t = (ratio) => Math.round(duration * ratio);
  return animatedValue([
    { t: 0, v: [100, 100] },
    { t: t(0.1), v: [100, 100], h: 1 },
    { t: t(0.14), v: [100 + intensity, 100 - intensity] },
    { t: t(0.28), v: [100 - intensity * 0.45, 100 + intensity * 0.6] },
    { t: t(0.42), v: [100 + intensity * 0.72, 100 - intensity * 0.55] },
    { t: t(0.5), v: [100, 100] },
    { t: t(0.64), v: [100 + intensity * 0.8, 100 - intensity * 0.62] },
    { t: t(0.78), v: [100 - intensity * 0.35, 100 + intensity * 0.48] },
    { t: t(0.92), v: [100 + intensity * 0.35, 100 - intensity * 0.28] },
    { t: duration, v: [100, 100] },
  ]);
}

export function rotationSwingKeyframes({ duration, degrees = 30 }) {
  const q = Math.floor(duration / 4);
  return animatedValue([
    { t: 0, v: 0 },
    { t: Math.floor(q * 0.8), v: degrees * 1.08 },
    { t: q, v: degrees },
    { t: Math.floor(q * 1.65), v: -degrees * 0.14 },
    { t: q * 2, v: 0 },
    { t: Math.floor(q * 2.8), v: -degrees * 1.08 },
    { t: q * 3, v: -degrees },
    { t: Math.floor(q * 3.55), v: degrees * 0.12 },
    { t: duration, v: 0 },
  ]);
}

export function pulseScaleKeyframes({ duration, peak = 115 }) {
  const half = Math.floor(duration / 2);
  return animatedValue([
    { t: 0, v: [100, 100] },
    { t: Math.floor(half * 0.22), v: [96, 96] },
    { t: half, v: [peak, peak] },
    { t: Math.floor(half * 1.32), v: [98, 98] },
    { t: duration, v: [100, 100] },
  ]);
}

export function breathingScaleKeyframes({ duration }) {
  const half = Math.floor(duration / 2);
  return animatedValue([
    { t: 0, v: [100, 100] },
    { t: half, v: [104, 96] },
    { t: duration, v: [100, 100] },
  ]);
}

function secondaryFacePositionKeyframes({ duration, base = [0, 0], amplitude = 3 }) {
  const t = (ratio) => Math.round(duration * ratio);
  return animatedValue([
    { t: 0, v: base },
    { t: t(0.16), v: [base[0], base[1]], h: 1 },
    { t: t(0.31), v: [base[0], base[1] - amplitude] },
    { t: t(0.47), v: [base[0], base[1] + amplitude * 0.45] },
    { t: t(0.56), v: base },
    { t: t(0.66), v: base, h: 1 },
    { t: t(0.81), v: [base[0], base[1] - amplitude * 0.75] },
    { t: t(0.95), v: [base[0], base[1] + amplitude * 0.25] },
    { t: duration, v: base },
  ]);
}

function secondaryFaceScaleKeyframes({ duration, intensity = 2.4 }) {
  const t = (ratio) => Math.round(duration * ratio);
  return animatedValue([
    { t: 0, v: [100, 100] },
    { t: t(0.16), v: [100, 100], h: 1 },
    { t: t(0.31), v: [100 - intensity * 0.32, 100 + intensity * 0.55] },
    { t: t(0.47), v: [100 + intensity * 0.55, 100 - intensity * 0.4] },
    { t: t(0.56), v: [100, 100] },
    { t: t(0.81), v: [100 - intensity * 0.25, 100 + intensity * 0.4] },
    { t: t(0.95), v: [100 + intensity * 0.28, 100 - intensity * 0.25] },
    { t: duration, v: [100, 100] },
  ]);
}

function secondaryFaceRotationKeyframes({ duration, degrees = 1.2 }) {
  const t = (ratio) => Math.round(duration * ratio);
  return animatedValue([
    { t: 0, v: 0 },
    { t: t(0.18), v: 0, h: 1 },
    { t: t(0.34), v: -degrees },
    { t: t(0.5), v: degrees * 0.65 },
    { t: t(0.6), v: 0 },
    { t: t(0.82), v: degrees * 0.7 },
    { t: duration, v: 0 },
  ]);
}

function blinkScaleKeyframes({ duration, mood }) {
  if (mood === "laughing" || mood === "sleepy" || mood === "angry") {
    return secondaryFaceScaleKeyframes({ duration, intensity: mood === "angry" ? 1.6 : 1 });
  }

  if (mood === "love") {
    const q = Math.floor(duration / 4);
    return animatedValue([
      { t: 0, v: [100, 100] },
      { t: q, v: [108, 108] },
      { t: q * 2, v: [96, 96] },
      { t: q * 3, v: [106, 106] },
      { t: duration, v: [100, 100] },
    ]);
  }

  const t = (ratio) => Math.round(duration * ratio);
  return animatedValue([
    { t: 0, v: [100, 100] },
    { t: t(0.21), v: [100, 100], h: 1 },
    { t: t(0.235), v: [104, 18] },
    { t: t(0.27), v: [100, 100] },
    { t: t(0.68), v: [100, 100], h: 1 },
    { t: t(0.705), v: [103, 24] },
    { t: t(0.74), v: [100, 100] },
    { t: duration, v: [100, 100] },
  ]);
}

// Generates a pure shake on the layer position.
export function shakePositionKeyframes({ duration, base = [256, 256], amplitude = 6 }) {
  const steps = 6;
  const dt = duration / steps;
  const frames = [];

  for (let i = 0; i <= steps; i += 1) {
    const offsetX = i === 0 || i === steps ? 0 : (i % 2 === 0 ? amplitude : -amplitude);
    frames.push({ t: Math.round(dt * i), v: [base[0] + offsetX, base[1]] });
  }

  return animatedValue(frames);
}

// ---------- Body part templates ----------

function buildBody(spec) {
  const { mainColor, outlineColor, accentColor } = spec.character;
  const lineWidth = spec.style.lineWidth;

  // Body silhouette varies slightly by character type but stays simple.
  const radius = spec.character.type === "ghost" ? 130 : spec.character.type === "bear" ? 116 : 120;
  const height = spec.character.type === "blob" ? 195 : spec.character.type === "cat" ? 212 : 220;

  const bodyShapes = [
    ...(spec.character.type === "cat" ? [
      makeShapeGroup({
        name: "CatEarL",
        shapes: [makePath({
          closed: true,
          vertices: [[-104, -70], [-70, -150], [-28, -82]],
        })],
        fillColor: mainColor,
        strokeColor: outlineColor,
        strokeWidth: lineWidth,
      }),
      makeShapeGroup({
        name: "CatEarR",
        shapes: [makePath({
          closed: true,
          vertices: [[104, -70], [70, -150], [28, -82]],
        })],
        fillColor: mainColor,
        strokeColor: outlineColor,
        strokeWidth: lineWidth,
      }),
      makeShapeGroup({
        name: "CatEarInnerL",
        shapes: [makePath({
          closed: true,
          vertices: [[-82, -86], [-70, -122], [-49, -89]],
        })],
        fillColor: lighten(mainColor, accentColor, 0.7),
      }),
      makeShapeGroup({
        name: "CatEarInnerR",
        shapes: [makePath({
          closed: true,
          vertices: [[82, -86], [70, -122], [49, -89]],
        })],
        fillColor: lighten(mainColor, accentColor, 0.7),
      }),
    ] : []),
    ...(spec.character.type === "bear" ? [
      makeShapeGroup({
        name: "BearEarL",
        shapes: [makeEllipse({ size: [66, 66], position: [-86, -86] })],
        fillColor: mainColor,
        strokeColor: outlineColor,
        strokeWidth: lineWidth,
      }),
      makeShapeGroup({
        name: "BearEarR",
        shapes: [makeEllipse({ size: [66, 66], position: [86, -86] })],
        fillColor: mainColor,
        strokeColor: outlineColor,
        strokeWidth: lineWidth,
      }),
      makeShapeGroup({
        name: "BearEarInnerL",
        shapes: [makeEllipse({ size: [34, 34], position: [-86, -86] })],
        fillColor: lighten(mainColor, accentColor, 0.68),
      }),
      makeShapeGroup({
        name: "BearEarInnerR",
        shapes: [makeEllipse({ size: [34, 34], position: [86, -86] })],
        fillColor: lighten(mainColor, accentColor, 0.68),
      }),
    ] : []),
    makeShapeGroup({
      name: "BodyShape",
      shapes: [makeEllipse({ size: [radius * 2, height], position: [0, 0] })],
      fillColor: mainColor,
      strokeColor: outlineColor,
      strokeWidth: lineWidth,
      transform: { position: [0, 0] },
    }),
    ...(spec.character.type === "cat" ? [
      makeShapeGroup({
        name: "CatEarInnerOverlayL",
        shapes: [makePath({
          closed: true,
          vertices: [[-82, -87], [-70, -122], [-49, -90]],
        })],
        fillColor: lighten(mainColor, accentColor, 0.72),
      }),
      makeShapeGroup({
        name: "CatEarInnerOverlayR",
        shapes: [makePath({
          closed: true,
          vertices: [[82, -87], [70, -122], [49, -90]],
        })],
        fillColor: lighten(mainColor, accentColor, 0.72),
      }),
    ] : []),
    ...(spec.character.type === "bear" ? [
      makeShapeGroup({
        name: "BearEarInnerOverlayL",
        shapes: [makeEllipse({ size: [34, 34], position: [-86, -86] })],
        fillColor: lighten(mainColor, accentColor, 0.68),
      }),
      makeShapeGroup({
        name: "BearEarInnerOverlayR",
        shapes: [makeEllipse({ size: [34, 34], position: [86, -86] })],
        fillColor: lighten(mainColor, accentColor, 0.68),
      }),
    ] : []),
    ...(spec.character.type === "ghost" ? [
      makeShapeGroup({
        name: "GhostLobeL",
        shapes: [makeEllipse({ size: [62, 58], position: [-72, 86] })],
        fillColor: mainColor,
        strokeColor: outlineColor,
        strokeWidth: Math.max(3, lineWidth - 2),
      }),
      makeShapeGroup({
        name: "GhostLobeC",
        shapes: [makeEllipse({ size: [70, 64], position: [0, 94] })],
        fillColor: mainColor,
        strokeColor: outlineColor,
        strokeWidth: Math.max(3, lineWidth - 2),
      }),
      makeShapeGroup({
        name: "GhostLobeR",
        shapes: [makeEllipse({ size: [62, 58], position: [72, 86] })],
        fillColor: mainColor,
        strokeColor: outlineColor,
        strokeWidth: Math.max(3, lineWidth - 2),
      }),
    ] : []),
    makeShapeGroup({
      name: "Belly",
      shapes: [makeEllipse({ size: [radius * 1.2, height * 0.55], position: [0, 30] })],
      fillColor: lighten(mainColor, accentColor, 0.6),
      transform: { position: [0, 0], opacity: 80 },
    }),
  ];

  return bodyShapes;
}

// Mix two hex colors. ratio 0 = a, 1 = b.
function lighten(a, b, ratio) {
  const [ar, ag, ab] = colorHexToLottieRGBA(a);
  const [br, bg, bb] = colorHexToLottieRGBA(b);
  const m = (x, y) => Math.round((x * (1 - ratio) + y * ratio) * 255);
  const toHex = (n) => n.toString(16).padStart(2, "0");
  return `#${toHex(m(ar, br))}${toHex(m(ag, bg))}${toHex(m(ab, bb))}`;
}

function makeAnimatedEyeShape({ name, center, size, duration, mood }) {
  const t = (ratio) => Math.round(duration * ratio);
  const open = makeEllipsePathValue({ center, size, squeeze: 1 });
  const half = makeEllipsePathValue({ center, size, squeeze: mood === "surprised" ? 0.38 : 0.48 });
  const closed = makeEllipsePathValue({ center, size, squeeze: 0.08 });

  return makeAnimatedPath({
    name,
    keyframes: [
      { t: 0, path: open },
      { t: t(0.2), path: open },
      { t: t(0.235), path: closed },
      { t: t(0.28), path: open },
      { t: t(0.64), path: open },
      { t: t(0.68), path: half },
      { t: t(0.72), path: open },
      { t: duration, path: open },
    ],
  });
}

function makeAnimatedHeartEyeShape({ name, center, duration }) {
  const t = (ratio) => Math.round(duration * ratio);
  const open = makeHeartPathValue({ center, size: 28, squeeze: 1 });
  const squeeze = makeHeartPathValue({ center, size: 28, squeeze: 0.82 });
  const pop = makeHeartPathValue({ center, size: 31, squeeze: 1.08 });

  return makeAnimatedPath({
    name,
    keyframes: [
      { t: 0, path: open },
      { t: t(0.22), path: pop },
      { t: t(0.38), path: open },
      { t: t(0.7), path: squeeze },
      { t: t(0.82), path: pop },
      { t: duration, path: open },
    ],
  });
}

function buildEyes(spec, mood, duration) {
  const { outlineColor } = spec.character;
  const eyeColor = outlineColor;
  const baseY = -20;
  const offsetX = 38;

  if (mood === "laughing" || mood === "sleepy") {
    // closed-eye arcs drawn as short rounded bars
    return [
      makeShapeGroup({
        name: "EyeL",
        shapes: [makeRect({ size: [44, 8], position: [-offsetX, baseY], roundness: 4 })],
        fillColor: eyeColor,
      }),
      makeShapeGroup({
        name: "EyeR",
        shapes: [makeRect({ size: [44, 8], position: [offsetX, baseY], roundness: 4 })],
        fillColor: eyeColor,
      }),
    ];
  }

  if (mood === "love") {
    // tiny heart eyes with subtle path pulse
    return [
      makeShapeGroup({
        name: "EyeL",
        shapes: [makeAnimatedHeartEyeShape({ name: "HeartEyeLPath", center: [-offsetX, baseY], duration })],
        fillColor: "#E11D48",
      }),
      makeShapeGroup({
        name: "EyeR",
        shapes: [makeAnimatedHeartEyeShape({ name: "HeartEyeRPath", center: [offsetX, baseY], duration })],
        fillColor: "#E11D48",
      }),
    ];
  }

  if (mood === "surprised") {
    return [
      makeShapeGroup({
        name: "EyeL",
        shapes: [makeAnimatedEyeShape({ name: "EyeLPath", center: [-offsetX, baseY], size: [32, 32], duration, mood })],
        fillColor: eyeColor,
      }),
      makeShapeGroup({
        name: "EyeR",
        shapes: [makeAnimatedEyeShape({ name: "EyeRPath", center: [offsetX, baseY], size: [32, 32], duration, mood })],
        fillColor: eyeColor,
      }),
    ];
  }

  if (mood === "angry") {
    return [
      makeShapeGroup({
        name: "EyeL",
        shapes: [makeAnimatedEyeShape({ name: "EyeLPath", center: [-offsetX, baseY], size: [22, 28], duration, mood })],
        fillColor: eyeColor,
      }),
      makeShapeGroup({
        name: "EyeR",
        shapes: [makeAnimatedEyeShape({ name: "EyeRPath", center: [offsetX, baseY], size: [22, 28], duration, mood })],
        fillColor: eyeColor,
      }),
      makeShapeGroup({
        name: "BrowL",
        shapes: [makePath({ closed: false, vertices: [[-64, -50], [-28, -40]] })],
        strokeColor: eyeColor,
        strokeWidth: Math.max(5, spec.style.lineWidth - 2),
      }),
      makeShapeGroup({
        name: "BrowR",
        shapes: [makePath({ closed: false, vertices: [[28, -40], [64, -50]] })],
        strokeColor: eyeColor,
        strokeWidth: Math.max(5, spec.style.lineWidth - 2),
      }),
    ];
  }

  // default rounded eyes
  return [
    makeShapeGroup({
      name: "EyeL",
      shapes: [makeAnimatedEyeShape({ name: "EyeLPath", center: [-offsetX, baseY], size: [22, 28], duration, mood })],
      fillColor: eyeColor,
    }),
    makeShapeGroup({
      name: "EyeR",
      shapes: [makeAnimatedEyeShape({ name: "EyeRPath", center: [offsetX, baseY], size: [22, 28], duration, mood })],
      fillColor: eyeColor,
    }),
  ];
}

function makeMouthCurvePath(points) {
  return makePathValue({
    closed: false,
    vertices: points,
    inTangents: points.map(() => [0, 0]),
    outTangents: points.map(() => [0, 0]),
  });
}

function makeAnimatedMouthPath({ name, duration, poses }) {
  const t = (ratio) => Math.round(duration * ratio);
  return makeAnimatedPath({
    name,
    keyframes: [
      { t: 0, path: poses.rest },
      { t: t(0.18), path: poses.rest },
      { t: t(0.34), path: poses.open ?? poses.rest },
      { t: t(0.5), path: poses.rest },
      { t: t(0.78), path: poses.alt ?? poses.open ?? poses.rest },
      { t: duration, path: poses.rest },
    ],
  });
}

function buildMouth(spec, mood, duration) {
  const { outlineColor } = spec.character;
  const lineWidth = Math.max(4, spec.style.lineWidth - 2);
  const baseY = 30;

  if (mood === "laughing" || mood === "happy") {
    const rest = makeMouthCurvePath([[-30, baseY], [-15, baseY + 18], [15, baseY + 18], [30, baseY]]);
    const open = makeMouthCurvePath([[-34, baseY - 1], [-16, baseY + 26], [16, baseY + 26], [34, baseY - 1]]);
    const alt = makeMouthCurvePath([[-28, baseY + 2], [-12, baseY + 15], [12, baseY + 15], [28, baseY + 2]]);

    return [
      makeShapeGroup({
        name: "Smile",
        shapes: [makeAnimatedMouthPath({ name: "SmilePath", duration, poses: { rest, open, alt } })],
        strokeColor: outlineColor,
        strokeWidth: lineWidth,
      }),
    ];
  }

  if (mood === "love") {
    const rest = makeMouthCurvePath([[-22, baseY], [0, baseY + 12], [22, baseY]]);
    const open = makeMouthCurvePath([[-24, baseY], [0, baseY + 17], [24, baseY]]);

    return [
      makeShapeGroup({
        name: "Smirk",
        shapes: [makeAnimatedMouthPath({ name: "SmirkPath", duration, poses: { rest, open } })],
        strokeColor: outlineColor,
        strokeWidth: lineWidth,
      }),
    ];
  }

  if (mood === "angry") {
    const rest = makeMouthCurvePath([[-30, baseY + 14], [0, baseY + 4], [30, baseY + 14]]);
    const alt = makeMouthCurvePath([[-34, baseY + 16], [0, baseY], [34, baseY + 16]]);

    return [
      makeShapeGroup({
        name: "Frown",
        shapes: [makeAnimatedMouthPath({ name: "FrownPath", duration, poses: { rest, alt } })],
        strokeColor: outlineColor,
        strokeWidth: lineWidth,
      }),
    ];
  }

  if (mood === "sleepy") {
    return [
      makeShapeGroup({
        name: "Snooze",
        shapes: [makeRect({ size: [22, 6], position: [0, baseY + 10], roundness: 3 })],
        fillColor: outlineColor,
      }),
    ];
  }

  if (mood === "surprised") {
    return [
      makeShapeGroup({
        name: "OMouth",
        shapes: [makeEllipse({ size: [22, 22], position: [0, baseY + 8] })],
        fillColor: outlineColor,
      }),
    ];
  }

  // sad
  const rest = makeMouthCurvePath([[-22, baseY + 10], [0, baseY], [22, baseY + 10]]);
  const alt = makeMouthCurvePath([[-25, baseY + 14], [0, baseY + 2], [25, baseY + 14]]);

  return [
    makeShapeGroup({
      name: "SadMouth",
      shapes: [makeAnimatedMouthPath({ name: "SadMouthPath", duration, poses: { rest, alt } })],
      strokeColor: outlineColor,
      strokeWidth: lineWidth,
    }),
  ];
}

function buildCheeks(spec) {
  return [
    makeShapeGroup({
      name: "CheekL",
      shapes: [makeEllipse({ size: [22, 14], position: [-58, 8] })],
      fillColor: "#F472B6",
      fillOpacity: 65,
    }),
    makeShapeGroup({
      name: "CheekR",
      shapes: [makeEllipse({ size: [22, 14], position: [58, 8] })],
      fillColor: "#F472B6",
      fillOpacity: 65,
    }),
  ];
}

function buildBodyMarkings(spec) {
  const { type, mainColor, accentColor } = spec.character;

  if (type === "cat") {
    const color = lighten(mainColor, accentColor, 0.76);
    return [
      makeShapeGroup({
        name: "CatEarInnerTopL",
        shapes: [makePath({
          closed: true,
          vertices: [[-84, -86], [-70, -124], [-48, -88]],
        })],
        fillColor: color,
      }),
      makeShapeGroup({
        name: "CatEarInnerTopR",
        shapes: [makePath({
          closed: true,
          vertices: [[84, -86], [70, -124], [48, -88]],
        })],
        fillColor: color,
      }),
    ];
  }

  if (type === "bear") {
    const color = lighten(mainColor, accentColor, 0.72);
    return [
      makeShapeGroup({
        name: "BearEarInnerTopL",
        shapes: [makeEllipse({ size: [34, 34], position: [-86, -86] })],
        fillColor: color,
      }),
      makeShapeGroup({
        name: "BearEarInnerTopR",
        shapes: [makeEllipse({ size: [34, 34], position: [86, -86] })],
        fillColor: color,
      }),
    ];
  }

  return [];
}

function buildFaceDetails(spec) {
  if (spec.character.type !== "cat") return [];

  const strokeColor = spec.character.outlineColor;
  const width = Math.max(3, spec.style.lineWidth - 4);
  return [
    makeShapeGroup({
      name: "WhiskerL1",
      shapes: [makePath({ closed: false, vertices: [[-54, 18], [-92, 8]] })],
      strokeColor,
      strokeWidth: width,
      strokeOpacity: 70,
    }),
    makeShapeGroup({
      name: "WhiskerL2",
      shapes: [makePath({ closed: false, vertices: [[-54, 30], [-92, 32]] })],
      strokeColor,
      strokeWidth: width,
      strokeOpacity: 70,
    }),
    makeShapeGroup({
      name: "WhiskerR1",
      shapes: [makePath({ closed: false, vertices: [[54, 18], [92, 8]] })],
      strokeColor,
      strokeWidth: width,
      strokeOpacity: 70,
    }),
    makeShapeGroup({
      name: "WhiskerR2",
      shapes: [makePath({ closed: false, vertices: [[54, 30], [92, 32]] })],
      strokeColor,
      strokeWidth: width,
      strokeOpacity: 70,
    }),
  ];
}

function makeMarkingsLayer(spec, duration) {
  const shapes = buildBodyMarkings(spec);
  if (shapes.length === 0) return null;

  return makeShapeLayer({
    name: "CharacterMarkings",
    transform: {
      position: secondaryFacePositionKeyframes({ duration, amplitude: 1.2 }),
      scale: secondaryFaceScaleKeyframes({ duration, intensity: 0.8 }),
      opacity: 100,
    },
    op: duration,
    shapes,
  });
}

function tailWagRotationKeyframes({ duration, degrees = 10 }) {
  const q = Math.floor(duration / 4);
  return animatedValue([
    { t: 0, v: 0 },
    { t: q, v: degrees },
    { t: q * 2, v: -degrees * 0.7 },
    { t: q * 3, v: degrees * 0.55 },
    { t: duration, v: 0 },
  ]);
}

function makeTailLayer(spec, duration) {
  const { type, mainColor, outlineColor, accentColor } = spec.character;

  if (type === "cat") {
    const tailPath = makePath({
      closed: false,
      vertices: [[0, 0], [35, -8], [38, -42], [10, -58]],
    });

    return makeShapeLayer({
      name: "CharacterTail",
      transform: {
        position: secondaryFacePositionKeyframes({ duration, base: [90, 58], amplitude: 1.6 }),
        anchor: [0, 0],
        rotation: tailWagRotationKeyframes({ duration, degrees: 9 }),
      },
      op: duration,
      shapes: [
        makeShapeGroup({
          name: "TailOutline",
          shapes: [tailPath],
          strokeColor: outlineColor,
          strokeWidth: Math.max(15, spec.style.lineWidth + 8),
        }),
        makeShapeGroup({
          name: "TailFill",
          shapes: [tailPath],
          strokeColor: mainColor,
          strokeWidth: Math.max(9, spec.style.lineWidth + 1),
        }),
      ],
    });
  }

  if (type === "bear") {
    return makeShapeLayer({
      name: "CharacterTail",
      transform: {
        position: secondaryFacePositionKeyframes({ duration, base: [100, 52], amplitude: 1.5 }),
        scale: pulseScaleKeyframes({ duration, peak: 106 }),
      },
      op: duration,
      shapes: [
        makeShapeGroup({
          name: "BearTail",
          shapes: [makeEllipse({ size: [42, 38], position: [0, 0] })],
          fillColor: lighten(mainColor, accentColor, 0.28),
          strokeColor: outlineColor,
          strokeWidth: Math.max(4, spec.style.lineWidth - 1),
        }),
      ],
    });
  }

  return null;
}

function makeShadowLayer(spec, duration) {
  const isBounce = spec.action === "bounce" || spec.action === "laugh";
  const scale = isBounce
    ? animatedValue([
        { t: 0, v: [100, 100] },
        { t: Math.round(duration * 0.28), v: [76, 76] },
        { t: Math.round(duration * 0.42), v: [112, 112] },
        { t: Math.round(duration * 0.5), v: [100, 100] },
        { t: Math.round(duration * 0.78), v: [84, 84] },
        { t: duration, v: [100, 100] },
      ])
    : breathingScaleKeyframes({ duration });

  const opacity = isBounce
    ? animatedValue([
        { t: 0, v: 16 },
        { t: Math.round(duration * 0.28), v: 8 },
        { t: Math.round(duration * 0.42), v: 19 },
        { t: Math.round(duration * 0.5), v: 16 },
        { t: Math.round(duration * 0.78), v: 10 },
        { t: duration, v: 16 },
      ])
    : staticValue(12);

  return makeShapeLayer({
    name: "CharacterShadow",
    transform: {
      position: staticVec([256, 382]),
      scale,
      opacity,
    },
    op: duration,
    shapes: [
      makeShapeGroup({
        name: "SoftShadow",
        shapes: [makeEllipse({ size: [210, 30], position: [0, 0] })],
        fillColor: spec.character.outlineColor,
        fillOpacity: 100,
      }),
    ],
  });
}

// ---------- Reusable motion/effect library ----------

function makeStarVertices(outer = 18, inner = 7) {
  const vertices = [];

  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    vertices.push([round(Math.cos(angle) * radius, 2), round(Math.sin(angle) * radius, 2)]);
  }

  return vertices;
}

function makeHeartGroup({ name = "HeartShape", color = "#E11D48", outlineColor = "#1F2937", strokeWidth = 4 } = {}) {
  return makeShapeGroup({
    name,
    shapes: [
      makeEllipse({ size: [34, 34], position: [-10, -8] }),
      makeEllipse({ size: [34, 34], position: [10, -8] }),
      makePath({
        closed: true,
        vertices: [
          [-27, 2],
          [0, 34],
          [27, 2],
          [0, 15],
        ],
      }),
    ],
    fillColor: color,
    strokeColor: outlineColor,
    strokeWidth,
  });
}

function makeFloatingHeartLayer({ name, position, drift = [8, -46], scale = 85, duration, color, outlineColor }) {
  const q = Math.floor(duration / 4);

  return makeShapeLayer({
    name,
    transform: {
      position: animatedValue([
        { t: 0, v: position },
        { t: q, v: [position[0] + drift[0] * 0.35, position[1] + drift[1] * 0.4] },
        { t: q * 2, v: [position[0] + drift[0], position[1] + drift[1]] },
        { t: q * 3, v: [position[0] - drift[0] * 0.25, position[1] + drift[1] * 0.55] },
        { t: duration, v: position },
      ]),
      scale: animatedValue([
        { t: 0, v: [scale * 0.65, scale * 0.65] },
        { t: q, v: [scale, scale] },
        { t: q * 2, v: [scale * 1.08, scale * 1.08] },
        { t: duration, v: [scale * 0.65, scale * 0.65] },
      ]),
      opacity: animatedValue([
        { t: 0, v: 0 },
        { t: q, v: 100 },
        { t: q * 2, v: 88 },
        { t: q * 3, v: 0 },
        { t: duration, v: 0 },
      ]),
    },
    op: duration,
    shapes: [makeHeartGroup({ color, outlineColor, strokeWidth: 3 })],
  });
}

function makeSparkleLayer({ name, position, duration, size = 18, color = "#FDE047", outlineColor = "#1F2937" }) {
  const q = Math.floor(duration / 4);

  return makeShapeLayer({
    name,
    transform: {
      position: staticVec(position),
      scale: animatedValue([
        { t: 0, v: [20, 20] },
        { t: q, v: [115, 115] },
        { t: q * 2, v: [65, 65] },
        { t: q * 3, v: [125, 125] },
        { t: duration, v: [20, 20] },
      ]),
      rotation: rotationSwingKeyframes({ duration, degrees: 22 }),
      opacity: animatedValue([
        { t: 0, v: 0 },
        { t: q, v: 100 },
        { t: q * 2, v: 70 },
        { t: q * 3, v: 100 },
        { t: duration, v: 0 },
      ]),
    },
    op: duration,
    shapes: [
      makeShapeGroup({
        name: "Spark",
        shapes: [makePath({ closed: true, vertices: makeStarVertices(size, size * 0.42) })],
        fillColor: color,
        strokeColor: outlineColor,
        strokeWidth: 3,
      }),
    ],
  });
}

function makeMotionLinesLayer(spec, duration) {
  const q = Math.floor(duration / 4);
  const strokeColor = spec.character.outlineColor;

  return makeShapeLayer({
    name: "LibraryMotionLines",
    transform: {
      position: animatedValue([
        { t: 0, v: [0, 0] },
        { t: q, v: [8, -2] },
        { t: q * 2, v: [0, 0] },
        { t: q * 3, v: [-7, 2] },
        { t: duration, v: [0, 0] },
      ]),
      opacity: animatedValue([
        { t: 0, v: 0 },
        { t: q, v: 85 },
        { t: q * 2, v: 55 },
        { t: q * 3, v: 85 },
        { t: duration, v: 0 },
      ]),
    },
    op: duration,
    shapes: [
      makeShapeGroup({
        name: "LineTop",
        shapes: [makePath({ closed: false, vertices: [[126, 150], [94, 140], [70, 128]] })],
        strokeColor,
        strokeWidth: 7,
        strokeOpacity: 75,
      }),
      makeShapeGroup({
        name: "LineMid",
        shapes: [makePath({ closed: false, vertices: [[128, 220], [86, 214], [54, 198]] })],
        strokeColor,
        strokeWidth: 8,
        strokeOpacity: 75,
      }),
      makeShapeGroup({
        name: "LineLow",
        shapes: [makePath({ closed: false, vertices: [[386, 335], [428, 350], [456, 372]] })],
        strokeColor,
        strokeWidth: 8,
        strokeOpacity: 65,
      }),
    ],
  });
}

function makeLibraryTearLayer({ name, position, duration, outlineColor }) {
  const q = Math.floor(duration / 4);

  return makeShapeLayer({
    name,
    transform: {
      position: animatedValue([
        { t: 0, v: position },
        { t: q, v: [position[0], position[1] + 18] },
        { t: q * 2, v: [position[0] + 4, position[1] + 44] },
        { t: duration, v: position },
      ]),
      scale: pulseScaleKeyframes({ duration, peak: 118 }),
      opacity: animatedValue([
        { t: 0, v: 0 },
        { t: q, v: 100 },
        { t: q * 2, v: 70 },
        { t: duration, v: 0 },
      ]),
    },
    op: duration,
    shapes: [
      makeShapeGroup({
        name: "Drop",
        shapes: [makeEllipse({ size: [15, 24], position: [0, 0] })],
        fillColor: "#7DD3FC",
        strokeColor: outlineColor,
        strokeWidth: 3,
      }),
    ],
  });
}

function makeZLayer({ name, position, duration, scale = 100, outlineColor }) {
  const q = Math.floor(duration / 4);

  return makeShapeLayer({
    name,
    transform: {
      position: animatedValue([
        { t: 0, v: position },
        { t: q * 2, v: [position[0] + 18, position[1] - 54] },
        { t: duration, v: position },
      ]),
      scale: animatedValue([
        { t: 0, v: [scale * 0.6, scale * 0.6] },
        { t: q * 2, v: [scale, scale] },
        { t: duration, v: [scale * 0.6, scale * 0.6] },
      ]),
      opacity: animatedValue([
        { t: 0, v: 0 },
        { t: q, v: 100 },
        { t: q * 3, v: 80 },
        { t: duration, v: 0 },
      ]),
    },
    op: duration,
    shapes: [
      makeShapeGroup({
        name: "ZStroke",
        shapes: [makePath({ closed: false, vertices: [[-14, -12], [14, -12], [-14, 14], [14, 14]] })],
        strokeColor: outlineColor,
        strokeWidth: 6,
      }),
    ],
  });
}

function makeSteamLayer({ name, position, drift, duration, outlineColor }) {
  const q = Math.floor(duration / 4);

  return makeShapeLayer({
    name,
    transform: {
      position: animatedValue([
        { t: 0, v: position },
        { t: q * 2, v: [position[0] + drift[0], position[1] + drift[1]] },
        { t: duration, v: position },
      ]),
      scale: animatedValue([
        { t: 0, v: [55, 55] },
        { t: q * 2, v: [122, 122] },
        { t: duration, v: [55, 55] },
      ]),
      opacity: animatedValue([
        { t: 0, v: 0 },
        { t: q, v: 85 },
        { t: q * 3, v: 0 },
        { t: duration, v: 0 },
      ]),
    },
    op: duration,
    shapes: [
      makeShapeGroup({
        name: "SteamPuff",
        shapes: [makeEllipse({ size: [40, 28], position: [0, 0] })],
        fillColor: "#CBD5E1",
        strokeColor: outlineColor,
        strokeWidth: 3,
        fillOpacity: 82,
      }),
    ],
  });
}

function makeLightningBoltGroup({ name = "Lightning", color = "#FDE047", outlineColor = "#07111F", strokeWidth = 4, scale = 100 } = {}) {
  return makeShapeGroup({
    name,
    shapes: [makePath({
      closed: true,
      vertices: [[-6, -32], [20, -32], [7, -5], [28, -5], [-8, 42], [2, 9], [-20, 9]],
    })],
    fillColor: color,
    strokeColor: outlineColor,
    strokeWidth,
    transform: { scale: [scale, scale] },
  });
}

function makeElectricBoltLayer({ name, position, rotation = 0, delay = 0, duration, color = "#FDE047", outlineColor }) {
  const q = Math.floor(duration / 4);

  return makeShapeLayer({
    name,
    transform: {
      position: animatedValue([
        { t: 0, v: position },
        { t: delay, v: position, h: 1 },
        { t: Math.min(duration, delay + q), v: [position[0] + 8, position[1] - 12] },
        { t: Math.min(duration, delay + q * 2), v: [position[0] - 6, position[1] + 8] },
        { t: duration, v: position },
      ]),
      scale: animatedValue([
        { t: 0, v: [76, 76] },
        { t: delay, v: [76, 76], h: 1 },
        { t: Math.min(duration, delay + q), v: [112, 112] },
        { t: Math.min(duration, delay + q * 2), v: [88, 88] },
        { t: duration, v: [76, 76] },
      ]),
      rotation: animatedValue([
        { t: 0, v: rotation },
        { t: q, v: rotation + 8 },
        { t: q * 2, v: rotation - 10 },
        { t: duration, v: rotation },
      ]),
      opacity: animatedValue([
        { t: 0, v: 0 },
        { t: delay, v: 0 },
        { t: Math.min(duration, delay + 8), v: 100 },
        { t: Math.min(duration, delay + q * 2), v: 78 },
        { t: duration, v: 0 },
      ]),
    },
    op: duration,
    shapes: [makeLightningBoltGroup({ color, outlineColor, strokeWidth: 3 })],
  });
}

function makeConfettiLayer({ duration, outlineColor }) {
  const colors = ["#FDE047", "#38BDF8", "#FB7185", "#34D399", "#A78BFA"];
  const pieces = [
    [132, 132, -18], [178, 96, 28], [256, 86, -8], [332, 102, 18], [386, 148, -26],
    [118, 300, 22], [164, 356, -34], [350, 344, 30], [404, 292, -18],
  ];

  return makeShapeLayer({
    name: "CelebrationConfetti",
    transform: {
      position: animatedValue([
        { t: 0, v: [0, 0] },
        { t: Math.floor(duration * 0.5), v: [0, 10] },
        { t: duration, v: [0, 0] },
      ]),
      opacity: animatedValue([
        { t: 0, v: 0 },
        { t: Math.floor(duration * 0.16), v: 100 },
        { t: Math.floor(duration * 0.82), v: 90 },
        { t: duration, v: 0 },
      ]),
    },
    op: duration,
    shapes: pieces.map(([x, y, r], index) => makeShapeGroup({
      name: `Confetti${index}`,
      shapes: [index % 3 === 0
        ? makeEllipse({ size: [16, 16], position: [0, 0] })
        : makeRect({ size: [18, 8], position: [0, 0], roundness: 3 })],
      fillColor: colors[index % colors.length],
      strokeColor: outlineColor,
      strokeWidth: index % 3 === 0 ? 2 : 0,
      transform: { position: [x, y], rotation: r },
    })),
  });
}

function resolveEffectId(spec, preset) {
  const effect = spec.effect ?? "auto";

  if (effect === "none") return "none";
  if (effect !== "auto") return effect;
  if (preset.builtInEffect) return "none";

  if (spec.action === "wave" || spec.action === "bounce") return "motion_lines";
  if (spec.action === "thumbs_up") return "sparkles";
  if (spec.character.mood === "love") return "hearts";
  if (spec.character.mood === "laughing" || spec.character.mood === "sad") return "tears";
  if (spec.character.mood === "sleepy") return "zzz";
  if (spec.character.mood === "angry") return "steam";

  return "none";
}

function buildLibraryEffectLayers(spec, duration, preset) {
  const effect = resolveEffectId(spec, preset);

  if (effect === "hearts") {
    return [
      makeFloatingHeartLayer({ name: "LibraryHeartL", position: [140, 160], drift: [-6, -38], duration, scale: 72, color: "#FB7185", outlineColor: spec.character.outlineColor }),
      makeFloatingHeartLayer({ name: "LibraryHeartR", position: [372, 178], drift: [10, -44], duration, scale: 62, color: "#E11D48", outlineColor: spec.character.outlineColor }),
      makeFloatingHeartLayer({ name: "LibraryHeartTop", position: [260, 112], drift: [0, -34], duration, scale: 52, color: "#F43F5E", outlineColor: spec.character.outlineColor }),
    ];
  }

  if (effect === "sparkles") {
    return [
      makeSparkleLayer({ name: "LibrarySparkleL", position: [126, 145], duration, size: 16, outlineColor: spec.character.outlineColor }),
      makeSparkleLayer({ name: "LibrarySparkleR", position: [382, 160], duration, size: 14, color: spec.character.accentColor, outlineColor: spec.character.outlineColor }),
      makeSparkleLayer({ name: "LibrarySparkleLow", position: [385, 355], duration, size: 12, color: "#A7F3D0", outlineColor: spec.character.outlineColor }),
    ];
  }

  if (effect === "motion_lines") {
    return [makeMotionLinesLayer(spec, duration)];
  }

  if (effect === "tears") {
    return [
      makeLibraryTearLayer({ name: "LibraryTearL", position: [175, 265], duration, outlineColor: spec.character.outlineColor }),
      makeLibraryTearLayer({ name: "LibraryTearR", position: [337, 265], duration, outlineColor: spec.character.outlineColor }),
    ];
  }

  if (effect === "zzz") {
    return [
      makeZLayer({ name: "LibraryZ1", position: [338, 205], duration, scale: 92, outlineColor: spec.character.outlineColor }),
      makeZLayer({ name: "LibraryZ2", position: [384, 155], duration, scale: 64, outlineColor: spec.character.outlineColor }),
    ];
  }

  if (effect === "steam") {
    return [
      makeSteamLayer({ name: "LibrarySteamL", position: [150, 160], drift: [-34, -48], duration, outlineColor: spec.character.outlineColor }),
      makeSteamLayer({ name: "LibrarySteamR", position: [362, 160], drift: [34, -48], duration, outlineColor: spec.character.outlineColor }),
    ];
  }

  return [];
}

// ---------- Action presets ----------

// All actions render the same body+face core plus action-specific overlays
// and animation keyframes.

function presetWave(spec, duration) {
  const arm = makeShapeLayer({
    name: "WavingArm",
    transform: {
      position: bouncePositionKeyframes({ duration, base: [330, 250], amplitude: 8 }),
      anchor: [0, -52],
      rotation: animatedValue([
        { t: 0, v: -12 },
        { t: Math.floor(duration * 0.1), v: -12, h: 1 },
        { t: Math.floor(duration * 0.2), v: 36 },
        { t: Math.floor(duration * 0.28), v: 28 },
        { t: Math.floor(duration * 0.38), v: -18 },
        { t: Math.floor(duration * 0.48), v: 34 },
        { t: Math.floor(duration * 0.58), v: -14 },
        { t: Math.floor(duration * 0.7), v: 30 },
        { t: Math.floor(duration * 0.84), v: -8 },
        { t: duration, v: -12 },
      ]),
    },
    op: duration,
    shapes: [
      makeShapeGroup({
        name: "Arm",
        shapes: [makeRect({ size: [28, 110], position: [0, 0], roundness: 14 })],
        fillColor: spec.character.mainColor,
        strokeColor: spec.character.outlineColor,
        strokeWidth: spec.style.lineWidth,
      }),
      makeShapeGroup({
        name: "Hand",
        shapes: [makeEllipse({ size: [38, 38], position: [0, 56] })],
        fillColor: spec.character.mainColor,
        strokeColor: spec.character.outlineColor,
        strokeWidth: spec.style.lineWidth,
      }),
    ],
  });

  return {
    bodyTransform: {
      position: bouncePositionKeyframes({ duration, base: [256, 256], amplitude: 8 }),
    },
    extraLayers: [arm],
  };
}

function presetBounce(spec, duration) {
  return {
    bodyTransform: {
      position: bouncePositionKeyframes({ duration, base: [256, 256], amplitude: 22 }),
      scale: squashStretchScaleKeyframes({ duration, intensity: 6 }),
    },
    extraLayers: [],
  };
}

function presetLaugh(spec, duration) {
  // Tear drops on the cheeks
  const tear = (offsetX, delayFraction) => makeShapeLayer({
    name: `Tear${offsetX > 0 ? "R" : "L"}`,
    transform: {
      position: staticVec([256 + offsetX, 270]),
      opacity: animatedValue([
        { t: 0, v: 0 },
        { t: Math.floor(duration * delayFraction), v: 0 },
        { t: Math.floor(duration * (delayFraction + 0.1)), v: 100 },
        { t: Math.floor(duration * (delayFraction + 0.4)), v: 0 },
        { t: duration, v: 0 },
      ]),
      position: animatedValue([
        { t: 0, v: [256 + offsetX, 270] },
        { t: Math.floor(duration * (delayFraction + 0.4)), v: [256 + offsetX, 320] },
        { t: duration, v: [256 + offsetX, 270] },
      ]),
    },
    op: duration,
    shapes: [
      makeShapeGroup({
        name: "Drop",
        shapes: [makeEllipse({ size: [14, 22], position: [0, 0] })],
        fillColor: "#7DD3FC",
        strokeColor: spec.character.outlineColor,
        strokeWidth: 4,
      }),
    ],
  });

  return {
    bodyTransform: {
      scale: squashStretchScaleKeyframes({ duration, intensity: 12 }),
      position: bouncePositionKeyframes({ duration, base: [256, 256], amplitude: 6 }),
    },
    extraLayers: [tear(-90, 0.1), tear(90, 0.3)],
    forceMood: "laughing",
    builtInEffect: "tears",
  };
}

function presetThumbsUp(spec, duration) {
  const arm = makeShapeLayer({
    name: "ThumbArm",
    transform: {
      position: animatedValue([
        { t: 0, v: [320, 280] },
        { t: Math.floor(duration * 0.14), v: [318, 286], h: 1 },
        { t: Math.floor(duration * 0.28), v: [334, 214] },
        { t: Math.floor(duration * 0.42), v: [330, 224] },
        { t: Math.floor(duration * 0.7), v: [330, 224], h: 1 },
        { t: duration, v: [320, 280] },
      ]),
      scale: pulseScaleKeyframes({ duration, peak: 120 }),
      anchor: [0, 45],
      rotation: animatedValue([
        { t: 0, v: -8 },
        { t: Math.floor(duration * 0.28), v: 5 },
        { t: Math.floor(duration * 0.7), v: 5, h: 1 },
        { t: duration, v: -8 },
      ]),
    },
    op: duration,
    shapes: [
      makeShapeGroup({
        name: "Arm",
        shapes: [makeRect({ size: [28, 90], position: [0, 0], roundness: 14 })],
        fillColor: spec.character.mainColor,
        strokeColor: spec.character.outlineColor,
        strokeWidth: spec.style.lineWidth,
      }),
      makeShapeGroup({
        name: "Fist",
        shapes: [makeEllipse({ size: [44, 36], position: [0, -55] })],
        fillColor: spec.character.mainColor,
        strokeColor: spec.character.outlineColor,
        strokeWidth: spec.style.lineWidth,
      }),
      makeShapeGroup({
        name: "Thumb",
        shapes: [makeRect({ size: [16, 30], position: [-2, -85], roundness: 8 })],
        fillColor: spec.character.mainColor,
        strokeColor: spec.character.outlineColor,
        strokeWidth: spec.style.lineWidth,
      }),
    ],
  });

  return {
    bodyTransform: {
      position: bouncePositionKeyframes({ duration, base: [256, 256], amplitude: 10 }),
    },
    extraLayers: [arm],
  };
}

function presetAngryPuff(spec, duration) {
  const steam = (offsetX, delayFraction) => makeShapeLayer({
    name: `Puff${offsetX > 0 ? "R" : "L"}`,
    transform: {
      position: animatedValue([
        { t: 0, v: [256 + offsetX, 160] },
        { t: Math.floor(duration * (delayFraction + 0.4)), v: [256 + offsetX * 1.4, 100] },
        { t: duration, v: [256 + offsetX, 160] },
      ]),
      scale: animatedValue([
        { t: 0, v: [60, 60] },
        { t: Math.floor(duration * (delayFraction + 0.4)), v: [120, 120] },
        { t: duration, v: [60, 60] },
      ]),
      opacity: animatedValue([
        { t: 0, v: 0 },
        { t: Math.floor(duration * delayFraction), v: 0 },
        { t: Math.floor(duration * (delayFraction + 0.2)), v: 80 },
        { t: Math.floor(duration * (delayFraction + 0.6)), v: 0 },
        { t: duration, v: 0 },
      ]),
    },
    op: duration,
    shapes: [
      makeShapeGroup({
        name: "Cloud",
        shapes: [makeEllipse({ size: [44, 30], position: [0, 0] })],
        fillColor: "#94A3B8",
        strokeColor: spec.character.outlineColor,
        strokeWidth: 4,
      }),
    ],
  });

  return {
    bodyTransform: {
      position: shakePositionKeyframes({ duration, base: [256, 256], amplitude: 8 }),
    },
    extraLayers: [steam(-80, 0), steam(80, 0.2)],
    forceMood: "angry",
    builtInEffect: "steam",
  };
}

function presetElectricAngry(spec, duration) {
  return {
    bodyTransform: {
      position: shakePositionKeyframes({ duration, base: [256, 256], amplitude: 10 }),
      scale: animatedValue([
        { t: 0, v: [100, 100] },
        { t: Math.floor(duration * 0.12), v: [106, 96] },
        { t: Math.floor(duration * 0.22), v: [96, 106] },
        { t: Math.floor(duration * 0.38), v: [104, 97] },
        { t: Math.floor(duration * 0.52), v: [98, 103] },
        { t: duration, v: [100, 100] },
      ]),
    },
    extraLayers: [
      makeElectricBoltLayer({ name: "ElectricBoltL", position: [132, 156], rotation: -18, delay: 4, duration, outlineColor: spec.character.outlineColor }),
      makeElectricBoltLayer({ name: "ElectricBoltR", position: [386, 164], rotation: 18, delay: 16, duration, color: spec.character.accentColor, outlineColor: spec.character.outlineColor }),
      makeElectricBoltLayer({ name: "ElectricBoltTop", position: [258, 92], rotation: 3, delay: 28, duration, color: "#FDE047", outlineColor: spec.character.outlineColor }),
    ],
    forceMood: "angry",
    builtInEffect: "electric",
  };
}

function presetHeartHug(spec, duration) {
  const heart = makeShapeLayer({
    name: "Heart",
    transform: {
      position: staticVec([256, 240]),
      scale: pulseScaleKeyframes({ duration, peak: 130 }),
      opacity: 100,
    },
    op: duration,
    shapes: [
      makeShapeGroup({
        name: "HeartShape",
        shapes: [
          makeEllipse({ size: [50, 50], position: [-15, -10] }),
          makeEllipse({ size: [50, 50], position: [15, -10] }),
          makePath({
            closed: true,
            vertices: [
              [-38, 0],
              [0, 50],
              [38, 0],
              [0, 20],
            ],
          }),
        ],
        fillColor: "#E11D48",
        strokeColor: spec.character.outlineColor,
        strokeWidth: 4,
      }),
    ],
  });

  return {
    bodyTransform: {
      scale: pulseScaleKeyframes({ duration, peak: 108 }),
    },
    extraLayers: [heart],
    forceMood: "love",
    builtInEffect: "hearts",
  };
}

function presetSleepyHug(spec, duration) {
  const pillow = makeShapeLayer({
    name: "Pillow",
    transform: {
      position: staticVec([200, 290]),
      rotation: -10,
    },
    op: duration,
    shapes: [
      makeShapeGroup({
        name: "PillowShape",
        shapes: [makeRect({ size: [120, 90], position: [0, 0], roundness: 16 })],
        fillColor: spec.character.accentColor,
        strokeColor: spec.character.outlineColor,
        strokeWidth: spec.style.lineWidth,
      }),
    ],
  });

  const z = makeShapeLayer({
    name: "Z",
    transform: {
      position: animatedValue([
        { t: 0, v: [330, 200] },
        { t: Math.floor(duration * 0.5), v: [340, 130] },
        { t: duration, v: [330, 200] },
      ]),
      opacity: animatedValue([
        { t: 0, v: 0 },
        { t: Math.floor(duration * 0.3), v: 100 },
        { t: Math.floor(duration * 0.7), v: 100 },
        { t: duration, v: 0 },
      ]),
    },
    op: duration,
    shapes: [
      makeShapeGroup({
        name: "ZShape",
        shapes: [
          makePath({
            closed: false,
            vertices: [[-15, -15], [15, -15], [-15, 15], [15, 15]],
          }),
        ],
        strokeColor: spec.character.outlineColor,
        strokeWidth: 6,
      }),
    ],
  });

  return {
    bodyTransform: {
      scale: breathingScaleKeyframes({ duration }),
    },
    extraLayers: [pillow, z],
    forceMood: "sleepy",
    builtInEffect: "zzz",
  };
}

function presetIdle(spec, duration) {
  return {
    bodyTransform: {
      scale: breathingScaleKeyframes({ duration }),
    },
    extraLayers: [],
  };
}

function presetCelebration(spec, duration) {
  const medal = makeShapeLayer({
    name: "CelebrationMedal",
    transform: {
      position: animatedValue([
        { t: 0, v: [256, 232] },
        { t: Math.floor(duration * 0.24), v: [256, 202] },
        { t: Math.floor(duration * 0.48), v: [256, 226] },
        { t: Math.floor(duration * 0.72), v: [256, 214] },
        { t: duration, v: [256, 232] },
      ]),
      scale: pulseScaleKeyframes({ duration, peak: 126 }),
      rotation: rotationSwingKeyframes({ duration, degrees: 10 }),
    },
    op: duration,
    shapes: [
      makeShapeGroup({
        name: "Medal",
        shapes: [makeEllipse({ size: [86, 86], position: [0, 0] })],
        fillColor: "#FACC15",
        strokeColor: spec.character.outlineColor,
        strokeWidth: 5,
      }),
      makeShapeGroup({
        name: "MedalCore",
        shapes: [makeStarVertices(28, 12).length ? makePath({ closed: true, vertices: makeStarVertices(28, 12) }) : makeEllipse({ size: [40, 40] })],
        fillColor: "#F97316",
        strokeColor: spec.character.outlineColor,
        strokeWidth: 3,
      }),
    ],
  });

  return {
    bodyTransform: {
      position: bouncePositionKeyframes({ duration, base: [256, 286], amplitude: 14 }),
      scale: squashStretchScaleKeyframes({ duration, intensity: 5 }),
    },
    extraLayers: [makeConfettiLayer({ duration, outlineColor: spec.character.outlineColor }), medal],
    forceMood: "happy",
    builtInEffect: "celebration",
  };
}

const ACTION_PRESETS = {
  wave: presetWave,
  bounce: presetBounce,
  laugh: presetLaugh,
  thumbs_up: presetThumbsUp,
  angry_puff: presetAngryPuff,
  electric_angry: presetElectricAngry,
  heart_hug: presetHeartHug,
  celebration: presetCelebration,
  sleepy_hug: presetSleepyHug,
  idle: presetIdle,
};

function makeLottieDocument({ name, duration, layers }) {
  return {
    tgs: 1,
    v: "5.5.2",
    fr: 60,
    ip: 0,
    op: duration,
    w: CANVAS.width,
    h: CANVAS.height,
    nm: name,
    ddd: 0,
    assets: [],
    layers: assignLayerIndices(layers),
  };
}

function ticketFlipScaleKeyframes({ duration }) {
  return animatedValue([
    { t: 0, v: [100, 100] },
    { t: Math.floor(duration * 0.2), v: [66, 104] },
    { t: Math.floor(duration * 0.33), v: [12, 108] },
    { t: Math.floor(duration * 0.48), v: [94, 100] },
    { t: Math.floor(duration * 0.66), v: [12, 108] },
    { t: Math.floor(duration * 0.82), v: [66, 104] },
    { t: duration, v: [100, 100] },
  ]);
}

function buildGoldTicketTemplate(spec, duration) {
  const outline = spec.character.outlineColor;
  const gold = "#F8C84E";
  const darkGold = "#B7791F";
  const pale = "#FFE8A3";
  const q = Math.floor(duration / 4);

  const ticketPath = makePath({
    closed: true,
    vertices: [
      [-154, -70], [-126, -70], [-114, -52], [-98, -70], [154, -70],
      [154, -26], [132, -12], [154, 4], [154, 70], [98, 70],
      [86, 52], [70, 70], [-154, 70], [-154, 26], [-132, 12],
      [-154, -4],
    ],
  });

  const ticketLayer = makeShapeLayer({
    name: "GoldTicketBody",
    transform: {
      position: animatedValue([
        { t: 0, v: [256, 260] },
        { t: q, v: [256, 246] },
        { t: q * 2, v: [256, 260] },
        { t: q * 3, v: [256, 272] },
        { t: duration, v: [256, 260] },
      ]),
      scale: ticketFlipScaleKeyframes({ duration }),
      rotation: animatedValue([
        { t: 0, v: -4 },
        { t: q, v: 5 },
        { t: q * 2, v: -2 },
        { t: q * 3, v: 4 },
        { t: duration, v: -4 },
      ]),
    },
    op: duration,
    shapes: [
      makeShapeGroup({
        name: "TicketFace",
        shapes: [ticketPath],
        fillColor: gold,
        strokeColor: outline,
        strokeWidth: 7,
      }),
      makeShapeGroup({
        name: "TopBand",
        shapes: [makeRect({ size: [260, 16], position: [0, -38], roundness: 8 })],
        fillColor: pale,
        fillOpacity: 72,
      }),
      makeShapeGroup({
        name: "BottomBand",
        shapes: [makeRect({ size: [230, 12], position: [6, 38], roundness: 6 })],
        fillColor: darkGold,
        fillOpacity: 38,
      }),
      ...[-92, -58, -24, 24, 58, 92].map((x, index) => makeShapeGroup({
        name: `Perforation${index}`,
        shapes: [makeEllipse({ size: [9, 9], position: [x, 0] })],
        fillColor: pale,
        fillOpacity: 70,
      })),
      makeShapeGroup({
        name: "Seal",
        shapes: [makeEllipse({ size: [54, 54], position: [-106, -20] })],
        fillColor: "#F59E0B",
        strokeColor: outline,
        strokeWidth: 4,
      }),
      makeShapeGroup({
        name: "SealStar",
        shapes: [makePath({ closed: true, vertices: makeStarVertices(19, 8) })],
        fillColor: pale,
        transform: { position: [-106, -20] },
      }),
    ],
  });

  const shineLayer = makeShapeLayer({
    name: "GoldTicketShine",
    transform: {
      position: animatedValue([
        { t: 0, v: [124, 228] },
        { t: q, v: [222, 214] },
        { t: q * 2, v: [344, 252] },
        { t: q * 3, v: [408, 282] },
        { t: duration, v: [124, 228] },
      ]),
      rotation: -18,
      opacity: animatedValue([
        { t: 0, v: 0 },
        { t: Math.floor(duration * 0.12), v: 74 },
        { t: Math.floor(duration * 0.46), v: 92 },
        { t: Math.floor(duration * 0.78), v: 0 },
        { t: duration, v: 0 },
      ]),
    },
    op: duration,
    shapes: [
      makeShapeGroup({
        name: "ShineSlash",
        shapes: [makeRect({ size: [108, 16], position: [0, 0], roundness: 8 })],
        fillColor: "#FFFFFF",
        fillOpacity: 82,
      }),
    ],
  });

  const sparkles = [
    makeSparkleLayer({ name: "TicketSparkleL", position: [116, 168], duration, size: 14, color: pale, outlineColor: outline }),
    makeSparkleLayer({ name: "TicketSparkleR", position: [396, 194], duration, size: 16, color: "#FDE047", outlineColor: outline }),
  ];

  const shadow = makeShapeLayer({
    name: "GoldTicketShadow",
    transform: {
      position: staticVec([256, 358]),
      scale: animatedValue([
        { t: 0, v: [100, 100] },
        { t: q, v: [86, 86] },
        { t: q * 2, v: [108, 108] },
        { t: duration, v: [100, 100] },
      ]),
      opacity: 14,
    },
    op: duration,
    shapes: [
      makeShapeGroup({
        name: "TicketShadow",
        shapes: [makeEllipse({ size: [250, 32], position: [0, 0] })],
        fillColor: outline,
      }),
    ],
  });

  return makeLottieDocument({
    name: "onmint_gold_ticket_template",
    duration,
    layers: [...sparkles, shineLayer, ticketLayer, shadow],
  });
}

function buildTreasureChestTemplate(spec, duration) {
  const outline = spec.character.outlineColor;
  const wood = "#9B5528";
  const woodLight = "#C97833";
  const woodDark = "#4A2411";
  const gold = "#F8C84E";
  const goldDark = "#B7791F";
  const glow = "#FFE8A3";
  const blueGem = "#38BDF8";
  const redGem = "#F43F5E";
  const t = (ratio) => Math.round(duration * ratio);

  const lidOpenRotation = animatedValue([
    { t: 0, v: 0 },
    { t: t(0.1), v: 0, h: 1 },
    { t: t(0.2), v: 3 },
    { t: t(0.42), v: -8 },
    { t: t(0.58), v: -5 },
    { t: t(0.72), v: -6, h: 1 },
    { t: t(0.9), v: -2 },
    { t: duration, v: 0 },
  ]);

  function makeCoinLayer(name, start, peak, settle, delay, size = [32, 24], color = gold) {
    return makeShapeLayer({
      name,
      transform: {
        position: animatedValue([
          { t: 0, v: start },
          { t: delay, v: start, h: 1 },
          { t: Math.min(duration, delay + t(0.16)), v: peak },
          { t: Math.min(duration, delay + t(0.38)), v: settle },
          { t: t(0.82), v: [settle[0], settle[1] - 8] },
          { t: duration, v: start },
        ]),
        scale: animatedValue([
          { t: 0, v: [42, 42] },
          { t: delay, v: [42, 42], h: 1 },
          { t: Math.min(duration, delay + t(0.16)), v: [112, 112] },
          { t: Math.min(duration, delay + t(0.38)), v: [96, 96] },
          { t: duration, v: [42, 42] },
        ]),
        rotation: animatedValue([
          { t: 0, v: -18 },
          { t: delay, v: -18, h: 1 },
          { t: Math.min(duration, delay + t(0.2)), v: 34 },
          { t: t(0.72), v: -12 },
          { t: duration, v: -18 },
        ]),
        opacity: animatedValue([
          { t: 0, v: 0 },
          { t: delay, v: 0 },
          { t: Math.min(duration, delay + t(0.08)), v: 100 },
          { t: t(0.78), v: 96 },
          { t: duration, v: 0 },
        ]),
      },
      op: duration,
      shapes: [
        makeShapeGroup({
          name: "CoinShape",
          shapes: [makeEllipse({ size, position: [0, 0] })],
          fillColor: color,
          strokeColor: outline,
          strokeWidth: 4,
        }),
        makeShapeGroup({
          name: "CoinShine",
          shapes: [makeRect({ size: [size[0] * 0.5, 4], position: [-2, -5], roundness: 2 })],
          fillColor: "#FFF7CC",
          fillOpacity: 86,
        }),
      ],
    });
  }

  function makeGemLayer(name, start, peak, settle, delay, color) {
    return makeShapeLayer({
      name,
      transform: {
        position: animatedValue([
          { t: 0, v: start },
          { t: delay, v: start, h: 1 },
          { t: Math.min(duration, delay + t(0.18)), v: peak },
          { t: Math.min(duration, delay + t(0.42)), v: settle },
          { t: duration, v: start },
        ]),
        scale: animatedValue([
          { t: 0, v: [38, 38] },
          { t: delay, v: [38, 38], h: 1 },
          { t: Math.min(duration, delay + t(0.18)), v: [108, 108] },
          { t: Math.min(duration, delay + t(0.42)), v: [92, 92] },
          { t: duration, v: [38, 38] },
        ]),
        rotation: animatedValue([
          { t: 0, v: 0 },
          { t: delay, v: 0, h: 1 },
          { t: Math.min(duration, delay + t(0.2)), v: 32 },
          { t: t(0.72), v: -22 },
          { t: duration, v: 0 },
        ]),
        opacity: animatedValue([
          { t: 0, v: 0 },
          { t: delay, v: 0 },
          { t: Math.min(duration, delay + t(0.08)), v: 100 },
          { t: t(0.78), v: 90 },
          { t: duration, v: 0 },
        ]),
      },
      op: duration,
      shapes: [
        makeShapeGroup({
          name: "GemShape",
          shapes: [makePath({
            closed: true,
            vertices: [[0, -24], [22, 0], [0, 24], [-22, 0]],
          })],
          fillColor: color,
          strokeColor: outline,
          strokeWidth: 4,
        }),
        makeShapeGroup({
          name: "GemFacet",
          shapes: [makePath({
            closed: false,
            vertices: [[0, -20], [0, 20], [14, 0], [0, -20], [-14, 0]],
          })],
          strokeColor: "#E0F2FE",
          strokeWidth: 2,
          strokeOpacity: 80,
        }),
      ],
    });
  }

  const glowLayer = makeShapeLayer({
    name: "ChestGlow",
    transform: {
      position: staticVec([256, 246]),
      scale: animatedValue([
        { t: 0, v: [30, 30] },
        { t: t(0.18), v: [30, 30], h: 1 },
        { t: t(0.36), v: [138, 110] },
        { t: t(0.64), v: [116, 96] },
        { t: t(0.82), v: [92, 82] },
        { t: duration, v: [30, 30] },
      ]),
      opacity: animatedValue([
        { t: 0, v: 0 },
        { t: t(0.18), v: 0 },
        { t: t(0.34), v: 86 },
        { t: t(0.64), v: 58 },
        { t: t(0.84), v: 24 },
        { t: duration, v: 0 },
      ]),
    },
    op: duration,
    shapes: [
      makeShapeGroup({
        name: "GlowOrb",
        shapes: [makeEllipse({ size: [170, 118], position: [0, 0] })],
        fillColor: glow,
        fillOpacity: 76,
      }),
      makeShapeGroup({
        name: "GlowRayVertical",
        shapes: [makeRect({ size: [20, 150], position: [0, -20], roundness: 10 })],
        fillColor: "#FFFFFF",
        fillOpacity: 35,
      }),
      makeShapeGroup({
        name: "GlowRayDiagonalL",
        shapes: [makeRect({ size: [16, 128], position: [-42, -8], roundness: 8 })],
        fillColor: "#FDE68A",
        fillOpacity: 42,
        transform: { rotation: -26 },
      }),
      makeShapeGroup({
        name: "GlowRayDiagonalR",
        shapes: [makeRect({ size: [16, 128], position: [42, -8], roundness: 8 })],
        fillColor: "#FDE68A",
        fillOpacity: 42,
        transform: { rotation: 26 },
      }),
    ],
  });

  const interiorLayer = makeShapeLayer({
    name: "ChestInterior",
    transform: {
      position: staticVec([256, 279]),
      opacity: animatedValue([
        { t: 0, v: 0 },
        { t: t(0.18), v: 0 },
        { t: t(0.34), v: 100 },
        { t: t(0.8), v: 92 },
        { t: duration, v: 0 },
      ]),
    },
    op: duration,
    shapes: [
      makeShapeGroup({
        name: "TreasurePile",
        shapes: [makeEllipse({ size: [190, 48], position: [0, 4] })],
        fillColor: gold,
        fillOpacity: 90,
        strokeColor: outline,
        strokeWidth: 3,
      }),
      makeShapeGroup({
        name: "OpenSlot",
        shapes: [makePath({
          closed: true,
          vertices: [[-126, -23], [126, -23], [112, 14], [-112, 14]],
        })],
        fillColor: "#1C120B",
        strokeColor: outline,
        strokeWidth: 5,
      }),
    ],
  });

  const lidLayer = makeShapeLayer({
    name: "ChestLid",
    transform: {
      position: animatedValue([
        { t: 0, v: [256, 278] },
        { t: t(0.1), v: [256, 278], h: 1 },
        { t: t(0.2), v: [256, 286] },
        { t: t(0.42), v: [256, 220] },
        { t: t(0.58), v: [256, 228] },
        { t: t(0.72), v: [256, 224], h: 1 },
        { t: t(0.9), v: [256, 270] },
        { t: duration, v: [256, 278] },
      ]),
      anchor: [0, 42],
      scale: animatedValue([
        { t: 0, v: [100, 100] },
        { t: t(0.1), v: [100, 100], h: 1 },
        { t: t(0.2), v: [104, 96] },
        { t: t(0.42), v: [96, 58] },
        { t: t(0.58), v: [98, 64] },
        { t: t(0.72), v: [97, 62], h: 1 },
        { t: t(0.9), v: [101, 92] },
        { t: duration, v: [100, 100] },
      ]),
      rotation: lidOpenRotation,
    },
    op: duration,
    shapes: [
      ...[-102, -58, 58, 102].map((x, index) => makeShapeGroup({
        name: `LidStud${index}`,
        shapes: [makeEllipse({ size: [13, 13], position: [x, 34] })],
        fillColor: "#FFF1A8",
        strokeColor: outline,
        strokeWidth: 2,
      })),
      makeShapeGroup({
        name: "LidCenterBand",
        shapes: [makeRect({ size: [34, 118], position: [0, -18], roundness: 12 })],
        fillColor: goldDark,
        fillOpacity: 88,
        strokeColor: outline,
        strokeWidth: 3,
      }),
      makeShapeGroup({
        name: "LidRim",
        shapes: [makeRect({ size: [304, 24], position: [0, 34], roundness: 10 })],
        fillColor: gold,
        strokeColor: outline,
        strokeWidth: 4,
      }),
      makeShapeGroup({
        name: "LidTopHighlight",
        shapes: [makePath({
          closed: false,
          vertices: [[-96, -22], [-48, -46], [34, -48], [88, -20]],
        })],
        strokeColor: "#F3B66A",
        strokeWidth: 8,
        strokeOpacity: 76,
      }),
      makeShapeGroup({
        name: "LidDome",
        shapes: [makePath({
          closed: true,
          vertices: [[-146, 40], [-136, -12], [-98, -56], [-42, -78], [42, -78], [98, -56], [136, -12], [146, 40]],
        })],
        fillColor: wood,
        strokeColor: outline,
        strokeWidth: 8,
      }),
    ],
  });

  const hingeLayer = makeShapeLayer({
    name: "ChestHinge",
    transform: { position: staticVec([256, 320]) },
    op: duration,
    shapes: [
      makeShapeGroup({
        name: "BackHinge",
        shapes: [makeRect({ size: [256, 20], position: [0, -42], roundness: 10 })],
        fillColor: goldDark,
        strokeColor: outline,
        strokeWidth: 4,
      }),
    ],
  });

  const baseLayer = makeShapeLayer({
    name: "ChestBase",
    transform: {
      position: staticVec([256, 332]),
      scale: animatedValue([
        { t: 0, v: [100, 100] },
        { t: t(0.18), v: [104, 94] },
        { t: t(0.34), v: [98, 104] },
        { t: t(0.56), v: [101, 99] },
        { t: t(0.78), v: [100, 100], h: 1 },
        { t: duration, v: [100, 100] },
      ]),
    },
    op: duration,
    shapes: [
      makeShapeGroup({
        name: "BaseShine",
        shapes: [makePath({
          closed: false,
          vertices: [[-112, -14], [-62, -22], [-24, -20]],
        })],
        strokeColor: "#F3B66A",
        strokeWidth: 7,
        strokeOpacity: 78,
      }),
      makeShapeGroup({
        name: "LockHole",
        shapes: [makeEllipse({ size: [12, 18], position: [0, -8] })],
        fillColor: outline,
        fillOpacity: 85,
      }),
      makeShapeGroup({
        name: "Lock",
        shapes: [makeRect({ size: [48, 54], position: [0, -8], roundness: 10 })],
        fillColor: gold,
        strokeColor: outline,
        strokeWidth: 5,
      }),
      makeShapeGroup({
        name: "VerticalBandL",
        shapes: [makeRect({ size: [22, 118], position: [-92, 8], roundness: 8 })],
        fillColor: goldDark,
        strokeColor: outline,
        strokeWidth: 3,
      }),
      makeShapeGroup({
        name: "VerticalBandR",
        shapes: [makeRect({ size: [22, 118], position: [92, 8], roundness: 8 })],
        fillColor: goldDark,
        strokeColor: outline,
        strokeWidth: 3,
      }),
      makeShapeGroup({
        name: "GoldBand",
        shapes: [makeRect({ size: [286, 22], position: [0, -38], roundness: 10 })],
        fillColor: gold,
        strokeColor: outline,
        strokeWidth: 4,
      }),
      makeShapeGroup({
        name: "FrontPanel",
        shapes: [makePath({
          closed: true,
          vertices: [[-94, -28], [94, -28], [78, 48], [-78, 48]],
        })],
        fillColor: woodDark,
        fillOpacity: 38,
        strokeColor: outline,
        strokeWidth: 3,
      }),
      makeShapeGroup({
        name: "BaseSideR",
        shapes: [makePath({
          closed: true,
          vertices: [[150, -50], [110, -38], [96, 68], [126, 78]],
        })],
        fillColor: woodLight,
        fillOpacity: 72,
      }),
      makeShapeGroup({
        name: "BaseSideL",
        shapes: [makePath({
          closed: true,
          vertices: [[-150, -50], [-110, -38], [-96, 68], [-126, 78]],
        })],
        fillColor: woodDark,
        fillOpacity: 65,
      }),
      makeShapeGroup({
        name: "BaseBackLip",
        shapes: [makePath({
          closed: true,
          vertices: [[-138, -72], [138, -72], [124, -42], [-124, -42]],
        })],
        fillColor: gold,
        strokeColor: outline,
        strokeWidth: 5,
      }),
      makeShapeGroup({
        name: "BaseBoxFront",
        shapes: [makePath({
          closed: true,
          vertices: [[-150, -50], [150, -50], [126, 78], [-126, 78]],
        })],
        fillColor: wood,
        strokeColor: outline,
        strokeWidth: 8,
      }),
    ],
  });

  const shadow = makeShapeLayer({
    name: "ChestShadow",
    transform: {
      position: staticVec([256, 424]),
      scale: animatedValue([
        { t: 0, v: [100, 100] },
        { t: t(0.35), v: [112, 90] },
        { t: t(0.72), v: [104, 96] },
        { t: duration, v: [100, 100] },
      ]),
      opacity: 16,
    },
    op: duration,
    shapes: [
      makeShapeGroup({
        name: "Shadow",
        shapes: [makeEllipse({ size: [276, 38], position: [0, 0] })],
        fillColor: outline,
      }),
    ],
  });

  const coinLayers = [
    makeCoinLayer("ChestCoinA", [238, 288], [208, 188], [220, 236], t(0.2), [34, 24], gold),
    makeCoinLayer("ChestCoinB", [260, 286], [274, 174], [270, 230], t(0.24), [30, 22], "#FFE066"),
    makeCoinLayer("ChestCoinC", [282, 290], [330, 198], [310, 246], t(0.29), [32, 22], gold),
    makeCoinLayer("ChestCoinD", [250, 294], [238, 210], [248, 246], t(0.34), [26, 20], "#FDE68A"),
    makeGemLayer("ChestGemBlue", [276, 292], [304, 204], [292, 242], t(0.27), blueGem),
    makeGemLayer("ChestGemRed", [232, 292], [190, 214], [210, 250], t(0.33), redGem),
  ];

  const sparkleLayers = [
    makeSparkleLayer({ name: "ChestSparkleTopL", position: [164, 198], duration, size: 13, color: glow, outlineColor: outline }),
    makeSparkleLayer({ name: "ChestSparkleTopR", position: [356, 192], duration, size: 15, color: "#FDE047", outlineColor: outline }),
    makeSparkleLayer({ name: "ChestSparkleCenter", position: [262, 178], duration, size: 11, color: "#FFFFFF", outlineColor: outline }),
  ];

  return makeLottieDocument({
    name: "onmint_treasure_chest_template",
    duration,
    layers: [...sparkleLayers, ...coinLayers, glowLayer, lidLayer, interiorLayer, hingeLayer, baseLayer, shadow],
  });
}

const TEMPLATE_ACTIONS = {
  gold_ticket: buildGoldTicketTemplate,
  treasure_chest: buildTreasureChestTemplate,
};

// ---------- Top-level builder ----------

export function buildLottieFromSpec(spec) {
  const duration = spec.animation.durationFrames;
  const templateFn = TEMPLATE_ACTIONS[spec.action];

  if (templateFn) {
    return templateFn(spec, duration);
  }

  const presetFn = ACTION_PRESETS[spec.action] ?? presetIdle;
  const preset = presetFn(spec, duration);

  const mood = preset.forceMood ?? spec.character.mood;

  // Body is the master rig layer. Face/eyes are parented to it and get
  // a tiny delayed follow-through so the character stops feeling glued.
  const bodyLayer = makeShapeLayer({
    name: "CharacterBody",
    transform: {
      position: preset.bodyTransform?.position ?? staticVec([CANVAS.cx, CANVAS.cy]),
      scale: preset.bodyTransform?.scale ?? staticVec([100, 100]),
      rotation: preset.bodyTransform?.rotation ?? staticValue(0),
      opacity: 100,
    },
    op: duration,
    shapes: buildBody(spec),
  });

  const faceLayer = makeShapeLayer({
    name: "CharacterFace",
    transform: {
      position: secondaryFacePositionKeyframes({ duration, amplitude: spec.action === "bounce" ? 4 : 2.8 }),
      scale: secondaryFaceScaleKeyframes({ duration, intensity: spec.action === "bounce" ? 3.2 : 2.1 }),
      rotation: secondaryFaceRotationKeyframes({ duration, degrees: spec.action === "angry_puff" ? 0.6 : 1.1 }),
      opacity: 100,
    },
    op: duration,
    shapes: [
      ...buildMouth(spec, mood, duration),
      ...buildFaceDetails(spec),
      ...buildCheeks(spec),
    ],
  });

  const eyesLayer = makeShapeLayer({
    name: "CharacterEyes",
    transform: {
      position: secondaryFacePositionKeyframes({ duration, amplitude: spec.action === "bounce" ? 4.6 : 3.2 }),
      scale: blinkScaleKeyframes({ duration, mood }),
      rotation: secondaryFaceRotationKeyframes({ duration, degrees: spec.action === "angry_puff" ? 0.8 : 1.4 }),
      opacity: 100,
    },
    op: duration,
    shapes: buildEyes(spec, mood, duration),
  });

  const libraryEffectLayers = buildLibraryEffectLayers(spec, duration, preset);
  const rigDetailLayers = [makeTailLayer(spec, duration)].filter(Boolean);
  const markingsLayer = makeMarkingsLayer(spec, duration);
  const shadowLayer = makeShadowLayer(spec, duration);
  const layers = parentLayersToBody(
    assignLayerIndices([...libraryEffectLayers, ...preset.extraLayers, eyesLayer, faceLayer, markingsLayer, bodyLayer, ...rigDetailLayers, shadowLayer].filter(Boolean)),
    ["CharacterFace", "CharacterEyes", "CharacterTail", "CharacterMarkings"],
  );

  return {
    tgs: 1,
    v: "5.5.2",
    fr: 60,
    ip: 0,
    op: duration,
    w: CANVAS.width,
    h: CANVAS.height,
    nm: "generated_tgs_sticker",
    ddd: 0,
    assets: [],
    layers,
  };
}
