import path from "path";

const SCAM_WORDS = new Set(["scam", "scams"]);
const LEGIT_WORDS = new Set(["legit", "legitime"]);
const NEGATIONS = new Set(["pas", "non", "not", "no"]);

export type Label = "scam" | "legit";

// « scam-01.png » -> scam, « Discord_légit.jpg » -> legit. Dans le doute (aucun
// mot, les deux, ou une négation), null : une erreur fausserait l'entraînement.
export function labelFromName(fileName: string): Label | null {
  const words = path
    .parse(fileName)
    .name.normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^a-z]+/);
  if (words.some((w) => NEGATIONS.has(w))) return null;

  const scam = words.some((w) => SCAM_WORDS.has(w));
  const legit = words.some((w) => LEGIT_WORDS.has(w));
  if (scam === legit) return null;
  return scam ? "scam" : "legit";
}

// Zone de doute autour du seuil de décision (0,8). Une image n'est ajoutée à
// l'entraînement que si le modèle se trompe ou doute : les autres ne lui
// apprennent rien.
const SURE_SCAM = 0.9;
const SURE_LEGIT = 0.5;

export function isUseful(label: Label, score: number): boolean {
  return label === "scam" ? score < SURE_SCAM : score > SURE_LEGIT;
}
