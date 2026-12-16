import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import sharp from "sharp";

import { loadExamples } from "./dataset.js";

async function folderWithImage(
  t: { after(fn: () => void): void },
  height = 80,
) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "scam-detector-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  const images = path.join(root, "images");
  fs.mkdirSync(images);
  const data = Buffer.from(Array.from({ length: 80 * height * 3 }, (_, i) => (i * 37 + (i >> 6) * 91) % 256));
  const image = sharp(data, { raw: { width: 80, height, channels: 3 } });
  await image.png().toFile(path.join(images, "a.png"));
  return { images, cache: path.join(root, "cache") };
}

test("loadExamples prépare les versions à apprendre et les situations à évaluer", async (t) => {
  const { images, cache } = await folderWithImage(t);
  const [example] = await loadExamples(async () => [0.5, -2], images, 1, cache);
  assert.equal(example!.y, 1);
  assert.equal(example!.train.length, 3);
  assert.deepEqual(Object.keys(example!.views), ["plain", "bands", "screenshot"]);
  assert.deepEqual(example!.train[0], [0.5, -2]);
});

test("loadExamples ne recalcule pas une image déjà analysée", async (t) => {
  const { images, cache } = await folderWithImage(t);
  const first = await loadExamples(async () => [0.25], images, 0, cache);
  const again = await loadExamples(
    async () => assert.fail("l'image est déjà analysée"),
    images,
    0,
    cache,
  );
  assert.deepEqual(again, first);
});

test("les carrés d'une image allongée sont appris seulement si elle est normale", async (t) => {
  const { images, cache } = await folderWithImage(t, 200);
  let calls = 0;
  const embed = async () => [++calls];
  const [legit] = await loadExamples(embed, images, 0, cache);
  const [scam] = await loadExamples(embed, images, 1, cache);
  assert.equal(scam!.train.length, 3);
  assert.deepEqual(legit!.train, [...scam!.train, ...scam!.views.plain!.slice(1)]);
  assert.equal(legit!.train.length, 6);
});

test("loadExamples renvoie une liste vide pour un dossier absent", async () => {
  assert.deepEqual(await loadExamples(async () => [0], "./inexistant", 0, "./cache"), []);
});
