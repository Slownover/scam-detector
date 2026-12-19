import { type Errors, type Example, countErrors } from "./classifier.js";
import { type Level, decide } from "./detector.js";
import type { Signal } from "./text-signals.js";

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

// « 2/8 (entre 7 et 59 %) » : le compte, et la fourchette qui contient le vrai
// taux 95 fois sur 100 (intervalle de Wilson). Peu d'images, large fourchette.
export function rate(count: number, total: number): string {
  if (total === 0) return "0/0";
  const z2 = 1.96 ** 2;
  const p = count / total;
  const center = p + z2 / (2 * total);
  const margin = Math.sqrt(z2 * ((p * (1 - p)) / total + z2 / (4 * total ** 2)));
  const [low, high] = [center - margin, center + margin].map((bound) =>
    Math.round((100 * bound) / (1 + z2 / total)),
  );
  return `${count}/${total} (entre ${low} et ${high} %)`;
}

// Normales signalées et scams ratés, pour chaque situation
export function printErrors(examples: Example[], errors: Errors[]): void {
  const scams = examples.filter((e) => e.y === 1).length;
  const legits = examples.length - scams;
  Object.values(SITUATIONS).forEach((name, i) => {
    const { falsePositives, missed } = errors[i]!;
    console.log(
      `  ${name.padEnd(12)} normales signalées : ${rate(falsePositives, legits)}, scams ratés : ${rate(missed, scams)}`,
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

type LevelCounts = Record<Level, number>;

// Réponses du programme complet, pour les scams et pour les images normales
export function countLevels(
  answers: readonly { y: 0 | 1; level: Level }[],
): { scams: LevelCounts; legits: LevelCounts } {
  const count = (y: 0 | 1, level: Level) =>
    answers.filter((a) => a.y === y && a.level === level).length;
  const levels = (y: 0 | 1) => ({
    scam: count(y, "scam"),
    doubt: count(y, "doubt"),
    legit: count(y, "legit"),
  });
  return { scams: levels(1), legits: levels(0) };
}

// Réponse du programme entier pour chaque image, dans chaque situation. Le
// texte vient de l'image nue (null : jamais lu, l'apparence décide seule) : dans
// une capture, il serait plus petit et parfois moins bien lu.
export function levelsBySituation(
  scores: Scores,
  signals: readonly (ReadonlySet<Signal> | null)[],
): Record<string, Level[]> {
  return Object.fromEntries(
    Object.entries(scores).map(([situation, values]) => [
      situation,
      values.map((score, i) => decide(score, signals[i] ?? null)),
    ]),
  );
}

export const LEVELS_HEADER = "scams : scam, doute, ratés | normales : scam, doute, bonnes";

export function levelsRow({ scams, legits }: { scams: LevelCounts; legits: LevelCounts }): string {
  const row = ({ scam, doubt, legit }: LevelCounts) => `${scam}, ${doubt}, ${legit}`;
  return `${row(scams).padEnd(LEVELS_HEADER.indexOf("|") - 1)} | ${row(legits)}`;
}
