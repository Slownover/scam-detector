import {
  ImageFeatureExtractionPipeline,
  pipeline,
} from "@huggingface/transformers";
import fs from "fs";
import path from "path";

import {
  type LinearClassifierModel,
  MODEL_PATH,
  SCAM_THRESHOLD,
  extractEmbedding,
  predict,
  prepareImage,
} from "./utils.js";

const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const FOLDS = 5;
// Plus bas, des images juste ressemblantes s'enchaînent en groupes énormes
const DUPLICATE_SIMILARITY = 0.95;

// --db : ajoute les scams de la base communautaire (scripts/dedupe_scams.py).
// Le modèle va dans un fichier séparé, pour comparer sans écraser l'actuel.
const USE_DB = process.argv.includes("--db");
const DB_FOLDER = "./data/community/images";
const OUTPUT_PATH = USE_DB
  ? path.join(path.dirname(MODEL_PATH), "scam-classifier-db.json")
  : MODEL_PATH;

interface Sample {
  source: string;
  x: number[];
  y: 0 | 1; // 1 = scam, 0 = legit
}

async function loadFolder(
  extractor: ImageFeatureExtractionPipeline,
  folderPath: string,
  y: 0 | 1,
): Promise<Sample[]> {
  const files = fs
    .readdirSync(folderPath)
    .filter((f) => IMAGE_EXTENSIONS.has(path.extname(f).toLowerCase()));
  const samples: Sample[] = [];

  for (const file of files) {
    const buffer = await prepareImage(path.join(folderPath, file));
    samples.push({
      source: `${folderPath}/${file}`,
      x: await extractEmbedding(extractor, buffer),
      y,
    });
    if (samples.length % 50 === 0 || samples.length === files.length) {
      console.log(`[${folderPath}] ${samples.length}/${files.length} traitées`);
    }
  }

  return samples;
}

// Régression logistique avec régularisation L2, les deux classes pesant autant
function trainClassifier(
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
  for (let i = 0; i < a.length; i++) dot += a[i]! * b[i]!;
  return dot / (Math.hypot(...a) * Math.hypot(...b));
}

// Répartit les images en FOLDS paquets. Les images quasi identiques vont dans
// le même paquet, sinon le modèle serait évalué sur des copies déjà vues.
function assignFolds(samples: Sample[]): number[] {
  const group = samples.map((_, i) => i);
  for (let i = 0; i < samples.length; i++) {
    for (let j = 0; j < i; j++) {
      const a = samples[i]!;
      const b = samples[j]!;
      if (group[i] === group[j] || a.y !== b.y) continue;
      if (cosine(a.x, b.x) > DUPLICATE_SIMILARITY) {
        const from = group[i]!;
        const to = group[j]!;
        for (let k = 0; k <= i; k++) if (group[k] === from) group[k] = to;
      }
    }
  }

  // Équilibre chaque classe : les plus gros groupes d'abord, chacun dans le
  // paquet le moins rempli
  const foldOf = new Map<number, number>();
  for (const y of [0, 1]) {
    const sizes = new Map<number, number>();
    samples.forEach((s, i) => {
      if (s.y === y) sizes.set(group[i]!, (sizes.get(group[i]!) ?? 0) + 1);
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

// Évalue chaque image avec un modèle qui ne l'a pas vue à l'entraînement
function crossValidate(samples: Sample[]): void {
  const folds = assignFolds(samples);
  const errors: string[] = [];
  let falsePositives = 0;
  let falseNegatives = 0;

  for (let fold = 0; fold < FOLDS; fold++) {
    const model = trainClassifier(samples.filter((_, i) => folds[i] !== fold));
    samples.forEach((s, i) => {
      if (folds[i] !== fold) return;
      const score = predict(model, s.x);
      const flagged = score > SCAM_THRESHOLD;
      if (flagged === (s.y === 1)) return;
      if (flagged) falsePositives++;
      else falseNegatives++;
      errors.push(
        `  ${flagged ? "faux positif" : "scam raté"} : ${s.source} (${score.toFixed(4)})`,
      );
    });
  }

  const scams = samples.filter((s) => s.y === 1).length;
  console.log(
    `Validation croisée : ${falsePositives}/${samples.length - scams} faux positifs, ${falseNegatives}/${scams} scams ratés`,
  );
  for (const error of errors) console.log(error);
}

async function main(): Promise<void> {
  const extractor = await pipeline(
    "image-feature-extraction",
    "Xenova/dinov2-small",
    { dtype: "q8" },
  );

  const samples = [
    ...(await loadFolder(extractor, "./data/scam", 1)),
    ...(USE_DB ? await loadFolder(extractor, DB_FOLDER, 1) : []),
    ...(await loadFolder(extractor, "./data/legit", 0)),
  ];

  crossValidate(samples);

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(trainClassifier(samples)));
  console.log(`Classifieur sauvegardé dans ${OUTPUT_PATH}.`);
}

main();
