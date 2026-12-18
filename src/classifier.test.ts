import assert from "node:assert/strict";
import { test } from "node:test";

import {
  type Example,
  assignFolds,
  calibration,
  countErrors,
  crossValidate,
  isBetterOrEqual,
  predict,
  scoreViews,
  shiftScore,
  trainClassifier,
} from "./classifier.js";
import { seededRandom } from "./augment.js";

const random = seededRandom("classifier");

// Vecteur aléatoire dont la première dimension sépare les deux catégories
function vector(y: 0 | 1): number[] {
  return [y === 1 ? 2 : -2, ...Array.from({ length: 7 }, () => random() * 2 - 1)];
}

function example(y: 0 | 1, x = vector(y)): Example {
  return { source: `${y}`, y, train: [x], views: { plain: [x] } };
}

test("trainClassifier sépare deux catégories même très déséquilibrées", () => {
  const vectors = [
    ...Array.from({ length: 5 }, () => ({ x: vector(1), y: 1 as const })),
    ...Array.from({ length: 100 }, () => ({ x: vector(0), y: 0 as const })),
  ];
  const model = trainClassifier(vectors);
  assert.ok(predict(model, vector(1)) > 0.8);
  assert.ok(predict(model, vector(0)) < 0.2);
});

test("trainClassifier refuse une seule catégorie", () => {
  assert.throws(() => trainClassifier([{ x: [1], y: 1 }]), /scam et des images/);
});

test("trainClassifier va au bout de l'apprentissage", () => {
  // Catégories mêlées : il faut beaucoup de passes pour trouver les bons poids
  const samples = Array.from({ length: 200 }, (_, i) => {
    const y = (i % 2) as 0 | 1;
    return { x: vector(y).map((v, d) => (d === 0 ? v / 10 : v / 5)), y };
  });
  const norm = (epochs?: number) =>
    Math.hypot(...trainClassifier(samples, epochs ? { epochs } : {}).weights);
  assert.ok(Math.abs(norm() / norm(20_000) - 1) < 0.02);
});

test("calibration place le seuil au-dessus de 98,5 % des images normales", () => {
  const legits = Array.from({ length: 1000 }, (_, i) => example(0, [0.7 * (i / 1000)]));
  const examples = [...legits, example(1, [0.9])];
  const scores = { plain: examples.map(({ train }) => train[0]![0]!) };
  const shift = calibration(examples, scores);

  const shifted = scores.plain.map((score) => shiftScore(score, shift));
  const scored = examples.map(({ y }, i) => ({ y, score: shifted[i]! }));
  // Marge d'arrondi : l'image placée juste au seuil ne doit pas compter
  const flagged = countErrors(scored, 0.8 + 1e-9);
  assert.deepEqual(flagged, { falsePositives: 15, missed: 0 });
  // Décaler un score ou le biais du modèle revient au même
  const model = { weights: [1], bias: 0 };
  const moved = predict({ ...model, bias: shift }, [0.3]);
  assert.ok(Math.abs(moved - shiftScore(predict(model, [0.3]), shift)) < 1e-12);
});

test("calibration ne place jamais le seuil sous 0,5 ni au-dessus de 0,95", () => {
  const thresholdFor = (score: number, threshold: number) => {
    const examples = Array.from({ length: 10 }, () => example(0));
    const shift = calibration(examples, { plain: examples.map(() => score) });
    assert.ok(Math.abs(shiftScore(threshold, shift) - 0.8) < 1e-9, `score ${score}`);
  };
  for (const score of [0, 0.001, 0.4]) thresholdFor(score, 0.5);
  for (const score of [0.99, 1]) thresholdFor(score, 0.95);
});

test("assignFolds garde les quasi-doublons ensemble et équilibre les paquets", () => {
  const base = vector(1);
  const copies = Array.from({ length: 4 }, () =>
    example(1, base.map((v) => v + random() * 0.01)),
  );
  const others = Array.from({ length: 40 }, () => example(0));
  const folds = assignFolds([...copies, ...others]);

  assert.equal(new Set(folds.slice(0, 4)).size, 1);
  const sizes = [0, 1, 2, 3, 4].map((f) => folds.slice(4).filter((g) => g === f).length);
  assert.deepEqual(sizes, [8, 8, 8, 8, 8]);
});

test("scoreViews retient la vue la plus suspecte", () => {
  const model = { weights: [1], bias: 0 };
  assert.equal(scoreViews(model, [[-3], [2], [0]]), predict(model, [2]));
});

test("scoreViews s'en tient à l'image entière quand elle est clairement normale", () => {
  const model = { weights: [1], bias: 0 };
  assert.equal(scoreViews(model, [[-5], [2], [0]]), predict(model, [-5]));
});

test("scoreViews refuse un vecteur qui ne va pas avec le modèle", () => {
  const model = { weights: [1, 1], bias: 0 };
  assert.throws(() => scoreViews(model, [[1]]), /2 nombres attendus/);
  assert.throws(() => scoreViews(model, [[1, 2, 3]]), /2 nombres attendus/);
  assert.throws(() => scoreViews(model, [[1, NaN]]), /Score invalide/);
  assert.throws(() => scoreViews(model, []), /Score invalide/);
});

test("countErrors sépare faux positifs et scams ratés selon le seuil", () => {
  const scores = [
    { y: 1 as const, score: 0.9 },
    { y: 1 as const, score: 0.6 },
    { y: 0 as const, score: 0.6 },
    { y: 0 as const, score: 0.1 },
  ];
  assert.deepEqual(countErrors(scores, 0.5), { falsePositives: 1, missed: 0 });
  assert.deepEqual(countErrors(scores, 0.8), { falsePositives: 0, missed: 1 });
});

test("crossValidate note chaque image sans l'avoir apprise", () => {
  // Étiquette inversée : un modèle qui l'aurait apprise s'en approcherait
  const examples = [
    ...Array.from({ length: 20 }, () => example(1)),
    ...Array.from({ length: 20 }, () => example(0)),
    example(1, vector(0)),
  ];
  const scores = crossValidate(examples).plain!;
  assert.equal(scores.length, 41);
  assert.ok(scores[0]! > 0.5);
  assert.ok(scores[40]! < 0.5);
});

test("isBetterOrEqual refuse plus d'erreurs au total, ou plus d'images normales signalées", () => {
  const before = [{ falsePositives: 2, missed: 3 }];
  // Beaucoup de scams de test : ils ne doivent pas compenser de fausses alertes
  assert.equal(isBetterOrEqual([{ falsePositives: 3, missed: 0 }], before), false);
  assert.equal(isBetterOrEqual([{ falsePositives: 1, missed: 4 }], before), true);
  assert.equal(isBetterOrEqual([{ falsePositives: 3, missed: 3 }], before), false);
});
