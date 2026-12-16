import fs from "fs";
import path from "path";

import { inScreenshot, seededRandom, withBands } from "./augment.js";
import type { Example } from "./classifier.js";
import type { Embed } from "./detector.js";
import { listImages, sha256 } from "./utils.js";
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
      // Écriture puis renommage : pas de fichier tronqué si on interrompt
      fs.writeFileSync(`${cached}.part`, JSON.stringify(convert(analysis, encode)));
      fs.renameSync(`${cached}.part`, cached);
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
