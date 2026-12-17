import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";

import { loadFrames, stillsOf } from "./frames.js";

// Un disque blanc dont la place change avec le numéro
const drawing = (n: number) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#123"/><circle cx="${15 + ((n * 23) % 50)}" cy="${15 + ((n * 37) % 50)}" r="14" fill="#fff"/></svg>`,
    ),
  )
    .png()
    .toBuffer();

async function animation(numbers: number[], delay: number[]): Promise<Buffer> {
  return sharp(await Promise.all(numbers.map(drawing)), { join: { animated: true } })
    .gif({ delay })
    .toBuffer();
}

test("une image fixe donne une seule image", async () => {
  assert.equal((await loadFrames(await drawing(0))).length, 1);
});

test("les images identiques d'une animation ne sont gardées qu'une fois", async () => {
  const still = await animation([1, 1, 1, 1, 2], [100, 100, 100, 100, 100]);
  assert.equal((await loadFrames(still)).length, 2);
});

test("une longue animation est limitée à quatre images, la plus longtemps affichée d'abord", async () => {
  const numbers = Array.from({ length: 40 }, (_, i) => i);
  // 11 n'est pas une des images réparties sur la durée
  const frames = await loadFrames(await animation(numbers, numbers.map((n) => (n === 11 ? 9000 : 20))));
  assert.equal(frames.length, 4);
  const [expected] = await loadFrames(await animation([11, 11], [20, 20]));
  assert.deepEqual(frames[0], expected);
});

test("un fichier qui n'est pas une image est refusé", async () => {
  await assert.rejects(loadFrames(Buffer.from("bonjour")));
});

test("une image fixe en jpg, png ou webp est gardée telle quelle", async () => {
  const png = await drawing(0);
  const jpg = await sharp(png).jpeg().toBuffer();
  assert.deepEqual(await stillsOf(png), [{ content: png, ext: ".png" }]);
  assert.deepEqual(await stillsOf(jpg), [{ content: jpg, ext: ".jpg" }]);
});

test("une animation ou un autre format devient une ou plusieurs images png", async () => {
  const avif = await sharp(await drawing(0)).avif().toBuffer();
  for (const [image, count] of [[avif, 1], [await animation([1, 1, 2], [20, 20, 20]), 2]] as const) {
    const stills = await stillsOf(image);
    assert.equal(stills.length, count);
    for (const { content, ext } of stills) {
      assert.equal(ext, ".png");
      assert.equal((await sharp(content).metadata()).format, "png");
    }
  }
});
