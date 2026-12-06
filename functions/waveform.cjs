const ffmpeg = require("ffmpeg-static");
const ffprobe = require("ffprobe-static").path;
const { execFile, spawn } = require("node:child_process");
const { promisify } = require("node:util");

const probe = promisify(execFile);
const RATE = 16000;
const COUNT = 600;

async function generateWaveform(input) {
  const { stdout } = await probe(
    ffprobe,
    [
      "-v",
      "error",
      "-protocol_whitelist",
      "file,pipe",
      "-show_entries",
      "format=duration",
      "-of",
      "json",
      input,
    ],
    { timeout: 30000 },
  );
  const duration = Number(JSON.parse(stdout).format?.duration);
  if (!Number.isFinite(duration) || duration <= 0)
    throw new Error("Audio has no valid duration");

  const peaks = new Array(COUNT).fill(0);
  let samples = 0;
  let remaining = Buffer.alloc(0);
  let errors = "";
  const child = spawn(ffmpeg, [
    "-nostdin",
    "-v",
    "error",
    "-protocol_whitelist",
    "file,pipe",
    "-i",
    input,
    "-map",
    "0:a:0",
    "-vn",
    "-ac",
    "2",
    "-ar",
    String(RATE),
    "-f",
    "s16le",
    "pipe:1",
  ]);
  const timer = setTimeout(() => child.kill("SIGKILL"), 510000);
  try {
    await new Promise((resolve, reject) => {
      child.stdout.on("data", (chunk) => {
        const bytes = remaining.length
          ? Buffer.concat([remaining, chunk])
          : chunk;
        const end = bytes.length - (bytes.length % 4);
        for (let offset = 0; offset < end; offset += 4) {
          const index = Math.min(
            COUNT - 1,
            Math.floor((samples++ * COUNT) / (duration * RATE)),
          );
          peaks[index] = Math.max(
            peaks[index],
            Math.abs(bytes.readInt16LE(offset)),
            Math.abs(bytes.readInt16LE(offset + 2)),
          );
        }
        remaining = bytes.subarray(end);
      });
      child.stderr.on("data", (chunk) => {
        errors = (errors + chunk.toString()).slice(-10000);
      });
      child.on("error", reject);
      child.on("close", (code) => {
        if (code !== 0)
          reject(new Error(`Waveform decoding failed (${code}): ${errors}`));
        else if (!samples || remaining.length)
          reject(new Error("Waveform decoding produced invalid audio"));
        else resolve();
      });
    });
  } finally {
    clearTimeout(timer);
  }
  const maximum = Math.max(...peaks);
  return maximum
    ? peaks.map((value) => Math.round((value / maximum) * 1000) / 1000)
    : peaks;
}

module.exports = { generateWaveform };
