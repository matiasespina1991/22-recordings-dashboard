import { strict as assert } from "node:assert";
import { test } from "node:test";
import { uploadAudio } from "../lib/releases/upload";

test("resumable upload checks the acknowledged offset after a connection loss", async () => {
  const previous = Object.getOwnPropertyDescriptor(
    globalThis,
    "XMLHttpRequest",
  );
  const requests: string[] = [];
  const responses = [
    { status: 308, range: "bytes=0-8388607" },
    { error: true },
    { status: 308, range: "bytes=0-8388607" },
    { status: 200 },
  ];
  class FakeRequest {
    upload: { onprogress?: (event: { loaded: number }) => void } = {};
    onload?: () => void;
    onerror?: () => void;
    onabort?: () => void;
    status = 0;
    range: string | null = null;
    open() {}
    setRequestHeader(_name: string, value: string) {
      requests.push(value);
    }
    getResponseHeader() {
      return this.range;
    }
    abort() {
      this.onabort?.();
    }
    send() {
      const response = responses.shift();
      if (!response) throw new Error("Unexpected request");
      queueMicrotask(() => {
        if (response.error) return this.onerror?.();
        this.status = response.status!;
        this.range = response.range || null;
        this.onload?.();
      });
    }
  }
  Object.defineProperty(globalThis, "XMLHttpRequest", {
    configurable: true,
    value: FakeRequest,
  });
  try {
    const file = new File([new Uint8Array(8 * 1024 * 1024 + 32)], "track.wav");
    const progress: number[] = [];
    await uploadAudio(
      "https://example.invalid/upload",
      file,
      new AbortController().signal,
      (value) => progress.push(value),
    );
    assert.deepEqual(requests, [
      "bytes 0-8388607/8388640",
      "bytes 8388608-8388639/8388640",
      "bytes */8388640",
      "bytes 8388608-8388639/8388640",
    ]);
    assert.equal(progress.at(-1), 100);
  } finally {
    if (previous) Object.defineProperty(globalThis, "XMLHttpRequest", previous);
    else Reflect.deleteProperty(globalThis, "XMLHttpRequest");
  }
});
