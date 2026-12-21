import fs from "fs";

import { CLEARLY_LEGIT, type LinearClassifierModel, scoreViews } from "./classifier.js";
import { type Fingerprint, fingerprintsOf, fromHex, isKnown, toHex } from "./fingerprint.js";
import { loadFrames } from "./frames.js";
import { type ReadText, createReader } from "./ocr.js";
import { type Signal, isSuspicious, scamOnlyCount, signalsIn } from "./text-signals.js";
import {
  KNOWN_SCAMS_PATH,
  SCAM_THRESHOLD,
  extractEmbedding,
  loadExtractor,
  loadModel,
  writeSafely,
} from "./utils.js";
import { type Bitmap, type ImageInput, toModelInput, viewsOf } from "./views.js";

export type Embed = (image: Bitmap) => Promise<number[]>;

// Par défaut, le texte de toutes les images est lu : certains scams ont une
// apparence banale (score de 0,01) et seul leur texte les trahit
const READ_ABOVE = 0;

// Avec un texte suspect, l'apparence n'a pas besoin d'atteindre le seuil : sur
// 208 scams de test, 10 restaient sinon en doubt, et aucune image normale ne
// passe en scam
const WITH_TEXT_THRESHOLD = 0.5;

// Avec au moins deux indices propres aux scams, le texte pèse plus lourd :
// 1 scam de plus sur 208 en test, et 2 sur 159 en validation croisée, sans
// faire passer aucune image normale en scam
const WITH_MANY_TEXT_THRESHOLD = 0.3;
const MANY_SCAM_ONLY = 2;

export type Level = "scam" | "doubt" | "legit";

export interface Verdict {
  score: number; // apparence, de 0 (image normale) à 1 (scam)
  level: Level; // doubt : une seule des deux preuves, l'apparence ou le texte
  isScam: boolean; // level vaut « scam »
  known: boolean; // copie d'un scam déjà répertorié
  reasons: Signal[]; // indices trouvés dans le texte
}

export interface Detector {
  check(input: ImageInput): Promise<Verdict>;
}

export interface DetectorOptions {
  threshold?: number; // score au-delà duquel l'apparence est suspecte
  readAbove?: number; // score au-delà duquel le texte est lu. 0 : toujours, 1 : jamais
  cacheDir?: string; // où garder les modèles, téléchargés au premier lancement
}

export class UnreadableImageError extends Error {
  override name = "UnreadableImageError";
}

export async function createEmbed(cacheDir?: string): Promise<Embed> {
  const extractor = await loadExtractor(cacheDir);
  return async (image) => extractEmbedding(extractor, await toModelInput(image));
}

export function loadKnownScams(file = KNOWN_SCAMS_PATH): Fingerprint[] {
  if (!fs.existsSync(file)) {
    throw new Error(`Liste des scams connus introuvable : ${file}. Lance « pnpm fingerprints ».`);
  }
  try {
    return (JSON.parse(fs.readFileSync(file, "utf-8")) as string[]).map(fromHex);
  } catch (error) {
    throw new Error(`Fichier abîmé : ${file}`, { cause: error });
  }
}

// Relit la liste avant de l'écrire : un autre navigateur a pu la compléter
export function addKnownScams(prints: Fingerprint[], file = KNOWN_SCAMS_PATH): void {
  const all = new Set([...loadKnownScams(file), ...prints].map(toHex));
  writeSafely(file, [...all].sort());
}

export async function createDetector({
  threshold,
  readAbove,
  cacheDir,
}: DetectorOptions = {}): Promise<Detector> {
  return buildDetector({
    embed: await createEmbed(cacheDir),
    readText: readAbove === 1 ? undefined : await createReader(cacheDir),
    model: loadModel(),
    known: loadKnownScams(),
    threshold,
    readAbove,
  });
}

function checkOption(name: string, value: number): void {
  if (!(Number.isFinite(value) && value >= 0 && value <= 1)) {
    throw new RangeError(`${name} doit être un nombre entre 0 et 1, pas ${value}`);
  }
}

// S'arrête dès que les indices suffisent : lire toute l'image est long
async function readSignals(readText: ReadText, frames: Bitmap[]): Promise<Set<Signal>> {
  const signals = new Set<Signal>();
  for (const frame of frames) {
    for await (const line of readText(frame)) {
      for (const signal of signalsIn(line)) signals.add(signal);
      if (isSuspicious(signals)) return signals;
    }
  }
  return signals;
}

// Deux preuves pour répondre scam : un texte suspect, et une apparence au-dessus
// de WITH_TEXT_THRESHOLD. Sans texte lu (null), l'apparence décide seule.
export function decide(
  score: number,
  signals: ReadonlySet<Signal> | null,
  threshold = SCAM_THRESHOLD,
): Level {
  const looksScam = score > threshold;
  if (signals === null) return looksScam ? "scam" : "legit";
  const readsScam = isSuspicious(signals);
  if (readsScam) {
    const textThreshold = scamOnlyCount(signals) >= MANY_SCAM_ONLY ? WITH_MANY_TEXT_THRESHOLD : WITH_TEXT_THRESHOLD;
    if (score > Math.min(threshold, textThreshold)) return "scam";
  }
  return looksScam || readsScam ? "doubt" : "legit";
}

export function buildDetector({
  embed,
  readText,
  model,
  known,
  threshold = SCAM_THRESHOLD,
  readAbove = READ_ABOVE,
}: {
  embed: Embed;
  readText?: ReadText | undefined; // absent : l'apparence décide seule
  model: LinearClassifierModel;
  known: Fingerprint[];
  threshold?: number | undefined;
  readAbove?: number | undefined;
}): Detector {
  checkOption("threshold", threshold);
  checkOption("readAbove", readAbove);
  return {
    async check(input) {
      const frames = await loadFrames(input).catch((error: Error) => {
        throw new UnreadableImageError(error.message, { cause: error });
      });
      for (const frame of frames) {
        if (known.length > 0 && isKnown(known, await fingerprintsOf(frame))) {
          return { score: 1, level: "scam", isScam: true, known: true, reasons: [] };
        }
      }

      let score = 0;
      for (const frame of frames) {
        const [whole, ...squares] = await viewsOf(frame);
        const vectors = [await embed(whole!)];
        if (scoreViews(model, vectors) >= CLEARLY_LEGIT) {
          for (const square of squares) vectors.push(await embed(square));
        }
        score = Math.max(score, scoreViews(model, vectors));
      }
      const signals =
        readText && score > Math.min(readAbove, threshold)
          ? await readSignals(readText, frames)
          : null;
      const level = decide(score, signals, threshold);
      return {
        score,
        level,
        isScam: level === "scam",
        known: false,
        reasons: [...(signals ?? [])],
      };
    },
  };
}
