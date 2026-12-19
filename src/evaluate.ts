import { type Example, scoreExamples } from "./classifier.js";
import { loadExamples, loadReadings, withoutNearCopies } from "./dataset.js";
import { type Level, createEmbed, decide } from "./detector.js";
import { createReader } from "./ocr.js";
import { countLevels, errorsBySituation, printErrors, printThresholds } from "./report.js";
import { signalsInLines } from "./text-signals.js";
import { SCAM_THRESHOLD, loadModel } from "./utils.js";

// Le modèle seul, sans les empreintes : elles reconnaîtraient les copies de
// scams connus et cacheraient ses erreurs
const embed = await createEmbed();
const readText = await createReader();
const model = loadModel();

// Scores dans chaque situation, avec la liste des erreurs
async function evaluate(title: string, examples: Example[]): Promise<void> {
  const scores = scoreExamples(model, examples);
  console.log(`\n${title}, au seuil ${SCAM_THRESHOLD} :`);
  for (const [i, { source, y }] of examples.entries()) {
    const each = Object.values(scores).map((s) => s[i]!);
    const wrong = each.some((score) => score > SCAM_THRESHOLD !== (y === 1));
    if (wrong) console.log(`    ${source} : ${each.map((s) => s.toFixed(2)).join(", ")}`);
  }
  printErrors(examples, errorsBySituation(examples, scores));
  printThresholds(examples, scores);
  await evaluateWhole(examples, scores.plain!);
}

// Réponses de l'apparence et du texte réunis, selon la part des images lues
async function evaluateWhole(examples: Example[], scores: number[]): Promise<void> {
  const readings = await loadReadings(readText, examples);
  const signals = readings.map(({ lines }) => signalsInLines(lines));
  const ms = readings.map((r) => r.ms).sort((a, b) => a - b);
  console.log(
    `  Avec le texte (lecture complète : ${(ms[ms.length >> 1]! / 1000).toFixed(1)} s en médiane, ${(ms.at(-1)! / 1000).toFixed(1)} s au plus)`,
  );
  console.log("  readAbove | lues | scams : scam, doute, ratés | normales : scam, doute, bonnes");
  for (const readAbove of [0, 0.02, 0.05, 0.1, 0.3, 1]) {
    const isRead = (score: number) =>
      readAbove < 1 && score > Math.min(readAbove, SCAM_THRESHOLD);
    const { scams, legits } = countLevels(
      examples.map(({ y }, i) => ({
        y,
        level: decide(scores[i]!, isRead(scores[i]!) ? signals[i]! : null),
      })),
    );
    const row = ({ scam, doubt, legit }: Record<Level, number>) => `${scam}, ${doubt}, ${legit}`;
    console.log(
      `  ${readAbove.toFixed(2).padEnd(9)} | ${String(scores.filter(isRead).length).padEnd(4)} | ${row(scams).padEnd(26)} | ${row(legits)}`,
    );
  }
}

const tests = [
  ...(await loadExamples(embed, "./data/test/scam", 1)),
  ...(await loadExamples(embed, "./data/test/legit", 0)),
];
if (tests.length === 0) {
  throw new Error("Mets des images dans data/test/scam et data/test/legit.");
}
await evaluate("Images de test", tests);

// Arrivés dans la base communautaire après le tri précédent : des arnaques
// qu'aucun modèle n'a vues (scripts/dedupe_scams.py)
const allNew = await loadExamples(embed, "./data/test/new/scam", 1);
const fresh = withoutNearCopies(allNew, await loadExamples(embed, "./data/scam", 1));
if (fresh.length > 0) await evaluate("Nouveaux scams", fresh);
if (allNew.length > fresh.length) {
  console.log(`  ${allNew.length - fresh.length} nouveaux scams écartés : presque identiques à un scam de data/scam`);
}

// À part : choisies parce que le modèle s'y trompe, elles ne disent rien du vrai
// taux d'erreur
const hard = await loadExamples(embed, "./data/test/hard/legit", 0);
if (hard.length > 0) await evaluate("Images normales difficiles", hard);
