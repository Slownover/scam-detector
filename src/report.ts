import { type Errors, type Example, countErrors } from "./classifier.js";

const SITUATIONS: Record<string, string> = {
  plain: "nues",
  bands: "avec bandes",
  screenshot: "en capture",
};

type Scores = Record<string, number[]>;

// Erreurs dans chaque situation, dans l'ordre de SITUATIONS
export function errorsBySituation(
  examples: Example[],
  scores: Scores,
  threshold?: number,
): Errors[] {
  return Object.keys(SITUATIONS).map((situation) =>
    countErrors(
      examples.map(({ y }, i) => ({ y, score: scores[situation]![i]! })),
      threshold,
    ),
  );
}

// « 2/507 normales signalées, 4/143 scams ratés » pour chaque situation
export function printErrors(examples: Example[], errors: Errors[]): void {
  const scams = examples.filter((e) => e.y === 1).length;
  const legits = examples.length - scams;
  Object.values(SITUATIONS).forEach((name, i) => {
    const { falsePositives, missed } = errors[i]!;
    console.log(
      `  ${name.padEnd(12)} ${falsePositives}/${legits} normales signalées, ${missed}/${scams} scams ratés`,
    );
  });
}

export function printThresholds(examples: Example[], scores: Scores): void {
  console.log("Seuil | normales signalées / scams ratés : " + Object.values(SITUATIONS).join(", "));
  for (const threshold of [0.5, 0.6, 0.7, 0.8, 0.85, 0.9, 0.95]) {
    const errors = errorsBySituation(examples, scores, threshold);
    console.log(
      `${threshold.toFixed(2)}  | ${errors.map((e) => `${e.falsePositives} / ${e.missed}`.padEnd(12)).join(" ")}`,
    );
  }
}
