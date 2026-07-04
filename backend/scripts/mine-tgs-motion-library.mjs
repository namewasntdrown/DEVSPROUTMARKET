#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const DEFAULT_INPUT = "/Users/iamghoulturgenev/Desktop/примеры/stickers";
const DEFAULT_OUTPUT = path.resolve(process.cwd(), "outputs/tgs_motion_mining/motion-library.generated.json");

function walk(dir) {
  const files = [];

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const filePath = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(filePath));
    if (entry.isFile() && entry.name.toLowerCase().endsWith(".tgs")) files.push(filePath);
  }

  return files;
}

function readTgs(filePath) {
  const raw = fs.readFileSync(filePath);
  const text = raw[0] === 0x1f && raw[1] === 0x8b
    ? zlib.gunzipSync(raw).toString("utf8")
    : raw.toString("utf8");
  return JSON.parse(text);
}

function isObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function flattenNumbers(value, out = []) {
  if (typeof value === "number" && Number.isFinite(value)) out.push(value);
  else if (Array.isArray(value)) value.forEach((item) => flattenNumbers(item, out));
  else if (isObject(value)) Object.values(value).forEach((item) => flattenNumbers(item, out));
  return out;
}

function keyframeValues(prop) {
  if (!prop || prop.a !== 1 || !Array.isArray(prop.k)) return [];
  return prop.k.map((frame) => frame.s ?? frame.e ?? frame.k).filter((value) => value !== undefined);
}

function numericRange(values) {
  const nums = flattenNumbers(values);
  if (nums.length === 0) return 0;
  return Math.max(...nums) - Math.min(...nums);
}

function traverseShapes(value, visitor) {
  if (Array.isArray(value)) {
    value.forEach((item) => traverseShapes(item, visitor));
    return;
  }

  if (!isObject(value)) return;
  visitor(value);
  for (const nested of Object.values(value)) traverseShapes(nested, visitor);
}

function detectLayerTags(layer) {
  const name = String(layer?.nm || "").toLowerCase();
  const tags = new Set();

  if (/heart|love/.test(name)) tags.add("heart_effect");
  if (/spark|star|shine|glint/.test(name)) tags.add("sparkles");
  if (/tear|cry/.test(name)) tags.add("tears");
  if (/steam|smoke|puff/.test(name)) tags.add("steam");
  if (/zzz|sleep/.test(name)) tags.add("zzz");
  if (/line|motion|speed/.test(name)) tags.add("motion_lines");
  if (/eye|blink/.test(name)) tags.add("blink");
  if (/arm|hand|wave/.test(name)) tags.add("hand_wave");

  return tags;
}

function analyzeLayer(layer) {
  const ks = layer?.ks || {};
  const positionValues = keyframeValues(ks.p);
  const scaleValues = keyframeValues(ks.s);
  const rotationValues = keyframeValues(ks.r);
  const opacityValues = keyframeValues(ks.o);
  const tags = detectLayerTags(layer);
  let pathMorphs = 0;
  let trimPaths = 0;
  let shapeCount = 0;

  traverseShapes(layer?.shapes || [], (item) => {
    if (item.ty === "sh") {
      shapeCount += 1;
      if (item.ks?.a === 1) pathMorphs += 1;
    }
    if (item.ty === "tm") trimPaths += 1;
  });

  const xRange = numericRange(positionValues.map((value) => Array.isArray(value?.[0]) ? value[0][0] : value?.[0]));
  const yRange = numericRange(positionValues.map((value) => Array.isArray(value?.[0]) ? value[0][1] : value?.[1]));
  const scaleRange = numericRange(scaleValues);
  const rotationRange = numericRange(rotationValues);
  const opacityRange = numericRange(opacityValues);

  if (yRange >= 12) tags.add("jump_or_float");
  if (xRange >= 10 && yRange < 18) tags.add("shake_or_sway");
  if (scaleRange >= 6) tags.add("squash_stretch_or_pulse");
  if (rotationRange >= 8) tags.add("rotation_swing");
  if (opacityRange >= 30) tags.add("fade_or_pop");
  if (pathMorphs > 0) tags.add("path_morph");
  if (trimPaths > 0) tags.add("trim_paths");

  return {
    name: layer?.nm || "",
    type: layer?.ty,
    shapeCount,
    pathMorphs,
    trimPaths,
    animated: {
      position: positionValues.length,
      scale: scaleValues.length,
      rotation: rotationValues.length,
      opacity: opacityValues.length,
    },
    ranges: {
      x: Math.round(xRange * 100) / 100,
      y: Math.round(yRange * 100) / 100,
      scale: Math.round(scaleRange * 100) / 100,
      rotation: Math.round(rotationRange * 100) / 100,
      opacity: Math.round(opacityRange * 100) / 100,
    },
    tags: [...tags].sort(),
  };
}

function analyzeTgs(filePath) {
  const json = readTgs(filePath);
  const layers = Array.isArray(json.layers) ? json.layers : [];
  const layerStats = layers.map(analyzeLayer);
  const tags = new Set(layerStats.flatMap((layer) => layer.tags));
  const unsupportedLayers = layers.filter((layer) => ![4].includes(layer.ty)).length;

  return {
    file: filePath,
    bytes: fs.statSync(filePath).size,
    canvas: [json.w, json.h],
    fps: json.fr,
    frames: json.op,
    durationSec: Number((Number(json.op || 0) / Number(json.fr || 60)).toFixed(3)),
    layers: layers.length,
    shapeLayers: layers.filter((layer) => layer.ty === 4).length,
    unsupportedLayers,
    tags: [...tags].sort(),
    topAnimatedLayers: layerStats
      .filter((layer) => layer.tags.length > 0 || layer.pathMorphs > 0)
      .sort((a, b) => (b.pathMorphs - a.pathMorphs) || (b.tags.length - a.tags.length))
      .slice(0, 8),
  };
}

function buildSummary(items) {
  const tagCounts = new Map();
  const fpsCounts = new Map();
  const durationCounts = new Map();
  let telegramSafe = 0;

  for (const item of items) {
    for (const tag of item.tags) tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
    fpsCounts.set(String(item.fps), (fpsCounts.get(String(item.fps)) || 0) + 1);
    durationCounts.set(String(item.durationSec), (durationCounts.get(String(item.durationSec)) || 0) + 1);
    if (item.bytes < 64 * 1024 && item.canvas?.[0] === 512 && item.canvas?.[1] === 512 && item.unsupportedLayers === 0) telegramSafe += 1;
  }

  return {
    total: items.length,
    telegramSafe,
    avgBytes: Math.round(items.reduce((sum, item) => sum + item.bytes, 0) / Math.max(1, items.length)),
    topTags: [...tagCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 24),
    fps: [...fpsCounts.entries()].sort((a, b) => b[1] - a[1]),
    durations: [...durationCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 16),
  };
}

const inputDir = process.argv[2] || DEFAULT_INPUT;
const outputFile = process.argv[3] || DEFAULT_OUTPUT;
const limitArg = process.argv.find((arg) => arg.startsWith("--limit="));
const limit = limitArg ? Math.max(1, Number(limitArg.split("=")[1]) || 100) : Infinity;

if (!fs.existsSync(inputDir)) {
  throw new Error(`Input directory not found: ${inputDir}`);
}

const files = walk(inputDir).slice(0, limit);
const analyzed = [];
const failures = [];

for (const filePath of files) {
  try {
    analyzed.push(analyzeTgs(filePath));
  } catch (error) {
    failures.push({ file: filePath, error: error instanceof Error ? error.message : String(error) });
  }
}

const payload = {
  generatedAt: new Date().toISOString(),
  inputDir,
  summary: buildSummary(analyzed),
  failures,
  stickers: analyzed,
};

fs.mkdirSync(path.dirname(outputFile), { recursive: true });
fs.writeFileSync(outputFile, `${JSON.stringify(payload, null, 2)}\n`);

console.log(JSON.stringify({
  inputDir,
  outputFile,
  analyzed: analyzed.length,
  failures: failures.length,
  topTags: payload.summary.topTags.slice(0, 10),
}, null, 2));
