import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { lottieToTgsBuffer } from "./compress-tgs.mjs";
import { assertLottieForTelegram } from "./validate-tgs.mjs";

const CANVAS = Object.freeze({ width: 512, height: 512, cx: 256, cy: 256 });
const DEFAULT_DURATION = 120;
const VISUAL_STATIC_BUDGETS = Object.freeze([61000, 58000, 54000, 50000, 45000]);

function isObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(Number(value) * factor) / factor;
}

function pickInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function staticValue(value) {
  return { a: 0, k: value };
}

function keyframedValue(frames, { scalar = false } = {}) {
  return {
    a: 1,
    k: frames.map((frame, index) => {
      const isLast = index === frames.length - 1;
      const value = scalar ? [frame.v] : frame.v;
      const keyframe = { t: frame.t, s: value };

      if (isLast) {
        keyframe.h = 1;
      } else {
        keyframe.i = { x: [0.42], y: [1] };
        keyframe.o = { x: [0.58], y: [0] };
      }

      return keyframe;
    }),
  };
}

function smoothLoopValue(duration, mapper, samples = 18, options = {}) {
  const frames = [];

  for (let index = 0; index <= samples; index += 1) {
    const p = index / samples;
    frames.push({
      t: Math.round((duration * index) / samples),
      v: mapper(p),
    });
  }

  return keyframedValue(frames, options);
}

function colorRgb(hex, alpha = 1) {
  const clean = String(hex || "#ffffff").replace("#", "").trim();
  const normalized = clean.length === 3
    ? clean.split("").map((char) => `${char}${char}`).join("")
    : clean.padEnd(6, "f").slice(0, 6);
  const num = Number.parseInt(normalized, 16);
  if (!Number.isFinite(num)) return [1, 1, 1, alpha];
  return [
    round(((num >> 16) & 255) / 255, 4),
    round(((num >> 8) & 255) / 255, 4),
    round((num & 255) / 255, 4),
    alpha,
  ];
}

function wave(p, frequency = 1, phase = 0) {
  return Math.sin((p * frequency + phase) * Math.PI * 2);
}

function pulse01(p, frequency = 1, phase = 0) {
  return 0.5 + 0.5 * wave(p, frequency, phase);
}

function scriptPath() {
  const current = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(current, "../../scripts/svg_to_static_lottie.py");
}

function runPythonSvgImporter(svg, options = {}) {
  const pythonBin = String(process.env.TGS_PYTHON_BIN || process.env.PYTHON_BIN || "python3");
  const payload = {
    svg: String(svg || ""),
    durationFrames: pickInt(options.durationFrames, 60, 180, DEFAULT_DURATION),
    staticBudgetBytes: pickInt(options.staticBudgetBytes, 24000, 65536, 61000),
  };
  const child = spawnSync(pythonBin, [scriptPath()], {
    input: JSON.stringify(payload),
    encoding: "utf8",
    maxBuffer: 24 * 1024 * 1024,
    timeout: pickInt(options.timeoutMs, 5000, 120000, 45000),
  });

  if (child.error) {
    const error = new Error(`Visual SVG importer failed: ${child.error.message}`);
    error.statusCode = 422;
    error.code = "VISUAL_SVG_IMPORT_FAILED";
    throw error;
  }

  if (child.status !== 0) {
    const details = String(child.stderr || child.stdout || "").trim();
    const error = new Error(`Visual SVG importer failed${details ? `: ${details}` : ""}`);
    error.statusCode = 422;
    error.code = "VISUAL_SVG_IMPORT_FAILED";
    throw error;
  }

  let parsed = null;
  try {
    parsed = JSON.parse(child.stdout);
  } catch (err) {
    const error = new Error(`Visual SVG importer returned invalid JSON: ${err instanceof Error ? err.message : "parse error"}`);
    error.statusCode = 422;
    error.code = "VISUAL_SVG_IMPORT_FAILED";
    throw error;
  }

  if (!isObject(parsed?.lottie)) {
    const error = new Error("Visual SVG importer returned no Lottie payload");
    error.statusCode = 422;
    error.code = "VISUAL_SVG_IMPORT_FAILED";
    throw error;
  }

  return parsed;
}

function normalizeLottieRoot(lottie, duration) {
  lottie.tgs = 1;
  lottie.v = lottie.v || "5.5.2";
  lottie.fr = 60;
  lottie.ip = 0;
  lottie.op = duration;
  lottie.w = CANVAS.width;
  lottie.h = CANVAS.height;
  lottie.ddd = 0;
  lottie.assets = Array.isArray(lottie.assets) ? lottie.assets : [];
  lottie.layers = Array.isArray(lottie.layers) ? lottie.layers : [];

  function visit(value) {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!isObject(value)) return;
    if ("ty" in value && ("ip" in value || "op" in value || "st" in value)) {
      value.ip = 0;
      value.op = duration;
      value.st = 0;
      value.ddd = 0;
    }
    Object.values(value).forEach(visit);
  }

  visit(lottie.layers);
  visit(lottie.assets);
}

function shapePathBbox(shape) {
  const bbox = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };

  function addPoint(point) {
    if (!Array.isArray(point) || point.length < 2) return;
    const [x, y] = point;
    if (!Number.isFinite(Number(x)) || !Number.isFinite(Number(y))) return;
    bbox.minX = Math.min(bbox.minX, Number(x));
    bbox.minY = Math.min(bbox.minY, Number(y));
    bbox.maxX = Math.max(bbox.maxX, Number(x));
    bbox.maxY = Math.max(bbox.maxY, Number(y));
  }

  function visit(value) {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!isObject(value)) return;

    if (value.ty === "sh") {
      const key = value.ks?.k;
      if (isObject(key) && Array.isArray(key.v)) {
        key.v.forEach(addPoint);
      } else if (Array.isArray(key)) {
        for (const frame of key) {
          const values = [frame?.s, frame?.e].filter(Array.isArray);
          for (const frameValue of values) {
            if (isObject(frameValue[0]) && Array.isArray(frameValue[0].v)) {
              frameValue[0].v.forEach(addPoint);
            }
          }
        }
      }
    }

    Object.values(value).forEach(visit);
  }

  visit(shape);

  if (!Number.isFinite(bbox.minX)) return null;
  return bbox;
}

function bboxArea(bbox) {
  if (!bbox) return 0;
  return Math.max(0, bbox.maxX - bbox.minX) * Math.max(0, bbox.maxY - bbox.minY);
}

function bboxMetrics(bbox) {
  return {
    minX: bbox.minX,
    minY: bbox.minY,
    maxX: bbox.maxX,
    maxY: bbox.maxY,
    width: bbox.maxX - bbox.minX,
    height: bbox.maxY - bbox.minY,
    cx: (bbox.minX + bbox.maxX) / 2,
    cy: (bbox.minY + bbox.maxY) / 2,
    area: bboxArea(bbox),
  };
}

function unionBbox(current, next) {
  if (!next) return current;
  if (!current) return { ...next };
  return {
    minX: Math.min(current.minX, next.minX),
    minY: Math.min(current.minY, next.minY),
    maxX: Math.max(current.maxX, next.maxX),
    maxY: Math.max(current.maxY, next.maxY),
  };
}

function findShapeLists(lottie) {
  const lists = [];

  function visit(value) {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!isObject(value)) return;
    if (Array.isArray(value.shapes)) lists.push(value.shapes);
    Object.values(value).forEach(visit);
  }

  visit(lottie.layers);
  visit(lottie.assets);
  return lists;
}

function primaryShapeList(lottie) {
  return findShapeLists(lottie)
    .sort((a, b) => b.length - a.length)[0] || null;
}

function sceneBbox(shapeList) {
  let bbox = null;
  for (const group of shapeList || []) {
    if (!isObject(group) || group.ty !== "gr") continue;
    bbox = unionBbox(bbox, shapePathBbox(group));
  }
  return bbox;
}

function makeGroupTransform({ anchor, position, scale, rotation, opacity }) {
  return {
    ty: "tr",
    a: staticValue(anchor),
    p: position || staticValue(anchor),
    s: scale || staticValue([100, 100]),
    r: rotation || staticValue(0),
    o: opacity || staticValue(100),
    sk: staticValue(0),
    sa: staticValue(0),
  };
}

function makeLayerTransform({ anchor, position, scale, rotation, opacity }) {
  return {
    a: staticValue(anchor || [0, 0]),
    p: position || staticValue([0, 0]),
    s: scale || staticValue([100, 100]),
    r: rotation || staticValue(0),
    o: opacity || staticValue(100),
    sk: staticValue(0),
    sa: staticValue(0),
  };
}

function makeEffectLayer(lottie, { name, shapes, position, scale, rotation, opacity }) {
  const duration = pickInt(lottie.op, 60, 180, DEFAULT_DURATION);
  const maxInd = Array.isArray(lottie.layers)
    ? lottie.layers.reduce((max, layer) => Math.max(max, Number(layer?.ind) || 0), 0)
    : 0;

  return {
    ddd: 0,
    ind: maxInd + 1,
    ty: 4,
    nm: name,
    sr: 1,
    ks: makeLayerTransform({
      anchor: [0, 0],
      position,
      scale,
      rotation,
      opacity,
    }),
    ao: 0,
    shapes,
    ip: 0,
    op: duration,
    st: 0,
    bm: 0,
  };
}

function group(name, items, transform = makeGroupTransform({ anchor: [0, 0] })) {
  return { ty: "gr", nm: name, it: [...items, transform] };
}

function fill(hex, opacity = 100) {
  return {
    ty: "fl",
    c: staticValue(colorRgb(hex, 1)),
    o: staticValue(opacity),
    r: 1,
  };
}

function stroke(hex, width = 8, opacity = 100) {
  return {
    ty: "st",
    c: staticValue(colorRgb(hex, 1)),
    o: staticValue(opacity),
    w: staticValue(width),
    lc: 2,
    lj: 2,
    ml: 4,
    bm: 0,
  };
}

function ellipse(size, position = [0, 0]) {
  return {
    ty: "el",
    p: staticValue(position),
    s: staticValue(size),
    d: 1,
  };
}

function rect(size, position = [0, 0], roundness = 4) {
  return {
    ty: "rc",
    p: staticValue(position),
    s: staticValue(size),
    r: staticValue(roundness),
    d: 1,
  };
}

function pathShape(vertices, inTangents, outTangents, closed = true) {
  return {
    ty: "sh",
    ks: staticValue({
      i: inTangents,
      o: outTangents,
      v: vertices,
      c: closed,
    }),
  };
}

function heartShape(size = 1) {
  const v = [
    [0, 28], [-39, -7], [-26, -39], [0, -21], [26, -39], [39, -7],
  ].map(([x, y]) => [round(x * size), round(y * size)]);
  const i = [
    [0, 0], [-21, 0], [-8, -18], [-11, 0], [8, -18], [21, 0],
  ].map(([x, y]) => [round(x * size), round(y * size)]);
  const o = [
    [0, 0], [21, 0], [8, 18], [11, 0], [-8, 18], [-21, 0],
  ].map(([x, y]) => [round(x * size), round(y * size)]);
  return pathShape(v, i, o, true);
}

function sparkleShape(size = 1) {
  const points = [
    [0, -28], [7, -7], [28, 0], [7, 7], [0, 28], [-7, 7], [-28, 0], [-7, -7],
  ].map(([x, y]) => [round(x * size), round(y * size)]);
  const tangents = points.map(() => [0, 0]);
  return pathShape(points, tangents, tangents, true);
}

function curvedStrokeShape(points) {
  return pathShape(
    points.vertices,
    points.inTangents,
    points.outTangents,
    false,
  );
}

function resolvedEffect(action, effect) {
  const explicit = String(effect || "auto");
  if (explicit && explicit !== "auto" && explicit !== "none") return explicit;

  const normalizedAction = String(action || "idle");
  if (normalizedAction === "heart_hug" || normalizedAction === "love") return "hearts";
  if (normalizedAction === "laugh") return "tears";
  if (normalizedAction === "angry_puff") return "steam";
  if (normalizedAction === "electric_angry") return "sparkles";
  if (normalizedAction === "sleepy_hug" || normalizedAction === "sleep") return "zzz";
  if (normalizedAction === "wave") return "sparkles";
  if (normalizedAction === "magic_chest" || normalizedAction === "open_chest" || normalizedAction === "treasure_chest") return "magic";
  if (normalizedAction === "ticket_flip" || normalizedAction === "ticket_portal" || normalizedAction === "portal" || normalizedAction === "gold_ticket") return "sparkles";
  if (normalizedAction === "thumbs_up" || normalizedAction === "approve" || normalizedAction === "celebration") return "sparkles";
  return "glow";
}

function addEffectLayers(lottie, options = {}) {
  const duration = pickInt(options.durationFrames || lottie.op, 60, 180, DEFAULT_DURATION);
  const effect = resolvedEffect(options.action, options.effect);
  if (effect === "none") return { effect, layers: 0 };

  const layers = [];
  const softOpacity = (phase = 0) => smoothLoopValue(duration, (p) => round(35 + 65 * pulse01(p, 1, phase)), 12, { scalar: true });

  if (effect === "hearts") {
    layers.push(makeEffectLayer(lottie, {
      name: "OnMintEffect_hearts",
      shapes: [
        group("heart_large", [heartShape(0.62), fill("#ff2d8f", 95)], makeGroupTransform({
          anchor: [0, 0],
          position: smoothLoopValue(duration, (p) => [round(154 + 8 * wave(p, 1, 0.1)), round(142 - 26 * p)], 16),
          scale: smoothLoopValue(duration, (p) => {
            const s = 88 + 14 * pulse01(p, 1, 0.1);
            return [round(s), round(s)];
          }, 16),
          rotation: smoothLoopValue(duration, (p) => round(-8 + 16 * wave(p, 1)), 16, { scalar: true }),
          opacity: softOpacity(0.05),
        })),
        group("heart_small", [heartShape(0.42), fill("#ff5ab1", 92)], makeGroupTransform({
          anchor: [0, 0],
          position: smoothLoopValue(duration, (p) => [round(365 + 10 * wave(p, 1, 0.35)), round(172 - 18 * p)], 16),
          scale: smoothLoopValue(duration, (p) => {
            const s = 82 + 12 * pulse01(p, 1, 0.35);
            return [round(s), round(s)];
          }, 16),
          rotation: smoothLoopValue(duration, (p) => round(10 * wave(p, 1, 0.4)), 16, { scalar: true }),
          opacity: softOpacity(0.32),
        })),
      ],
      position: staticValue([0, 0]),
    }));
  } else if (effect === "sparkles" || effect === "magic") {
    const action = String(options.action || "idle");
    const chestMagic = effect === "magic" && (action === "magic_chest" || action === "open_chest" || action === "treasure_chest");
    const chestOverlayCenter = Array.isArray(options.chestOverlayCenter)
      && options.chestOverlayCenter.length >= 2
      && options.chestOverlayCenter.every((value) => Number.isFinite(Number(value)))
      ? [Number(options.chestOverlayCenter[0]), Number(options.chestOverlayCenter[1])]
      : [326, 205];
    const [chestCx, chestCy] = chestOverlayCenter;
    const chestBurst = chestMagic
      ? [
          group("chest_glow_bloom", [ellipse([92, 58]), fill("#ffe8a3", 48)], makeGroupTransform({
            anchor: [0, 0],
            position: staticValue([chestCx, chestCy]),
            scale: smoothLoopValue(duration, (p) => {
              const s = 72 + 36 * pulse01(p, 1, 0.1);
              return [round(s), round(s)];
            }, 14),
            opacity: smoothLoopValue(duration, (p) => round(16 + 72 * pulse01(p, 1, 0.18)), 14, { scalar: true }),
          })),
          group("chest_magic_ray_left", [curvedStrokeShape({
            vertices: [[0, 22], [-30, -8], [-46, -48]],
            inTangents: [[0, 0], [8, 16], [8, 12]],
            outTangents: [[-8, -16], [-8, -12], [0, 0]],
          }), stroke("#fff4a8", 6, 74)], makeGroupTransform({
            anchor: [0, 0],
            position: smoothLoopValue(duration, (p) => [round(chestCx - 8 + 4 * wave(p, 1, 0.1)), round(chestCy + 20 - 10 * pulse01(p, 1, 0.06))], 14),
            scale: smoothLoopValue(duration, (p) => {
              const s = 84 + 16 * pulse01(p, 1, 0.08);
              return [round(s), round(s)];
            }, 14),
            opacity: softOpacity(0.08),
          })),
          group("chest_magic_ray_right", [curvedStrokeShape({
            vertices: [[0, 24], [28, -4], [44, -44]],
            inTangents: [[0, 0], [-8, 16], [-8, 12]],
            outTangents: [[8, -16], [8, -12], [0, 0]],
          }), stroke("#7dfcff", 5, 66)], makeGroupTransform({
            anchor: [0, 0],
            position: smoothLoopValue(duration, (p) => [round(chestCx + 14 + 5 * wave(p, 1, 0.34)), round(chestCy + 18 - 8 * pulse01(p, 1, 0.3))], 14),
            scale: smoothLoopValue(duration, (p) => {
              const s = 76 + 18 * pulse01(p, 1, 0.35);
              return [round(s), round(s)];
            }, 14),
            opacity: softOpacity(0.32),
          })),
          group("chest_coin_a", [ellipse([24, 17]), fill("#f8c84e", 96), stroke("#1f2937", 3, 88)], makeGroupTransform({
            anchor: [0, 0],
            position: smoothLoopValue(duration, (p) => [round(chestCx - 10 - 10 * wave(p, 1, 0.12)), round(chestCy - 13 - 36 * pulse01(p, 1, 0.08))], 16),
            scale: smoothLoopValue(duration, (p) => {
              const s = 78 + 18 * pulse01(p, 1, 0.25);
              return [round(s), round(s)];
            }, 14),
            rotation: smoothLoopValue(duration, (p) => round(34 * wave(p, 1, 0.16)), 16, { scalar: true }),
            opacity: softOpacity(0.12),
          })),
          group("chest_coin_b", [ellipse([22, 16]), fill("#ffe066", 94), stroke("#1f2937", 3, 82)], makeGroupTransform({
            anchor: [0, 0],
            position: smoothLoopValue(duration, (p) => [round(chestCx + 24 + 12 * wave(p, 1, 0.34)), round(chestCy - 27 - 30 * pulse01(p, 1, 0.38))], 16),
            scale: smoothLoopValue(duration, (p) => {
              const s = 70 + 20 * pulse01(p, 1, 0.42);
              return [round(s), round(s)];
            }, 14),
            rotation: smoothLoopValue(duration, (p) => round(-42 * wave(p, 1, 0.4)), 16, { scalar: true }),
            opacity: softOpacity(0.35),
          })),
          group("chest_gem_blue", [sparkleShape(0.28), fill("#38bdf8", 92), stroke("#1f2937", 3, 78)], makeGroupTransform({
            anchor: [0, 0],
            position: smoothLoopValue(duration, (p) => [round(chestCx + 11 + 7 * wave(p, 1, 0.22)), round(chestCy - 17 - 24 * pulse01(p, 1, 0.18))], 16),
            scale: smoothLoopValue(duration, (p) => {
              const s = 62 + 18 * pulse01(p, 1, 0.2);
              return [round(s), round(s)];
            }, 14),
            rotation: smoothLoopValue(duration, (p) => round(68 * p), 16, { scalar: true }),
            opacity: softOpacity(0.22),
          })),
        ]
      : [];

    layers.push(makeEffectLayer(lottie, {
      name: effect === "magic" ? "OnMintEffect_magic_sparkles" : "OnMintEffect_sparkles",
      shapes: [
        ...chestBurst,
        group("sparkle_left", [sparkleShape(0.56), fill("#fff15a", 92)], makeGroupTransform({
          anchor: [0, 0],
          position: staticValue([126, 150]),
          scale: smoothLoopValue(duration, (p) => {
            const s = 62 + 32 * pulse01(p, 1, 0.05);
            return [round(s), round(s)];
          }, 12),
          rotation: smoothLoopValue(duration, (p) => round(28 * p), 12, { scalar: true }),
          opacity: softOpacity(0.02),
        })),
        group("sparkle_right", [sparkleShape(0.45), fill("#7dfcff", 88)], makeGroupTransform({
          anchor: [0, 0],
          position: staticValue([390, 120]),
          scale: smoothLoopValue(duration, (p) => {
            const s = 58 + 28 * pulse01(p, 1, 0.42);
            return [round(s), round(s)];
          }, 12),
          rotation: smoothLoopValue(duration, (p) => round(-34 * p), 12, { scalar: true }),
          opacity: softOpacity(0.4),
        })),
        group("sparkle_bottom", [sparkleShape(0.34), fill("#ffffff", 82)], makeGroupTransform({
          anchor: [0, 0],
          position: staticValue([323, 384]),
          scale: smoothLoopValue(duration, (p) => {
            const s = 50 + 26 * pulse01(p, 1, 0.73);
            return [round(s), round(s)];
          }, 12),
          rotation: smoothLoopValue(duration, (p) => round(60 * p), 12, { scalar: true }),
          opacity: softOpacity(0.68),
        })),
      ],
      position: staticValue([0, 0]),
    }));
  } else if (effect === "steam") {
    const steamPath = curvedStrokeShape({
      vertices: [[0, 34], [-16, 8], [12, -8], [-2, -36]],
      inTangents: [[0, 0], [-8, 9], [10, 8], [-10, -8]],
      outTangents: [[10, -8], [8, -9], [-10, -8], [0, 0]],
    });
    layers.push(makeEffectLayer(lottie, {
      name: "OnMintEffect_steam",
      shapes: [
        group("steam_left", [steamPath, stroke("#dce7f0", 9, 82)], makeGroupTransform({
          anchor: [0, 0],
          position: smoothLoopValue(duration, (p) => [round(142 + 5 * wave(p, 1)), round(132 - 28 * p)], 16),
          scale: smoothLoopValue(duration, (p) => {
            const s = 86 + 9 * pulse01(p, 1, 0.12);
            return [round(s), round(s)];
          }, 16),
          rotation: smoothLoopValue(duration, (p) => round(-9 + 8 * wave(p, 1)), 16, { scalar: true }),
          opacity: softOpacity(0.08),
        })),
        group("steam_right", [cloneJson(steamPath), stroke("#ffffff", 8, 76)], makeGroupTransform({
          anchor: [0, 0],
          position: smoothLoopValue(duration, (p) => [round(370 + 4 * wave(p, 1, 0.5)), round(132 - 24 * p)], 16),
          scale: smoothLoopValue(duration, (p) => {
            const s = 80 + 10 * pulse01(p, 1, 0.55);
            return [round(s), round(s)];
          }, 16),
          rotation: smoothLoopValue(duration, (p) => round(11 + 8 * wave(p, 1, 0.4)), 16, { scalar: true }),
          opacity: softOpacity(0.45),
        })),
      ],
      position: staticValue([0, 0]),
    }));
  } else if (effect === "tears") {
    layers.push(makeEffectLayer(lottie, {
      name: "OnMintEffect_tears",
      shapes: [
        group("tear_left", [ellipse([18, 30]), fill("#3dbdff", 86)], makeGroupTransform({
          anchor: [0, 0],
          position: smoothLoopValue(duration, (p) => [round(174 + 5 * wave(p, 2)), round(226 + 34 * p)], 14),
          scale: smoothLoopValue(duration, (p) => {
            const s = 78 + 12 * pulse01(p, 2);
            return [round(s), round(s)];
          }, 14),
          rotation: staticValue(-18),
          opacity: softOpacity(0.05),
        })),
        group("tear_right", [ellipse([16, 28]), fill("#7edcff", 82)], makeGroupTransform({
          anchor: [0, 0],
          position: smoothLoopValue(duration, (p) => [round(338 + 5 * wave(p, 2, 0.4)), round(226 + 32 * p)], 14),
          scale: smoothLoopValue(duration, (p) => {
            const s = 72 + 12 * pulse01(p, 2, 0.35);
            return [round(s), round(s)];
          }, 14),
          rotation: staticValue(18),
          opacity: softOpacity(0.35),
        })),
      ],
      position: staticValue([0, 0]),
    }));
  } else if (effect === "zzz") {
    layers.push(makeEffectLayer(lottie, {
      name: "OnMintEffect_sleep_bubbles",
      shapes: [
        group("bubble_big", [ellipse([42, 42]), stroke("#9cc8ff", 6, 78), fill("#ffffff", 32)], makeGroupTransform({
          anchor: [0, 0],
          position: smoothLoopValue(duration, (p) => [round(350 + 12 * wave(p, 1, 0.1)), round(132 - 34 * p)], 16),
          scale: smoothLoopValue(duration, (p) => {
            const s = 62 + 22 * p;
            return [round(s), round(s)];
          }, 16),
          opacity: smoothLoopValue(duration, (p) => round(90 * (1 - Math.abs(p - 0.5) * 1.45)), 16, { scalar: true }),
        })),
        group("bubble_small", [ellipse([24, 24]), stroke("#c4ddff", 5, 70), fill("#ffffff", 28)], makeGroupTransform({
          anchor: [0, 0],
          position: smoothLoopValue(duration, (p) => [round(314 + 10 * wave(p, 1, 0.35)), round(178 - 28 * p)], 16),
          scale: smoothLoopValue(duration, (p) => {
            const s = 58 + 18 * p;
            return [round(s), round(s)];
          }, 16),
          opacity: smoothLoopValue(duration, (p) => round(80 * (1 - Math.abs(p - 0.52) * 1.45)), 16, { scalar: true }),
        })),
      ],
      position: staticValue([0, 0]),
    }));
  } else if (effect === "motion_lines") {
    const line = rect([72, 10], [0, 0], 5);
    layers.push(makeEffectLayer(lottie, {
      name: "OnMintEffect_motion_lines",
      shapes: [
        group("line_left_top", [line, fill("#d8e2ea", 72)], makeGroupTransform({
          anchor: [0, 0],
          position: smoothLoopValue(duration, (p) => [round(120 - 18 * pulse01(p, 1)), 166], 12),
          scale: staticValue([100, 100]),
          rotation: staticValue(-8),
          opacity: softOpacity(0.12),
        })),
        group("line_right_bottom", [cloneJson(line), fill("#d8e2ea", 68)], makeGroupTransform({
          anchor: [0, 0],
          position: smoothLoopValue(duration, (p) => [round(390 + 20 * pulse01(p, 1, 0.35)), 346], 12),
          scale: staticValue([82, 82]),
          rotation: staticValue(-8),
          opacity: softOpacity(0.35),
        })),
      ],
      position: staticValue([0, 0]),
    }));
  }

  if (layers.length > 0) {
    lottie.layers.unshift(...layers);
  }

  return { effect, layers: layers.length };
}

function wrapShapeGroups(lottie, predicate, name, transform) {
  const shapeList = primaryShapeList(lottie);
  if (!shapeList) return 0;

  const selected = [];
  const selectedIndexes = new Set();
  for (let index = 0; index < shapeList.length; index += 1) {
    const group = shapeList[index];
    if (!isObject(group) || group.ty !== "gr") continue;
    const bbox = shapePathBbox(group);
    if (!bbox) continue;
    const metrics = bboxMetrics(bbox);
    if (predicate(metrics, group, index)) {
      selected.push(group);
      selectedIndexes.add(index);
    }
  }

  if (selected.length === 0) return 0;

  const firstIndex = Math.min(...selectedIndexes);
  const wrapped = {
    ty: "gr",
    nm: name,
    it: [...selected.map(cloneJson), transform],
  };

  const next = [];
  let inserted = false;
  for (let index = 0; index < shapeList.length; index += 1) {
    if (selectedIndexes.has(index)) {
      if (!inserted && index === firstIndex) {
        next.push(wrapped);
        inserted = true;
      }
      continue;
    }
    next.push(shapeList[index]);
  }

  shapeList.length = 0;
  shapeList.push(...next);
  return selected.length;
}

function layerBaseScale(layer) {
  const scale = layer?.ks?.s?.k;
  if (Array.isArray(scale) && scale.length >= 2 && scale.every((value) => Number.isFinite(Number(value)))) {
    return [Number(scale[0]), Number(scale[1])];
  }
  return [100, 100];
}

function applyTopLayerMotion(lottie, options = {}) {
  const duration = pickInt(options.durationFrames, 60, 180, DEFAULT_DURATION);
  const action = String(options.action || "idle");
  const layer = lottie.layers?.[0];
  if (!isObject(layer)) return;

  const width = Number(layer.w) || CANVAS.width;
  const height = Number(layer.h) || CANVAS.height;
  const anchor = layer.ty === 0 ? [round(width / 2), round(height / 2)] : [CANVAS.cx, CANVAS.cy];
  const baseScale = layer.ty === 0 ? layerBaseScale(layer) : [100, 100];

  let posFn = () => [CANVAS.cx, CANVAS.cy];
  let scaleFn = () => baseScale;
  let rotFn = () => 0;

  if (action === "wave") {
    posFn = (p) => [round(CANVAS.cx + 2 * wave(p, 1, 0.05)), round(CANVAS.cy - 7 * pulse01(p, 1))];
    scaleFn = (p) => [round(baseScale[0] * (1 + 0.018 * wave(p, 1, 0.15))), round(baseScale[1] * (1 - 0.014 * wave(p, 1, 0.15)))];
    rotFn = (p) => round(1.6 * wave(p, 1, -0.08));
  } else if (action === "magic_chest" || action === "open_chest" || action === "treasure_chest") {
    posFn = (p) => [CANVAS.cx, round(CANVAS.cy + 2 - 4 * wave(p, 1))];
    scaleFn = (p) => [round(baseScale[0] * (1 + 0.01 * wave(p, 1, 0.2))), round(baseScale[1] * (1 + 0.007 * wave(p, 1, 0.55)))];
    rotFn = (p) => round(0.8 * wave(p, 1, 0.1));
  } else if (action === "angry_puff" || action === "electric_angry") {
    posFn = (p) => [round(CANVAS.cx + 5 * wave(p, 6)), round(CANVAS.cy + 3 * wave(p, 7, 0.16))];
    scaleFn = (p) => [round(baseScale[0] * (1 + 0.025 * wave(p, 4))), round(baseScale[1] * (1 - 0.018 * wave(p, 4)))];
    rotFn = (p) => round(3.2 * wave(p, 5));
  } else if (action === "jackpot" || action === "coin_spin" || action === "thumbs_up" || action === "celebration") {
    posFn = (p) => [round(CANVAS.cx + 3 * wave(p, 1, 0.2)), round(CANVAS.cy - 5 * wave(p, 1))];
    scaleFn = (p) => {
      const pop = 1 + 0.035 * pulse01(p, 1);
      return [round(baseScale[0] * pop), round(baseScale[1] * pop)];
    };
    rotFn = (p) => round(5 * wave(p, 1));
  } else if (action === "ticket_flip" || action === "card_flip" || action === "gold_ticket") {
    posFn = (p) => [CANVAS.cx, round(CANVAS.cy - 4 * wave(p, 1, 0.08))];
    scaleFn = (p) => {
      const edge = 0.12 + 0.88 * Math.abs(Math.cos(p * Math.PI * 2));
      const breathe = 1 + 0.018 * wave(p, 2, 0.2);
      return [round(baseScale[0] * edge), round(baseScale[1] * breathe)];
    };
    rotFn = (p) => round(2.4 * wave(p, 1, 0.2));
  } else if (action === "portal" || action === "ticket_portal") {
    scaleFn = (p) => {
      const breathe = 1 + 0.04 * wave(p, 1);
      return [round(baseScale[0] * breathe), round(baseScale[1] * breathe)];
    };
    rotFn = (p) => round(360 * p);
  } else if (action === "laugh") {
    posFn = (p) => [round(CANVAS.cx + 2.5 * wave(p, 3)), round(CANVAS.cy - 9 * pulse01(p, 2))];
    scaleFn = (p) => [round(baseScale[0] * (1 + 0.025 * pulse01(p, 2))), round(baseScale[1] * (1 - 0.02 * pulse01(p, 2)))];
    rotFn = (p) => round(3 * wave(p, 2, 0.2));
  } else if (action === "heart_hug") {
    scaleFn = (p) => {
      const beat = 1 + 0.035 * pulse01(p, 2, -0.1);
      return [round(baseScale[0] * beat), round(baseScale[1] * beat)];
    };
    rotFn = (p) => round(2.4 * wave(p, 1));
  } else {
    posFn = (p) => [CANVAS.cx, round(CANVAS.cy - 4 * wave(p, 1))];
    scaleFn = (p) => [round(baseScale[0] * (1 + 0.012 * wave(p, 1))), round(baseScale[1] * (1 - 0.01 * wave(p, 1)))];
    rotFn = (p) => round(1.2 * wave(p, 1, 0.1));
  }

  layer.ks = {
    ...(isObject(layer.ks) ? layer.ks : {}),
    a: staticValue(anchor),
    p: smoothLoopValue(duration, posFn, 20),
    s: smoothLoopValue(duration, scaleFn, 20),
    r: smoothLoopValue(duration, rotFn, 20, { scalar: true }),
    o: staticValue(100),
    sk: staticValue(0),
    sa: staticValue(0),
  };
}

function applyInternalMotion(lottie, options = {}) {
  const duration = pickInt(options.durationFrames, 60, 180, DEFAULT_DURATION);
  const action = String(options.action || "idle");
  const shapeList = primaryShapeList(lottie);
  const scene = sceneBbox(shapeList);
  if (!shapeList || !scene) return { wrappedGroups: 0 };

  const metrics = bboxMetrics(scene);
  let wrappedGroups = 0;

  if (action === "wave") {
    const shoulder = [round(metrics.cx + metrics.width * 0.18), round(metrics.cy + metrics.height * 0.38)];
    wrappedGroups += wrapShapeGroups(lottie, (bbox) => (
      bbox.cx > metrics.cx + metrics.width * 0.12
      && bbox.cy < metrics.minY + metrics.height * 0.72
      && (
        bbox.cy > metrics.minY + metrics.height * 0.22
        || bbox.cx > metrics.cx + metrics.width * 0.35
      )
      && bbox.area > metrics.area * 0.0016
    ), "VisualMotion_right_arm_wave", makeGroupTransform({
      anchor: shoulder,
      position: staticValue(shoulder),
      rotation: keyframedValue([
        { t: 0, v: 0 },
        { t: Math.floor(duration * 0.12), v: -17 },
        { t: Math.floor(duration * 0.24), v: 19 },
        { t: Math.floor(duration * 0.36), v: -14 },
        { t: Math.floor(duration * 0.5), v: 13 },
        { t: Math.floor(duration * 0.66), v: -8 },
        { t: Math.floor(duration * 0.82), v: 5 },
        { t: duration, v: 0 },
      ], { scalar: true }),
    }));
  } else if (action === "magic_chest" || action === "open_chest" || action === "treasure_chest") {
    const anchor = [round(metrics.cx + metrics.width * 0.06), round(metrics.minY + metrics.height * 0.48)];
    wrappedGroups += wrapShapeGroups(lottie, (bbox) => {
      const minLootArea = metrics.area * 0.00012;
      const maxLootArea = metrics.area * 0.026;
      return (
        bbox.area >= minLootArea
        && bbox.area <= maxLootArea
        && bbox.cx > metrics.minX + metrics.width * 0.24
        && bbox.cx < metrics.minX + metrics.width * 0.78
        && bbox.cy > metrics.minY + metrics.height * 0.24
        && bbox.cy < metrics.minY + metrics.height * 0.68
      );
    }, "VisualMotion_floating_loot", makeGroupTransform({
      anchor,
      position: keyframedValue([
        { t: 0, v: [anchor[0], anchor[1]] },
        { t: Math.floor(duration * 0.16), v: [anchor[0], round(anchor[1] + metrics.height * 0.025)] },
        { t: Math.floor(duration * 0.34), v: [round(anchor[0] + 10), round(anchor[1] - metrics.height * 0.075)] },
        { t: Math.floor(duration * 0.56), v: [round(anchor[0] - 11), round(anchor[1] - metrics.height * 0.095)] },
        { t: Math.floor(duration * 0.78), v: [round(anchor[0] + 5), round(anchor[1] - metrics.height * 0.025)] },
        { t: duration, v: [anchor[0], anchor[1]] },
      ]),
      scale: keyframedValue([
        { t: 0, v: [100, 100] },
        { t: Math.floor(duration * 0.16), v: [96, 96] },
        { t: Math.floor(duration * 0.34), v: [108, 108] },
        { t: Math.floor(duration * 0.58), v: [104, 104] },
        { t: Math.floor(duration * 0.8), v: [101, 101] },
        { t: duration, v: [100, 100] },
      ]),
      rotation: keyframedValue([
        { t: 0, v: 0 },
        { t: Math.floor(duration * 0.34), v: 8 },
        { t: Math.floor(duration * 0.58), v: -7 },
        { t: Math.floor(duration * 0.8), v: 3 },
        { t: duration, v: 0 },
      ], { scalar: true }),
    }));
  }

  return { wrappedGroups };
}

export function buildVisualLottieFromSvg(svg, options = {}) {
  const duration = pickInt(options.durationFrames, 60, 180, DEFAULT_DURATION);
  const imported = runPythonSvgImporter(svg, {
    durationFrames: duration,
    staticBudgetBytes: options.staticBudgetBytes,
    timeoutMs: options.timeoutMs,
  });
  const lottie = imported.lottie;
  normalizeLottieRoot(lottie, duration);

  const internal = options.internalMotion === true
    ? applyInternalMotion(lottie, { ...options, durationFrames: duration })
    : { wrappedGroups: 0 };
  applyTopLayerMotion(lottie, { ...options, durationFrames: duration });
  const overlay = addEffectLayers(lottie, { ...options, durationFrames: duration });

  lottie.nm = String(options.name || "onmint_visual_recraft_sticker");
  lottie.meta = {
    ...(isObject(lottie.meta) ? lottie.meta : {}),
    g: "onmint-visual-svg-tgs",
    motionTemplate: String(options.action || "idle"),
    effect: String(options.effect || "auto"),
    resolvedEffect: overlay.effect,
    effectLayers: overlay.layers,
    visualCompiler: imported.metadata || {},
    internalMotion: internal,
  };

  return lottie;
}

export function visualSvgToTgsBuffer(svg, options = {}) {
  const requestedBudget = Number(options.staticBudgetBytes);
  const budgets = Number.isFinite(requestedBudget)
    ? [pickInt(requestedBudget, 24000, 65536, 61000)]
    : VISUAL_STATIC_BUDGETS;
  const errors = [];

  for (const staticBudgetBytes of budgets) {
    try {
      const lottie = buildVisualLottieFromSvg(svg, { ...options, staticBudgetBytes });
      assertLottieForTelegram(lottie);
      return {
        buffer: lottieToTgsBuffer(lottie),
        lottie,
      };
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
      if (!/too large|TGS is too large|TGS_TOO_LARGE/i.test(String(err?.message || ""))) {
        throw err;
      }
    }
  }

  const error = new Error(`Visual SVG conversion could not fit Telegram TGS size: ${errors.join(" | ")}`);
  error.statusCode = 422;
  error.code = "VISUAL_TGS_TOO_LARGE";
  throw error;
}

export function summarizeVisualSvgTgs(svg, options = {}) {
  const result = visualSvgToTgsBuffer(svg, options);
  return {
    sizeBytes: result.buffer.length,
    layers: Array.isArray(result.lottie.layers) ? result.lottie.layers.length : 0,
    durationFrames: result.lottie.op,
    fps: result.lottie.fr,
    meta: result.lottie.meta || {},
  };
}
