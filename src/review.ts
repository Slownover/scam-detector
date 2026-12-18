import fs from "fs";
import path from "path";

import { type Level, addKnownScams } from "./detector.js";
import { type Fingerprint, fingerprintsOf, fromHex, isKnown, toHex } from "./fingerprint.js";
import { type Still, stillsOf } from "./frames.js";
import type { Signal } from "./text-signals.js";
import { listImages, sha256, writeSafely } from "./utils.js";
import { loadImage } from "./views.js";

export interface ReviewFolders {
  review: string; // images à revoir, un sous-dossier par sorte
  data: string; // contient un dossier par destination
  knownScams: string; // liste des empreintes des scams connus
  model: string; // modèle entraîné : les images plus récentes n'ont pas été apprises
}

// La réponse du détecteur, ou « random » : tirée au hasard pour les tests
export type Kind = Level | "random";

// Dossiers de data/. Ceux de test/ ne servent jamais à l'entraînement.
export const DESTINATIONS = ["scam", "legit", "test/scam", "test/legit", "test/hard/legit"] as const;
export type Destination = (typeof DESTINATIONS)[number];

// Images normales prises au hasard qu'il faut pour mesurer : 0 erreur sur 200
// veut dire moins de 2 %, contre moins de 9 % sur 40
export const TEST_GOAL = 200;

export interface Progress {
  testLegit: number; // dans data/test/legit
  goal: number;
  untrained: number; // gardées dans data/scam et data/legit depuis l'entraînement
}

export interface Item {
  id: string;
  level: Kind;
  score: number | null; // absent pour une image ajoutée à la main
  reasons: Signal[];
  date: string;
}

type Details = Pick<Item, "score" | "reasons">;

export interface Review {
  add(image: Still, kind: Kind, details?: Details): Promise<string>;
  saw(prints: Fingerprint[]): boolean; // déjà enregistrée un jour, même supprimée depuis
  list(): Item[]; // les plus récentes d'abord
  counts(): Record<Kind, number>;
  progress(): Progress;
  read(id: string): Buffer;
  keep(id: string, to: Destination, edited?: Buffer): Promise<void>;
  remove(id: string): void;
}

const KINDS: Kind[] = ["scam", "doubt", "legit", "random"];

// Arrivée dans le dossier : un fichier déplacé, par l'inbox par exemple, garde
// sa date de modification mais pas sa date de création
function addedAt(file: string): number {
  const { mtimeMs, birthtimeMs } = fs.statSync(file);
  return Math.max(mtimeMs, birthtimeMs);
}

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
  const folderOf = (kind: Kind) => path.join(folders.review, kind);
  for (const folder of KINDS.map(folderOf)) fs.mkdirSync(folder, { recursive: true });
  const place = (to: Destination) => path.join(folders.data, ...to.split("/"));
  const imagesIn = (folder: string) => (fs.existsSync(folder) ? listImages(folder) : []);

  const cardOf = (file: string) => `${file.slice(0, -path.extname(file).length)}.json`;
  const filesOf = (level: Kind) =>
    listImages(folderOf(level)).map((file) => ({ id: path.parse(file).name, level, file }));

  // Cherche parmi les fichiers présents, sans construire de chemin avec
  // l'identifiant reçu : il ne peut pas désigner un fichier d'ailleurs
  function find(id: string): string {
    const found = KINDS.flatMap(filesOf).find((item) => item.id === id);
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
    async add({ content, ext }, kind, details = { score: null, reasons: [] }) {
      const prints = await printsOf(content);
      const id = sha256(content);
      for (const item of KINDS.flatMap(filesOf)) if (item.id === id) erase(item.file);

      const file = path.join(folderOf(kind), id + ext);
      fs.writeFileSync(file, content);
      writeSafely(cardOf(file), { ...details, date: new Date().toISOString() });
      writeSafely(seenFile, [...new Set([...readSeen(), ...prints.map(toHex)])]);
      return id;
    },

    // Relue à chaque fois : un autre navigateur a pu la compléter
    saw: (prints) => isKnown(readSeen().map(fromHex), prints),

    list() {
      const items = KINDS.flatMap(filesOf).map(({ id, level, file }): Item => {
        const card = cardOf(file);
        const details = fs.existsSync(card)
          ? (JSON.parse(fs.readFileSync(card, "utf-8")) as Details & { date: string })
          : { score: null, reasons: [], date: fs.statSync(file).mtime.toISOString() };
        return { id, level, ...details };
      });
      return items.sort((a, b) => b.date.localeCompare(a.date));
    },

    counts: () =>
      Object.fromEntries(KINDS.map((kind) => [kind, filesOf(kind).length])) as Record<Kind, number>,

    progress() {
      const trained = fs.existsSync(folders.model) ? fs.statSync(folders.model).mtimeMs : -Infinity;
      return {
        testLegit: imagesIn(place("test/legit")).length,
        goal: TEST_GOAL,
        untrained: [place("scam"), place("legit")]
          .flatMap(imagesIn)
          .filter((file) => addedAt(file) > trained).length,
      };
    },

    read: (id) => fs.readFileSync(find(id)),

    async keep(id, to, edited) {
      const file = find(id);
      const original = fs.readFileSync(file);
      const copy = findCopy(original, DESTINATIONS.map(place));
      if (copy) throw new Error(`Image déjà classée : ${copy}. Tu peux la supprimer d'ici.`);

      const [final] = await stillsOf(edited ?? original);
      await loadImage(final!.content); // lève si elle est abîmée
      // Celles de l'originale : c'est elle qui circule, pas l'image masquée
      const prints = await printsOf(original);
      fs.mkdirSync(place(to), { recursive: true });
      fs.writeFileSync(path.join(place(to), sha256(final!.content) + final!.ext), final!.content);
      if (to === "scam" || to === "test/scam") {
        addKnownScams(prints, folders.knownScams);
        known.push(...prints);
      }
      erase(file);
    },

    remove: (id) => erase(find(id)),
  };
}
