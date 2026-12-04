import { strict as assert } from "node:assert";
import { test } from "node:test";
import { audioRange } from "../lib/releases/range";

test("audio ranges support complete, open and suffix requests", () => {
  assert.deepEqual(audioRange(null, 100), {
    start: 0,
    end: 99,
    partial: false,
  });
  assert.deepEqual(audioRange("bytes=10-19", 100), {
    start: 10,
    end: 19,
    partial: true,
  });
  assert.deepEqual(audioRange("bytes=90-", 100), {
    start: 90,
    end: 99,
    partial: true,
  });
  assert.deepEqual(audioRange("bytes=-10", 100), {
    start: 90,
    end: 99,
    partial: true,
  });
  assert.deepEqual(audioRange("bytes=-200", 100), {
    start: 0,
    end: 99,
    partial: true,
  });
});

test("audio ranges reject unsatisfiable and malformed requests", () => {
  for (const header of [
    "bytes=-0",
    "bytes=100-",
    "bytes=20-10",
    "bytes=-",
    "bytes=0-1,3-4",
    "bytes=99999999999999999-",
  ]) {
    assert.equal(audioRange(header, 100), null);
  }
  assert.equal(audioRange(null, 0), null);
});
