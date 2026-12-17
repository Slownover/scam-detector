import fs from "fs";
import path from "path";

import { type Level, addKnownScams } from "./detector.js";
import { type Fingerprint, fingerprintsOf, fromHex, isKnown, toHex } from "./fingerprint.js";
import { type Still, stillsOf } from "./frames.js";
import type { Label } from "./labels.js";
import type { Signal } from "./text-signals.js";
import { listImages, sha256, writeSafely } from "./utils.js";
import { loadImage } from "./views.js";

export interface ReviewFolders {
  review: string; // images à revoir, un sous-dossier par réponse
  scam: string; // images d'entraînement
  legit: string;
  tests: string[]; // jamais apprises : elles servent à mesurer
  knownScams: string; // liste des empreintes des scams connus
}

export interface Item {
  id: string;
  level: Level;
  score: number | null; // absent pour une image ajoutée à la main
  reasons: Signal[];
  date: string;
}

type Details = Pick<Item, "score" | "reasons">;

export interface Review {
  add(image: Still, level: Level, details?: Details): Promise<string>;
  saw(prints: Fingerprint[]): boolean; // déjà enregistrée un jour, même supprimée depuis
  list(): Item[]; // les plus récentes d'abord
  counts(): Record<Level, number>;
  read(id: string): Buffer;
  keep(id: string, label: Label, edited?: Buffer): Promise<void>;
  remove(id: string): void;
}

const LEVELS: Level[] = ["scam", "doubt", "legit"];

const printsOf = async (image: Buffer) => fingerprintsOf(await loadImage(image));

// Compare d'abord les tailles : lire toutes les images serait long
function findCopy(content: Buffer, folders: string[]): string | undefined {
  return folders
    .filter((folder) => fs.existsSync(folder))
    .flatMap(listImages)
    .find(
      (file) =>
        fs.statSync(file).size === content.length &&
        sha256(fs.readFileSync(file)) === sha256(content),
    );
}

// Les images restent des fichiers ordinaires, visibles et modifiables dans
// l'Explorateur. « known » est complétée à chaque scam gardé.
export function openReview(folders: ReviewFolders, known: Fingerprint[]): Review {
  const seenFile = path.join(folders.review, "seen.json");
  const folderOf = (level: Level) => path.join(folders.review, level);
  for (const folder of [...LEVELS.map(folderOf), folders.scam, folders.legit]) {
    fs.mkdirSync(folder, { recursive: true });
  }

  const cardOf = (file: string) => `${file.slice(0, -path.extname(file).length)}.json`;
  const filesOf = (level: Level) =>
    listImages(folderOf(level)).map((file) => ({ id: path.parse(file).name, level, file }));

  // Cherche parmi les fichiers présents, sans construire de chemin avec
  // l'identifiant reçu : il ne peut pas désigner un fichier d'ailleurs
  function find(id: string): string {
    const found = LEVELS.flatMap(filesOf).find((item) => item.id === id);
    if (!found) throw new Error("Image introuvable : elle a déjà été traitée.");
    return found.file;
  }

  function erase(file: string): void {
    fs.rmSync(file);
    fs.rmSync(cardOf(file), { force: true });
  }

  const readSeen = () =>
    fs.existsSync(seenFile) ? (JSON.parse(fs.readFileSync(seenFile, "utf-8")) as string[]) : [];

  return {
    async add({ content, ext }, level, details = { score: null, reasons: [] }) {
      const prints = await printsOf(content);
      const id = sha256(content);
      for (const item of LEVELS.flatMap(filesOf)) if (item.id === id) erase(item.file);

      const file = path.join(folderOf(level), id + ext);
      fs.writeFileSync(file, content);
      writeSafely(cardOf(file), { ...details, date: new Date().toISOString() });
      writeSafely(seenFile, [...new Set([...readSeen(), ...prints.map(toHex)])]);
      return id;
    },

    // Relue à chaque fois : un autre navigateur a pu la compléter
    saw: (prints) => isKnown(readSeen().map(fromHex), prints),

    list() {
      const items = LEVELS.flatMap(filesOf).map(({ id, level, file }): Item => {
        const card = cardOf(file);
        const details = fs.existsSync(card)
          ? (JSON.parse(fs.readFileSync(card, "utf-8")) as Details & { date: string })
          : { score: null, reasons: [], date: fs.statSync(file).mtime.toISOString() };
        return { id, level, ...details };
      });
      return items.sort((a, b) => b.date.localeCompare(a.date));
    },

    counts: () => ({
      scam: filesOf("scam").length,
      doubt: filesOf("doubt").length,
      legit: filesOf("legit").length,
    }),

    read: (id) => fs.readFileSync(find(id)),

    async keep(id, label, edited) {
      const file = find(id);
      const original = fs.readFileSync(file);
      const copy = findCopy(original, [folders.scam, folders.legit, ...folders.tests]);
      if (copy) throw new Error(`Image déjà classée : ${copy}. Tu peux la supprimer d'ici.`);

      const [final] = await stillsOf(edited ?? original);
      await loadImage(final!.content); // lève si elle est abîmée
      // Celles de l'originale : c'est elle qui circule, pas l'image masquée
      const prints = await printsOf(original);
      fs.writeFileSync(path.join(folders[label], sha256(final!.content) + final!.ext), final!.content);
      if (label === "scam") {
        addKnownScams(prints, folders.knownScams);
        known.push(...prints);
      }
      erase(file);
    },

    remove: (id) => erase(find(id)),
  };
}
