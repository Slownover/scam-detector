import fs from "fs";
import path from "path";

import {
  type Errors,
  type Example,
  type LinearClassifierModel,
  calibration,
  crossValidate,
  isBetterOrEqual,
  scoreExamples,
  shiftScore,
  toSamples,
  trainClassifier,
} from "./classifier.js";
import { loadExamples, withoutCopies } from "./dataset.js";
import { createEmbed } from "./detector.js";
import { errorsBySituation, printErrors, printThresholds } from "./report.js";
import { MODEL_PATH, SCAM_THRESHOLD, loadModel } from "./utils.js";

// --db : ajoute les scams de la base communautaire (scripts/dedupe_scams.py).
// Le modèle va dans un fichier séparé, pour comparer sans écraser l'actuel.
const USE_DB = process.argv.includes("--db");
const DB_MODEL_PATH = path.join(path.dirname(MODEL_PATH), "scam-classifier-db.json");

// --force : remplace le modèle même s'il fait plus d'erreurs que l'ancien
const FORCE = process.argv.includes("--force");

function save(model: LinearClassifierModel, modelPath: string): void {
  fs.writeFileSync(modelPath, JSON.stringify(model));
  console.log(`Modèle enregistré dans ${modelPath}`);
}

function compare(title: string, model: LinearClassifierModel, examples: Example[]): Errors[] {
  const errors = errorsBySituation(examples, scoreExamples(model, examples));
  console.log(`${title} :`);
  printErrors(examples, errors);
  return errors;
}

const embed = await createEmbed();
const tests = [
  ...(await loadExamples(embed, "./data/test/scam", 1)),
  ...(await loadExamples(embed, "./data/test/legit", 0)),
];
const examples = [
  ...(await loadExamples(embed, "./data/scam", 1)),
  // Une partie des images de test vient de cette base
  ...(USE_DB
    ? withoutCopies(await loadExamples(embed, "./data/community/images", 1), tests)
    : []),
  ...(await loadExamples(embed, "./data/legit", 0)),
];

const rawScores = crossValidate(examples);
const shift = calibration(examples, rawScores);
const scores = Object.fromEntries(
  Object.entries(rawScores).map(([situation, values]) => [
    situation,
    values.map((score) => shiftScore(score, shift)),
  ]),
);
console.log(`\nValidation croisée, au seuil ${SCAM_THRESHOLD} :`);
printErrors(examples, errorsBySituation(examples, scores));
examples.forEach(({ source, y }, i) => {
  const score = scores.plain![i]!;
  if (score > SCAM_THRESHOLD === (y === 1)) return;
  console.log(`    ${y ? "scam raté" : "normale signalée"} : ${source} (${score.toFixed(2)})`);
});
console.log();
printThresholds(examples, scores);

const trained = trainClassifier(toSamples(examples));
const model = { ...trained, bias: trained.bias + shift };

console.log();
if (USE_DB) {
  save(model, DB_MODEL_PATH);
} else if (tests.length === 0 || !fs.existsSync(MODEL_PATH)) {
  console.log("Pas d'images dans data/test, ou pas d'ancien modèle : rien à comparer.");
  save(model, MODEL_PATH);
} else {
  const old = loadModel();
  const before = compare("Images de test, ancien modèle", old, tests);
  const after = compare("Images de test, nouveau modèle", model, tests);
  // Pour information : choisies parce qu'un modèle s'y trompait, elles
  // avantageraient tous les suivants
  const hard = await loadExamples(embed, "./data/test/hard/legit", 0);
  if (hard.length > 0) {
    console.log("\nSans effet sur la décision :");
    compare("Images normales difficiles, ancien modèle", old, hard);
    compare("Images normales difficiles, nouveau modèle", model, hard);
  }
  console.log();

  if (FORCE || isBetterOrEqual(after, before)) {
    save(model, MODEL_PATH);
  } else {
    console.log("Le nouveau modèle fait plus d'erreurs : l'ancien est gardé.");
    console.log("Pour le remplacer quand même : pnpm train --force");
    process.exitCode = 1;
  }
}
