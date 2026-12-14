const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { decodeDds, encodePng, ddsAsPngAsync } = require("../src/lib/dds.cjs");
const { findZiboDir } = require("../src/config.cjs");

// a 4x4 DXT1 DDS: one block, color0 pure red, color1 pure blue, every pixel index 1 (blue) except the first (red)
function tinyDds() {
  const b = Buffer.alloc(128 + 8); b.write("DDS ", 0, "ascii"); b.writeInt32LE(4, 12); b.writeInt32LE(4, 16); b.write("DXT1", 84, "ascii");
  b.writeUInt16LE(0xf800, 128); b.writeUInt16LE(0x001f, 130); b.writeUInt32LE(0x55555554, 132); return b;
}

test("DDS (DXT1) decodes to RGBA and encodes to a PNG", () => {
  const img = decodeDds(tinyDds());
  assert.strictEqual(img.width, 4); assert.strictEqual(img.height, 4);
  assert.deepStrictEqual([...img.rgba.subarray(0, 4)], [255, 0, 0, 255]);
  assert.deepStrictEqual([...img.rgba.subarray(4, 8)], [0, 0, 255, 255]);
  const png = encodePng(img);
  assert.deepStrictEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.strictEqual(png.readUInt32BE(16), 4);
  assert.throws(() => { const b = tinyDds(); b.write("DXT3", 84, "ascii"); decodeDds(b); }, /not supported/);
});

test("DDS to PNG in a worker thread, cached", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dds-")), src = path.join(dir, "t.dds"), out = path.join(dir, "cache", "t.png");
  fs.writeFileSync(src, tinyDds());
  try {
    assert.strictEqual(await ddsAsPngAsync(src, out), out);
    assert.ok(fs.readFileSync(out).length > 30);
    assert.strictEqual(await ddsAsPngAsync(src, out), out, "cached");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("the Zibo folder is found by its b738.acf, one or two levels under Aircraft", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xp-"));
  try {
    assert.strictEqual(findZiboDir(dir), "");
    // the Laminar 737 has a b738.acf too, without the Zibo xlua scripts
    fs.mkdirSync(path.join(dir, "Aircraft", "Laminar Research", "Boeing 737-800"), { recursive: true });
    fs.writeFileSync(path.join(dir, "Aircraft", "Laminar Research", "Boeing 737-800", "b738.acf"), "");
    fs.mkdirSync(path.join(dir, "Aircraft", "Zibo", "B737-800X", "plugins", "xlua", "scripts", "B738.a_fms"), { recursive: true });
    fs.writeFileSync(path.join(dir, "Aircraft", "Zibo", "B737-800X", "b738.acf"), "");
    assert.strictEqual(findZiboDir(dir), path.join(dir, "Aircraft", "Zibo", "B737-800X"));
    assert.strictEqual(findZiboDir(""), "");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
