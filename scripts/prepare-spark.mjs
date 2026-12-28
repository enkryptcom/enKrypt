// Repack the reviewed Spark binary without recompiling its executable code.
// Run from the repository root. The original files come from local Git history.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";

const dir = "packages/extension/src/libs/utils/wasmModule";
const source = (ext, sha256) => {
  const data = execFileSync(
    "git",
    ["show", `7e82d655928eb6cfc2cd97e34b85a22cfd0d5138:${dir}/spark.${ext}`],
    { maxBuffer: 12 << 20 },
  );
  assert.equal(createHash("sha256").update(data).digest("hex"), sha256);
  return data;
};
const wasm = source(
  "wasm",
  "de12012108d5cb0db285b978e2ac8be805ac2e92be18c76ed769b849fdb767c1",
);
const glue = source(
  "js",
  "7b4c49daddb6d43b1027fd6ae2558d3a61adf0b5f4a526220d1e5eccf7c0f8dc",
).toString();
const remove = /^js_getSpendKey_(s1|s2|r)(_hex)?$/;

// Section lengths, export counts and indexes are unsigned LEB128.
let pos = 8;
const read = () => {
  let value = 0;
  let shift = 0;
  do {
    value |= (wasm[pos] & 127) << shift;
    shift += 7;
  } while (wasm[pos++] & 128);
  return value;
};
const encode = (n) =>
  Buffer.from(n < 128 ? [n] : [(n & 127) | 128, ...encode(n >>> 7)]);
const sections = [wasm.subarray(0, pos)];
while (pos < wasm.length) {
  const start = pos;
  const id = wasm[pos++];
  const size = read();
  const end = pos + size;
  if (id === 7) {
    const count = read();
    const exports = [];
    for (let i = 0; i < count; i++) {
      const entry = pos;
      const length = read();
      const name = wasm.toString("utf8", pos, pos + length);
      pos += length + 1; // name and kind
      read(); // index
      if (!remove.test(name)) exports.push(wasm.subarray(entry, pos));
    }
    assert.equal(pos, end);
    assert.equal(count - exports.length, 6);
    const payload = Buffer.concat([encode(exports.length), ...exports]);
    sections.push(Buffer.from([id]), encode(payload.length), payload);
  } else if (id !== 0) {
    // The pinned file's custom sections contain only names and DWARF.
    sections.push(wasm.subarray(start, end));
  }
  pos = end;
}
const packed = Buffer.concat(sections);
assert(WebAssembly.validate(packed));
writeFileSync(`${dir}/spark.wasm`, packed);
writeFileSync(
  `${dir}/spark.js`,
  glue.replace(/^var _js_getSpendKey_.*\n/gm, ""),
);
