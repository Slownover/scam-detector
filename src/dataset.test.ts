import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import sharp from "sharp";

import type { Example } from "./classifier.js";
import { loadExamples, loadReadings, withoutCopies, withoutNearCopies } from "./dataset.js";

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

test("withoutCopies retire les images déjà présentes dans les tests, même renommées", async (t) => {
  const { images, cache } = await folderWithImage(t);
  const others = await folderWithImage(t, 60);
  fs.copyFileSync(path.join(images, "a.png"), path.join(others.images, "copie.png"));
  const embed = async () => [1];
  const tests = await loadExamples(embed, images, 1, cache);
  const examples = await loadExamples(embed, others.images, 1, others.cache);
  assert.equal(examples.length, 2);
  assert.deepEqual(
    withoutCopies(examples, tests).map(({ source }) => path.basename(source)),
    ["a.png"],
  );
});

test("loadReadings lit chaque image une seule fois et note la durée", async (t) => {
  const { images, cache } = await folderWithImage(t);
  const examples = await loadExamples(async () => [1], images, 0, cache);
  let calls = 0;
  async function* readText() {
    calls++;
    yield "Promo code";
    yield "$3000";
  }
  const [first] = await loadReadings(readText, examples, cache);
  const [again] = await loadReadings(readText, examples, cache);
  assert.deepEqual(first!.lines, ["Promo code", "$3000"]);
  assert.ok(first!.ms >= 0);
  assert.deepEqual(again, first);
  assert.equal(calls, 1);
});

test("withoutNearCopies écarte les images presque identiques à une image apprise", () => {
  const example = (source: string, x: number[]): Example => ({ source, y: 1, train: [x], views: {} });
  const learned = [example("apprise", [1, 0, 0])];
  const kept = withoutNearCopies(
    [example("recompressée", [1, 0.1, 0]), example("autre", [0.6, 0.8, 0])],
    learned,
  );
  assert.deepEqual(kept.map(({ source }) => source), ["autre"]);
  assert.equal(withoutNearCopies([example("seule", [1, 0, 0])], []).length, 1);
});
