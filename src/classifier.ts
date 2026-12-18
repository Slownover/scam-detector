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

// Sous ce score, l'image entière suffit : sur 896 images, regarder aussi les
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

// Régression logistique avec régularisation L2, les deux classes pesant autant.
// L'élan (méthode de Nesterov) fait en 400 passes ce qui en demanderait des
// milliers : arrêté trop tôt, le modèle laisse les scores serrés près du seuil.
export function trainClassifier(
  samples: Sample[],
  { epochs = 400, learningRate = 0.5, l2 = 0.001, momentum = 0.9 } = {},
): LinearClassifierModel {
  const scams = samples.filter((s) => s.y === 1).length;
  const legits = samples.length - scams;
  if (scams === 0 || legits === 0) {
    throw new Error("Il faut des images de scam et des images légitimes.");
  }

  const dim = samples[0]!.x.length;
  const model = { weights: new Array<number>(dim).fill(0), bias: 0 };
  const speed = { weights: new Array<number>(dim).fill(0), bias: 0 };

  for (let epoch = 0; epoch < epochs; epoch++) {
    // Là où l'élan va mener le modèle : c'est de là que l'erreur est mesurée
    const ahead = {
      weights: model.weights.map((w, d) => w + momentum * speed.weights[d]!),
      bias: model.bias + momentum * speed.bias,
    };
    const gradW = new Array<number>(dim).fill(0);
    let gradB = 0;

    for (const { x, y } of samples) {
      const err = (predict(ahead, x) - y) * (0.5 / (y === 1 ? scams : legits));
      for (let d = 0; d < dim; d++) gradW[d]! += err * x[d]!;
      gradB += err;
    }

    for (let d = 0; d < dim; d++) {
      const gradient = gradW[d]! + l2 * ahead.weights[d]!;
      speed.weights[d] = momentum * speed.weights[d]! - learningRate * gradient;
      model.weights[d]! += speed.weights[d]!;
    }
    speed.bias = momentum * speed.bias - learningRate * gradB;
    model.bias += speed.bias;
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

// Part des images normales que l'apparence seule a le droit de signaler
const FLAGGED_LEGITS = 0.015;

const logit = (p: number): number => Math.log(p / (1 - p));

// Score qu'aurait l'image si on ajoutait « shift » au biais du modèle
export function shiftScore(score: number, shift: number): number {
  return 1 / (1 + Math.exp(-logit(score) - shift));
}

// Décalage à ajouter au biais pour que SCAM_THRESHOLD garde le même sens d'un
// entraînement à l'autre. Sans lui, chaque image normale qui ressemble à un scam
// fait baisser tous les scores, et des scams passent sous le seuil.
// « scores » vient de crossValidate : des images que le modèle n'a pas apprises.
export function calibration(examples: Example[], scores: Record<string, number[]>): number {
  const legits = Object.values(scores)
    .flatMap((situation) => situation.filter((_, i) => examples[i]!.y === 0))
    .sort((a, b) => b - a);
  const limit = legits[Math.floor(FLAGGED_LEGITS * legits.length)]!;
  // Bornes : avec peu d'images, ou trop faciles, la limite ne veut rien dire
  return logit(SCAM_THRESHOLD) - logit(Math.min(0.95, Math.max(0.5, limit)));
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
