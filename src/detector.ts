import fs from "fs";

import { type LinearClassifierModel, scoreViews } from "./classifier.js";
import { type Fingerprint, fingerprintsOf, fromHex, isKnown } from "./fingerprint.js";
import {
  KNOWN_SCAMS_PATH,
  SCAM_THRESHOLD,
  extractEmbedding,
  loadExtractor,
  loadModel,
} from "./utils.js";
import {
  type Bitmap,
  type ImageInput,
  loadImage,
  toModelInput,
  viewsOf,
} from "./views.js";

export type Embed = (image: Bitmap) => Promise<number[]>;

export interface Verdict {
  score: number; // de 0 (image normale) à 1 (scam)
  isScam: boolean; // score au-dessus du seuil
  known: boolean; // copie d'un scam déjà répertorié
}

export interface Detector {
  check(input: ImageInput): Promise<Verdict>;
}

export interface DetectorOptions {
  threshold?: number;
  cacheDir?: string; // où garder DINOv2, téléchargé au premier lancement
}

export class UnreadableImageError extends Error {
  override name = "UnreadableImageError";
}

export async function createEmbed(cacheDir?: string): Promise<Embed> {
  const extractor = await loadExtractor(cacheDir);
  return async (image) => extractEmbedding(extractor, await toModelInput(image));
}

export function loadKnownScams(): Fingerprint[] {
  if (!fs.existsSync(KNOWN_SCAMS_PATH)) return [];
  const prints = JSON.parse(fs.readFileSync(KNOWN_SCAMS_PATH, "utf-8")) as string[];
  return prints.map(fromHex);
}

export async function createDetector({
  threshold,
  cacheDir,
}: DetectorOptions = {}): Promise<Detector> {
  return buildDetector({
    embed: await createEmbed(cacheDir),
    model: loadModel(),
    known: loadKnownScams(),
    ...(threshold === undefined ? {} : { threshold }),
  });
}

export function buildDetector({
  embed,
  model,
  known,
  threshold = SCAM_THRESHOLD,
}: {
  embed: Embed;
  model: LinearClassifierModel;
  known: Fingerprint[];
  threshold?: number;
}): Detector {
  return {
    async check(input) {
      const image = await loadImage(input).catch((error: Error) => {
        throw new UnreadableImageError(error.message, { cause: error });
      });
      if (known.length > 0 && isKnown(known, await fingerprintsOf(image))) {
        return { score: 1, isScam: true, known: true };
      }

      const vectors: number[][] = [];
      for (const view of await viewsOf(image)) vectors.push(await embed(view));
      const score = scoreViews(model, vectors);
      return { score, isScam: score > threshold, known: false };
    },
  };
}
