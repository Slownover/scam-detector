import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";

import { type Bitmap, loadImage, squares, toModelInput, trimBorders, viewsOf } from "./views.js";

// Image colorée non uniforme, pour que le rognage n'y touche pas
async function picture(width: number, height: number): Promise<Buffer> {
  const data = Buffer.alloc(width * height * 3);
  for (let i = 0; i < data.length; i++) data[i] = (i * 37 + (i >> 5) * 91) % 256;
  return sharp(data, { raw: { width, height, channels: 3 } }).png().toBuffer();
}

const size = ({ width, height }: Bitmap) => [width, height];

test("loadImage accepte un fichier en mémoire et renvoie trois canaux", async () => {
  const image = await loadImage(await picture(60, 40));
  assert.deepEqual(size(image), [60, 40]);
  assert.equal(image.data.length, 60 * 40 * 3);
});

test("loadImage convertit une image grise ou transparente", async () => {
  const grey = await sharp(await picture(20, 20)).greyscale().jpeg().toBuffer();
  const clear = await sharp(await picture(20, 20)).ensureAlpha(0).png().toBuffer();
  assert.equal((await loadImage(grey)).data.length, 20 * 20 * 3);
  const image = await loadImage(clear);
  assert.deepEqual([...image.data.subarray(0, 3)], [128, 128, 128]);
});

test("loadImage réduit les grandes images", async () => {
  assert.deepEqual(size(await loadImage(await picture(2400, 1200))), [1200, 600]);
});

test("loadImage refuse un fichier qui n'est pas une image", async () => {
  await assert.rejects(loadImage(Buffer.from("bonjour")));
});

test("trimBorders retire des bandes noires", async () => {
  const banded = await sharp(await picture(100, 80))
    .extend({ top: 60, bottom: 60, background: "#000" })
    .png()
    .toBuffer();
  const [width, height] = size(await trimBorders(await loadImage(banded)));
  assert.ok(width! >= 98 && height! >= 78 && height! <= 82, `${width}x${height}`);
});

test("trimBorders garde une image unie telle quelle", async () => {
  const blank = await sharp({
    create: { width: 50, height: 50, channels: 3, background: "#222" },
  })
    .png()
    .toBuffer();
  assert.deepEqual(size(await trimBorders(await loadImage(blank))), [50, 50]);
});

test("squares couvre le début, le milieu et la fin d'une image allongée", async () => {
  const image = await loadImage(await picture(40, 100));
  const parts = await squares(image);
  assert.deepEqual(parts.map(size), [[40, 40], [40, 40], [40, 40]]);
  assert.deepEqual(parts[0]!.data.subarray(0, 120), image.data.subarray(0, 120));
  assert.deepEqual(parts[2]!.data.subarray(-120), image.data.subarray(-120));
});

test("squares ne découpe pas une image presque carrée", async () => {
  assert.equal((await squares(await loadImage(await picture(100, 110)))).length, 0);
});

test("viewsOf renvoie l'image rognée puis ses carrés", async () => {
  const views = await viewsOf(await loadImage(await picture(40, 100)));
  assert.deepEqual(views.map(size), [[40, 100], [40, 40], [40, 40], [40, 40]]);
});

test("toModelInput place l'image entière au centre de 256 x 256", async () => {
  const input = await toModelInput(await loadImage(await picture(100, 100)));
  assert.deepEqual([input.width, input.height, input.channels], [256, 256, 3]);
  assert.deepEqual([...input.data.subarray(0, 3)], [128, 128, 128]);
});
