import assert from "node:assert/strict";
import { test } from "node:test";

import { isUseful, labelFromName } from "./labels.js";

const CASES: [string, string | null][] = [
  ["scam01.png", "scam"],
  ["Mon_Scam.png", "scam"],
  ["Discord_légit.jpg", "legit"],
  ["légitime-2.webp", "legit"],
  ["scammer.png", null],
  ["photo.png", null],
  ["scam_legit.png", null],
  ["pas-scam.png", null],
  ["not legit.png", null],
];

for (const [name, expected] of CASES) {
  test(`${name} -> ${expected}`, () => {
    assert.equal(labelFromName(name), expected);
  });
}

test("seules les images que le modèle rate ou dont il doute sont utiles", () => {
  assert.equal(isUseful("scam", 0.95), false);
  assert.equal(isUseful("scam", 0.85), true); // juste au-dessus du seuil : il doute
  assert.equal(isUseful("scam", 0.1), true);
  assert.equal(isUseful("legit", 0.1), false);
  assert.equal(isUseful("legit", 0.6), true);
  assert.equal(isUseful("legit", 0.95), true);
});
