import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { prisma } from "../data/prisma.mjs";

const execFileAsync = promisify(execFile);

let cachedBinaries = null;

const workerHeartbeats = new Map();

async function probeBinary(name) {
  try {
    await execFileAsync(name, ["-version"], { timeout: 2000 });
    return true;
  } catch {
    return false;
  }
}

async function getBinariesStatus() {
  if (cachedBinaries) {
    return cachedBinaries;
  }

  const [ffmpeg, ffprobe] = await Promise.all([
    probeBinary("ffmpeg"),
    probeBinary("ffprobe"),
  ]);

  cachedBinaries = {
    ffmpeg,
    ffprobe,
    probedAt: new Date().toISOString(),
  };

  return cachedBinaries;
}

export function recordWorkerHeartbeat(name) {
  workerHeartbeats.set(String(name), Date.now());
}

function serializeWorkerHeartbeats() {
  const out = {};
  const now = Date.now();

  for (const [name, ts] of workerHeartbeats.entries()) {
    out[name] = {
      lastBeatAt: new Date(ts).toISOString(),
      ageSec: Math.round((now - ts) / 1000),
    };
  }

  return out;
}

export async function getHealthSnapshot() {
  const binaries = await getBinariesStatus();

  let dbOk = false;
  let dbLatencyMs = null;

  try {
    const start = Date.now();
    await prisma.$queryRaw`SELECT 1`;
    dbLatencyMs = Date.now() - start;
    dbOk = true;
  } catch {
    dbOk = false;
  }

  const workers = serializeWorkerHeartbeats();
  const ok = binaries.ffmpeg && binaries.ffprobe && dbOk;

  return {
    ok,
    ffmpeg: binaries.ffmpeg,
    ffprobe: binaries.ffprobe,
    db: { ok: dbOk, latencyMs: dbLatencyMs },
    workers,
    nodeVersion: process.version,
    uptimeSec: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  };
}
