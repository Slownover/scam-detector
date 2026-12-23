import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import {
  isImageFile,
  loadModel,
  normalize,
  threadLimit,
} from "./utils.js";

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

test("loadModel refuse un modèle absent ou abîmé", (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "scam-detector-"));
  t.after(() => fs.rmSync(folder, { recursive: true }));
  const file = path.join(folder, "model.json");
  const load = (model: unknown) => {
    fs.writeFileSync(file, JSON.stringify(model));
    return loadModel(file);
  };

  assert.throws(() => loadModel(file), /introuvable/);
  const weights = new Array(384).fill(0.5);
  assert.deepEqual(load({ weights, bias: 1 }), { weights, bias: 1 });
  for (const damaged of [
    null,
    {},
    { weights },
    { weights: weights.slice(1), bias: 1 },
    { weights: [...weights.slice(1), null], bias: 1 },
  ]) {
    assert.throws(() => load(damaged), /abîmé/);
  }
});

test("le nombre de fils n'est fixé que si les cœurs sont limités", () => {
  assert.deepEqual(threadLimit(2, 40), { intraOpNumThreads: 2 });
  assert.deepEqual(threadLimit(4, 4), {});
});
