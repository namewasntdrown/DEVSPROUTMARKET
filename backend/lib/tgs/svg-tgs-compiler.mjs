import { lottieToTgsBuffer } from "./compress-tgs.mjs";
import { assertLottieForTelegram } from "./validate-tgs.mjs";
import {
  animatedValue,
  bouncePositionKeyframes,
  breathingScaleKeyframes,
  colorHexToLottieRGBA,
  makeEllipse,
  makeGroupTransform,
  makePath,
  makeRect,
  makeShapeGroup,
  makeShapeLayer,
  pulseScaleKeyframes,
  rotationSwingKeyframes,
  shakePositionKeyframes,
  squashStretchScaleKeyframes,
  staticValue,
  staticVec,
} from "./lottie-builder.mjs";

const MAX_SVG_BYTES = 2 * 1024 * 1024;
const MAX_SHAPES = 220;
const CANVAS = { width: 512, height: 512, cx: 256, cy: 256 };
const DEFAULT_OUTLINE = "#1F2937";
const DEFAULT_FILL = "#7DD3C0";

const NAMED_COLORS = Object.freeze({
  black: "#000000",
  white: "#FFFFFF",
  red: "#EF4444",
  green: "#22C55E",
  blue: "#3B82F6",
  yellow: "#FACC15",
  orange: "#F97316",
  pink: "#EC4899",
  purple: "#A855F7",
  gray: "#6B7280",
  grey: "#6B7280",
});

function round(value, decimals = 3) {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

function isObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function pickInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function stripKnownSolidBackground(svg) {
  const rootMatch = /^<svg\b[^>]*>/i.exec(svg);
  if (!rootMatch) return svg;

  const root = rootMatch[0];
  const rest = svg.slice(root.length);
  const leadingPath = /^\s*<path\b([^>]*)><\/path>/i.exec(rest);
  const leadingRect = /^\s*<rect\b([^>]*)\/?>/i.exec(rest);
  const neutralFill = /\bfill\s*=\s*["'](?:#fff(?:fff)?|#f[0-9a-f]f[0-9a-f]f[0-9a-f]|#e[0-9a-f]e[0-9a-f]e[0-9a-f]|white|rgb\(\s*(?:23[0-9]|24[0-9]|25[0-5])\s*,\s*(?:23[0-9]|24[0-9]|25[0-5])\s*,\s*(?:23[0-9]|24[0-9]|25[0-5])\s*\))["']/i;
  const canvasPath = /\bd\s*=\s*["']M\s*0\s+0\s+L\s+\d+(?:\.\d+)?\s+0\s+L\s+\d+(?:\.\d+)?\s+\d+(?:\.\d+)?\s+L\s+0\s+\d+(?:\.\d+)?\s+L\s+0\s+0\s*z["']/i;
  const canvasRect = /\bx\s*=\s*["']0["'][^>]*\by\s*=\s*["']0["'][^>]*(?:\bwidth\s*=\s*["'](?:100%|\d+(?:\.\d+)?)["'][^>]*\bheight\s*=\s*["'](?:100%|\d+(?:\.\d+)?)["']|\bheight\s*=\s*["'](?:100%|\d+(?:\.\d+)?)["'][^>]*\bwidth\s*=\s*["'](?:100%|\d+(?:\.\d+)?)["'])/i;

  if (leadingPath && neutralFill.test(leadingPath[1]) && canvasPath.test(leadingPath[1])) {
    return root + rest.slice(leadingPath[0].length);
  }

  if (leadingRect && neutralFill.test(leadingRect[1]) && canvasRect.test(leadingRect[1])) {
    return root + rest.slice(leadingRect[0].length);
  }

  return svg;
}

function cleanSvg(svg, options = {}) {
  const value = String(svg || "").trim();

  if (!value) {
    throw Object.assign(new Error("SVG is empty"), { statusCode: 400 });
  }

  if (Buffer.byteLength(value, "utf8") > MAX_SVG_BYTES) {
    throw Object.assign(new Error("SVG is too large"), { statusCode: 413 });
  }

  if (!value.startsWith("<svg")) {
    throw Object.assign(new Error("Input must be an SVG document"), { statusCode: 400 });
  }

  const cleaned = value
    .replace(/<\?xml[\s\S]*?\?>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();

  return options.stripBackground === false ? cleaned : stripKnownSolidBackground(cleaned);
}

function parseAttrs(raw) {
  const attrs = {};
  const re = /([:\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match = null;

  while ((match = re.exec(raw || "")) !== null) {
    attrs[match[1]] = match[2] ?? match[3] ?? "";
  }

  if (attrs.style) {
    for (const part of String(attrs.style).split(";")) {
      const [key, ...rest] = part.split(":");
      const value = rest.join(":").trim();
      if (key?.trim() && value) attrs[key.trim()] = value;
    }
  }

  return attrs;
}

function parseNumber(value, fallback = 0) {
  const num = Number(String(value ?? "").trim().replace(/px$/i, ""));
  return Number.isFinite(num) ? num : fallback;
}

function parseViewBox(svg, attrs) {
  const raw = attrs.viewBox || attrs.viewbox || "";
  const values = String(raw).trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);

  if (values.length === 4 && values[2] > 0 && values[3] > 0) {
    return values;
  }

  const width = parseNumber(attrs.width, 512);
  const height = parseNumber(attrs.height, 512);
  return [0, 0, width || 512, height || 512];
}

function multiplyMatrix(a, b) {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

function translateMatrix(x = 0, y = 0) {
  return [1, 0, 0, 1, x, y];
}

function scaleMatrix(x = 1, y = x) {
  return [x, 0, 0, y, 0, 0];
}

function rotateMatrix(degrees = 0) {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return [cos, sin, -sin, cos, 0, 0];
}

function parseTransform(value) {
  let matrix = [1, 0, 0, 1, 0, 0];
  const re = /(\w+)\(([^)]*)\)/g;
  let match = null;

  while ((match = re.exec(String(value || ""))) !== null) {
    const name = match[1].toLowerCase();
    const nums = match[2].trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
    let next = [1, 0, 0, 1, 0, 0];

    if (name === "matrix" && nums.length >= 6) {
      next = nums.slice(0, 6);
    } else if (name === "translate") {
      next = translateMatrix(nums[0] || 0, nums[1] || 0);
    } else if (name === "scale") {
      next = scaleMatrix(nums[0] ?? 1, nums[1] ?? nums[0] ?? 1);
    } else if (name === "rotate") {
      if (nums.length >= 3) {
        next = multiplyMatrix(multiplyMatrix(translateMatrix(nums[1], nums[2]), rotateMatrix(nums[0])), translateMatrix(-nums[1], -nums[2]));
      } else {
        next = rotateMatrix(nums[0] || 0);
      }
    }

    matrix = multiplyMatrix(matrix, next);
  }

  return matrix;
}

function applyMatrix(matrix, point) {
  const [x, y] = point;
  return [
    round(matrix[0] * x + matrix[2] * y + matrix[4] - CANVAS.cx),
    round(matrix[1] * x + matrix[3] * y + matrix[5] - CANVAS.cy),
  ];
}

function applyVector(matrix, vector) {
  const [x, y] = vector;
  return [
    round(matrix[0] * x + matrix[2] * y),
    round(matrix[1] * x + matrix[3] * y),
  ];
}

function parseColor(value, fallback = null) {
  const raw = String(value ?? "").trim();

  if (!raw || raw === "none" || raw === "transparent") return null;
  if (raw.startsWith("url(")) return fallback;
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
    return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`;
  }
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw;

  const rgb = /^rgba?\(([^)]+)\)$/i.exec(raw);
  if (rgb) {
    const nums = rgb[1].split(",").map((part) => Number(part.trim())).filter(Number.isFinite);
    if (nums.length >= 3) {
      return `#${nums.slice(0, 3).map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")).join("")}`;
    }
  }

  return NAMED_COLORS[raw.toLowerCase()] ?? fallback;
}

function parseOpacity(...values) {
  for (const value of values) {
    if (value === undefined || value === null || value === "") continue;
    const num = Number(value);
    if (Number.isFinite(num)) return Math.max(0, Math.min(100, num <= 1 ? num * 100 : num));
  }
  return 100;
}

function getPaint(attrs, inherited) {
  const fill = parseColor(attrs.fill ?? inherited.fill, DEFAULT_FILL);
  const stroke = parseColor(attrs.stroke ?? inherited.stroke, null);
  const opacity = parseOpacity(attrs.opacity, inherited.opacity);
  const fillOpacity = parseOpacity(attrs["fill-opacity"], inherited.fillOpacity, opacity);
  const strokeOpacity = parseOpacity(attrs["stroke-opacity"], inherited.strokeOpacity, opacity);
  const strokeWidth = parseNumber(attrs["stroke-width"] ?? inherited.strokeWidth, 0);
  const fillRule = String(attrs["fill-rule"] || inherited.fillRule || attrs["clip-rule"] || inherited.clipRule || "nonzero").toLowerCase();

  return {
    fill,
    stroke,
    opacity,
    fillOpacity,
    strokeOpacity,
    strokeWidth,
    fillRule,
  };
}

function makeBezierPath({ closed, vertices, inTangents, outTangents }) {
  return {
    ty: "sh",
    ks: {
      a: 0,
      k: {
        c: Boolean(closed),
        v: vertices,
        i: inTangents,
        o: outTangents,
      },
    },
    nm: "Path",
  };
}

function tokenizePath(d) {
  return String(d || "").match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/g) || [];
}

function isCommand(token) {
  return /^[a-zA-Z]$/.test(token);
}

function pathToSubpaths(d) {
  const tokens = tokenizePath(d);
  const subpaths = [];
  let index = 0;
  let command = "";
  let current = [0, 0];
  let start = [0, 0];
  let lastCubicControl = null;
  let lastQuadControl = null;
  let active = null;

  function readNum() {
    if (index >= tokens.length || isCommand(tokens[index])) return null;
    const num = Number(tokens[index]);
    index += 1;
    return Number.isFinite(num) ? num : null;
  }

  function hasNumber() {
    return index < tokens.length && !isCommand(tokens[index]);
  }

  function ensureActive(point) {
    if (!active) {
      active = { closed: false, points: [{ p: point, i: [0, 0], o: [0, 0] }] };
      subpaths.push(active);
    }
  }

  function moveTo(point) {
    active = { closed: false, points: [{ p: point, i: [0, 0], o: [0, 0] }] };
    subpaths.push(active);
    current = point;
    start = point;
    lastCubicControl = null;
    lastQuadControl = null;
  }

  function lineTo(point) {
    ensureActive(current);
    active.points.push({ p: point, i: [0, 0], o: [0, 0] });
    current = point;
    lastCubicControl = null;
    lastQuadControl = null;
  }

  function cubicTo(c1, c2, end) {
    ensureActive(current);
    const prev = active.points[active.points.length - 1];
    prev.o = [c1[0] - prev.p[0], c1[1] - prev.p[1]];
    active.points.push({ p: end, i: [c2[0] - end[0], c2[1] - end[1]], o: [0, 0] });
    current = end;
    lastCubicControl = c2;
    lastQuadControl = null;
  }

  function quadTo(c, end) {
    const c1 = [current[0] + (2 / 3) * (c[0] - current[0]), current[1] + (2 / 3) * (c[1] - current[1])];
    const c2 = [end[0] + (2 / 3) * (c[0] - end[0]), end[1] + (2 / 3) * (c[1] - end[1])];
    cubicTo(c1, c2, end);
    lastQuadControl = c;
    lastCubicControl = null;
  }

  while (index < tokens.length) {
    if (isCommand(tokens[index])) {
      command = tokens[index];
      index += 1;
    }

    const relative = command === command.toLowerCase();
    const lower = command.toLowerCase();

    if (lower === "m") {
      const x = readNum();
      const y = readNum();
      if (x === null || y === null) break;
      const point = relative ? [current[0] + x, current[1] + y] : [x, y];
      moveTo(point);
      command = relative ? "l" : "L";

      while (hasNumber()) {
        const lx = readNum();
        const ly = readNum();
        if (lx === null || ly === null) break;
        lineTo(relative ? [current[0] + lx, current[1] + ly] : [lx, ly]);
      }
    } else if (lower === "l") {
      while (hasNumber()) {
        const x = readNum();
        const y = readNum();
        if (x === null || y === null) break;
        lineTo(relative ? [current[0] + x, current[1] + y] : [x, y]);
      }
    } else if (lower === "h") {
      while (hasNumber()) {
        const x = readNum();
        if (x === null) break;
        lineTo(relative ? [current[0] + x, current[1]] : [x, current[1]]);
      }
    } else if (lower === "v") {
      while (hasNumber()) {
        const y = readNum();
        if (y === null) break;
        lineTo(relative ? [current[0], current[1] + y] : [current[0], y]);
      }
    } else if (lower === "c") {
      while (hasNumber()) {
        const x1 = readNum();
        const y1 = readNum();
        const x2 = readNum();
        const y2 = readNum();
        const x = readNum();
        const y = readNum();
        if ([x1, y1, x2, y2, x, y].some((n) => n === null)) break;
        const c1 = relative ? [current[0] + x1, current[1] + y1] : [x1, y1];
        const c2 = relative ? [current[0] + x2, current[1] + y2] : [x2, y2];
        const end = relative ? [current[0] + x, current[1] + y] : [x, y];
        cubicTo(c1, c2, end);
      }
    } else if (lower === "s") {
      while (hasNumber()) {
        const x2 = readNum();
        const y2 = readNum();
        const x = readNum();
        const y = readNum();
        if ([x2, y2, x, y].some((n) => n === null)) break;
        const c1 = lastCubicControl ? [current[0] * 2 - lastCubicControl[0], current[1] * 2 - lastCubicControl[1]] : current;
        const c2 = relative ? [current[0] + x2, current[1] + y2] : [x2, y2];
        const end = relative ? [current[0] + x, current[1] + y] : [x, y];
        cubicTo(c1, c2, end);
      }
    } else if (lower === "q") {
      while (hasNumber()) {
        const x1 = readNum();
        const y1 = readNum();
        const x = readNum();
        const y = readNum();
        if ([x1, y1, x, y].some((n) => n === null)) break;
        const c = relative ? [current[0] + x1, current[1] + y1] : [x1, y1];
        const end = relative ? [current[0] + x, current[1] + y] : [x, y];
        quadTo(c, end);
      }
    } else if (lower === "t") {
      while (hasNumber()) {
        const x = readNum();
        const y = readNum();
        if ([x, y].some((n) => n === null)) break;
        const c = lastQuadControl ? [current[0] * 2 - lastQuadControl[0], current[1] * 2 - lastQuadControl[1]] : current;
        const end = relative ? [current[0] + x, current[1] + y] : [x, y];
        quadTo(c, end);
      }
    } else if (lower === "a") {
      while (hasNumber()) {
        const rx = readNum();
        const ry = readNum();
        const angle = readNum();
        const large = readNum();
        const sweep = readNum();
        const x = readNum();
        const y = readNum();
        if ([rx, ry, angle, large, sweep, x, y].some((n) => n === null)) break;
        lineTo(relative ? [current[0] + x, current[1] + y] : [x, y]);
      }
    } else if (lower === "z") {
      if (active) active.closed = true;
      current = start;
      lastCubicControl = null;
      lastQuadControl = null;
    } else {
      index += 1;
    }
  }

  return subpaths.filter((subpath) => subpath.points.length >= 2);
}

function transformSubpath(subpath, matrix) {
  const vertices = [];
  const inTangents = [];
  const outTangents = [];

  for (const point of subpath.points) {
    vertices.push(applyMatrix(matrix, point.p));
    inTangents.push(applyVector(matrix, point.i));
    outTangents.push(applyVector(matrix, point.o));
  }

  return {
    closed: subpath.closed,
    vertices,
    inTangents,
    outTangents,
  };
}

function rectToSubpath(attrs) {
  const x = parseNumber(attrs.x, 0);
  const y = parseNumber(attrs.y, 0);
  const w = parseNumber(attrs.width, 0);
  const h = parseNumber(attrs.height, 0);

  if (w <= 0 || h <= 0) return [];

  return [{
    closed: true,
    points: [
      { p: [x, y], i: [0, 0], o: [0, 0] },
      { p: [x + w, y], i: [0, 0], o: [0, 0] },
      { p: [x + w, y + h], i: [0, 0], o: [0, 0] },
      { p: [x, y + h], i: [0, 0], o: [0, 0] },
    ],
  }];
}

function ellipseToSubpath({ cx, cy, rx, ry }) {
  if (rx <= 0 || ry <= 0) return [];

  const c = 0.5522847498;
  return [{
    closed: true,
    points: [
      { p: [cx, cy - ry], i: [-rx * c, 0], o: [rx * c, 0] },
      { p: [cx + rx, cy], i: [0, -ry * c], o: [0, ry * c] },
      { p: [cx, cy + ry], i: [rx * c, 0], o: [-rx * c, 0] },
      { p: [cx - rx, cy], i: [0, ry * c], o: [0, -ry * c] },
    ],
  }];
}

function makeGroupFromSubpath({ name, subpath, matrix, paint }) {
  return makeGroupFromSubpaths({ name, subpaths: [subpath], matrix, paint });
}

function makeGroupFromSubpaths({ name, subpaths, matrix, paint }) {
  const transformedPaths = subpaths.map((subpath) => transformSubpath(subpath, matrix));
  const items = transformedPaths.map(makeBezierPath);

  if (paint.fill) {
    items.push({
      ty: "fl",
      c: staticVec(colorHexToLottieRGBA(paint.fill)),
      o: staticValue(paint.fillOpacity),
      r: paint.fillRule === "evenodd" ? 2 : 1,
      nm: "Fill",
    });
  }

  if (paint.stroke && paint.strokeWidth > 0) {
    items.push({
      ty: "st",
      c: staticVec(colorHexToLottieRGBA(paint.stroke)),
      o: staticValue(paint.strokeOpacity),
      w: staticValue(Math.max(1, round(paint.strokeWidth))),
      lc: 2,
      lj: 2,
      ml: 4,
      nm: "Stroke",
    });
  }

  items.push({
    ty: "tr",
    p: staticVec([0, 0]),
    a: staticVec([0, 0]),
    s: staticVec([100, 100]),
    r: staticValue(0),
    o: staticValue(100),
    sk: staticValue(0),
    sa: staticValue(0),
    nm: "Transform",
  });

  return { ty: "gr", it: items, nm: name };
}

function buildFitMatrix(viewBox, fit = 462) {
  const [minX, minY, width, height] = viewBox;
  const scale = fit / Math.max(width, height);
  const offsetX = CANVAS.cx - (minX + width / 2) * scale;
  const offsetY = CANVAS.cy - (minY + height / 2) * scale;
  return [scale, 0, 0, scale, offsetX, offsetY];
}

export function parseSvgToLottieShapeGroups(svgInput, options = {}) {
  const svg = cleanSvg(svgInput, options);
  const rootMatch = /^<svg\b([^>]*)>/i.exec(svg);
  const rootAttrs = parseAttrs(rootMatch?.[1] || "");
  const rootMatrix = buildFitMatrix(parseViewBox(svg, rootAttrs), pickInt(options.fit, 360, 640, 462));
  const shapeLimit = pickInt(options.maxShapes, 40, MAX_SHAPES, MAX_SHAPES);
  const groups = [];
  const stack = [{
    matrix: rootMatrix,
    fill: rootAttrs.fill ?? DEFAULT_FILL,
    stroke: rootAttrs.stroke ?? null,
    strokeWidth: rootAttrs["stroke-width"] ?? 0,
    opacity: rootAttrs.opacity ?? 100,
    fillOpacity: rootAttrs["fill-opacity"] ?? 100,
    strokeOpacity: rootAttrs["stroke-opacity"] ?? 100,
    fillRule: rootAttrs["fill-rule"] ?? "nonzero",
    clipRule: rootAttrs["clip-rule"] ?? "nonzero",
    skip: false,
  }];
  const tagRe = /<\/?([a-zA-Z][:\w-]*)([^>]*)>/g;
  let match = null;
  let shapeIndex = 0;

  while ((match = tagRe.exec(svg)) !== null && groups.length < shapeLimit) {
    const full = match[0];
    const tag = match[1].toLowerCase();
    const rawAttrs = match[2] || "";

    if (tag === "svg") continue;

    if (full.startsWith("</")) {
      if (["g", "defs", "symbol", "mask", "clippath", "filter", "lineargradient", "radialgradient"].includes(tag) && stack.length > 1) stack.pop();
      continue;
    }

    const attrs = parseAttrs(rawAttrs);
    const parent = stack[stack.length - 1];
    const matrix = attrs.transform ? multiplyMatrix(parent.matrix, parseTransform(attrs.transform)) : parent.matrix;
    const inherited = {
      ...parent,
      fill: attrs.fill ?? parent.fill,
      stroke: attrs.stroke ?? parent.stroke,
      strokeWidth: attrs["stroke-width"] ?? parent.strokeWidth,
      opacity: attrs.opacity ?? parent.opacity,
      fillOpacity: attrs["fill-opacity"] ?? parent.fillOpacity,
      strokeOpacity: attrs["stroke-opacity"] ?? parent.strokeOpacity,
      fillRule: attrs["fill-rule"] ?? parent.fillRule,
      clipRule: attrs["clip-rule"] ?? parent.clipRule,
      matrix,
      skip: parent.skip || ["defs", "symbol", "mask", "clippath", "filter", "lineargradient", "radialgradient"].includes(tag),
    };

    if (["g", "defs", "symbol", "mask", "clippath", "filter", "lineargradient", "radialgradient"].includes(tag) && !full.endsWith("/>")) {
      stack.push(inherited);
      continue;
    }

    if (parent.skip || ["defs", "clippath", "mask", "filter", "lineargradient", "radialgradient", "style"].includes(tag)) {
      continue;
    }

    const paint = getPaint(attrs, parent);
    let subpaths = [];

    if (tag === "path" && attrs.d) {
      subpaths = pathToSubpaths(attrs.d);
    } else if (tag === "rect") {
      subpaths = rectToSubpath(attrs);
    } else if (tag === "circle") {
      const cx = parseNumber(attrs.cx, 0);
      const cy = parseNumber(attrs.cy, 0);
      const r = parseNumber(attrs.r, 0);
      subpaths = ellipseToSubpath({ cx, cy, rx: r, ry: r });
    } else if (tag === "ellipse") {
      const cx = parseNumber(attrs.cx, 0);
      const cy = parseNumber(attrs.cy, 0);
      const rx = parseNumber(attrs.rx, 0);
      const ry = parseNumber(attrs.ry, 0);
      subpaths = ellipseToSubpath({ cx, cy, rx, ry });
    } else if (tag === "polygon" || tag === "polyline") {
      const nums = String(attrs.points || "").trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
      const points = [];
      for (let i = 0; i < nums.length - 1; i += 2) points.push({ p: [nums[i], nums[i + 1]], i: [0, 0], o: [0, 0] });
      if (points.length >= 2) subpaths = [{ closed: tag === "polygon", points }];
    } else if (tag === "line") {
      subpaths = [{
        closed: false,
        points: [
          { p: [parseNumber(attrs.x1, 0), parseNumber(attrs.y1, 0)], i: [0, 0], o: [0, 0] },
          { p: [parseNumber(attrs.x2, 0), parseNumber(attrs.y2, 0)], i: [0, 0], o: [0, 0] },
        ],
      }];
    }

    if (subpaths.length > 0 && groups.length < shapeLimit && (paint.fill || paint.stroke)) {
      shapeIndex += 1;
      groups.push(makeGroupFromSubpaths({
        name: `${attrs.id || attrs["inkscape:label"] || tag}_${shapeIndex}`,
        subpaths,
        matrix,
        paint,
      }));
    }
  }

  if (groups.length === 0) {
    throw Object.assign(new Error("No supported SVG vector shapes found"), { statusCode: 422 });
  }

  return {
    groups,
    metadata: {
      shapeGroups: groups.length,
      truncated: groups.length >= shapeLimit,
    },
  };
}

function bboxFromTransformedPath(path) {
  const xs = [];
  const ys = [];

  for (let i = 0; i < path.vertices.length; i += 1) {
    const v = path.vertices[i];
    const inTangent = path.inTangents[i] || [0, 0];
    const outTangent = path.outTangents[i] || [0, 0];
    xs.push(v[0], v[0] + inTangent[0], v[0] + outTangent[0]);
    ys.push(v[1], v[1] + inTangent[1], v[1] + outTangent[1]);
  }

  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}

function unionBbox(a, b) {
  if (!a) return b;
  if (!b) return a;
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

function inflateBbox(bbox, amount) {
  return {
    minX: bbox.minX - amount,
    minY: bbox.minY - amount,
    maxX: bbox.maxX + amount,
    maxY: bbox.maxY + amount,
  };
}

function bboxesOverlap(a, b) {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

function bboxMetrics(bbox) {
  const width = Math.max(1, bbox.maxX - bbox.minX);
  const height = Math.max(1, bbox.maxY - bbox.minY);
  return {
    width,
    height,
    area: width * height,
    cx: (bbox.minX + bbox.maxX) / 2,
    cy: (bbox.minY + bbox.maxY) / 2,
  };
}

function cloneWithPathOffset(value, dx, dy) {
  if (Array.isArray(value)) {
    return value.map((item) => cloneWithPathOffset(item, dx, dy));
  }

  if (!isObject(value)) {
    return value;
  }

  const copy = {};

  for (const [key, nested] of Object.entries(value)) {
    copy[key] = cloneWithPathOffset(nested, dx, dy);
  }

  if (value.ty === "sh" && Array.isArray(value.ks?.k?.v)) {
    copy.ks = {
      ...copy.ks,
      k: {
        ...copy.ks.k,
        v: value.ks.k.v.map(([x, y]) => [round(x + dx), round(y + dy)]),
      },
    };
  }

  return copy;
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function shapePathMetrics(groups) {
  const xs = [];
  const ys = [];

  function visit(value) {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }

    if (!isObject(value)) return;

    if (value.ty === "sh" && Array.isArray(value.ks?.k?.v)) {
      for (const [x, y] of value.ks.k.v) {
        xs.push(Number(x));
        ys.push(Number(y));
      }
    }

    for (const nested of Object.values(value)) visit(nested);
  }

  visit(groups);

  if (xs.length === 0 || ys.length === 0) {
    return { minX: -120, maxX: 120, minY: -120, maxY: 120, cx: 0, cy: 0, width: 240, height: 240 };
  }

  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  return {
    minX,
    maxX,
    minY,
    maxY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

function groupPathMetrics(group) {
  return shapePathMetrics([group]);
}

function splitTopCurlGroups(groups) {
  const selected = [];
  const base = [];

  for (const group of groups) {
    const metrics = groupPathMetrics(group);
    const upperRoll = metrics.minY < -55
      && metrics.maxX > 38
      && metrics.cx > 8
      && metrics.width < 130
      && metrics.height < 125
      && metrics.maxY < 28;
    const isTopCurl = upperRoll;

    if (isTopCurl) selected.push(group);
    else base.push(group);
  }

  if (selected.length < 6) {
    return {
      base: groups,
      curl: [],
      hinge: [38, -60],
      metrics: shapePathMetrics(groups),
    };
  }

  const metrics = shapePathMetrics(selected);
  const upperSelected = selected.filter((group) => {
    const groupMetrics = groupPathMetrics(group);
    return groupMetrics.minY < -55 && groupMetrics.maxY < 28;
  });
  const hingeMetrics = upperSelected.length > 0 ? shapePathMetrics(upperSelected) : metrics;
  return {
    base,
    curl: selected,
    hinge: [
      round(hingeMetrics.minX + hingeMetrics.width * 0.48, 2),
      round(hingeMetrics.minY + hingeMetrics.height * 0.26, 2),
    ],
    metrics,
  };
}

function animatedShapePathKeyframes(paths) {
  const keyframes = paths.map((entry, index) => {
    const isLast = index === paths.length - 1;
    const frame = {
      t: entry.t,
      s: [entry.path],
    };

    if (!isLast) {
      frame.e = [paths[index + 1].path];
      frame.i = { x: [0.45], y: [1] };
      frame.o = { x: [0.55], y: [0] };
    } else {
      frame.h = 1;
    }

    return frame;
  });

  return { a: 1, k: keyframes };
}

function deformPointForRoll(point, metrics, amount, pinch) {
  const [x, y] = point;
  const halfWidth = Math.max(1, metrics.width / 2);
  const halfHeight = Math.max(1, metrics.height / 2);
  const nx = Math.max(-1, Math.min(1, (x - metrics.cx) / halfWidth));
  const ny = Math.max(-1, Math.min(1, (y - metrics.cy) / halfHeight));
  const edge = Math.abs(nx);
  const side = Math.sign(nx) || 1;
  const bend = Math.sin(edge * Math.PI);
  const curl = Math.pow(edge, 1.7);
  const squeeze = 1 - pinch * (0.42 + edge * 0.46);
  const twist = amount * 14 * bend * (0.35 + Math.abs(ny) * 0.45);
  const curledEdgeLift = amount * side * curl * 20;

  return [
    round(metrics.cx + (x - metrics.cx) * squeeze + amount * side * curl * -12, 2),
    round(y + twist + curledEdgeLift, 2),
  ];
}

function deformVectorForRoll(vector, amount, pinch) {
  const [x, y] = vector;
  const squeeze = 1 - pinch * 0.52;
  return [
    round(x * squeeze, 2),
    round(y + amount * Math.sign(x || 1) * Math.min(8, Math.abs(x) * 0.08), 2),
  ];
}

function deformShapePath(path, metrics, amount, pinch) {
  return {
    c: Boolean(path.c),
    v: path.v.map((point) => deformPointForRoll(point, metrics, amount, pinch)),
    i: path.i.map((vector) => deformVectorForRoll(vector, amount, pinch)),
    o: path.o.map((vector) => deformVectorForRoll(vector, amount, pinch)),
  };
}

function smoothStep(min, max, value) {
  const t = Math.max(0, Math.min(1, (value - min) / Math.max(0.0001, max - min)));
  return t * t * (3 - 2 * t);
}

function edgeCurlInfluence(point, metrics, edge = "right") {
  const [x, y] = point;
  const halfWidth = Math.max(1, metrics.width / 2);
  const halfHeight = Math.max(1, metrics.height / 2);
  const nx = Math.max(-1, Math.min(1, (x - metrics.cx) / halfWidth));
  const ny = Math.max(-1, Math.min(1, (y - metrics.cy) / halfHeight));

  if (edge === "top_right") {
    const topBand = smoothStep(0.02, 0.88, -ny);
    const rightBand = smoothStep(-0.22, 0.82, nx);

    return {
      nx,
      ny,
      edgeAmount: topBand * (0.18 + rightBand * 0.82),
      verticalCenter: Math.sin((Math.max(-1, Math.min(1, ny)) + 1) * Math.PI * 0.5),
      horizontalCenter: Math.sin((Math.max(-1, Math.min(1, nx)) + 1) * Math.PI * 0.5),
      cornerAmount: rightBand,
      edgeSign: 1,
    };
  }

  const axis = edge === "left" ? -nx : edge === "top" ? -ny : edge === "bottom" ? ny : nx;
  const edgeAmount = smoothStep(0.08, 0.86, axis);
  const verticalCenter = Math.sin((Math.max(-1, Math.min(1, ny)) + 1) * Math.PI * 0.5);
  const horizontalCenter = Math.sin((Math.max(-1, Math.min(1, nx)) + 1) * Math.PI * 0.5);

  return {
    nx,
    ny,
    edgeAmount,
    verticalCenter,
    horizontalCenter,
    edgeSign: edge === "left" || edge === "top" ? -1 : 1,
  };
}

function deformPointForEdgeCurl(point, metrics, amount, curl, edge = "right") {
  const [x, y] = point;
  const influence = edgeCurlInfluence(point, metrics, edge);

  if (influence.edgeAmount <= 0.001) return [round(x, 2), round(y, 2)];

  if (edge === "top_right") {
    const flap = Math.pow(influence.edgeAmount, 1.58);
    const corner = influence.cornerAmount ?? 0;
    const foldIn = amount * curl * flap;
    const xCurl = -foldIn * (20 + corner * 44) + foldIn * influence.horizontalCenter * 5;
    const yCurl = foldIn * (18 + corner * 36) + Math.abs(amount) * curl * flap * influence.nx * 7;
    const tuckedRim = -Math.abs(amount) * curl * flap * corner * 9;

    return [
      round(x + xCurl, 2),
      round(y + yCurl + tuckedRim, 2),
    ];
  }

  if (edge === "top" || edge === "bottom") {
    const flap = Math.pow(influence.edgeAmount, 1.7);
    const direction = edge === "top" ? 1 : -1;
    const foldIn = amount * curl * flap;
    const centerWeight = 0.45 + influence.horizontalCenter * 0.65;
    const horizontalWave = Math.sin((influence.nx + 1) * Math.PI);
    const yPull = direction * foldIn * (26 + centerWeight * 26);
    const xCurl = foldIn * (influence.nx * 20 + horizontalWave * 10);
    const rimTuck = -direction * Math.abs(amount) * curl * flap * 8 * Math.sign(influence.nx || 1);

    return [
      round(x + xCurl, 2),
      round(y + yPull + rimTuck, 2),
    ];
  }

  const flap = Math.pow(influence.edgeAmount, 1.55);
  const hinge = smoothStep(-0.15, 0.5, edge === "left" ? -influence.nx : influence.nx);
  const wave = Math.sin((influence.ny + 1) * Math.PI);
  const foldIn = amount * curl * flap;
  const hingeLift = amount * hinge * 8;
  const xPull = -influence.edgeSign * foldIn * (38 + influence.verticalCenter * 22);
  const yCurl = foldIn * (influence.ny * 30 + wave * 10) + hingeLift;
  const paperThicknessHint = amount * flap * influence.edgeSign * influence.ny * 7;

  return [
    round(x + xPull + paperThicknessHint, 2),
    round(y + yCurl, 2),
  ];
}

function deformVectorForEdgeCurl(vector, anchorPoint, metrics, amount, curl, edge = "right") {
  const [x, y] = vector;
  const influence = edgeCurlInfluence(anchorPoint, metrics, edge);
  const flap = Math.pow(influence.edgeAmount, 1.35);

  if (edge === "top_right") {
    const corner = influence.cornerAmount ?? 0;
    const squeeze = 1 - Math.abs(amount) * curl * flap * (0.18 + corner * 0.18);
    const shear = amount * curl * flap * (0.12 + corner * 0.12);

    return [
      round(x * squeeze + y * shear, 2),
      round(y * squeeze - x * shear, 2),
    ];
  }

  if (edge === "top" || edge === "bottom") {
    const squeeze = 1 - Math.abs(amount) * curl * flap * 0.28;
    const shear = amount * curl * flap * 0.16;

    return [
      round(x + y * shear, 2),
      round(y * squeeze - x * shear, 2),
    ];
  }

  const squeeze = 1 - Math.abs(amount) * curl * flap * 0.32;
  const shear = amount * curl * flap * 0.18;

  return [
    round(x * squeeze - y * shear, 2),
    round(y + x * shear, 2),
  ];
}

function deformShapePathForEdgeCurl(path, metrics, amount, curl, edge = "right") {
  return {
    c: Boolean(path.c),
    v: path.v.map((point) => deformPointForEdgeCurl(point, metrics, amount, curl, edge)),
    i: path.i.map((vector, index) => deformVectorForEdgeCurl(vector, path.v[index] || [metrics.cx, metrics.cy], metrics, amount, curl, edge)),
    o: path.o.map((vector, index) => deformVectorForEdgeCurl(vector, path.v[index] || [metrics.cx, metrics.cy], metrics, amount, curl, edge)),
  };
}

function gaussianInfluence(point, center, radiusX, radiusY) {
  const dx = (point[0] - center[0]) / Math.max(1, radiusX);
  const dy = (point[1] - center[1]) / Math.max(1, radiusY);
  return Math.exp(-(dx * dx + dy * dy) * 1.35);
}

function deformPointForOrganicWarp(point, metrics, p) {
  const [x, y] = point;
  const nx = (x - metrics.cx) / Math.max(1, metrics.width / 2);
  const ny = (y - metrics.cy) / Math.max(1, metrics.height / 2);
  const top = smoothStep(-0.1, -0.85, ny);
  const bottom = smoothStep(0.05, 0.95, ny);
  const right = smoothStep(0.0, 0.95, nx);
  const left = smoothStep(0.0, 0.95, -nx);
  const breathe = wave(p, 1, 0.15);
  const wave2 = wave(p, 2, 0.5);
  const wave3 = wave(p, 3, -0.2);
  const upperRight = gaussianInfluence(point, [
    metrics.cx + metrics.width * 0.35,
    metrics.cy - metrics.height * 0.18,
  ], metrics.width * 0.32, metrics.height * 0.36);
  const upperLeft = gaussianInfluence(point, [
    metrics.cx - metrics.width * 0.35,
    metrics.cy - metrics.height * 0.18,
  ], metrics.width * 0.32, metrics.height * 0.36);
  const center = gaussianInfluence(point, [metrics.cx, metrics.cy], metrics.width * 0.5, metrics.height * 0.5);

  const dx = (
    top * 4.5 * breathe
    + upperRight * (9 * wave2 + 2 * wave3)
    - upperLeft * (3.5 * wave2)
    + bottom * -2.4 * breathe
    + center * 1.4 * wave(p, 1, 1.1)
  );
  const dy = (
    center * -3.8 * breathe
    + upperRight * -5.5 * pulse01(p, 2, 0.2)
    + upperLeft * 1.8 * wave2
    + bottom * 3.2 * breathe
    + Math.abs(nx) * 1.4 * wave3
  );

  const squashX = 1 + 0.018 * breathe * (1 - Math.min(1, Math.abs(ny)));
  const squashY = 1 - 0.018 * breathe * (1 - Math.min(1, Math.abs(nx)));

  return [
    round(metrics.cx + (x - metrics.cx) * squashX + dx, 2),
    round(metrics.cy + (y - metrics.cy) * squashY + dy, 2),
  ];
}

function deformVectorForOrganicWarp(vector, anchorPoint, metrics, p) {
  const warpedAnchor = deformPointForOrganicWarp(anchorPoint, metrics, p);
  const warpedTip = deformPointForOrganicWarp([anchorPoint[0] + vector[0], anchorPoint[1] + vector[1]], metrics, p);
  return [
    round(warpedTip[0] - warpedAnchor[0], 2),
    round(warpedTip[1] - warpedAnchor[1], 2),
  ];
}

function deformShapePathForOrganicWarp(path, metrics, p) {
  return {
    c: Boolean(path.c),
    v: path.v.map((point) => deformPointForOrganicWarp(point, metrics, p)),
    i: path.i.map((vector, index) => deformVectorForOrganicWarp(vector, path.v[index] || [metrics.cx, metrics.cy], metrics, p)),
    o: path.o.map((vector, index) => deformVectorForOrganicWarp(vector, path.v[index] || [metrics.cx, metrics.cy], metrics, p)),
  };
}

function applyRollUnrollPathMorph(layer, duration) {
  const metrics = shapePathMetrics(layer.shapes);
  const frames = [
    { t: 0, amount: 0, pinch: 0 },
    { t: Math.floor(duration * 0.22), amount: 1, pinch: 0.48 },
    { t: Math.floor(duration * 0.44), amount: 0.2, pinch: 0.16 },
    { t: Math.floor(duration * 0.68), amount: -0.9, pinch: 0.42 },
    { t: Math.floor(duration * 0.84), amount: -0.2, pinch: 0.14 },
    { t: duration, amount: 0, pinch: 0 },
  ];

  function visit(value) {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }

    if (!isObject(value)) return;

    if (value.ty === "sh" && Array.isArray(value.ks?.k?.v)) {
      const basePath = cloneJson(value.ks.k);
      value.ks = animatedShapePathKeyframes(frames.map((frame) => ({
        t: frame.t,
        path: frame.amount === 0 && frame.pinch === 0
          ? cloneJson(basePath)
          : deformShapePath(basePath, metrics, frame.amount, frame.pinch),
      })));
      return;
    }

    for (const nested of Object.values(value)) visit(nested);
  }

  visit(layer.shapes);
  layer.ks.s = animatedValue([
    { t: 0, v: [100, 100] },
    { t: Math.floor(duration * 0.22), v: [92, 105] },
    { t: Math.floor(duration * 0.44), v: [101, 99] },
    { t: Math.floor(duration * 0.68), v: [94, 104] },
    { t: duration, v: [100, 100] },
  ]);
  layer.ks.r = animatedValue([
    { t: 0, v: -5 },
    { t: Math.floor(duration * 0.22), v: 6 },
    { t: Math.floor(duration * 0.44), v: -2 },
    { t: Math.floor(duration * 0.68), v: 5 },
    { t: duration, v: -5 },
  ]);
  layer.ks.p = animatedValue([
    { t: 0, v: [CANVAS.cx, CANVAS.cy + 2] },
    { t: Math.floor(duration * 0.22), v: [CANVAS.cx - 3, CANVAS.cy - 12] },
    { t: Math.floor(duration * 0.44), v: [CANVAS.cx + 5, CANVAS.cy + 1] },
    { t: Math.floor(duration * 0.68), v: [CANVAS.cx + 1, CANVAS.cy - 10] },
    { t: duration, v: [CANVAS.cx, CANVAS.cy + 2] },
  ]);
}

function applyEdgeCurlWavePathMorph(layer, duration, options = {}) {
  const metrics = shapePathMetrics(layer.shapes);
  const edge = ["left", "right", "top", "bottom", "top_right"].includes(options.edge) ? options.edge : "right";
  const frames = [
    { t: 0, amount: 0, curl: 0 },
    { t: Math.floor(duration * 0.16), amount: 0.95, curl: 1 },
    { t: Math.floor(duration * 0.32), amount: -0.28, curl: 0.72 },
    { t: Math.floor(duration * 0.48), amount: 0.78, curl: 0.9 },
    { t: Math.floor(duration * 0.66), amount: -0.18, curl: 0.54 },
    { t: Math.floor(duration * 0.82), amount: 0.22, curl: 0.34 },
    { t: duration, amount: 0, curl: 0 },
  ];

  function visit(value) {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }

    if (!isObject(value)) return;

    if (value.ty === "sh" && Array.isArray(value.ks?.k?.v)) {
      const basePath = cloneJson(value.ks.k);
      value.ks = animatedShapePathKeyframes(frames.map((frame) => ({
        t: frame.t,
        path: frame.amount === 0 && frame.curl === 0
          ? cloneJson(basePath)
          : deformShapePathForEdgeCurl(basePath, metrics, frame.amount, frame.curl, edge),
      })));
      return;
    }

    for (const nested of Object.values(value)) visit(nested);
  }

  visit(layer.shapes);
  layer.ks.p = animatedValue([
    { t: 0, v: [CANVAS.cx, CANVAS.cy + 2] },
    { t: Math.floor(duration * 0.16), v: [CANVAS.cx - 2, CANVAS.cy - 4] },
    { t: Math.floor(duration * 0.32), v: [CANVAS.cx + 1, CANVAS.cy + 1] },
    { t: Math.floor(duration * 0.48), v: [CANVAS.cx - 1, CANVAS.cy - 3] },
    { t: duration, v: [CANVAS.cx, CANVAS.cy + 2] },
  ]);
  layer.ks.s = animatedValue([
    { t: 0, v: [100, 100] },
    { t: Math.floor(duration * 0.16), v: [99, 101] },
    { t: Math.floor(duration * 0.32), v: [100, 100] },
    { t: Math.floor(duration * 0.48), v: [99.5, 100.5] },
    { t: duration, v: [100, 100] },
  ]);
  layer.ks.r = animatedValue([
    { t: 0, v: -2 },
    { t: Math.floor(duration * 0.16), v: 2.5 },
    { t: Math.floor(duration * 0.32), v: -1 },
    { t: Math.floor(duration * 0.48), v: 1.5 },
    { t: duration, v: -2 },
  ]);
}

function applyEdgeCurlPathMorphOnly(layer, duration, edge = "top_right") {
  const metrics = shapePathMetrics(layer.shapes);
  const frames = [
    { t: 0, amount: 0, curl: 0 },
    { t: Math.floor(duration * 0.18), amount: 0.9, curl: 1 },
    { t: Math.floor(duration * 0.34), amount: -0.18, curl: 0.55 },
    { t: Math.floor(duration * 0.52), amount: 0.55, curl: 0.82 },
    { t: Math.floor(duration * 0.72), amount: -0.1, curl: 0.38 },
    { t: duration, amount: 0, curl: 0 },
  ];

  function visit(value) {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }

    if (!isObject(value)) return;

    if (value.ty === "sh" && Array.isArray(value.ks?.k?.v)) {
      const basePath = cloneJson(value.ks.k);
      value.ks = animatedShapePathKeyframes(frames.map((frame) => ({
        t: frame.t,
        path: frame.amount === 0 && frame.curl === 0
          ? cloneJson(basePath)
          : deformShapePathForEdgeCurl(basePath, metrics, frame.amount, frame.curl, edge),
      })));
      return;
    }

    for (const nested of Object.values(value)) visit(nested);
  }

  visit(layer.shapes);
}

function applyOrganicWarpPathMorph(layer, duration) {
  const metrics = shapePathMetrics(layer.shapes);
  const frames = smoothLoopSamples(duration, 12);

  function visit(value) {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }

    if (!isObject(value)) return;

    if (value.ty === "sh" && Array.isArray(value.ks?.k?.v)) {
      const basePath = cloneJson(value.ks.k);
      value.ks = animatedShapePathKeyframes(frames.map((frame) => ({
        t: frame.t,
        path: frame.t === 0 || frame.t === duration
          ? cloneJson(basePath)
          : deformShapePathForOrganicWarp(basePath, metrics, frame.p),
      })));
      return;
    }

    for (const nested of Object.values(value)) visit(nested);
  }

  visit(layer.shapes);
  layer.ks.p = smoothLoopValue(duration, (p) => [
    round(CANVAS.cx + 1.8 * wave(p, 1, 0.3), 2),
    round(CANVAS.cy - 3.4 * wave(p, 1, 0.05), 2),
  ], 12);
  layer.ks.s = smoothLoopValue(duration, (p) => [
    round(100 + 1.4 * wave(p, 1, 0.2), 2),
    round(100 - 1.2 * wave(p, 1, 0.2), 2),
  ], 12);
  layer.ks.r = smoothLoopValue(duration, (p) => round(1.2 * wave(p, 1, 0.6), 2), 12);
}

function topCurlFlapTransform(duration, hinge) {
  const position = [CANVAS.cx + hinge[0], CANVAS.cy + hinge[1]];

  return {
    anchor: hinge,
    position: animatedValue([
      { t: 0, v: position },
      { t: Math.floor(duration * 0.18), v: [position[0] + 3, position[1] - 4] },
      { t: Math.floor(duration * 0.34), v: [position[0] - 2, position[1] + 3] },
      { t: Math.floor(duration * 0.52), v: [position[0] + 2, position[1] - 2] },
      { t: Math.floor(duration * 0.72), v: [position[0] - 1, position[1] + 1] },
      { t: duration, v: position },
    ]),
    scale: animatedValue([
      { t: 0, v: [100, 100] },
      { t: Math.floor(duration * 0.18), v: [128, 84] },
      { t: Math.floor(duration * 0.34), v: [82, 116] },
      { t: Math.floor(duration * 0.52), v: [114, 92] },
      { t: Math.floor(duration * 0.72), v: [96, 104] },
      { t: duration, v: [100, 100] },
    ]),
    rotation: animatedValue([
      { t: 0, v: 0 },
      { t: Math.floor(duration * 0.18), v: -8 },
      { t: Math.floor(duration * 0.34), v: 10 },
      { t: Math.floor(duration * 0.52), v: -5 },
      { t: Math.floor(duration * 0.72), v: 3 },
      { t: duration, v: 0 },
    ]),
  };
}

function parseSvgToLottieItems(svgInput, options = {}) {
  const svg = cleanSvg(svgInput, options);
  const rootMatch = /^<svg\b([^>]*)>/i.exec(svg);
  const rootAttrs = parseAttrs(rootMatch?.[1] || "");
  const rootMatrix = buildFitMatrix(parseViewBox(svg, rootAttrs), pickInt(options.fit, 360, 640, 462));
  const shapeLimit = pickInt(options.maxShapes, 40, MAX_SHAPES, MAX_SHAPES);
  const items = [];
  const stack = [{
    matrix: rootMatrix,
    fill: rootAttrs.fill ?? DEFAULT_FILL,
    stroke: rootAttrs.stroke ?? null,
    strokeWidth: rootAttrs["stroke-width"] ?? 0,
    opacity: rootAttrs.opacity ?? 100,
    fillOpacity: rootAttrs["fill-opacity"] ?? 100,
    strokeOpacity: rootAttrs["stroke-opacity"] ?? 100,
    fillRule: rootAttrs["fill-rule"] ?? "nonzero",
    clipRule: rootAttrs["clip-rule"] ?? "nonzero",
    skip: false,
    nameHint: "",
  }];
  const tagRe = /<\/?([a-zA-Z][:\w-]*)([^>]*)>/g;
  let match = null;
  let shapeIndex = 0;

  while ((match = tagRe.exec(svg)) !== null && items.length < shapeLimit) {
    const full = match[0];
    const tag = match[1].toLowerCase();
    const rawAttrs = match[2] || "";

    if (tag === "svg") continue;

    if (full.startsWith("</")) {
      if (["g", "defs", "symbol", "mask", "clippath", "filter", "lineargradient", "radialgradient"].includes(tag) && stack.length > 1) stack.pop();
      continue;
    }

    const attrs = parseAttrs(rawAttrs);
    const parent = stack[stack.length - 1];
    const matrix = attrs.transform ? multiplyMatrix(parent.matrix, parseTransform(attrs.transform)) : parent.matrix;
    const nameHint = [parent.nameHint, attrs.id, attrs.class, attrs["inkscape:label"]].filter(Boolean).join(" ").toLowerCase();
    const inherited = {
      ...parent,
      fill: attrs.fill ?? parent.fill,
      stroke: attrs.stroke ?? parent.stroke,
      strokeWidth: attrs["stroke-width"] ?? parent.strokeWidth,
      opacity: attrs.opacity ?? parent.opacity,
      fillOpacity: attrs["fill-opacity"] ?? parent.fillOpacity,
      strokeOpacity: attrs["stroke-opacity"] ?? parent.strokeOpacity,
      fillRule: attrs["fill-rule"] ?? parent.fillRule,
      clipRule: attrs["clip-rule"] ?? parent.clipRule,
      matrix,
      skip: parent.skip || ["defs", "symbol", "mask", "clippath", "filter", "lineargradient", "radialgradient"].includes(tag),
      nameHint,
    };

    if (["g", "defs", "symbol", "mask", "clippath", "filter", "lineargradient", "radialgradient"].includes(tag) && !full.endsWith("/>")) {
      stack.push(inherited);
      continue;
    }

    if (parent.skip || ["defs", "clippath", "mask", "filter", "lineargradient", "radialgradient", "style"].includes(tag)) {
      continue;
    }

    const paint = getPaint(attrs, parent);
    let subpaths = [];

    if (tag === "path" && attrs.d) {
      subpaths = pathToSubpaths(attrs.d);
    } else if (tag === "rect") {
      subpaths = rectToSubpath(attrs);
    } else if (tag === "circle") {
      const cx = parseNumber(attrs.cx, 0);
      const cy = parseNumber(attrs.cy, 0);
      const r = parseNumber(attrs.r, 0);
      subpaths = ellipseToSubpath({ cx, cy, rx: r, ry: r });
    } else if (tag === "ellipse") {
      const cx = parseNumber(attrs.cx, 0);
      const cy = parseNumber(attrs.cy, 0);
      const rx = parseNumber(attrs.rx, 0);
      const ry = parseNumber(attrs.ry, 0);
      subpaths = ellipseToSubpath({ cx, cy, rx, ry });
    } else if (tag === "polygon" || tag === "polyline") {
      const nums = String(attrs.points || "").trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
      const points = [];
      for (let i = 0; i < nums.length - 1; i += 2) points.push({ p: [nums[i], nums[i + 1]], i: [0, 0], o: [0, 0] });
      if (points.length >= 2) subpaths = [{ closed: tag === "polygon", points }];
    } else if (tag === "line") {
      subpaths = [{
        closed: false,
        points: [
          { p: [parseNumber(attrs.x1, 0), parseNumber(attrs.y1, 0)], i: [0, 0], o: [0, 0] },
          { p: [parseNumber(attrs.x2, 0), parseNumber(attrs.y2, 0)], i: [0, 0], o: [0, 0] },
        ],
      }];
    }

    if (subpaths.length > 0 && items.length < shapeLimit && (paint.fill || paint.stroke)) {
      shapeIndex += 1;
      const transformedPaths = subpaths.map((subpath) => transformSubpath(subpath, matrix));
      const bbox = transformedPaths.reduce((acc, transformed) => unionBbox(acc, bboxFromTransformedPath(transformed)), null);
      const group = makeGroupFromSubpaths({
        name: `${attrs.id || attrs["inkscape:label"] || tag}_${shapeIndex}`,
        subpaths,
        matrix,
        paint,
      });
      items.push({
        group,
        bbox,
        nameHint,
      });
    }
  }

  if (items.length === 0) {
    throw Object.assign(new Error("No supported SVG vector shapes found"), { statusCode: 422 });
  }

  return items;
}

function clusterSvgItems(items, margin = 12) {
  const clusters = [];

  for (const item of items) {
    let target = null;

    for (const cluster of clusters) {
      if (bboxesOverlap(inflateBbox(cluster.bbox, margin), inflateBbox(item.bbox, margin))) {
        target = cluster;
        break;
      }
    }

    if (!target) {
      target = { items: [], bbox: null, nameHint: "" };
      clusters.push(target);
    }

    target.items.push(item);
    target.bbox = unionBbox(target.bbox, item.bbox);
    target.nameHint = `${target.nameHint} ${item.nameHint}`.trim();
  }

  let merged = true;

  while (merged) {
    merged = false;
    for (let i = 0; i < clusters.length; i += 1) {
      for (let j = i + 1; j < clusters.length; j += 1) {
        if (bboxesOverlap(inflateBbox(clusters[i].bbox, margin), inflateBbox(clusters[j].bbox, margin))) {
          clusters[i].items.push(...clusters[j].items);
          clusters[i].bbox = unionBbox(clusters[i].bbox, clusters[j].bbox);
          clusters[i].nameHint = `${clusters[i].nameHint} ${clusters[j].nameHint}`.trim();
          clusters.splice(j, 1);
          merged = true;
          break;
        }
      }
      if (merged) break;
    }
  }

  return clusters.map((cluster) => ({
    ...cluster,
    metrics: bboxMetrics(cluster.bbox),
  }));
}

function semanticRole(nameHint) {
  const name = String(nameHint || "").toLowerCase();

  if (/(left[-_\s]?arm|arm[-_\s]?left|larm)/.test(name)) return "left_arm";
  if (/(right[-_\s]?arm|arm[-_\s]?right|rarm)/.test(name)) return "right_arm";
  if (/(left[-_\s]?leg|leg[-_\s]?left|lleg)/.test(name)) return "left_leg";
  if (/(right[-_\s]?leg|leg[-_\s]?right|rleg)/.test(name)) return "right_leg";
  if (/(eyes?|pupil|brow)/.test(name)) return "eyes";
  if (/(mouth|smile|teeth|tongue)/.test(name)) return "mouth";
  if (/head|face/.test(name)) return "head";
  if (/body|torso|belly/.test(name)) return "body";
  if (/tail/.test(name)) return "tail";
  if (/prop|hat|cap|item/.test(name)) return "prop";

  return "";
}

const GRID_ROLES = [
  ["head", "eyes", "mouth"],
  ["left_arm", "body", "right_arm"],
  ["left_leg", "right_leg", "tail"],
];

function gridRole(cluster, bounds) {
  const width = Math.max(1, bounds.maxX - bounds.minX);
  const height = Math.max(1, bounds.maxY - bounds.minY);
  const col = Math.max(0, Math.min(2, Math.floor(((cluster.metrics.cx - bounds.minX) / width) * 3)));
  const row = Math.max(0, Math.min(2, Math.floor(((cluster.metrics.cy - bounds.minY) / height) * 3)));
  return GRID_ROLES[row][col];
}

function assignRigRoles(clusters) {
  const bounds = clusters.reduce((acc, cluster) => unionBbox(acc, cluster.bbox), null);
  const used = new Set();
  const assigned = [];

  for (const cluster of clusters) {
    const role = semanticRole(cluster.nameHint);
    if (role && !used.has(role)) {
      used.add(role);
      assigned.push({ ...cluster, role, confidence: "semantic" });
    }
  }

  for (const cluster of clusters) {
    if (assigned.some((item) => item === cluster || item.items === cluster.items)) continue;
    const role = gridRole(cluster, bounds);
    if (role && !used.has(role)) {
      used.add(role);
      assigned.push({ ...cluster, role, confidence: "grid" });
    }
  }

  const remaining = clusters.filter((cluster) => !assigned.some((item) => item.items === cluster.items));
  const byArea = [...remaining].sort((a, b) => b.metrics.area - a.metrics.area);

  if (!used.has("body") && byArea[0]) {
    used.add("body");
    assigned.push({ ...byArea[0], role: "body", confidence: "area" });
  }

  if (!used.has("head")) {
    const candidate = remaining
      .filter((cluster) => !assigned.some((item) => item.items === cluster.items))
      .sort((a, b) => a.metrics.cy - b.metrics.cy)[0];
    if (candidate) {
      used.add("head");
      assigned.push({ ...candidate, role: "head", confidence: "position" });
    }
  }

  for (const cluster of remaining) {
    if (assigned.some((item) => item.items === cluster.items)) continue;
    assigned.push({ ...cluster, role: "prop", confidence: "fallback" });
  }

  return assigned;
}

function gridPartitionSvgItems(items) {
  const bounds = items.reduce((acc, item) => unionBbox(acc, item.bbox), null);
  const cells = new Map();

  for (const item of items) {
    const metrics = bboxMetrics(item.bbox);
    const width = Math.max(1, bounds.maxX - bounds.minX);
    const height = Math.max(1, bounds.maxY - bounds.minY);
    const col = Math.max(0, Math.min(2, Math.floor(((metrics.cx - bounds.minX) / width) * 3)));
    const row = Math.max(0, Math.min(2, Math.floor(((metrics.cy - bounds.minY) / height) * 3)));
    const role = GRID_ROLES[row][col];
    const existing = cells.get(role) ?? { items: [], bbox: null, nameHint: role, role, confidence: "grid-split" };
    existing.items.push(item);
    existing.bbox = unionBbox(existing.bbox, item.bbox);
    existing.nameHint = `${existing.nameHint} ${item.nameHint}`.trim();
    cells.set(role, existing);
  }

  return Array.from(cells.values()).map((cell) => ({
    ...cell,
    metrics: bboxMetrics(cell.bbox),
  }));
}

const ROLE_TARGETS = Object.freeze({
  tail: { position: [350, 318], box: [118, 165], rotation: -8, order: 1 },
  left_leg: { position: [218, 402], box: [68, 92], rotation: 0, order: 2 },
  right_leg: { position: [294, 402], box: [68, 92], rotation: 0, order: 3 },
  left_arm: { position: [178, 286], box: [82, 150], rotation: 10, order: 4 },
  body: { position: [256, 318], box: [168, 188], rotation: 0, order: 5 },
  right_arm: { position: [334, 286], box: [82, 150], rotation: -10, order: 6 },
  head: { position: [256, 180], box: [176, 154], rotation: 0, order: 7 },
  eyes: { position: [256, 174], box: [96, 40], rotation: 0, order: 8 },
  mouth: { position: [256, 220], box: [88, 42], rotation: 0, order: 9 },
  prop: { position: [256, 260], box: [132, 132], rotation: 0, order: 10 },
});

const PUPPET_ROLE_TARGETS = Object.freeze({
  tail: { position: [326, 330], box: [132, 126], rotation: -8, order: 1 },
  left_leg: { position: [216, 358], box: [86, 118], rotation: -2, order: 2 },
  right_leg: { position: [296, 358], box: [86, 118], rotation: 2, order: 3 },
  body: { position: [256, 310], box: [178, 168], rotation: 0, order: 4 },
  left_arm: { position: [196, 278], box: [92, 144], rotation: 10, order: 5 },
  right_arm: { position: [316, 278], box: [96, 148], rotation: -10, order: 6 },
  head: { position: [256, 232], box: [222, 158], rotation: 0, order: 7 },
  eyes: { position: [256, 184], box: [110, 44], rotation: 0, order: 8 },
  mouth: { position: [256, 226], box: [122, 44], rotation: 0, order: 9 },
  prop: { position: [256, 262], box: [142, 142], rotation: 0, order: 10 },
});

function roleTargetForMode(role, mode = "rig") {
  return mode === "puppet"
    ? (PUPPET_ROLE_TARGETS[role] ?? PUPPET_ROLE_TARGETS.prop)
    : (ROLE_TARGETS[role] ?? ROLE_TARGETS.prop);
}

function roleTransform({ role, metrics, duration, action, mode = "rig" }) {
  const target = roleTargetForMode(role, mode);
  const scale = Math.min(target.box[0] / metrics.width, target.box[1] / metrics.height, 1.65);
  const baseScale = [round(scale * 100), round(scale * 100)];
  const scaledPulse = (peak = 1.06) => animatedValue([
    { t: 0, v: baseScale },
    { t: Math.floor(duration / 2), v: [round(baseScale[0] * peak), round(baseScale[1] * peak)] },
    { t: duration, v: baseScale },
  ]);
  const scaledBreath = () => animatedValue([
    { t: 0, v: baseScale },
    { t: Math.floor(duration / 2), v: [round(baseScale[0] * 1.03), round(baseScale[1] * 0.97)] },
    { t: duration, v: baseScale },
  ]);
  const scaledSmooth = (x = 0.03, y = 0.03, cycles = 1, phase = 0, steps = 18) => smoothLoopValue(duration, (p) => {
    const value = wave(p, cycles, phase);
    return [
      round(baseScale[0] * (1 + x * value), 2),
      round(baseScale[1] * (1 - y * value), 2),
    ];
  }, steps);
  let position = staticVec(target.position);
  let rotation = target.rotation;
  let layerScale = staticVec(baseScale);

  if (["wave", "bounce", "laugh"].includes(action)) {
    const amp = action === "bounce" ? 16 : action === "laugh" ? 7 : 5;
    position = smoothLoopPosition(duration, target.position, {
      y: -amp,
      x: action === "wave" && role === "right_arm" ? 3 : 1.2,
      cycles: action === "wave" ? 1 : 2,
      steps: 18,
    });
  }

  if (role === "right_arm" && action === "wave") {
    rotation = smoothLoopValue(duration, (p) => {
      const primary = 24 * wave(p, 2, -0.2);
      const follow = 5 * wave(p, 4, 0.5);
      return round(target.rotation + primary + follow, 2);
    }, 24);
    layerScale = scaledSmooth(0.025, 0.02, 2, 0.2, 20);
  } else if (role === "left_arm" && action === "wave") {
    rotation = smoothLoopValue(duration, (p) => round(target.rotation - 4 * wave(p, 1, 0.7), 2), 18);
  } else if (role === "right_arm" && action === "thumbs_up") {
    rotation = animatedValue([
      { t: 0, v: target.rotation - 8 },
      { t: Math.floor(duration * 0.35), v: target.rotation - 25 },
      { t: Math.floor(duration * 0.65), v: target.rotation - 14 },
      { t: duration, v: target.rotation - 8 },
    ]);
    layerScale = scaledPulse(1.04);
  } else if (role === "left_arm" && action === "heart_hug") {
    rotation = animatedValue([
      { t: 0, v: target.rotation + 10 },
      { t: Math.floor(duration / 2), v: target.rotation + 28 },
      { t: duration, v: target.rotation + 10 },
    ]);
  } else if (role === "right_arm" && action === "heart_hug") {
    rotation = animatedValue([
      { t: 0, v: target.rotation - 10 },
      { t: Math.floor(duration / 2), v: target.rotation - 28 },
      { t: duration, v: target.rotation - 10 },
    ]);
  } else if (role === "head" && ["laugh", "heart_hug", "sleepy_hug"].includes(action)) {
    rotation = rotationSwingKeyframes({ duration, degrees: action === "sleepy_hug" ? 4 : 6 });
  } else if (role === "head" && action === "wave") {
    rotation = smoothLoopValue(duration, (p) => round(target.rotation + 3.2 * wave(p, 1, 0.35), 2), 18);
    layerScale = scaledSmooth(0.012, 0.012, 1, 0.4, 18);
  } else if (role === "head" && action === "thumbs_up") {
    rotation = rotationSwingKeyframes({ duration, degrees: 3 });
  } else if (role === "body" && ["idle", "sleepy_hug", "heart_hug", "wave"].includes(action)) {
    layerScale = action === "heart_hug" ? scaledPulse(1.06) : scaledSmooth(0.025, 0.022, action === "wave" ? 1 : 1, 0, 18);
  } else if (action === "angry_puff") {
    position = shakePositionKeyframes({ duration, base: target.position, amplitude: role === "head" ? 6 : 4 });
  }

  if (role === "tail" && ["wave", "laugh", "thumbs_up", "heart_hug"].includes(action)) {
    rotation = smoothLoopValue(duration, (p) => round(target.rotation + 11 * wave(p, action === "wave" ? 2 : 1, 0.6), 2), 20);
  }

  if (role === "mouth" && action === "laugh") {
    layerScale = scaledPulse(1.18);
  } else if (role === "mouth" && action === "wave") {
    layerScale = scaledSmooth(0.035, 0.02, 1, 0.6, 18);
  } else if (role === "eyes" && action === "wave") {
    layerScale = smoothLoopValue(duration, (p) => {
      const blink = Math.pow(pulse01(p, 1, -0.35), 12);
      return [
        round(baseScale[0] * (1 + 0.02 * blink), 2),
        round(baseScale[1] * (1 - 0.28 * blink), 2),
      ];
    }, 20);
  } else if (role === "eyes" && action === "sleepy_hug") {
    layerScale = animatedValue([
      { t: 0, v: [round(baseScale[0] * 1.03), round(baseScale[1] * 0.78)] },
      { t: Math.floor(duration / 2), v: [round(baseScale[0] * 0.96), round(baseScale[1] * 0.62)] },
      { t: duration, v: [round(baseScale[0] * 1.03), round(baseScale[1] * 0.78)] },
    ]);
  }

  return {
    position,
    scale: layerScale,
    rotation,
  };
}

function groupsForRigCluster(cluster) {
  const center = [cluster.metrics.cx, cluster.metrics.cy];
  return cluster.items.map((item) => cloneWithPathOffset(item.group, -center[0], -center[1]));
}

function puppetSourcePivot(cluster, role) {
  const { minX, minY, maxX, maxY } = cluster.bbox;
  const width = Math.max(1, maxX - minX);
  const height = Math.max(1, maxY - minY);
  const cx = minX + width / 2;
  const cy = minY + height / 2;

  if (role === "left_arm") return [maxX - width * 0.18, minY + height * 0.22];
  if (role === "right_arm") return [minX + width * 0.18, minY + height * 0.22];
  if (role === "left_leg" || role === "right_leg") return [cx, minY + height * 0.14];
  if (role === "tail") return [minX + width * 0.16, minY + height * 0.34];
  if (role === "head") return [cx, minY + height * 0.78];

  return [cx, cy];
}

function itemHasDarkFill(item) {
  const fills = collectGroupPaint(item.group, "fl");
  return fills.some((color) => Math.max(color[0], color[1], color[2]) < 0.18);
}

function orderedPuppetItems(cluster) {
  if (!["head", "body"].includes(cluster.role)) return cluster.items;

  return [...cluster.items].sort((a, b) => {
    const aDark = itemHasDarkFill(a) ? 1 : 0;
    const bDark = itemHasDarkFill(b) ? 1 : 0;
    return aDark - bDark;
  });
}

function groupsForPuppetCluster(cluster) {
  const pivot = puppetSourcePivot(cluster, cluster.role);
  return {
    pivot: [round(pivot[0]), round(pivot[1])],
    groups: orderedPuppetItems(cluster).map((item) => cloneWithPathOffset(item.group, -pivot[0], -pivot[1])),
  };
}

function assignRoleOnce(assigned, role, cluster, confidence = "layout") {
  if (!cluster || assigned.some((entry) => entry.items === cluster.items)) return;
  assigned.push({ ...cluster, role, confidence });
}

function splitClusterByX(cluster, roles) {
  const buckets = roles.map((role) => ({ role, items: [], bbox: null, nameHint: cluster.nameHint, confidence: "layout-split" }));
  const sorted = [...cluster.items].sort((a, b) => bboxMetrics(a.bbox).cx - bboxMetrics(b.bbox).cx);

  for (let i = 0; i < sorted.length; i += 1) {
    const bucketIndex = Math.min(buckets.length - 1, Math.floor((i / Math.max(1, sorted.length)) * buckets.length));
    buckets[bucketIndex].items.push(sorted[i]);
    buckets[bucketIndex].bbox = unionBbox(buckets[bucketIndex].bbox, sorted[i].bbox);
  }

  return buckets
    .filter((bucket) => bucket.items.length > 0)
    .map((bucket) => ({
      ...bucket,
      metrics: bboxMetrics(bucket.bbox),
    }));
}

function makeClusterFromItems(role, items, confidence = "layout-zone") {
  if (!items.length) return null;
  const bbox = items.reduce((acc, item) => unionBbox(acc, item.bbox), null);
  return {
    role,
    items,
    bbox,
    metrics: bboxMetrics(bbox),
    nameHint: role,
    confidence,
  };
}

function partitionPuppetSheetByLayout(items) {
  const bounds = items.reduce((acc, item) => unionBbox(acc, item.bbox), null);
  const scene = bboxMetrics(bounds);
  const topLine = bounds.minY + scene.height * 0.37;
  const bottomLine = bounds.minY + scene.height * 0.68;
  const leftColumnLine = bounds.minX + scene.width * 0.54;
  const leftBottomLine = bounds.minX + scene.width * 0.34;
  const rightBottomLine = bounds.minX + scene.width * 0.66;
  const mouthColumnLine = bounds.minX + scene.width * 0.86;
  const buckets = {
    head: [],
    eyes: [],
    mouth: [],
    body: [],
    arms: [],
    left_leg: [],
    right_leg: [],
    tail: [],
    prop: [],
  };

  for (const item of items) {
    const metrics = bboxMetrics(item.bbox);

    if (metrics.cy <= topLine) {
      if (metrics.cx < leftColumnLine) {
        buckets.head.push(item);
      } else if (
        metrics.cx > mouthColumnLine
        || (metrics.width > metrics.height * 1.35 && metrics.cx > leftColumnLine + scene.width * 0.12)
      ) {
        buckets.mouth.push(item);
      } else {
        buckets.eyes.push(item);
      }
      continue;
    }

    if (metrics.cy <= bottomLine) {
      if (metrics.cx < leftColumnLine) {
        buckets.body.push(item);
      } else {
        buckets.arms.push(item);
      }
      continue;
    }

    if (metrics.cx < leftBottomLine) {
      buckets.left_leg.push(item);
    } else if (metrics.cx < rightBottomLine) {
      buckets.right_leg.push(item);
    } else {
      buckets.tail.push(item);
    }
  }

  const assigned = [
    makeClusterFromItems("head", buckets.head, "layout-zone-head"),
    makeClusterFromItems("body", buckets.body, "layout-zone-body"),
  ].filter(Boolean);

  const armsCluster = makeClusterFromItems("arms", buckets.arms, "layout-zone-arms");
  if (armsCluster) {
    assigned.push(...splitClusterByX(armsCluster, ["left_arm", "right_arm"]));
  }

  assigned.push(
    makeClusterFromItems("left_leg", buckets.left_leg, "layout-zone-leg"),
    makeClusterFromItems("right_leg", buckets.right_leg, "layout-zone-leg"),
    makeClusterFromItems("tail", buckets.tail, "layout-zone-tail"),
    makeClusterFromItems("eyes", buckets.eyes, "layout-zone-face"),
    makeClusterFromItems("mouth", buckets.mouth, "layout-zone-face"),
  );

  const compacted = assigned.filter(Boolean);
  if (!compacted.some((cluster) => cluster.role === "right_arm") && compacted.some((cluster) => cluster.role === "left_arm")) {
    const arm = compacted.find((cluster) => cluster.role === "left_arm");
    compacted.push({ ...arm, role: "right_arm", confidence: "mirrored-fallback" });
  }
  return compacted;
}

function assignPuppetLayoutRoles(spatialClusters) {
  const clusters = spatialClusters.filter((cluster) => cluster.items.length > 0);
  const bounds = clusters.reduce((acc, cluster) => unionBbox(acc, cluster.bbox), null);
  const scene = bboxMetrics(bounds);
  const topLine = bounds.minY + scene.height * 0.35;
  const bottomLine = bounds.minY + scene.height * 0.68;
  const top = clusters.filter((cluster) => cluster.metrics.cy <= topLine);
  const middle = clusters.filter((cluster) => cluster.metrics.cy > topLine && cluster.metrics.cy <= bottomLine);
  const bottom = clusters.filter((cluster) => cluster.metrics.cy > bottomLine);
  const assigned = [];

  const topByArea = [...top].sort((a, b) => b.metrics.area - a.metrics.area);
  assignRoleOnce(assigned, "head", topByArea[0], "layout-head");

  const topRest = topByArea.slice(1).sort((a, b) => a.metrics.cx - b.metrics.cx);
  if (topRest.length === 1) {
    assignRoleOnce(assigned, "mouth", topRest[0], "layout-top");
  } else if (topRest.length > 1) {
    assignRoleOnce(assigned, "eyes", topRest[0], "layout-top");
    assignRoleOnce(assigned, "mouth", topRest[topRest.length - 1], "layout-top");
  }

  const middleByArea = [...middle].sort((a, b) => b.metrics.area - a.metrics.area);
  assignRoleOnce(assigned, "body", middleByArea[0], "layout-body");
  const middleRest = middle.filter((cluster) => !assigned.some((entry) => entry.items === cluster.items)).sort((a, b) => a.metrics.cx - b.metrics.cx);

  if (middleRest.length === 1 && middleRest[0].metrics.width > scene.width * 0.22) {
    for (const split of splitClusterByX(middleRest[0], ["left_arm", "right_arm"])) assigned.push(split);
  } else {
    assignRoleOnce(assigned, "left_arm", middleRest[0], "layout-arm");
    assignRoleOnce(assigned, "right_arm", middleRest[middleRest.length - 1], "layout-arm");
  }

  const bottomSorted = [...bottom].sort((a, b) => a.metrics.cx - b.metrics.cx);
  if (bottomSorted.length === 1 && bottomSorted[0].metrics.width > scene.width * 0.35) {
    for (const split of splitClusterByX(bottomSorted[0], ["left_leg", "right_leg"])) assigned.push(split);
  } else {
    assignRoleOnce(assigned, "left_leg", bottomSorted[0], "layout-leg");
    assignRoleOnce(assigned, "right_leg", bottomSorted[1], "layout-leg");
    assignRoleOnce(assigned, "tail", bottomSorted[bottomSorted.length - 1], "layout-tail");
  }

  for (const cluster of clusters) {
    if (assigned.some((entry) => entry.items === cluster.items)) continue;
    assignRoleOnce(assigned, "prop", cluster, "layout-extra");
  }

  const usedRoles = new Set(assigned.map((entry) => entry.role));
  if (!usedRoles.has("right_arm") && usedRoles.has("left_arm")) {
    const arm = assigned.find((entry) => entry.role === "left_arm");
    assigned.push({ ...arm, role: "right_arm", confidence: "mirrored-fallback" });
  }

  return assigned;
}

export function parsePuppetSheetSvg(svgInput, options = {}) {
  const items = parseSvgToLottieItems(svgInput, options);
  const spatialClusters = clusterSvgItems(items, Number(options.clusterMargin) || 2);
  const useLayoutZones = options.sheetMode === "layout" || (items.length >= 24 && spatialClusters.length <= 12);
  const assignedClusters = useLayoutZones
    ? partitionPuppetSheetByLayout(items)
    : assignPuppetLayoutRoles(spatialClusters);
  const parts = assignedClusters
    .sort((a, b) => (PUPPET_ROLE_TARGETS[a.role]?.order ?? 99) - (PUPPET_ROLE_TARGETS[b.role]?.order ?? 99))
    .map((cluster) => {
      const puppet = groupsForPuppetCluster(cluster);
      return {
        role: cluster.role,
        confidence: cluster.confidence,
        sourcePivot: puppet.pivot,
        bbox: {
          minX: round(cluster.bbox.minX),
          minY: round(cluster.bbox.minY),
          maxX: round(cluster.bbox.maxX),
          maxY: round(cluster.bbox.maxY),
        },
        metrics: {
          width: round(cluster.metrics.width),
          height: round(cluster.metrics.height),
          cx: round(cluster.metrics.cx),
          cy: round(cluster.metrics.cy),
          area: round(cluster.metrics.area),
        },
        groups: puppet.groups,
      };
    });

  return {
    parts,
    metadata: {
      sourceShapeGroups: items.length,
      clusters: spatialClusters.length,
      splitMode: useLayoutZones ? "puppet-layout-zones" : "puppet-layout",
      roles: parts.map((part) => ({ role: part.role, confidence: part.confidence })),
    },
  };
}

function collectGroupPaint(group, kind) {
  const colors = [];

  function visit(value) {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }

    if (!isObject(value)) return;

    if (value.ty === kind && Array.isArray(value.c?.k)) {
      colors.push(value.c.k.slice(0, 3).map((channel) => Number(channel) || 0));
    }

    for (const nested of Object.values(value)) visit(nested);
  }

  visit(group);
  return colors;
}

function colorDistance(a, b) {
  return Math.sqrt(
    Math.pow((a?.[0] ?? 0) - b[0], 2)
    + Math.pow((a?.[1] ?? 0) - b[1], 2)
    + Math.pow((a?.[2] ?? 0) - b[2], 2),
  );
}

function groupHasColor(item, targets, tolerance = 0.32) {
  const fills = collectGroupPaint(item.group, "fl");
  return fills.some((color) => targets.some((target) => colorDistance(color, target) <= tolerance));
}

function isBrightNeutral(color) {
  const [r, g, b] = color;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return min > 0.82 && max - min < 0.14;
}

function isLikelyCanvasBackgroundItem(item) {
  const metrics = bboxMetrics(item.bbox);
  const fills = collectGroupPaint(item.group, "fl");
  const strokes = collectGroupPaint(item.group, "st");

  return metrics.width > 382
    && metrics.height > 382
    && fills.some(isBrightNeutral)
    && strokes.every(isBrightNeutral);
}

function filteredSemanticSvgItems(svg, options = {}) {
  const items = parseSvgToLottieItems(svg, options);
  const filtered = items.filter((item) => !isLikelyCanvasBackgroundItem(item));

  return {
    items: filtered.length > 0 ? filtered : items,
    metadata: {
      sourceShapeGroups: items.length,
      backgroundShapeGroups: items.length - filtered.length,
      truncated: items.length >= MAX_SHAPES,
    },
  };
}

function semanticSceneMetrics(items) {
  const bbox = items.reduce((acc, item) => unionBbox(acc, item.bbox), null) || {
    minX: -180,
    minY: -180,
    maxX: 180,
    maxY: 180,
  };
  return {
    bbox,
    ...bboxMetrics(bbox),
  };
}

function normalizeSemanticPreset(value, action) {
  const raw = String(value || action || "auto").toLowerCase();

  if (/frog|pepe|plush|wave/.test(raw)) return "plush_wave";
  if (/chest|box|treasure|open/.test(raw)) return "magic_chest";
  if (/mouse|pika|electric|angry|lightning/.test(raw)) return "angry_electric";
  if (/portal|swirl|ring/.test(raw)) return "ticket_portal";
  if (/pass|jackpot|ticket|coin|check/.test(raw)) return "jackpot_pass";

  return "auto_character";
}

function semanticRelativeMetrics(item, scene) {
  const metrics = bboxMetrics(item.bbox);
  return {
    ...metrics,
    relX: (metrics.cx - scene.cx) / Math.max(1, scene.width / 2),
    relY: (metrics.cy - scene.cy) / Math.max(1, scene.height / 2),
    relArea: metrics.area / Math.max(1, scene.area),
  };
}

function classifySemanticSvgItem(item, preset, scene) {
  const metrics = semanticRelativeMetrics(item, scene);
  const greenOrCyan = groupHasColor(item, [[0.06, 0.72, 0.55], [0.11, 0.73, 0.74], [0.22, 0.85, 0.5]], 0.35);
  const yellowOrGold = groupHasColor(item, [[0.95, 0.66, 0.08], [0.98, 0.78, 0.2], [0.88, 0.49, 0.06]], 0.32);

  if (preset === "plush_wave") {
    if (
      metrics.cx > scene.cx + scene.width * 0.22
      && metrics.cy < scene.cy + scene.height * 0.14
      && metrics.relArea < 0.22
      && metrics.height < scene.height * 0.58
    ) {
      return "right_arm";
    }

    return "base";
  }

  if (preset === "magic_chest") {
    if (
      metrics.cy < scene.cy - scene.height * 0.15
      || (metrics.maxY < scene.cy + scene.height * 0.04 && metrics.minY < scene.cy - scene.height * 0.24)
    ) {
      return "lid";
    }

    if (metrics.relArea < 0.035 && (metrics.cy < scene.cy || Math.abs(metrics.relX) > 0.45 || yellowOrGold)) {
      return "magic";
    }

    return "base";
  }

  if (preset === "angry_electric") {
    if (
      (metrics.cx < scene.cx - scene.width * 0.28 || metrics.cx > scene.cx + scene.width * 0.28)
      && metrics.relArea < 0.2
    ) {
      return "lightning";
    }

    if (metrics.cy < scene.cy - scene.height * 0.2 && metrics.relArea < 0.05) return "face";
    return "base";
  }

  if (preset === "ticket_portal") {
    const radius = Math.sqrt(Math.pow(metrics.relX, 2) + Math.pow(metrics.relY, 2));
    if (metrics.relArea > 0.22 || radius > 0.52) return "ring";
    if (Math.abs(metrics.relX) < 0.48 && Math.abs(metrics.relY) < 0.5) return "core";
    return "ring";
  }

  if (preset === "jackpot_pass") {
    if (
      metrics.relArea < 0.045
      && (metrics.cy < scene.cy - scene.height * 0.18 || Math.abs(metrics.relX) > 0.44 || metrics.cy > scene.cy + scene.height * 0.34)
    ) {
      return "confetti";
    }

    if (greenOrCyan && metrics.relArea < 0.2 && Math.abs(metrics.relX) < 0.55) return "check";
    if (yellowOrGold && metrics.relArea > 0.03) return "base";
    return "base";
  }

  if (metrics.cx > scene.cx + scene.width * 0.24 && metrics.cy < scene.cy + scene.height * 0.12 && metrics.relArea < 0.18) return "right_arm";
  if (metrics.cy < scene.cy - scene.height * 0.2 && metrics.relArea < 0.08) return "face";
  return "base";
}

function semanticBucketsForSvg(items, preset) {
  const scene = semanticSceneMetrics(items);
  const buckets = new Map();

  for (const item of items) {
    const role = classifySemanticSvgItem(item, preset, scene);
    const bucket = buckets.get(role) || { role, items: [], bbox: null };
    bucket.items.push(item);
    bucket.bbox = unionBbox(bucket.bbox, item.bbox);
    buckets.set(role, bucket);
  }

  return {
    scene,
    buckets: Array.from(buckets.values()).map((bucket) => ({
      ...bucket,
      metrics: bboxMetrics(bucket.bbox),
    })),
  };
}

function semanticPivotPosition(pivot, offsets = []) {
  if (!Array.isArray(offsets) || offsets.length === 0) {
    return staticVec([round(CANVAS.cx + pivot[0]), round(CANVAS.cy + pivot[1])]);
  }

  return animatedValue(offsets.map((frame) => ({
    t: frame.t,
    v: [
      round(CANVAS.cx + pivot[0] + (frame.x || 0)),
      round(CANVAS.cy + pivot[1] + (frame.y || 0)),
    ],
  })));
}

function semanticLocalPivotPosition(pivot, offsets = []) {
  if (!Array.isArray(offsets) || offsets.length === 0) {
    return staticVec([round(pivot[0]), round(pivot[1])]);
  }

  return animatedValue(offsets.map((frame) => ({
    t: frame.t,
    v: [
      round(pivot[0] + (frame.x || 0)),
      round(pivot[1] + (frame.y || 0)),
    ],
  })));
}

function smoothLoopSamples(duration, steps = 16) {
  const count = Math.max(4, Math.min(28, Math.round(steps)));
  const frames = [];

  for (let i = 0; i <= count; i += 1) {
    frames.push({
      t: Math.round((duration * i) / count),
      p: i / count,
    });
  }

  frames[frames.length - 1].t = duration;
  frames[frames.length - 1].p = 1;
  return frames;
}

function smoothLoopValue(duration, mapper, steps = 16) {
  return animatedValue(smoothLoopSamples(duration, steps).map(({ t, p }) => ({
    t,
    v: mapper(p),
  })));
}

function wave(p, cycles = 1, phase = 0) {
  return Math.sin(Math.PI * 2 * cycles * p + phase);
}

function pulse01(p, cycles = 1, phase = 0) {
  return (1 - Math.cos(Math.PI * 2 * cycles * p + phase)) / 2;
}

function smoothLoopPosition(duration, base, { x = 0, y = 0, cycles = 1, phase = 0, steps = 16 } = {}) {
  return smoothLoopValue(duration, (p) => [
    round(base[0] + x * wave(p, cycles, phase), 2),
    round(base[1] + y * wave(p, cycles, phase + Math.PI / 2), 2),
  ], steps);
}

function smoothBreathingScale(duration, { x = 3, y = 3, cycles = 1, phase = 0, steps = 16 } = {}) {
  return smoothLoopValue(duration, (p) => {
    const value = wave(p, cycles, phase);
    return [
      round(100 + x * value, 2),
      round(100 - y * value, 2),
    ];
  }, steps);
}

function semanticBaseTransform({ preset, duration }) {
  if (preset === "angry_electric") {
    return {
      position: smoothLoopValue(duration, (p) => [
        round(CANVAS.cx + 4.5 * wave(p, 4) + 1.2 * wave(p, 9, 0.7), 2),
        round(CANVAS.cy + 2.2 * wave(p, 5, 1.1), 2),
      ], 20),
      scale: smoothBreathingScale(duration, { x: 2.3, y: 2, cycles: 3, steps: 18 }),
      rotation: smoothLoopValue(duration, (p) => round(1.8 * wave(p, 4, 0.4), 2), 20),
    };
  }

  if (preset === "plush_wave" || preset === "jackpot_pass") {
    return {
      position: smoothLoopPosition(duration, [CANVAS.cx, CANVAS.cy], {
        y: preset === "plush_wave" ? -6.5 : -4.5,
        x: preset === "plush_wave" ? 1.6 : 0.8,
        cycles: 1,
        steps: 18,
      }),
      scale: smoothBreathingScale(duration, { x: preset === "plush_wave" ? 2.6 : 1.8, y: 2.2, cycles: 1, steps: 18 }),
      rotation: smoothLoopValue(duration, (p) => round((preset === "plush_wave" ? 1.4 : 0.9) * wave(p, 1, 0.35), 2), 18),
    };
  }

  if (preset === "magic_chest") {
    return {
      position: smoothLoopPosition(duration, [CANVAS.cx, CANVAS.cy + 3], { y: -3.8, x: 0.8, cycles: 1, steps: 16 }),
      scale: smoothBreathingScale(duration, { x: 1.2, y: 1.1, cycles: 1, steps: 16 }),
    };
  }

  return {
    position: smoothLoopPosition(duration, [CANVAS.cx, CANVAS.cy], { y: -2.5, cycles: 1, steps: 14 }),
  };
}

function semanticRoleTransform({ role, preset, metrics, scene, duration }) {
  const q = Math.floor(duration / 4);

  if (role === "base") return semanticBaseTransform({ preset, duration });

  if (role === "right_arm") {
    const pivot = [
      round(scene.cx + scene.width * 0.18),
      round(scene.cy - scene.height * 0.08),
    ];

    return {
      anchor: pivot,
      position: semanticPivotPosition(pivot, [
        { t: 0, y: 0 },
        { t: q * 2, y: -7 },
        { t: duration, y: 0 },
      ]),
      rotation: animatedValue([
        { t: 0, v: -18 },
        { t: q, v: 24 },
        { t: q * 2, v: -24 },
        { t: q * 3, v: 22 },
        { t: duration, v: -18 },
      ]),
      scale: animatedValue([
        { t: 0, v: [100, 100] },
        { t: q * 2, v: [103, 98] },
        { t: duration, v: [100, 100] },
      ]),
    };
  }

  if (role === "face") {
    const pivot = [metrics.cx, metrics.cy];
    return {
      anchor: pivot,
      position: semanticPivotPosition(pivot),
      scale: animatedValue([
        { t: 0, v: [100, 100] },
        { t: Math.floor(duration * 0.42), v: [104, 72] },
        { t: Math.floor(duration * 0.52), v: [100, 100] },
        { t: duration, v: [100, 100] },
      ]),
    };
  }

  if (role === "lid") {
    const pivot = [
      round(scene.cx),
      round(scene.cy - scene.height * 0.02),
    ];

    return {
      anchor: pivot,
      position: semanticPivotPosition(pivot, [
        { t: 0, y: 0 },
        { t: q, y: -3 },
        { t: q * 2, y: -1 },
        { t: duration, y: 0 },
      ]),
      rotation: animatedValue([
        { t: 0, v: -5 },
        { t: q, v: -34 },
        { t: q * 2, v: -12 },
        { t: q * 3, v: -26 },
        { t: duration, v: -5 },
      ]),
      scale: animatedValue([
        { t: 0, v: [100, 100] },
        { t: q, v: [103, 88] },
        { t: q * 2, v: [100, 100] },
        { t: duration, v: [100, 100] },
      ]),
    };
  }

  if (role === "magic") {
    const pivot = [metrics.cx, metrics.cy];
    return {
      anchor: pivot,
      position: semanticPivotPosition(pivot, [
        { t: 0, y: 10 },
        { t: q, y: -10 },
        { t: q * 3, y: -22 },
        { t: duration, y: 10 },
      ]),
      scale: pulseScaleKeyframes({ duration, peak: 118 }),
      rotation: rotationSwingKeyframes({ duration, degrees: 12 }),
      opacity: animatedValue([
        { t: 0, v: 45 },
        { t: q, v: 100 },
        { t: q * 3, v: 82 },
        { t: duration, v: 45 },
      ]),
    };
  }

  if (role === "lightning") {
    const pivot = [scene.cx, scene.cy];
    return {
      anchor: pivot,
      position: semanticPivotPosition(pivot),
      scale: animatedValue([
        { t: 0, v: [92, 92] },
        { t: q, v: [114, 114] },
        { t: q * 2, v: [96, 96] },
        { t: q * 3, v: [110, 110] },
        { t: duration, v: [92, 92] },
      ]),
      rotation: rotationSwingKeyframes({ duration, degrees: 4 }),
      opacity: animatedValue([
        { t: 0, v: 72 },
        { t: q, v: 100 },
        { t: q * 2, v: 58 },
        { t: q * 3, v: 100 },
        { t: duration, v: 72 },
      ]),
    };
  }

  if (role === "ring") {
    const pivot = [scene.cx, scene.cy];
    return {
      anchor: pivot,
      position: semanticPivotPosition(pivot),
      rotation: animatedValue([
        { t: 0, v: 0 },
        { t: duration, v: 360 },
      ]),
      scale: animatedValue([
        { t: 0, v: [100, 100] },
        { t: q * 2, v: [104, 104] },
        { t: duration, v: [100, 100] },
      ]),
    };
  }

  if (role === "core") {
    const pivot = [metrics.cx, metrics.cy];
    return {
      anchor: pivot,
      position: semanticPivotPosition(pivot),
      rotation: animatedValue([
        { t: 0, v: 3 },
        { t: q * 2, v: -5 },
        { t: duration, v: 3 },
      ]),
      scale: pulseScaleKeyframes({ duration, peak: 106 }),
    };
  }

  if (role === "check") {
    const pivot = [metrics.cx, metrics.cy];
    return {
      anchor: pivot,
      position: semanticPivotPosition(pivot),
      scale: animatedValue([
        { t: 0, v: [94, 94] },
        { t: q, v: [122, 122] },
        { t: q * 2, v: [98, 98] },
        { t: duration, v: [94, 94] },
      ]),
      rotation: animatedValue([
        { t: 0, v: -5 },
        { t: q, v: 5 },
        { t: duration, v: -5 },
      ]),
    };
  }

  if (role === "confetti") {
    const pivot = [scene.cx, scene.cy];
    return {
      anchor: pivot,
      position: semanticPivotPosition(pivot, [
        { t: 0, y: 0 },
        { t: q * 2, y: -8 },
        { t: duration, y: 0 },
      ]),
      rotation: animatedValue([
        { t: 0, v: -8 },
        { t: q * 2, v: 11 },
        { t: duration, v: -8 },
      ]),
      scale: pulseScaleKeyframes({ duration, peak: 108 }),
    };
  }

  const pivot = [metrics.cx, metrics.cy];
  return {
    anchor: pivot,
    position: semanticPivotPosition(pivot),
  };
}

function semanticRoleGroupTransform({ role, metrics, scene, duration }) {
  const q = Math.floor(duration / 4);
  let pivot = [metrics.cx, metrics.cy];
  let position = semanticLocalPivotPosition(pivot);
  let scale = staticVec([100, 100]);
  let rotation = staticValue(0);
  let opacity = staticValue(100);

  if (role === "right_arm") {
    pivot = [
      round(scene.cx + scene.width * 0.18),
      round(scene.cy - scene.height * 0.08),
    ];
    position = smoothLoopValue(duration, (p) => [
      round(pivot[0] + 2.2 * wave(p, 2, 0.2), 2),
      round(pivot[1] - 4.8 * pulse01(p, 2), 2),
    ], 22);
    rotation = smoothLoopValue(duration, (p) => {
      const primary = 22 * wave(p, 2, -0.25);
      const drag = 5 * wave(p, 4, 0.65);
      return round(primary + drag, 2);
    }, 24);
    scale = smoothLoopValue(duration, (p) => [
      round(100 + 2.8 * pulse01(p, 2, 0.2), 2),
      round(100 - 2.4 * pulse01(p, 2, 0.2), 2),
    ], 20);
  } else if (role === "face") {
    rotation = staticValue(0);
    scale = smoothLoopValue(duration, (p) => {
      const blink = Math.pow(pulse01(p, 1, -Math.PI * 0.2), 10);
      return [
        round(100 + 3 * blink, 2),
        round(100 - 30 * blink, 2),
      ];
    }, 20);
  } else if (role === "lid") {
    pivot = [
      round(scene.cx),
      round(scene.cy - scene.height * 0.02),
    ];
    position = smoothLoopValue(duration, (p) => {
      const open = pulse01(p, 1);
      return [
        round(pivot[0] + 2 * wave(p, 1, 0.2), 2),
        round(pivot[1] - 5 * open, 2),
      ];
    }, 22);
    rotation = smoothLoopValue(duration, (p) => {
      const open = Math.pow(pulse01(p, 1), 0.72);
      const settle = 2.8 * wave(p, 3, 0.3);
      return round(-34 * open + settle * open, 2);
    }, 24);
    scale = smoothLoopValue(duration, (p) => {
      const open = pulse01(p, 1);
      return [
        round(100 + 3.2 * open, 2),
        round(100 - 10 * open, 2),
      ];
    }, 20);
  } else if (role === "magic") {
    position = smoothLoopValue(duration, (p) => {
      const lift = pulse01(p, 1);
      return [
        round(pivot[0] + 5 * wave(p, 1, 0.7), 2),
        round(pivot[1] - 24 * lift + 2.5 * wave(p, 3), 2),
      ];
    }, 22);
    scale = smoothLoopValue(duration, (p) => {
      const lift = pulse01(p, 1);
      return [
        round(100 + 18 * lift, 2),
        round(100 + 18 * lift, 2),
      ];
    }, 18);
    rotation = smoothLoopValue(duration, (p) => round(10 * wave(p, 2, 0.4), 2), 18);
    opacity = smoothLoopValue(duration, (p) => round(72 + 28 * pulse01(p, 1), 2), 18);
  } else if (role === "lightning") {
    pivot = [scene.cx, scene.cy];
    position = semanticLocalPivotPosition(pivot);
    scale = smoothLoopValue(duration, (p) => {
      const zap = 0.5 + 0.5 * wave(p, 5, 0.4);
      return [
        round(96 + 18 * zap, 2),
        round(96 + 18 * zap, 2),
      ];
    }, 24);
    rotation = smoothLoopValue(duration, (p) => round(4.5 * wave(p, 3, 0.8), 2), 18);
    opacity = smoothLoopValue(duration, (p) => round(68 + 32 * pulse01(p, 5, 0.4), 2), 24);
  } else if (role === "ring") {
    pivot = [scene.cx, scene.cy];
    position = semanticLocalPivotPosition(pivot);
    rotation = smoothLoopValue(duration, (p) => round(360 * p + 4 * wave(p, 2), 2), 24);
    scale = smoothLoopValue(duration, (p) => {
      const breathe = pulse01(p, 1);
      return [
        round(100 + 4.5 * breathe, 2),
        round(100 + 4.5 * breathe, 2),
      ];
    }, 18);
  } else if (role === "core") {
    rotation = smoothLoopValue(duration, (p) => round(-10 * wave(p, 1, 0.25), 2), 18);
    scale = smoothLoopValue(duration, (p) => [
      round(100 + 6 * pulse01(p, 1), 2),
      round(100 + 6 * pulse01(p, 1), 2),
    ], 18);
  } else if (role === "check") {
    scale = smoothLoopValue(duration, (p) => {
      const pop = Math.pow(pulse01(p, 1, -0.35), 0.6);
      return [
        round(100 + 18 * pop, 2),
        round(100 + 18 * pop, 2),
      ];
    }, 18);
    rotation = smoothLoopValue(duration, (p) => round(7 * wave(p, 1, 0.2), 2), 18);
  } else if (role === "confetti") {
    pivot = [scene.cx, scene.cy];
    position = smoothLoopValue(duration, (p) => [
      round(pivot[0] + 3.5 * wave(p, 1.2, 0.4), 2),
      round(pivot[1] - 8 * pulse01(p, 1), 2),
    ], 18);
    rotation = smoothLoopValue(duration, (p) => round(13 * wave(p, 1, 0.6), 2), 18);
    scale = smoothLoopValue(duration, (p) => [
      round(100 + 8 * pulse01(p, 1), 2),
      round(100 + 8 * pulse01(p, 1), 2),
    ], 18);
  }

  return makeGroupTransform({
    position,
    anchor: pivot,
    scale,
    rotation,
    opacity,
  });
}

function semanticAnimatedShapeGroup(role, items, metrics, scene, duration) {
  return {
    ty: "gr",
    it: [
      ...items.map((item) => item.group),
      semanticRoleGroupTransform({ role, metrics, scene, duration }),
    ],
    nm: `SemanticMotion_${role}`,
  };
}

function semanticShapeRuns(items, preset, scene, duration) {
  const runs = [];

  for (const item of items) {
    const role = classifySemanticSvgItem(item, preset, scene);
    const last = runs[runs.length - 1];

    if (last && last.role === role) {
      last.items.push(item);
      last.bbox = unionBbox(last.bbox, item.bbox);
    } else {
      runs.push({ role, items: [item], bbox: item.bbox });
    }
  }

  return runs.flatMap((run) => {
    const metrics = bboxMetrics(run.bbox);
    if (run.role === "base") return run.items.map((item) => item.group);
    return [semanticAnimatedShapeGroup(run.role, run.items, metrics, scene, duration)];
  });
}

function semanticRoleOrder(preset) {
  if (preset === "ticket_portal") return ["ring", "base", "core"];
  if (preset === "magic_chest") return ["base", "lid", "magic"];
  if (preset === "angry_electric") return ["base", "lightning", "face"];
  if (preset === "jackpot_pass") return ["base", "confetti", "check"];
  return ["base", "right_arm", "face"];
}

function semanticBucketLayer(bucket, preset, scene, duration) {
  return makeShapeLayer({
    name: `Semantic_${bucket.role}`,
    transform: semanticRoleTransform({
      role: bucket.role,
      preset,
      metrics: bucket.metrics,
      scene,
      duration,
    }),
    op: duration,
    shapes: bucket.items.map((item) => item.group),
  });
}

export function buildSemanticRiggedLottieFromSvg(svg, options = {}) {
  const duration = pickInt(options.durationFrames, 60, 180, 120);
  const action = String(options.action || "idle");
  const preset = normalizeSemanticPreset(options.semanticPreset || options.rigPreset, action);
  const effect = String(options.effect || "auto");
  const resolvedEffect = effect === "auto"
    ? (preset === "magic_chest" ? "sparkles" : preset === "plush_wave" ? "motion_lines" : preset === "angry_electric" ? "sparkles" : preset === "jackpot_pass" ? "sparkles" : "none")
    : effect;
  const parsed = filteredSemanticSvgItems(svg, options);
  const sourceItems = options.reverseShapes === true ? [...parsed.items].reverse() : parsed.items;
  const rig = semanticBucketsForSvg(sourceItems, preset);
  const shapeGroups = semanticShapeRuns(sourceItems, preset, rig.scene, duration);
  const artworkLayer = makeShapeLayer({
    name: "RecraftSemanticSvgArtwork",
    transform: semanticBaseTransform({ preset, duration }),
    op: duration,
    shapes: shapeGroups,
  });
  const layers = [artworkLayer];
  layers.push(...effectLayers(resolvedEffect, duration));

  return {
    tgs: 1,
    v: "5.5.2",
    fr: 60,
    ip: 0,
    op: duration,
    w: CANVAS.width,
    h: CANVAS.height,
    nm: "recraft_semantic_svg_tgs_sticker",
    ddd: 0,
    assets: [],
    layers,
    meta: {
      g: "onmint-semantic-svg-tgs",
      svgShapeGroups: parsed.metadata.sourceShapeGroups,
      svgTruncated: parsed.metadata.truncated,
      strippedBackgroundGroups: parsed.metadata.backgroundShapeGroups,
      motionTemplate: action,
      semanticPreset: preset,
      semanticRoles: rig.buckets.map((bucket) => ({
        role: bucket.role,
        groups: bucket.items.length,
        bbox: {
          minX: round(bucket.bbox.minX),
          minY: round(bucket.bbox.minY),
          maxX: round(bucket.bbox.maxX),
          maxY: round(bucket.bbox.maxY),
        },
      })),
    },
  };
}

export function semanticSvgToTgsBuffer(svg, options = {}) {
  const lottie = buildSemanticRiggedLottieFromSvg(svg, options);
  assertLottieForTelegram(lottie);
  return {
    buffer: lottieToTgsBuffer(lottie),
    lottie,
  };
}

export function summarizeSemanticSvgTgs(svg, options = {}) {
  const result = semanticSvgToTgsBuffer(svg, options);
  return {
    sizeBytes: result.buffer.length,
    layers: Array.isArray(result.lottie.layers) ? result.lottie.layers.length : 0,
    durationFrames: result.lottie.op,
    fps: result.lottie.fr,
    semanticPreset: result.lottie.meta?.semanticPreset ?? "unknown",
    semanticRoles: result.lottie.meta?.semanticRoles ?? [],
    svgShapeGroups: result.lottie.meta?.svgShapeGroups ?? 0,
    svgTruncated: result.lottie.meta?.svgTruncated === true,
    strippedBackgroundGroups: result.lottie.meta?.strippedBackgroundGroups ?? 0,
  };
}

export function parsePartsSheetSvg(svgInput, options = {}) {
  const items = parseSvgToLottieItems(svgInput, options);
  const spatialClusters = clusterSvgItems(items, Number(options.clusterMargin) || 14);
  const useGridSplit = spatialClusters.length <= 2 && items.length >= 18;
  const assignedClusters = useGridSplit
    ? gridPartitionSvgItems(items)
    : assignRigRoles(spatialClusters);
  const parts = assignedClusters
    .sort((a, b) => (ROLE_TARGETS[a.role]?.order ?? 99) - (ROLE_TARGETS[b.role]?.order ?? 99))
    .map((cluster) => ({
      role: cluster.role,
      confidence: cluster.confidence,
      bbox: {
        minX: round(cluster.bbox.minX),
        minY: round(cluster.bbox.minY),
        maxX: round(cluster.bbox.maxX),
        maxY: round(cluster.bbox.maxY),
      },
      metrics: {
        width: round(cluster.metrics.width),
        height: round(cluster.metrics.height),
        cx: round(cluster.metrics.cx),
        cy: round(cluster.metrics.cy),
        area: round(cluster.metrics.area),
      },
      groups: groupsForRigCluster(cluster),
    }));

  return {
    parts,
    metadata: {
      sourceShapeGroups: items.length,
      clusters: spatialClusters.length,
      splitMode: useGridSplit ? "grid" : "spatial",
      roles: parts.map((part) => ({ role: part.role, confidence: part.confidence })),
    },
  };
}

export function buildRiggedLottieFromPartsSvg(svg, options = {}) {
  const duration = pickInt(options.durationFrames, 60, 180, 120);
  const action = String(options.action || "idle");
  const effect = String(options.effect || "auto");
  const resolvedEffect = effect === "auto"
    ? (action === "wave" || action === "bounce" ? "motion_lines" : action === "heart_hug" ? "hearts" : action === "thumbs_up" ? "sparkles" : action === "sleepy_hug" ? "zzz" : "none")
    : effect;
  const rig = parsePartsSheetSvg(svg, options);
  const layers = [...rig.parts].reverse().map((part) => makeShapeLayer({
    name: `Rig_${part.role}`,
    transform: roleTransform({ role: part.role, metrics: part.metrics, duration, action }),
    op: duration,
    shapes: part.groups,
  }));

  layers.push(...effectLayers(resolvedEffect, duration));

  return {
    tgs: 1,
    v: "5.5.2",
    fr: 60,
    ip: 0,
    op: duration,
    w: CANVAS.width,
    h: CANVAS.height,
    nm: "recraft_parts_rig_tgs_sticker",
    ddd: 0,
    assets: [],
    layers,
    meta: {
      g: "onmint-parts-rig-tgs",
      sourceShapeGroups: rig.metadata.sourceShapeGroups,
      splitMode: rig.metadata.splitMode,
      detectedParts: rig.metadata.roles,
    },
  };
}

export function partsSvgToTgsBuffer(svg, options = {}) {
  const lottie = buildRiggedLottieFromPartsSvg(svg, options);
  assertLottieForTelegram(lottie);
  return {
    buffer: lottieToTgsBuffer(lottie),
    lottie,
  };
}

export function summarizePartsRig(svg, options = {}) {
  const result = partsSvgToTgsBuffer(svg, options);
  return {
    sizeBytes: result.buffer.length,
    layers: Array.isArray(result.lottie.layers) ? result.lottie.layers.length : 0,
    durationFrames: result.lottie.op,
    fps: result.lottie.fr,
    sourceShapeGroups: result.lottie.meta?.sourceShapeGroups ?? 0,
    splitMode: result.lottie.meta?.splitMode ?? "unknown",
    detectedParts: result.lottie.meta?.detectedParts ?? [],
  };
}

export function buildPuppetLottieFromPartsSvg(svg, options = {}) {
  const duration = pickInt(options.durationFrames, 60, 180, 120);
  const action = String(options.action || "idle");
  const effect = String(options.effect || "auto");
  const includeFaceParts = options.includeFaceParts === true;
  const resolvedEffect = effect === "auto"
    ? (action === "wave" || action === "bounce" ? "motion_lines" : action === "heart_hug" ? "hearts" : action === "thumbs_up" ? "sparkles" : action === "sleepy_hug" ? "zzz" : "none")
    : effect;
  const rig = parsePuppetSheetSvg(svg, options);
  const drawableParts = includeFaceParts
    ? rig.parts
    : rig.parts.filter((part) => part.role !== "eyes" && part.role !== "mouth");
  const layers = [...drawableParts].reverse().map((part) => makeShapeLayer({
    name: `Puppet_${part.role}`,
    transform: roleTransform({ role: part.role, metrics: part.metrics, duration, action, mode: "puppet" }),
    op: duration,
    shapes: part.groups,
  }));

  layers.push(...effectLayers(resolvedEffect, duration));

  return {
    tgs: 1,
    v: "5.5.2",
    fr: 60,
    ip: 0,
    op: duration,
    w: CANVAS.width,
    h: CANVAS.height,
    nm: "recraft_puppet_rig_tgs_sticker",
    ddd: 0,
    assets: [],
    layers,
    meta: {
      g: "onmint-puppet-rig-tgs",
      sourceShapeGroups: rig.metadata.sourceShapeGroups,
      splitMode: rig.metadata.splitMode,
      facePartsRendered: includeFaceParts,
      detectedParts: rig.metadata.roles,
    },
  };
}

export function puppetSvgToTgsBuffer(svg, options = {}) {
  const lottie = buildPuppetLottieFromPartsSvg(svg, options);
  assertLottieForTelegram(lottie);
  return {
    buffer: lottieToTgsBuffer(lottie),
    lottie,
  };
}

export function summarizePuppetRig(svg, options = {}) {
  const result = puppetSvgToTgsBuffer(svg, options);
  return {
    sizeBytes: result.buffer.length,
    layers: Array.isArray(result.lottie.layers) ? result.lottie.layers.length : 0,
    durationFrames: result.lottie.op,
    fps: result.lottie.fr,
    sourceShapeGroups: result.lottie.meta?.sourceShapeGroups ?? 0,
    splitMode: result.lottie.meta?.splitMode ?? "unknown",
    facePartsRendered: result.lottie.meta?.facePartsRendered === true,
    detectedParts: result.lottie.meta?.detectedParts ?? [],
  };
}

function actionTransform(action, duration) {
  if (action === "bounce") {
    return {
      position: bouncePositionKeyframes({ duration, base: [CANVAS.cx, CANVAS.cy], amplitude: 18 }),
      scale: squashStretchScaleKeyframes({ duration, intensity: 4 }),
      rotation: 0,
    };
  }

  if (action === "laugh") {
    return {
      position: bouncePositionKeyframes({ duration, base: [CANVAS.cx, CANVAS.cy], amplitude: 7 }),
      scale: squashStretchScaleKeyframes({ duration, intensity: 5 }),
      rotation: rotationSwingKeyframes({ duration, degrees: 3 }),
    };
  }

  if (action === "angry_puff") {
    return {
      position: shakePositionKeyframes({ duration, base: [CANVAS.cx, CANVAS.cy], amplitude: 6 }),
      scale: staticVec([100, 100]),
      rotation: 0,
    };
  }

  if (action === "heart_hug" || action === "thumbs_up") {
    return {
      position: staticVec([CANVAS.cx, CANVAS.cy]),
      scale: pulseScaleKeyframes({ duration, peak: action === "heart_hug" ? 106 : 103 }),
      rotation: 0,
    };
  }

  if (action === "sleepy_hug" || action === "idle") {
    return {
      position: staticVec([CANVAS.cx, CANVAS.cy]),
      scale: breathingScaleKeyframes({ duration }),
      rotation: 0,
    };
  }

  return {
    position: bouncePositionKeyframes({ duration, base: [CANVAS.cx, CANVAS.cy], amplitude: 6 }),
    scale: staticVec([100, 100]),
    rotation: rotationSwingKeyframes({ duration, degrees: 4 }),
  };
}

function effectLayers(effect, duration) {
  const layers = [];
  const q = Math.floor(duration / 4);

  if (effect === "sparkles") {
    for (const [index, position] of [[112, 128], [394, 152], [372, 365]].entries()) {
      layers.push(makeShapeLayer({
        name: `SvgSparkle${index + 1}`,
        transform: {
          position: staticVec(position),
          scale: animatedValue([
            { t: 0, v: [20, 20] },
            { t: q, v: [110, 110] },
            { t: q * 2, v: [65, 65] },
            { t: duration, v: [20, 20] },
          ]),
          opacity: animatedValue([
            { t: 0, v: 0 },
            { t: q, v: 100 },
            { t: q * 3, v: 0 },
            { t: duration, v: 0 },
          ]),
        },
        op: duration,
        shapes: [makeShapeGroup({
          name: "Sparkle",
          shapes: [makePath({ closed: true, vertices: [[0, -17], [5, -5], [17, 0], [5, 5], [0, 17], [-5, 5], [-17, 0], [-5, -5]] })],
          fillColor: "#FDE047",
          strokeColor: DEFAULT_OUTLINE,
          strokeWidth: 3,
        })],
      }));
    }
  }

  if (effect === "hearts") {
    for (const [index, position] of [[128, 150], [382, 176]].entries()) {
      layers.push(makeShapeLayer({
        name: `SvgHeart${index + 1}`,
        transform: {
          position: animatedValue([
            { t: 0, v: position },
            { t: q * 2, v: [position[0], position[1] - 42] },
            { t: duration, v: position },
          ]),
          scale: pulseScaleKeyframes({ duration, peak: 118 }),
          opacity: animatedValue([{ t: 0, v: 0 }, { t: q, v: 100 }, { t: q * 3, v: 0 }, { t: duration, v: 0 }]),
        },
        op: duration,
        shapes: [makeShapeGroup({
          name: "Heart",
          shapes: [
            makeEllipse({ size: [30, 30], position: [-9, -8] }),
            makeEllipse({ size: [30, 30], position: [9, -8] }),
            makePath({ closed: true, vertices: [[-24, 0], [0, 30], [24, 0], [0, 12]] }),
          ],
          fillColor: "#F43F5E",
          strokeColor: DEFAULT_OUTLINE,
          strokeWidth: 3,
        })],
      }));
    }
  }

  if (effect === "motion_lines") {
    layers.push(makeShapeLayer({
      name: "SvgMotionLines",
      transform: {
        position: animatedValue([{ t: 0, v: [0, 0] }, { t: q, v: [8, 0] }, { t: duration, v: [0, 0] }]),
        opacity: animatedValue([{ t: 0, v: 0 }, { t: q, v: 85 }, { t: q * 3, v: 0 }, { t: duration, v: 0 }]),
      },
      op: duration,
      shapes: [
        makeShapeGroup({ name: "Line1", shapes: [makePath({ closed: false, vertices: [[82, 154], [122, 144], [158, 142]] })], strokeColor: DEFAULT_OUTLINE, strokeWidth: 7, strokeOpacity: 65 }),
        makeShapeGroup({ name: "Line2", shapes: [makePath({ closed: false, vertices: [[360, 352], [410, 365], [452, 388]] })], strokeColor: DEFAULT_OUTLINE, strokeWidth: 7, strokeOpacity: 65 }),
      ],
    }));
  }

  if (effect === "tears") {
    for (const [index, position] of [[184, 206], [328, 206]].entries()) {
      layers.push(makeShapeLayer({
        name: `SvgTear${index + 1}`,
        transform: {
          position: animatedValue([
            { t: 0, v: position },
            { t: q * 2, v: [position[0] + (index === 0 ? -8 : 8), position[1] + 54] },
            { t: duration, v: position },
          ]),
          scale: animatedValue([
            { t: 0, v: [45, 45] },
            { t: q, v: [105, 105] },
            { t: q * 3, v: [72, 72] },
            { t: duration, v: [45, 45] },
          ]),
          opacity: animatedValue([{ t: 0, v: 0 }, { t: q, v: 95 }, { t: q * 3, v: 0 }, { t: duration, v: 0 }]),
        },
        op: duration,
        shapes: [makeShapeGroup({
          name: "Tear",
          shapes: [
            makeEllipse({ size: [17, 23], position: [0, 3] }),
            makePath({ closed: true, vertices: [[0, -17], [9, 0], [0, 14], [-9, 0]] }),
          ],
          fillColor: "#38BDF8",
          strokeColor: DEFAULT_OUTLINE,
          strokeWidth: 2,
        })],
      }));
    }
  }

  if (effect === "steam") {
    for (const [index, position] of [[158, 150], [356, 150]].entries()) {
      const direction = index === 0 ? -1 : 1;
      layers.push(makeShapeLayer({
        name: `SvgSteam${index + 1}`,
        transform: {
          position: animatedValue([
            { t: 0, v: position },
            { t: q * 2, v: [position[0] + direction * 18, position[1] - 52] },
            { t: duration, v: position },
          ]),
          scale: animatedValue([
            { t: 0, v: [58, 58] },
            { t: q, v: [105, 105] },
            { t: q * 3, v: [86, 86] },
            { t: duration, v: [58, 58] },
          ]),
          opacity: animatedValue([{ t: 0, v: 0 }, { t: q, v: 90 }, { t: q * 3, v: 0 }, { t: duration, v: 0 }]),
        },
        op: duration,
        shapes: [makeShapeGroup({
          name: "SteamCurl",
          shapes: [
            makePath({ closed: false, vertices: [[0, 28], [16 * direction, 10], [-9 * direction, -6], [8 * direction, -28]] }),
            makePath({ closed: false, vertices: [[-17 * direction, 18], [-4 * direction, 4], [-15 * direction, -12]] }),
          ],
          strokeColor: "#E5E7EB",
          strokeWidth: 7,
          strokeOpacity: 90,
        })],
      }));
    }
  }

  if (effect === "zzz") {
    layers.push(makeShapeLayer({
      name: "SvgZzz",
      transform: {
        position: animatedValue([{ t: 0, v: [362, 198] }, { t: q * 2, v: [388, 130] }, { t: duration, v: [362, 198] }]),
        opacity: animatedValue([{ t: 0, v: 0 }, { t: q, v: 100 }, { t: q * 3, v: 0 }, { t: duration, v: 0 }]),
      },
      op: duration,
      shapes: [makeShapeGroup({ name: "Z", shapes: [makePath({ closed: false, vertices: [[-16, -12], [16, -12], [-16, 14], [16, 14]] })], strokeColor: DEFAULT_OUTLINE, strokeWidth: 6 })],
    }));
  }

  return layers;
}

export function buildLottieFromSvg(svg, options = {}) {
  const duration = pickInt(options.durationFrames, 60, 180, 120);
  const action = String(options.action || "idle");
  const effect = String(options.effect || "auto");
  const resolvedEffect = effect === "auto"
    ? (action === "wave" || action === "bounce" ? "motion_lines" : action === "heart_hug" ? "hearts" : action === "thumbs_up" || action === "roll_unroll" || action === "edge_curl_wave" || action === "top_curl_flap" ? "sparkles" : action === "sleepy_hug" ? "zzz" : "none")
    : effect;
  const parsed = parseSvgToLottieShapeGroups(svg, options);
  const shapeGroups = options.reverseShapes === true ? [...parsed.groups].reverse() : parsed.groups;

  if (action === "top_curl_flap") {
    const split = splitTopCurlGroups(shapeGroups);
    const baseLayer = makeShapeLayer({
      name: "RecraftSvgArtworkBase",
      transform: {
        position: staticVec([CANVAS.cx, CANVAS.cy]),
      },
      op: duration,
      shapes: split.base,
    });
    const layers = [baseLayer];

    if (split.curl.length > 0) {
      const curlLayer = makeShapeLayer({
        name: "TopCurlFlap",
        transform: topCurlFlapTransform(duration, split.hinge),
        op: duration,
        shapes: split.curl,
      });
      layers.unshift(curlLayer);
    }

    layers.push(...effectLayers(resolvedEffect, duration));

    return {
      tgs: 1,
      v: "5.5.2",
      fr: 60,
      ip: 0,
      op: duration,
      w: CANVAS.width,
      h: CANVAS.height,
      nm: "recraft_svg_top_curl_flap_tgs_sticker",
      ddd: 0,
      assets: [],
      layers,
      meta: {
        g: "onmint-svg-tgs",
        svgShapeGroups: parsed.metadata.shapeGroups,
        svgTruncated: parsed.metadata.truncated,
        motionTemplate: action,
        pseudoParts: {
          topCurlGroups: split.curl.length,
          baseGroups: split.base.length,
          hinge: split.hinge,
        },
      },
    };
  }

  const artworkLayer = makeShapeLayer({
    name: "RecraftSvgArtwork",
    transform: actionTransform(action, duration),
    op: duration,
    shapes: shapeGroups,
  });
  if (action === "roll_unroll") {
    applyRollUnrollPathMorph(artworkLayer, duration);
  } else if (action === "edge_curl_wave") {
    applyEdgeCurlWavePathMorph(artworkLayer, duration, { edge: options.edge });
  } else if (action === "organic_warp") {
    applyOrganicWarpPathMorph(artworkLayer, duration);
  }
  const layers = [artworkLayer, ...effectLayers(resolvedEffect, duration)];

  return {
    tgs: 1,
    v: "5.5.2",
    fr: 60,
    ip: 0,
    op: duration,
    w: CANVAS.width,
    h: CANVAS.height,
    nm: "recraft_svg_tgs_sticker",
    ddd: 0,
    assets: [],
    layers,
    meta: {
      g: "onmint-svg-tgs",
      svgShapeGroups: parsed.metadata.shapeGroups,
      svgTruncated: parsed.metadata.truncated,
      motionTemplate: action,
    },
  };
}

export function svgToTgsBuffer(svg, options = {}) {
  const lottie = buildLottieFromSvg(svg, options);
  assertLottieForTelegram(lottie);
  return {
    buffer: lottieToTgsBuffer(lottie),
    lottie,
  };
}

export function summarizeSvgTgs(svg, options = {}) {
  const result = svgToTgsBuffer(svg, options);
  return {
    sizeBytes: result.buffer.length,
    layers: Array.isArray(result.lottie.layers) ? result.lottie.layers.length : 0,
    durationFrames: result.lottie.op,
    fps: result.lottie.fr,
    svgShapeGroups: result.lottie.meta?.svgShapeGroups ?? 0,
    svgTruncated: result.lottie.meta?.svgTruncated === true,
  };
}
