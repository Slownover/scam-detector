import { scoreExamples } from "./classifier.js";
import { loadExamples } from "./dataset.js";
import { createEmbed } from "./detector.js";
import { printThresholds } from "./report.js";
import { SCAM_THRESHOLD, loadModel } from "./utils.js";

// Le modèle seul, sans les empreintes : elles reconnaîtraient les copies de
// scams connus et cacheraient ses erreurs
const embed = await createEmbed();
const examples = [
  ...(await loadExamples(embed, "./data/test/scam", 1)),
  ...(await loadExamples(embed, "./data/test/legit", 0)),
];
if (examples.length === 0) {
  throw new Error("Mets des images dans data/test/scam et data/test/legit.");
}

const scores = scoreExamples(loadModel(), examples);
for (const [i, { source, y }] of examples.entries()) {
  const worst = Object.values(scores).map((s) => s[i]!);
  const wrong = worst.some((score) => score > SCAM_THRESHOLD !== (y === 1));
  if (wrong) console.log(`${source} : ${worst.map((s) => s.toFixed(2)).join(", ")}`);
}
console.log();
printThresholds(examples, scores);
