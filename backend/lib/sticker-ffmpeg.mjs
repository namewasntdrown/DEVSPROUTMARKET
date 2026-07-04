import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";

function createMediaError(message, statusCode = 500) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function execFileAsync(command, args) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        error.stdout = stdout;
        error.stderr = stderr;
        reject(error);
        return;
      }

      resolve({ stdout, stderr });
    });
  });
}

async function ensureBinaryAvailable(binaryName) {
  try {
    await execFileAsync(binaryName, ["-version"]);
  } catch (error) {
    throw createMediaError(`${binaryName} is not available on this server`, 503);
  }
}

function buildScaleFilter() {
  return "fps=30,scale=512:512:force_original_aspect_ratio=decrease:flags=lanczos,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000";
}

function isStaticInput(filePath) {
  return [".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"].includes(path.extname(String(filePath)).toLowerCase());
}

export async function convertToVideoStickerWebm(inputPath, outputPath) {
  await ensureBinaryAvailable("ffmpeg");
  await fs.promises.mkdir(path.dirname(outputPath), { recursive: true });

  const attempts = [
    { crf: 34, bitrate: "0" },
    { crf: 40, bitrate: "0" },
    { crf: 46, bitrate: "0" },
  ];

  for (const attempt of attempts) {
    const args = [
      "-y",
      ...(isStaticInput(inputPath) ? ["-loop", "1", "-t", "3"] : ["-t", "3"]),
      "-i",
      inputPath,
      "-an",
      "-sn",
      "-vf",
      buildScaleFilter(),
      "-pix_fmt",
      "yuva420p",
      "-c:v",
      "libvpx-vp9",
      "-b:v",
      attempt.bitrate,
      "-crf",
      String(attempt.crf),
      "-row-mt",
      "1",
      "-deadline",
      "good",
      "-cpu-used",
      "4",
      "-threads",
      "2",
      outputPath,
    ];

    await execFileAsync("ffmpeg", args).catch((error) => {
      throw createMediaError(error?.stderr?.trim() || "ffmpeg conversion failed", 502);
    });

    const stats = await fs.promises.stat(outputPath);

    if (stats.size <= 256 * 1024) {
      return {
        outputPath,
        sizeBytes: stats.size,
      };
    }
  }

  throw createMediaError("WEBM conversion could not get under the 256 KB sticker size limit", 422);
}

export async function generateVideoStickerPreview(inputPath, outputPath) {
  await ensureBinaryAvailable("ffmpeg");
  await fs.promises.mkdir(path.dirname(outputPath), { recursive: true });

  await execFileAsync("ffmpeg", [
    "-y",
    "-i",
    inputPath,
    "-frames:v",
    "1",
    "-vf",
    "scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=white",
    outputPath,
  ]).catch((error) => {
    throw createMediaError(error?.stderr?.trim() || "ffmpeg preview generation failed", 502);
  });

  return outputPath;
}

export async function probeMediaFile(filePath) {
  await ensureBinaryAvailable("ffprobe");

  const { stdout } = await execFileAsync("ffprobe", [
    "-v",
    "error",
    "-show_format",
    "-show_streams",
    "-of",
    "json",
    filePath,
  ]).catch((error) => {
    throw createMediaError(error?.stderr?.trim() || "ffprobe inspection failed", 502);
  });

  try {
    return JSON.parse(stdout);
  } catch {
    throw createMediaError("ffprobe returned invalid JSON", 502);
  }
}
