// Barrière de « pnpm train » : le nouveau modèle remplace l'ancien, sauf s'il est
// nettement moins bon. Elle juge les réponses du programme entier (apparence et
// texte), image par image.
//
// Compter les erreurs de l'apparence seule et refuser dès qu'il y en avait une
// de plus revenait à tirer au sort : en décembre 2026, 8 modèles entraînés sur
// les mêmes images, sauf 7 prises au hasard, faisaient de 47 à 69 erreurs, et
// cette règle refusait 40 de leurs 56 paires. Avec le texte, tous donnaient
// exactement les mêmes réponses.

import type { Level } from "./detector.js";

// Situation (nue, bandes, capture) -> réponse pour chaque image
export type Answers = Record<string, Level[]>;

export interface Judgement {
  better: number; // images mieux traitées par le nouveau modèle
  worse: number; // images moins bien traitées
  p: number; // probabilité d'un écart au moins aussi défavorable par hasard
  legitsAsScam: { before: number; after: number }; // toutes situations réunies
  accepted: boolean;
}

// Sous ce seuil, le nouveau modèle est nettement moins bon : un modèle
// équivalent n'est refusé qu'une fois sur 20 au plus
const SIGNIFICANCE = 0.05;

// Écart avec la bonne réponse : 0 si juste, 1 pour un doute, 2 si opposée
export function distance(y: 0 | 1, level: Level): number {
  if (level === "doubt") return 1;
  return (level === "scam") === (y === 1) ? 0 : 2;
}

// Test du signe : chance qu'au moins « worse » des images qui changent de
// réponse soient moins bien traitées, si chacune tombait à pile ou face.
// Calculé en logarithmes : 2^n déborde au-delà de 1 000 images.
export function signTest(worse: number, better: number): number {
  const n = worse + better;
  let logCombinations = 0; // log C(n, k)
  let p = 0;
  for (let k = 0; k <= n; k++) {
    if (k >= worse) p += Math.exp(logCombinations - n * Math.LN2);
    logCombinations += Math.log((n - k) / (k + 1));
  }
  return Math.min(1, p);
}

// Les images normales classées scam, dans toutes les situations
function legitsAsScam(ys: readonly (0 | 1)[], answers: Answers): number {
  return Object.values(answers).reduce(
    (total, levels) => total + levels.filter((level, i) => ys[i] === 0 && level === "scam").length,
    0,
  );
}

// Les trois situations d'une image sont additionnées avant la comparaison :
// elles ne sont pas indépendantes, les compter à part grossirait les écarts
export function judge(ys: readonly (0 | 1)[], before: Answers, after: Answers): Judgement {
  const situations = Object.keys(before);
  const total = (answers: Answers, i: number) =>
    situations.reduce((sum, situation) => sum + distance(ys[i]!, answers[situation]![i]!), 0);

  let better = 0;
  let worse = 0;
  ys.forEach((_, i) => {
    const change = total(after, i) - total(before, i);
    if (change < 0) better++;
    if (change > 0) worse++;
  });

  const p = signTest(worse, better);
  const asScam = { before: legitsAsScam(ys, before), after: legitsAsScam(ys, after) };
  // Une image normale classée scam peut faire supprimer un message innocent :
  // aucun progrès ailleurs ne compense une de plus
  const accepted = asScam.after <= asScam.before && p >= SIGNIFICANCE;
  return { better, worse, p, legitsAsScam: asScam, accepted };
}

const images = (n: number) => `${n} image${n > 1 ? "s" : ""}`;

export function verdictText({ better, worse, legitsAsScam, accepted }: Judgement): string {
  if (legitsAsScam.after > legitsAsScam.before) {
    return `Le nouveau modèle classe des images normales en scam ${legitsAsScam.after} fois, contre ${legitsAsScam.before} avant : l'ancien est gardé.`;
  }
  if (!accepted) {
    return `Le nouveau modèle répond moins bien pour ${images(worse)}, mieux pour ${better} : il est nettement moins bon, l'ancien est gardé.`;
  }
  if (better + worse === 0) {
    return "Aucune réponse ne change : le nouveau modèle remplace l'ancien, sans être prouvé meilleur.";
  }
  const start = `Le nouveau modèle répond mieux pour ${images(better)}, moins bien pour ${worse}`;
  if (signTest(better, worse) < SIGNIFICANCE) {
    return `${start} : il est nettement meilleur et remplace l'ancien.`;
  }
  return `${start} : l'écart peut venir du hasard. Il remplace l'ancien, sans être prouvé meilleur.`;
}
