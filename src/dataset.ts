import fs from "fs";
import path from "path";

import { inScreenshot, seededRandom, withBands } from "./augment.js";
import { DUPLICATE_SIMILARITY, type Example, cosine } from "./classifier.js";
import type { Embed } from "./detector.js";
import type { ReadText } from "./ocr.js";
import { listImages, sha256, writeSafely } from "./utils.js";
import { type Bitmap, loadImage, viewsOf } from "./views.js";

const CACHE = "./data/.cache";

// À changer quand views.ts, augment.ts ou DINOv2 change : les analyses gardées
// ne correspondraient plus
const CACHE_VERSION = "1";

type Analysis = Pick<Example, "train" | "views">;

// Nombres gardés en binaire : en texte, le cache pèserait cinq fois plus
const encode = (vector: number[]): string =>
  Buffer.from(Float32Array.from(vector).buffer).toString("base64");
const decode = (text: string): number[] =>
  Array.from(new Float32Array(new Uint8Array(Buffer.from(text, "base64")).buffer));

function convert<A, B>(
  { train, views }: { train: A[]; views: Record<string, A[]> },
  change: (value: A) => B,
): { train: B[]; views: Record<string, B[]> } {
  return {
    train: train.map(change),
    views: Object.fromEntries(
      Object.entries(views).map(([name, vectors]) => [name, vectors.map(change)]),
    ),
  };
}

async function analyse(embed: Embed, image: Bitmap, seed: string): Promise<Analysis> {
  const random = (purpose: string) => seededRandom(`${seed} ${purpose}`);
  const embedViews = async (version: Bitmap) => {
    const vectors: number[][] = [];
    for (const view of await viewsOf(version)) vectors.push(await embed(view));
    return vectors;
  };

  return {
    train: [
      await embed(image),
      await embed(await withBands(image, random("bandes"))),
      await embed(await inScreenshot(image, random("capture"), "train")),
    ],
    views: {
      plain: await embedViews(image),
      bands: await embedViews(await withBands(image, random("bandes, test"))),
      screenshot: await embedViews(
        await inScreenshot(image, random("capture, test"), "test"),
      ),
    },
  };
}

// À changer quand ocr.ts change de modèle ou de réglage
const READINGS_VERSION = "1";

export interface Reading {
  lines: string[];
  ms: number; // durée de la lecture complète
}

// Texte de chaque image, lu ou repris des lectures déjà faites
export async function loadReadings(
  readText: ReadText,
  examples: Example[],
  cache = CACHE,
): Promise<Reading[]> {
  const cacheFolder = path.join(cache, `text-${READINGS_VERSION}`);
  fs.mkdirSync(cacheFolder, { recursive: true });

  const readings: Reading[] = [];
  let done = 0;
  for (const { source } of examples) {
    const content = fs.readFileSync(source);
    const cached = path.join(cacheFolder, `${sha256(content)}.json`);
    if (!fs.existsSync(cached)) {
      const image = await loadImage(content);
      const start = performance.now();
      const lines = await Array.fromAsync(readText(image));
      writeSafely(cached, { lines, ms: Math.round(performance.now() - start) });
      if (++done % 20 === 0) console.log(`[texte] ${readings.length + 1}/${examples.length}`);
    }
    readings.push(JSON.parse(fs.readFileSync(cached, "utf-8")) as Reading);
  }
  return readings;
}

// Sans les images de « others », reconnues à leur contenu et non à leur nom
export function withoutCopies(examples: Example[], others: Example[]): Example[] {
  const hash = ({ source }: Example) => sha256(fs.readFileSync(source));
  const excluded = new Set(others.map(hash));
  return examples.filter((example) => !excluded.has(hash(example)));
}

// Sans les images presque identiques à l'une de « learned » (image nue
// comparée, même seuil que les groupes de la validation croisée) : un modèle
// qui a appris l'une reconnaîtrait l'autre sans effort
export function withoutNearCopies(examples: Example[], learned: Example[]): Example[] {
  return examples.filter(
    ({ train }) => !learned.some((other) => cosine(train[0]!, other.train[0]!) > DUPLICATE_SIMILARITY),
  );
}

// Analyse toutes les images d'un dossier, ou relit les analyses déjà faites
export async function loadExamples(
  embed: Embed,
  folder: string,
  y: 0 | 1,
  cache = CACHE,
): Promise<Example[]> {
  if (!fs.existsSync(folder)) return [];
  const cacheFolder = path.join(cache, CACHE_VERSION);
  fs.mkdirSync(cacheFolder, { recursive: true });

  const files = listImages(folder);
  const examples: Example[] = [];
  let analysed = 0;
  for (const file of files) {
    const content = fs.readFileSync(file);
    const hash = sha256(content);
    const cached = path.join(cacheFolder, `${hash}.json`);

    if (!fs.existsSync(cached)) {
      const analysis = await analyse(embed, await loadImage(content), hash);
      writeSafely(cached, convert(analysis, encode));
      if (++analysed % 20 === 0) {
        console.log(`[${folder}] ${examples.length + 1}/${files.length}`);
      }
    }
    const { train, views } = convert(JSON.parse(fs.readFileSync(cached, "utf-8")), decode);
    // Tous les morceaux d'une image normale sont normaux. Ceux d'un scam ne
    // montrent pas forcément le scam : les apprendre ajouterait des erreurs.
    if (y === 0) train.push(...views.plain!.slice(1));
    examples.push({ source: file, y, train, views });
  }
  return examples;
}
