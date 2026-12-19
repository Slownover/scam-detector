import fs from "fs";
import path from "path";

import {
  type Example,
  type LinearClassifierModel,
  calibration,
  crossValidate,
  scoreExamples,
  shiftScore,
  toSamples,
  trainClassifier,
} from "./classifier.js";
import { loadExamples, loadReadings, withoutCopies, withoutNearCopies } from "./dataset.js";
import { createEmbed } from "./detector.js";
import { judge, verdictText } from "./gate.js";
import {
  type HistoryEntry,
  type SetCounts,
  appendHistory,
  localDate,
  progressTable,
  readHistory,
} from "./history.js";
import { createReader } from "./ocr.js";
import {
  LEVELS_HEADER,
  countLevels,
  errorsBySituation,
  levelsBySituation,
  levelsRow,
  printErrors,
  printThresholds,
} from "./report.js";
import { type Signal, signalsInLines } from "./text-signals.js";
import { MODEL_PATH, SCAM_THRESHOLD, loadModel } from "./utils.js";

// --db : ajoute les scams de la base communautaire (scripts/dedupe_scams.py).
// Le modèle va dans un fichier séparé, pour comparer sans écraser l'actuel.
const USE_DB = process.argv.includes("--db");
const DB_MODEL_PATH = path.join(path.dirname(MODEL_PATH), "scam-classifier-db.json");

// --force : remplace le modèle même s'il est nettement moins bon que l'ancien
const FORCE = process.argv.includes("--force");

// Une ligne par entraînement, que des nombres. Reste sur ce PC.
const HISTORY = "./data/history.jsonl";

// Scams arrivés dans la base communautaire après le tri précédent : des
// arnaques qu'aucun modèle n'a vues (scripts/dedupe_scams.py)
const NEW_SCAMS = "./data/test/new/scam";

function save(model: LinearClassifierModel, modelPath: string): void {
  fs.writeFileSync(modelPath, JSON.stringify(model));
  console.log(`Modèle enregistré dans ${modelPath}`);
}

function compare(title: string, model: LinearClassifierModel, examples: Example[]): void {
  console.log(`${title} :`);
  printErrors(examples, errorsBySituation(examples, scoreExamples(model, examples)));
}

function record(entry: Omit<HistoryEntry, "date">): void {
  appendHistory(HISTORY, { date: localDate(), ...entry });
  const lines = progressTable(readHistory(HISTORY));
  if (lines.length === 0) return;
  console.log(`\nModèles mis en service (${HISTORY}), images nues, programme entier :`);
  for (const line of lines) console.log(`  ${line}`);
}

const embed = await createEmbed();
const tests = [
  ...(await loadExamples(embed, "./data/test/scam", 1)),
  ...(await loadExamples(embed, "./data/test/legit", 0)),
];
const scams = await loadExamples(embed, "./data/scam", 1);
const allNew = await loadExamples(embed, NEW_SCAMS, 1);
// Presque identique à un scam appris, il n'est plus nouveau pour le modèle
const fresh = withoutNearCopies(allNew, scams);
const examples = [
  ...scams,
  // Une partie des images de test vient de cette base
  ...(USE_DB
    ? withoutCopies(await loadExamples(embed, "./data/community/images", 1), [...tests, ...allNew])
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
const learned = {
  scams: examples.filter(({ y }) => y === 1).length,
  legits: examples.filter(({ y }) => y === 0).length,
};

console.log();
if (USE_DB) {
  save(model, DB_MODEL_PATH);
} else if (tests.length === 0 || !fs.existsSync(MODEL_PATH)) {
  console.log("Pas d'images dans data/test, ou pas d'ancien modèle : rien à comparer.");
  save(model, MODEL_PATH);
  record({ decision: "premier", learned, after: {} });
} else {
  const old = loadModel();
  // Pour information : le programme répond avec l'apparence et le texte
  compare("Images de test, apparence seule, ancien modèle", old, tests);
  compare("Images de test, apparence seule, nouveau modèle", model, tests);

  const readText = await createReader();
  // Choisies parce qu'un modèle s'y trompait, les images difficiles
  // avantageraient toujours le nouveau : elles ne comptent pas dans la décision
  const sets = { test: tests, new: fresh, hard: await loadExamples(embed, "./data/test/hard/legit", 0) };
  const signals: Record<string, Set<Signal>[]> = {};
  for (const [name, set] of Object.entries(sets)) {
    signals[name] = (await loadReadings(readText, set)).map(({ lines }) => signalsInLines(lines));
  }
  const answers = (m: LinearClassifierModel, set: Example[], read: Set<Signal>[]) =>
    levelsBySituation(scoreExamples(m, set), read);
  const counts = (m: LinearClassifierModel): Record<string, SetCounts> =>
    Object.fromEntries(
      Object.entries(sets).map(([name, set]) => {
        const levels = answers(m, set, signals[name]!).plain ?? [];
        return [name, countLevels(set.map(({ y }, i) => ({ y, level: levels[i]! })))];
      }),
    );
  const before = counts(old);
  const after = counts(model);

  const titles = { test: "Images de test", new: "Nouveaux scams", hard: "Normales difficiles (sans effet)" };
  const rows = Object.entries(titles)
    .filter(([name]) => sets[name as keyof typeof sets].length > 0)
    .flatMap(([name, title]) => [
      [`${title}, ancien modèle`, levelsRow(before[name]!)],
      [`${title}, nouveau modèle`, levelsRow(after[name]!)],
    ]);
  const width = Math.max(...rows.map(([label]) => label!.length));
  console.log(`\nProgramme entier (apparence et texte), images nues :`);
  console.log(`  ${"".padEnd(width)}  ${LEVELS_HEADER}`);
  for (const [label, row] of rows) console.log(`  ${label!.padEnd(width)}  ${row}`);
  if (allNew.length > fresh.length) {
    console.log(`  ${allNew.length - fresh.length} nouveaux scams écartés : presque identiques à un scam de data/scam`);
  }

  // Les nouveaux scams comptent : aucun des deux modèles ne les a vus
  const gated = [...tests, ...fresh];
  const read = [...signals.test!, ...signals.new!];
  const judgement = judge(
    gated.map(({ y }) => y),
    answers(old, gated, read),
    answers(model, gated, read),
  );
  console.log(`\n${verdictText(judgement)}`);

  const decision = judgement.accepted ? "remplacé" : FORCE ? "forcé" : "gardé";
  if (decision === "gardé") {
    console.log("Pour le remplacer quand même : pnpm train --force");
    process.exitCode = 1;
  } else {
    if (decision === "forcé") console.log("--force : le nouveau modèle le remplace quand même.");
    save(model, MODEL_PATH);
  }
  const { better, worse, p } = judgement;
  record({ decision, learned, before, after, better, worse, p });
}
