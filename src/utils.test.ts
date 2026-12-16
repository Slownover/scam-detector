import assert from "node:assert/strict";
import { test } from "node:test";

import { isImageFile, normalize } from "./utils.js";

test("isImageFile accepte les formats gérés, quelle que soit la casse", () => {
  assert.equal(isImageFile("a.PNG"), true);
  assert.equal(isImageFile("dossier/b.jpeg"), true);
  assert.equal(isImageFile("c.webp"), true);
  assert.equal(isImageFile(".gitignore"), false);
  assert.equal(isImageFile("d.gif"), false);
});

test("normalize fixe la norme à un quart de la racine de la dimension", () => {
  const norm = Math.hypot(...normalize(Array.from({ length: 384 }, (_, i) => i + 1)));
  assert.ok(Math.abs(norm - Math.sqrt(384) / 4) < 1e-9);
  assert.deepEqual(normalize([0, 0]), [0, 0]);
});
