import fs from "fs";
import path from "path";

import { buildDetector, createEmbed } from "./detector.js";
import { isUseful, labelFromName } from "./labels.js";
import { MODEL_PATH, isImageFile, listImages, loadModel, sha256 } from "./utils.js";
import { loadImage } from "./views.js";

const INBOX = "./data/inbox";
const FOLDERS = { scam: "./data/scam", legit: "./data/legit" } as const;
const TESTS = [
  "./data/test/scam",
  "./data/test/legit",
  "./data/test/hard/legit",
  "./data/test/new/scam",
];
const SKIPPED = path.join(INBOX, "skipped");
const JOURNAL = path.join(INBOX, "journal.jsonl");

// Délai sans modification avant de lire un fichier : la copie doit être finie
const SETTLE_MS = 1000;

// Score du modèle, ou null s'il n'est pas entraîné. Lève si l'image est illisible.
type Scan = (image: Buffer) => Promise<{ score: number; isScam: boolean } | null>;

// Empreinte -> chemin de chaque image déjà classée, images de test comprises
function indexDataset(): Map<string, string> {
  const known = new Map<string, string>();
  for (const folder of [...Object.values(FOLDERS), ...TESTS].filter((f) => fs.existsSync(f))) {
    for (const file of listImages(folder)) {
      known.set(sha256(fs.readFileSync(file)), file);
    }
  }
  return known;
}

// Sans les empreintes : elles cacheraient les scams que le modèle rate encore
async function createScan(): Promise<Scan> {
  if (!fs.existsSync(MODEL_PATH)) {
    console.warn("Modèle absent : toutes les images seront ajoutées, sans score.");
    return async (image) => {
      await loadImage(image);
      return null;
    };
  }
  const embed = await createEmbed();
  return buildDetector({ embed, model: loadModel(), known: [] }).check;
}

async function handleImage(
  scan: Scan,
  known: Map<string, string>,
  fileName: string,
): Promise<void> {
  const source = path.join(INBOX, fileName);
  if (!fs.existsSync(source)) return; // déplacée, renommée ou supprimée

  const label = labelFromName(fileName);
  const content = fs.readFileSync(source);
  const hash = sha256(content);

  const existing = known.get(hash);
  if (existing) {
    const conflict = label !== null && path.basename(path.dirname(existing)) !== label;
    console.log(
      `${conflict ? "⚠️  conflit" : "♻️  doublon"} : ${fileName} est déjà classée dans ${existing}, rien n'est ajouté`,
    );
    return;
  }

  const result = await scan(content);
  const score = result?.score ?? null;
  const guess = result === null ? null : result.isScam ? "scam" : "legit";
  const verdict =
    score === null ? "pas de score" : `score ${score.toFixed(4)} (${guess})`;

  if (label === null) {
    console.log(
      `❓ ${fileName} : ${verdict}. Mets « scam » ou « legit » dans son nom pour l'ajouter.`,
    );
    return;
  }

  const added = score === null || isUseful(label, score);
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
  const scan = await createScan();
  const known = indexDataset();

  const timers = new Map<string, NodeJS.Timeout>();
  let queue = Promise.resolve();

  // Attend que le fichier se stabilise, puis traite les images une par une
  function schedule(fileName: string): void {
    if (!isImageFile(fileName)) return;
    clearTimeout(timers.get(fileName));
    timers.set(
      fileName,
      setTimeout(() => {
        timers.delete(fileName);
        queue = queue.then(async () => {
          try {
            await handleImage(scan, known, fileName);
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
