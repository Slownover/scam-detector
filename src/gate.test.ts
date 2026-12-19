import assert from "node:assert/strict";
import { test } from "node:test";

import type { Level } from "./detector.js";
import { distance, judge, signTest, verdictText } from "./gate.js";

test("distance vaut 0 pour la bonne réponse, 1 pour le doute, 2 pour la réponse opposée", () => {
  assert.equal(distance(1, "scam"), 0);
  assert.equal(distance(1, "doubt"), 1);
  assert.equal(distance(1, "legit"), 2);
  assert.equal(distance(0, "legit"), 0);
  assert.equal(distance(0, "doubt"), 1);
  assert.equal(distance(0, "scam"), 2);
});

// Calculé en logarithmes : juste à l'arrondi près
const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-12, `${actual}, ${expected} attendu`);

test("signTest donne la probabilité d'un écart au moins aussi défavorable par hasard", () => {
  near(signTest(0, 0), 1);
  near(signTest(5, 0), 1 / 32);
  near(signTest(4, 0), 1 / 16);
  near(signTest(0, 3), 1);
  // P(X ≥ 7) sur 9 changements : (36 + 9 + 1) / 512
  near(signTest(7, 2), 46 / 512);
});

test("signTest reste juste avec plus de 1 000 changements", () => {
  const p = signTest(600, 600);
  assert.ok(p > 0.5 && p < 0.52, `${p}`);
  assert.ok(signTest(700, 500) < 1e-6);
});

// n images de la même catégorie, avec la même réponse dans les trois situations
function answers(levels: Level[]): Record<string, Level[]> {
  return { plain: levels, bands: levels, screenshot: levels };
}

test("judge refuse un modèle nettement moins bon : 5 images moins bien, aucune mieux", () => {
  const ys = [1, 1, 1, 1, 1, 1] as const;
  const before = answers(["scam", "scam", "scam", "scam", "scam", "scam"]);
  const after = answers(["doubt", "doubt", "doubt", "doubt", "legit", "scam"]);
  const result = judge([...ys], before, after);
  assert.equal(result.worse, 5);
  assert.equal(result.better, 0);
  assert.equal(result.accepted, false);
});

test("judge accepte un écart qui peut venir du hasard : 4 images moins bien, aucune mieux", () => {
  const ys = [1, 1, 1, 1] as const;
  const result = judge([...ys], answers(["scam", "scam", "scam", "scam"]), answers(["doubt", "doubt", "doubt", "doubt"]));
  assert.equal(result.worse, 4);
  assert.equal(result.accepted, true);
});

test("judge accepte un modèle qui ne change aucune réponse", () => {
  const ys = [1, 0] as const;
  const same = answers(["scam", "legit"]);
  const result = judge([...ys], same, same);
  assert.deepEqual(
    { better: result.better, worse: result.worse, accepted: result.accepted },
    { better: 0, worse: 0, accepted: true },
  );
  near(result.p, 1);
});

test("judge refuse une image normale de plus classée scam, même si le reste s'améliore", () => {
  const ys = [0, 1, 1, 1] as const;
  const before = answers(["legit", "legit", "legit", "legit"]);
  const after = { ...answers(["legit", "scam", "scam", "scam"]), screenshot: ["scam", "scam", "scam", "scam"] as Level[] };
  const result = judge([...ys], before, after);
  assert.deepEqual(result.legitsAsScam, { before: 0, after: 1 });
  assert.equal(result.accepted, false);
});

test("judge additionne les trois situations d'une image avant de la comparer", () => {
  // Mieux dans une situation, moins bien dans deux : l'image est moins bien traitée
  const before = { plain: ["doubt"], bands: ["scam"], screenshot: ["scam"] } as Record<string, Level[]>;
  const after = { plain: ["scam"], bands: ["doubt"], screenshot: ["doubt"] } as Record<string, Level[]>;
  const result = judge([1], before, after);
  assert.equal(result.worse, 1);
  assert.equal(result.better, 0);
});

test("verdictText explique la décision", () => {
  const base = { legitsAsScam: { before: 0, after: 0 } };
  assert.match(
    verdictText({ ...base, better: 3, worse: 2, p: signTest(2, 3), accepted: true }),
    /mieux pour 3 images, moins bien pour 2.*hasard.*sans être prouvé meilleur/,
  );
  assert.match(
    verdictText({ ...base, better: 0, worse: 5, p: signTest(5, 0), accepted: false }),
    /moins bien pour 5 images.*nettement moins bon.*l'ancien est gardé/,
  );
  assert.match(
    verdictText({ better: 9, worse: 0, p: 1, legitsAsScam: { before: 0, after: 1 }, accepted: false }),
    /1 fois.*0 avant.*l'ancien est gardé/,
  );
  assert.match(
    verdictText({ ...base, better: 6, worse: 0, p: 1, accepted: true }),
    /nettement meilleur/,
  );
  assert.match(
    verdictText({ ...base, better: 0, worse: 0, p: 1, accepted: true }),
    /Aucune réponse ne change/,
  );
  assert.match(verdictText({ ...base, better: 1, worse: 0, p: 1, accepted: true }), /mieux pour 1 image,/);
});
