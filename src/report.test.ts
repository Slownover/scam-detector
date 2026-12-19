import assert from "node:assert/strict";
import { test } from "node:test";

import type { Example } from "./classifier.js";
import { LEVELS_HEADER, countLevels, errorsBySituation, levelsBySituation, levelsRow, rate } from "./report.js";

test("errorsBySituation compte les erreurs de chaque situation, dans un ordre fixe", () => {
  const example = (y: 0 | 1): Example => ({ source: "", y, train: [], views: {} });
  const scores = { screenshot: [0.1, 0.9], bands: [0.9, 0.9], plain: [0.9, 0.1] };
  assert.deepEqual(errorsBySituation([example(1), example(0)], scores, 0.5), [
    { falsePositives: 0, missed: 0 },
    { falsePositives: 1, missed: 0 },
    { falsePositives: 1, missed: 1 },
  ]);
});

test("rate donne la fourchette du vrai taux, large quand il y a peu d'images", () => {
  assert.equal(rate(2, 8), "2/8 (entre 7 et 59 %)");
  assert.equal(rate(50, 200), "50/200 (entre 20 et 31 %)");
  // Aucune erreur ne veut pas dire 0 %
  assert.equal(rate(0, 40), "0/40 (entre 0 et 9 %)");
  assert.equal(rate(0, 0), "0/0");
});

test("countLevels compte les réponses du programme complet, scams et normales à part", () => {
  const answers = [
    { y: 1, level: "scam" },
    { y: 1, level: "doubt" },
    { y: 1, level: "scam" },
    { y: 0, level: "legit" },
    { y: 0, level: "doubt" },
  ] as const;
  assert.deepEqual(countLevels(answers), {
    scams: { scam: 2, doubt: 1, legit: 0 },
    legits: { scam: 0, doubt: 1, legit: 1 },
  });
});

test("levelsBySituation donne la réponse du programme entier dans chaque situation", () => {
  const scores = { plain: [0.9, 0.6], bands: [0.3, 0.9] };
  // Le texte de la première image est suspect, celui de la seconde n'a pas été lu
  const signals = [new Set(["withdrawal", "amount"] as const), null];
  assert.deepEqual(levelsBySituation(scores, signals), {
    plain: ["scam", "legit"],
    bands: ["doubt", "scam"],
  });
});

test("levelsRow aligne les réponses sous LEVELS_HEADER", () => {
  const row = levelsRow({
    scams: { scam: 201, doubt: 4, legit: 3 },
    legits: { scam: 0, doubt: 1, legit: 191 },
  });
  assert.equal(row, "201, 4, 3".padEnd(26) + " | 0, 1, 191");
  assert.equal(row.indexOf("|"), LEVELS_HEADER.indexOf("|"));
});
