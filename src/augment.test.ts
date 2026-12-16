import assert from "node:assert/strict";
import { test } from "node:test";

import { inScreenshot, seededRandom, withBands } from "./augment.js";
import type { Bitmap } from "./views.js";

const image: Bitmap = {
  data: Buffer.from(Array.from({ length: 300 * 200 * 3 }, (_, i) => (i * 37) % 256)),
  width: 300,
  height: 200,
};

test("seededRandom redonne la même suite pour la même graine", () => {
  const a = seededRandom("abc");
  const b = seededRandom("abc");
  assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
  assert.notEqual(seededRandom("abc")(), seededRandom("abd")());
});

test("withBands donne une image haute, de largeur inchangée", async () => {
  const banded = await withBands(image, seededRandom("x"));
  assert.equal(banded.width, 300);
  assert.ok(banded.height >= 450, `hauteur ${banded.height}`);
  assert.equal(banded.data.length, banded.width * banded.height * 3);
});

for (const decor of ["train", "test"] as const) {
  test(`inScreenshot (${decor}) place l'image dans un écran de téléphone`, async () => {
    const shot = await inScreenshot(image, seededRandom("x"), decor);
    assert.ok(shot.height / shot.width > 1.7);
    assert.equal(shot.data.length, shot.width * shot.height * 3);
  });
}

test("les décors d'entraînement et de test sont différents", async () => {
  const train = await inScreenshot(image, seededRandom("x"), "train");
  const test = await inScreenshot(image, seededRandom("x"), "test");
  assert.notDeepEqual(train.data, test.data);
});
