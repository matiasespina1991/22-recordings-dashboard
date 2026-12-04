const ffmpeg = require("ffmpeg-static");
const ffprobe = require("ffprobe-static").path;
const { spawn } = require("node:child_process");
const { stat } = require("node:fs/promises");

function run(command, args) {
  return new Promise((resolve, reject) => {
    const process = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    let errors = "";
    process.stdout.on("data", (chunk) => {
      output = (output + chunk.toString()).slice(-100000);
    });
    process.stderr.on("data", (chunk) => {
      errors = (errors + chunk.toString()).slice(-100000);
    });
    const timer = setTimeout(() => process.kill("SIGKILL"), 510000);
    process.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    process.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(output);
      else reject(new Error(`Audio processing failed (${code}): ${errors}`));
    });
  });
}

async function convertAudio(input, output, filename) {
  const probe = JSON.parse(
    await run(ffprobe, [
      "-v",
      "error",
      "-protocol_whitelist",
      "file,pipe",
      "-show_entries",
      "format=format_name:stream=codec_type",
      "-of",
      "json",
      input,
    ]),
  );
  const extension = filename.split(".").pop().toLowerCase();
  if (
    !["wav", "flac", "mp3"].includes(extension) ||
    !String(probe.format?.format_name || "")
      .split(",")
      .includes(extension) ||
    !Array.isArray(probe.streams) ||
    !probe.streams.some((stream) => stream.codec_type === "audio")
  )
    throw new Error("Unsupported audio format");
  await run(ffmpeg, [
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
    "-map_metadata",
    "-1",
    "-c:a",
    "libopus",
    "-b:a",
    "128k",
    "-f",
    "webm",
    output,
  ]);
  if (!(await stat(output)).size) throw new Error("Empty output");
}

module.exports = { convertAudio };
