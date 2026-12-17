import fs from "fs";
import path from "path";

import {
  type LinearClassifierModel,
  crossValidate,
  isBetterOrEqual,
  scoreExamples,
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

const scores = crossValidate(examples);
console.log(`\nValidation croisée, au seuil ${SCAM_THRESHOLD} :`);
printErrors(examples, errorsBySituation(examples, scores));
examples.forEach(({ source, y }, i) => {
  const score = scores.plain![i]!;
  if (score > SCAM_THRESHOLD === (y === 1)) return;
  console.log(`    ${y ? "scam raté" : "normale signalée"} : ${source} (${score.toFixed(2)})`);
});
console.log();
printThresholds(examples, scores);

const model = trainClassifier(toSamples(examples));

console.log();
if (USE_DB) {
  save(model, DB_MODEL_PATH);
} else if (tests.length === 0 || !fs.existsSync(MODEL_PATH)) {
  console.log("Pas d'images dans data/test, ou pas d'ancien modèle : rien à comparer.");
  save(model, MODEL_PATH);
} else {
  const before = errorsBySituation(tests, scoreExamples(loadModel(), tests));
  const after = errorsBySituation(tests, scoreExamples(model, tests));
  console.log("Images de test, ancien modèle :");
  printErrors(tests, before);
  console.log("Images de test, nouveau modèle :");
  printErrors(tests, after);

  if (FORCE || isBetterOrEqual(after, before)) {
    save(model, MODEL_PATH);
  } else {
    console.log("Le nouveau modèle fait plus d'erreurs : l'ancien est gardé.");
    console.log("Pour le remplacer quand même : pnpm train --force");
    process.exitCode = 1;
  }
}
