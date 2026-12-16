import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";

import { UnreadableImageError, buildDetector } from "./detector.js";
import { fingerprintsOf } from "./fingerprint.js";
import { type Bitmap, loadImage } from "./views.js";

const noise = await sharp(
  Buffer.from(Array.from({ length: 100 * 100 * 3 }, (_, i) => (i * 37 + (i >> 6) * 91) % 256)),
  { raw: { width: 100, height: 100, channels: 3 } },
)
  .png()
  .toBuffer();

const model = { weights: [1], bias: 0 };

test("check renvoie le score du modèle et applique le seuil", async () => {
  const options = { embed: async () => [1], model, known: [] };
  const { score, isScam, known } = await buildDetector(options).check(noise);
  assert.ok(Math.abs(score - 0.731) < 0.001);
  assert.equal(isScam, false);
  assert.equal(known, false);
  const strict = buildDetector({ ...options, threshold: 0.7 });
  assert.equal((await strict.check(noise)).isScam, true);
});

test("check analyse chaque vue et retient la plus suspecte", async () => {
  const tall = await sharp(noise).resize(100, 300, { fit: "fill" }).png().toBuffer();
  const seen: Bitmap[] = [];
  const embed = async (view: Bitmap) => [seen.push(view) === 3 ? 5 : -5];
  const { score } = await buildDetector({ embed, model, known: [] }).check(tall);
  assert.equal(seen.length, 4);
  assert.ok(score > 0.99);
});

test("check reconnaît un scam connu sans lancer le modèle", async () => {
  const known = await fingerprintsOf(await loadImage(noise));
  const embed = async () => assert.fail("le modèle ne devrait pas être lancé");
  const verdict = await buildDetector({ embed, model, known }).check(noise);
  assert.deepEqual(verdict, { score: 1, isScam: true, known: true });
});

test("check signale clairement une image illisible", async () => {
  const detector = buildDetector({ embed: async () => [0], model, known: [] });
  await assert.rejects(detector.check(Buffer.from("bonjour")), UnreadableImageError);
});
