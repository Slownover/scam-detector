import sharp from "sharp";

import { type Detector, type Level, UnreadableImageError, type Verdict } from "./detector.js";
import { fingerprintsOf } from "./fingerprint.js";
import { type Still, stillsOf } from "./frames.js";
import type { Label } from "./labels.js";
import { DESTINATIONS, type Destination, type Kind, type Progress, type Review } from "./review.js";
import { sha256 } from "./utils.js";
import { loadImage } from "./views.js";

export interface Answer {
  id: unknown; // celui de la demande
  ok: boolean;
  error?: string;
  review?: Record<Kind, number>; // images à revoir
  progress?: Progress;
  [field: string]: unknown;
}

type Fields = Record<string, unknown>;

// Ce qu'est devenue une image : « small » trop petite, « seen » déjà traitée,
// « known » scam déjà connu, sinon la réponse du détecteur
type Result = Level | "small" | "seen" | "known" | "unreadable";

// En dessous, ce sont des icônes et des avatars : sur 1110 scams de la base
// communautaire, 2 seulement ont un côté plus petit
const MIN_SIDE = 250;

// Une fois en base64, reste sous le mégaoctet accepté par le navigateur
const PART_BYTES = 700_000;

const RANK: Record<Level, number> = { legit: 0, doubt: 1, scam: 2 };

function text(fields: Fields, name: string): string {
  const value = fields[name];
  if (typeof value !== "string" || value === "") throw new Error(`Champ absent : ${name}`);
  return value;
}

function label(fields: Fields): Label {
  const value = fields.label;
  if (value !== "scam" && value !== "legit") throw new Error("label doit être scam ou legit");
  return value;
}

function destination(fields: Fields): Destination {
  const value = fields.to;
  if (!DESTINATIONS.includes(value as Destination)) throw new Error(`Destination inconnue : ${value}`);
  return value as Destination;
}

const bytes = (fields: Fields) => Buffer.from(text(fields, "image"), "base64");

// Répond aux demandes de l'extension. Ne lève jamais : l'erreur est dans la réponse.
// « load » charge les modèles : revoir ou ajouter une image n'en a pas besoin.
export function createAnswer(
  load: () => Promise<Detector>,
  review: Review,
): (message: unknown) => Promise<Answer> {
  let loading: Promise<Detector> | undefined;
  const getDetector = () => (loading ??= load());

  // En mémoire seulement : sur le disque, ce serait une trace de la navigation
  const analysed = new Set<string>();

  // Le tirage s'arrête quand le test a assez d'images, en comptant celles à revoir
  function wantsSample(): boolean {
    const { testLegit, goal } = review.progress();
    return testLegit + review.counts().random < goal;
  }

  // « sample » : tirée au sort par l'extension. Elle est gardée quel que soit
  // l'avis du détecteur, sinon le test ne compterait jamais de fausse alerte.
  async function check(image: Buffer, sample: boolean): Promise<Result> {
    const hash = sha256(image);
    if (analysed.has(hash)) return "seen";

    const stills: Still[] = [];
    try {
      const { width, height } = await sharp(image).metadata();
      if (Math.min(width, height) < MIN_SIDE) return "small";
      // La comparaison se fait par image exacte : une miniature illisible ne
      // doit pas empêcher d'analyser la même image en grand
      analysed.add(hash);
      for (const still of await stillsOf(image)) {
        if (!review.saw(await fingerprintsOf(await loadImage(still.content)))) stills.push(still);
      }
    } catch {
      return "unreadable";
    }

    let worst: { still: Still; verdict: Verdict } | undefined;
    for (const still of stills) {
      let verdict: Verdict;
      try {
        verdict = await (await getDetector()).check(still.content);
      } catch (error) {
        if (error instanceof UnreadableImageError) return "unreadable";
        throw error;
      }
      if (verdict.known) return "known";
      if (!worst || RANK[verdict.level] > RANK[worst.verdict.level]) worst = { still, verdict };
    }
    if (!worst) return "seen";

    const { level, score, reasons } = worst.verdict;
    if (sample && wantsSample()) await review.add(worst.still, "random", { score, reasons });
    else if (level !== "legit") await review.add(worst.still, level, { score, reasons });
    return level;
  }

  const handlers = new Map<string, (fields: Fields) => Fields | Promise<Fields>>([
    [
      "start",
      async () => {
        await getDetector();
        return {};
      },
    ],
    ["check", async (fields) => ({ result: await check(bytes(fields), fields.sample === true) })],
    [
      "add",
      async (fields) => {
        const level = label(fields);
        const [still] = await stillsOf(bytes(fields));
        return { item: await review.add(still!, level) };
      },
    ],
    ["list", () => ({ items: review.list() })],
    [
      "image",
      (fields) => {
        const content = review.read(text(fields, "item"));
        const start = Number(fields.part) * PART_BYTES;
        return {
          data: content.subarray(start, start + PART_BYTES).toString("base64"),
          parts: Math.ceil(content.length / PART_BYTES),
        };
      },
    ],
    [
      "keep",
      async (fields) => {
        const edited = fields.image === undefined ? undefined : bytes(fields);
        await review.keep(text(fields, "item"), destination(fields), edited);
        return {};
      },
    ],
    [
      "delete",
      (fields) => {
        review.remove(text(fields, "item"));
        return {};
      },
    ],
  ]);

  return async (message) => {
    const fields = (message ?? {}) as Fields;
    const { id = null, type } = fields;
    try {
      const handle = handlers.get(String(type));
      if (!handle) throw new Error(`Demande inconnue : ${type}`);
      return {
        id,
        ok: true,
        ...(await handle(fields)),
        review: review.counts(),
        progress: review.progress(),
      };
    } catch (error) {
      return { id, ok: false, error: (error as Error).message };
    }
  };
}
