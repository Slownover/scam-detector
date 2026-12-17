import sharp from "sharp";

import { type Fingerprint, MAX_DISTANCE, distance, fingerprint } from "./fingerprint.js";
import { type Bitmap, type ImageInput, MAX_PIXELS, loadImage } from "./views.js";

// Images gardées dans une animation : chacune est analysée en entier
const MAX_FRAMES = 4;

// Images comparées entre elles, réparties sur toute la durée
const CANDIDATES = 8;

// Les images à analyser : une seule, ou plusieurs si elle est animée. Ne lire
// que la première laisserait passer un scam affiché juste après.
export async function loadFrames(input: ImageInput): Promise<Bitmap[]> {
  const { pages = 1, delay = [] } = await sharp(input, {
    limitInputPixels: MAX_PIXELS,
  }).metadata();
  if (pages === 1) return [await loadImage(input)];

  const longest = delay.indexOf(Math.max(...delay));
  const spread = Array.from({ length: CANDIDATES }, (_, i) =>
    Math.round((i * (pages - 1)) / (CANDIDATES - 1)),
  );

  const kept: { frame: Bitmap; print: Fingerprint }[] = [];
  for (const page of new Set([Math.max(longest, 0), ...spread])) {
    if (kept.length === MAX_FRAMES) break;
    const frame = await loadImage(input, page);
    const print = await fingerprint(frame);
    if (kept.some((k) => distance(k.print, print) <= MAX_DISTANCE)) continue;
    kept.push({ frame, print });
  }
  return kept.map(({ frame }) => frame);
}
