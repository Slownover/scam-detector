import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";

import { seededRandom } from "./augment.js";
import { distance, fingerprintsOf, fromHex, isKnown, toHex } from "./fingerprint.js";
import { type Bitmap, loadImage } from "./views.js";

// Image composée de rectangles colorés, différente pour chaque graine
async function poster(seed: string): Promise<Buffer> {
  const random = seededRandom(seed);
  const n = (max: number) => Math.floor(random() * max);
  const shapes = Array.from(
    { length: 25 },
    () =>
      `<rect x="${n(500)}" y="${n(350)}" width="${40 + n(200)}" height="${30 + n(150)}" fill="rgb(${n(256)},${n(256)},${n(256)})"/>`,
  );
  return sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#345"/>${shapes.join("")}</svg>`,
    ),
  )
    .png()
    .toBuffer();
}

const prints = async (image: Buffer | Bitmap) =>
  fingerprintsOf(Buffer.isBuffer(image) ? await loadImage(image) : image);

test("une copie réduite et recompressée est reconnue", async () => {
  const known = await prints(await poster("a"));
  const copy = await sharp(await poster("a")).resize(300).jpeg({ quality: 40 }).toBuffer();
  assert.equal(isKnown(known, await prints(copy)), true);
});

test("une copie entourée de bandes est reconnue", async () => {
  const known = await prints(await poster("a"));
  const banded = await sharp(await poster("a"))
    .extend({ top: 300, bottom: 300, background: "#000" })
    .png()
    .toBuffer();
  assert.equal(isKnown(known, await prints(banded)), true);
});

test("une autre image n'est pas reconnue", async () => {
  const known = await prints(await poster("a"));
  for (const seed of ["b", "c", "d", "e"]) {
    assert.equal(isKnown(known, await prints(await poster(seed))), false);
  }
});

test("distance compte les bits différents", () => {
  const zero = new Uint32Array(8);
  const other = new Uint32Array(8);
  other[0] = 0b1011;
  other[7] = 0x80000000;
  assert.equal(distance(zero, other), 4);
});

test("toHex et fromHex sont inverses", async () => {
  const [print] = await prints(await poster("a"));
  assert.match(toHex(print!), /^[0-9a-f]{64}$/);
  assert.deepEqual(fromHex(toHex(print!)), print);
});

test("fromHex refuse une empreinte abîmée, qui ressemblerait à toutes les images", () => {
  for (const hex of ["", "000e8101", "z".repeat(64), "0".repeat(65)]) {
    assert.throws(() => fromHex(hex), /Empreinte invalide/);
  }
});
