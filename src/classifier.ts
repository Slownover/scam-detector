import { SCAM_THRESHOLD } from "./utils.js";

export interface LinearClassifierModel {
  weights: number[];
  bias: number;
}

export interface Sample {
  x: number[];
  y: 0 | 1; // 1 = scam, 0 = legit
}

// Une image, avec les vecteurs à apprendre et ceux à noter pour l'évaluer
export interface Example {
  source: string;
  y: 0 | 1;
  train: number[][];
  views: Record<string, number[][]>; // situation (nue, bandes...) -> ses vues
}

export interface Errors {
  falsePositives: number;
  missed: number;
}

const FOLDS = 5;
// Plus bas, des images juste ressemblantes s'enchaînent en groupes énormes
const DUPLICATE_SIMILARITY = 0.95;

export function predict(model: LinearClassifierModel, x: number[]): number {
  let z = model.bias;
  for (let i = 0; i < x.length; i++) z += model.weights[i]! * x[i]!;
  return 1 / (1 + Math.exp(-z));
}

// Sous ce score, l'image entière suffit : sur 868 images, regarder aussi les
// carrés n'a changé aucune réponse
export const CLEARLY_LEGIT = 0.01;

// Score d'une image : celui de sa vue la plus suspecte. La première vue est
// l'image entière.
export function scoreViews(model: LinearClassifierModel, views: number[][]): number {
  const size = model.weights.length;
  for (const { length } of views) {
    if (length !== size) throw new Error(`Vecteur de ${length} nombres, ${size} nombres attendus`);
  }
  const scores = views.map((x) => predict(model, x));
  const score = scores[0]! < CLEARLY_LEGIT ? scores[0]! : Math.max(...scores);
  // Sans cette erreur, NaN passerait pour une image normale
  if (!Number.isFinite(score)) throw new Error(`Score invalide : ${score}`);
  return score;
}

export function toSamples(examples: Example[]): Sample[] {
  return examples.flatMap(({ train, y }) => train.map((x) => ({ x, y })));
}

// Régression logistique avec régularisation L2, les deux classes pesant autant
export function trainClassifier(
  samples: Sample[],
  { epochs = 400, learningRate = 0.5, l2 = 0.001 } = {},
): LinearClassifierModel {
  const scams = samples.filter((s) => s.y === 1).length;
  const legits = samples.length - scams;
  if (scams === 0 || legits === 0) {
    throw new Error("Il faut des images de scam et des images légitimes.");
  }

  const dim = samples[0]!.x.length;
  const model = { weights: new Array<number>(dim).fill(0), bias: 0 };

  for (let epoch = 0; epoch < epochs; epoch++) {
    const gradW = new Array<number>(dim).fill(0);
    let gradB = 0;

    for (const { x, y } of samples) {
      const err = (predict(model, x) - y) * (0.5 / (y === 1 ? scams : legits));
      for (let d = 0; d < dim; d++) gradW[d]! += err * x[d]!;
      gradB += err;
    }

    for (let d = 0; d < dim; d++) {
      model.weights[d]! -= learningRate * (gradW[d]! + l2 * model.weights[d]!);
    }
    model.bias -= learningRate * gradB;
  }

  return model;
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    normA += a[i]! ** 2;
    normB += b[i]! ** 2;
  }
  return dot / Math.sqrt(normA * normB);
}

// Numéro de groupe de chaque image : les quasi identiques partagent le même
export function groupDuplicates(examples: Example[]): number[] {
  const group = examples.map((_, i) => i);
  for (let i = 0; i < examples.length; i++) {
    for (let j = 0; j < i; j++) {
      const a = examples[i]!;
      const b = examples[j]!;
      if (group[i] === group[j] || a.y !== b.y) continue;
      if (cosine(a.train[0]!, b.train[0]!) > DUPLICATE_SIMILARITY) {
        const from = group[i]!;
        const to = group[j]!;
        for (let k = 0; k <= i; k++) if (group[k] === from) group[k] = to;
      }
    }
  }
  return group;
}

// Répartit les images en FOLDS paquets. Les images quasi identiques vont dans
// le même paquet, sinon le modèle serait évalué sur des copies déjà vues.
export function assignFolds(examples: Example[]): number[] {
  const group = groupDuplicates(examples);

  // Équilibre chaque classe : les plus gros groupes d'abord, chacun dans le
  // paquet le moins rempli
  const foldOf = new Map<number, number>();
  for (const y of [0, 1]) {
    const sizes = new Map<number, number>();
    examples.forEach((e, i) => {
      if (e.y === y) sizes.set(group[i]!, (sizes.get(group[i]!) ?? 0) + 1);
    });
    const load = new Array<number>(FOLDS).fill(0);
    for (const [g, size] of [...sizes].sort((a, b) => b[1] - a[1])) {
      const fold = load.indexOf(Math.min(...load));
      foldOf.set(g, fold);
      load[fold]! += size;
    }
  }
  return group.map((g) => foldOf.get(g)!);
}

// Score de chaque image dans chaque situation
export function scoreExamples(
  model: LinearClassifierModel,
  examples: Example[],
): Record<string, number[]> {
  const scores: Record<string, number[]> = {};
  for (const { views } of examples) {
    for (const [situation, vectors] of Object.entries(views)) {
      (scores[situation] ??= []).push(scoreViews(model, vectors));
    }
  }
  return scores;
}

// Pareil, chaque image étant notée par un modèle qui ne l'a pas apprise
export function crossValidate(examples: Example[]): Record<string, number[]> {
  const folds = assignFolds(examples);
  const scores: Record<string, number[]> = {};
  for (let fold = 0; fold < FOLDS; fold++) {
    const model = trainClassifier(
      toSamples(examples.filter((_, i) => folds[i] !== fold)),
    );
    examples.forEach(({ views }, i) => {
      if (folds[i] !== fold) return;
      for (const [situation, vectors] of Object.entries(views)) {
        (scores[situation] ??= [])[i] = scoreViews(model, vectors);
      }
    });
  }
  return scores;
}

export function countErrors(
  scored: { y: 0 | 1; score: number }[],
  threshold = SCAM_THRESHOLD,
): Errors {
  return {
    falsePositives: scored.filter((s) => s.y === 0 && s.score > threshold).length,
    missed: scored.filter((s) => s.y === 1 && s.score <= threshold).length,
  };
}

// Vrai s'il n'y a pas plus d'erreurs au total, ni plus d'images normales signalées
export function isBetterOrEqual(after: Errors[], before: Errors[]): boolean {
  const sum = (errors: Errors[], count: (e: Errors) => number) =>
    errors.reduce((total, e) => total + count(e), 0);
  return [(e: Errors) => e.falsePositives + e.missed, (e: Errors) => e.falsePositives].every(
    (count) => sum(after, count) <= sum(before, count),
  );
}
