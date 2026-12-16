import {
  type ImageFeatureExtractionPipeline,
  pipeline,
} from "@huggingface/transformers";
import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import sharp from "sharp";

import {
  MODEL_PATH,
  SCAM_THRESHOLD,
  checkPhoto,
  prepareImage,
} from "./utils.js";

const INBOX = "./data/inbox";
const FOLDERS = { scam: "./data/scam", legit: "./data/legit" } as const;
const SKIPPED = path.join(INBOX, "skipped");
const JOURNAL = path.join(INBOX, "journal.jsonl");
const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);

// Une image n'est ajoutée que si le modèle donne moins que cette probabilité à
// la bonne réponse : il se trompe ou il doute. Les autres ne lui apprennent rien.
const SURE = 0.8;

// Délai sans modification avant de lire un fichier : la copie doit être finie
const SETTLE_MS = 1000;

const SCAM_WORDS = new Set(["scam", "scams"]);
const LEGIT_WORDS = new Set(["legit", "legitime"]);
const NEGATIONS = new Set(["pas", "non", "not", "no"]);

type Label = keyof typeof FOLDERS;

// Sinon sharp garde le fichier ouvert et Windows refuse de le déplacer
sharp.cache(false);

function isImage(fileName: string): boolean {
  return IMAGE_EXTENSIONS.has(path.extname(fileName).toLowerCase());
}

// « scam-01.png » -> scam, « Discord_légit.jpg » -> legit. Dans le doute (aucun
// mot, les deux, ou une négation), null : une erreur fausserait l'entraînement.
function labelFromName(fileName: string): Label | null {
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

function sha256(content: Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

// Empreinte -> chemin de chaque image déjà classée
function indexDataset(): Map<string, string> {
  const known = new Map<string, string>();
  for (const folder of Object.values(FOLDERS)) {
    for (const file of fs.readdirSync(folder).filter(isImage)) {
      const filePath = path.join(folder, file);
      known.set(sha256(fs.readFileSync(filePath)), filePath);
    }
  }
  return known;
}

// Score du modèle, ou null s'il n'est pas entraîné. Lève si l'image est illisible.
async function scan(
  extractor: ImageFeatureExtractionPipeline,
  filePath: string,
): Promise<number | null> {
  if (fs.existsSync(MODEL_PATH)) return checkPhoto(extractor, filePath);
  await prepareImage(filePath);
  return null;
}

async function handleImage(
  extractor: ImageFeatureExtractionPipeline,
  known: Map<string, string>,
  fileName: string,
): Promise<void> {
  const source = path.join(INBOX, fileName);
  if (!fs.existsSync(source)) return; // déplacée, renommée ou supprimée

  const label = labelFromName(fileName);
  const hash = sha256(fs.readFileSync(source));

  const existing = known.get(hash);
  if (existing) {
    const conflict = label !== null && !existing.startsWith(path.normalize(FOLDERS[label]));
    console.log(
      `${conflict ? "⚠️  conflit" : "♻️  doublon"} : ${fileName} est déjà classée dans ${existing}, rien n'est ajouté`,
    );
    return;
  }

  const score = await scan(extractor, source);
  const guess = score === null ? null : score > SCAM_THRESHOLD ? "scam" : "legit";
  const verdict =
    score === null ? "pas de score" : `score ${score.toFixed(4)} (${guess})`;

  if (label === null) {
    console.log(
      `❓ ${fileName} : ${verdict}. Mets « scam » ou « legit » dans son nom pour l'ajouter.`,
    );
    return;
  }

  // Probabilité donnée par le modèle à la réponse indiquée par le nom
  const confidence =
    score === null ? null : label === "scam" ? score : 1 - score;
  const added = confidence === null || confidence < SURE;

  const { name, ext } = path.parse(fileName);
  const target = added
    ? path.join(FOLDERS[label], hash + ext.toLowerCase())
    : path.join(SKIPPED, `${name}-${hash.slice(0, 8)}${ext}`);
  fs.renameSync(source, target);
  if (added) known.set(hash, target);
  fs.appendFileSync(
    JOURNAL,
    JSON.stringify({
      date: new Date().toISOString(),
      name: fileName,
      label,
      score,
      added,
      file: target,
    }) + "\n",
  );

  if (!added) {
    console.log(`💤 ${fileName} : ${verdict}, déjà bien reconnue, pas ajoutée`);
    return;
  }
  const reason =
    guess === null ? "" : guess === label ? ", il doute" : ", il se trompe";
  console.log(
    `${label === "scam" ? "🚨" : "✅"} ${fileName} -> ${target} | ${verdict}${reason}`,
  );
}

async function main(): Promise<void> {
  for (const folder of [INBOX, SKIPPED, ...Object.values(FOLDERS)]) {
    fs.mkdirSync(folder, { recursive: true });
  }
  if (!fs.existsSync(MODEL_PATH)) {
    console.warn("Modèle absent : toutes les images seront ajoutées, sans score.");
  }

  const extractor = await pipeline(
    "image-feature-extraction",
    "Xenova/dinov2-small",
    { dtype: "q8" },
  );
  const known = indexDataset();

  const timers = new Map<string, NodeJS.Timeout>();
  let queue = Promise.resolve();

  // Attend que le fichier se stabilise, puis traite les images une par une
  function schedule(fileName: string): void {
    if (!isImage(fileName)) return;
    clearTimeout(timers.get(fileName));
    timers.set(
      fileName,
      setTimeout(() => {
        timers.delete(fileName);
        queue = queue.then(async () => {
          try {
            await handleImage(extractor, known, fileName);
          } catch (err) {
            if ((err as NodeJS.ErrnoException).code === "EBUSY") {
              schedule(fileName); // encore en cours de copie
            } else {
              // Une copie lente repasse ici, puis réussit une fois complète
              const reason = (err as Error).message.split("\n")[0];
              console.error(`❌ ${fileName} illisible ou incomplète : ${reason}`);
            }
          }
        });
      }, SETTLE_MS),
    );
  }

  fs.watch(INBOX, (_event, fileName) => {
    if (fileName) schedule(fileName);
  });
  fs.readdirSync(INBOX).forEach(schedule);

  console.log(
    `${known.size} images déjà classées. En attente d'images dans ${path.resolve(INBOX)} (Ctrl+C pour arrêter)`,
  );
}

main();
