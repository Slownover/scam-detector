import fs from "fs";

import { type Source, inboxId } from "./open-sources.js";
import { sha256 } from "./utils.js";

// Une ligne de data/inbox/provenance.jsonl, écrite par `pnpm fetch-legit`
export interface ProvenanceEntry {
  file: string; // nom de l'image dans l'inbox
  source: Source;
  id: string;
  page: string;
  license: string;
  licenseUrl?: string;
  author: string;
  sha256?: string; // absent des lignes écrites avant le 18 décembre 2026
}

// Une ligne de data/inbox/journal.jsonl, écrite par `pnpm inbox`
export interface JournalEntry {
  name: string; // nom de l'image quand elle est arrivée dans l'inbox
  file: string; // où elle est allée : data/legit, data/scam ou skipped
}

export interface Credits {
  free: ProvenanceEntry[]; // une par image libre apprise, triées
  rico: number;
  sites: [slug: string, captures: number][];
  drawn: number;
  manual: number;
  scams: number;
}

export function readJsonl<T>(file: string): T[] {
  if (!fs.existsSync(file)) return [];
  const rows: T[] = [];
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line) as T);
    } catch {
      // ligne abîmée : ignorée
    }
  }
  return rows;
}

// Les chemins du journal viennent de Windows (\) ou de Linux (/)
const baseName = (file: string): string => file.split(/[\\/]/).pop() ?? file;

const HASH_NAME = /^([0-9a-f]{64})\.[a-z0-9]+$/i;
// Image remise à la main depuis data/inbox/skipped : nom + 8 caractères d'empreinte
const SKIPPED_NAME = /^legit-(commons|openverse|rico)-([a-z0-9]+)-[0-9a-f]{8}\.[a-z0-9]+$/i;
const CAPTURE_NAME = /^legit-capture-(.+)-(?:pc|tel)\.[a-z0-9]+$/i;

export function collectCredits(
  files: { legit: string[]; scam: string[] },
  sources: { provenance: ProvenanceEntry[]; journal: JournalEntry[] },
): Credits {
  const byHash = new Map<string, ProvenanceEntry>();
  const byInboxName = new Map<string, ProvenanceEntry>();
  const byKey = new Map<string, ProvenanceEntry>();
  for (const entry of sources.provenance) {
    if (entry.sha256) byHash.set(entry.sha256, entry);
    byInboxName.set(entry.file, entry);
    byKey.set(`${entry.source}:${inboxId(entry.id)}`, entry);
  }
  const inboxNameOf = new Map<string, string>();
  for (const { name, file } of sources.journal) inboxNameOf.set(baseName(file), name);

  const free = new Map<string, ProvenanceEntry>();
  const sites = new Map<string, number>();
  let rico = 0;
  let drawn = 0;
  let manual = 0;

  for (const file of files.legit) {
    const name = baseName(file);
    if (name.startsWith("generated_")) {
      drawn++;
      continue;
    }
    const hash = HASH_NAME.exec(name)?.[1]?.toLowerCase() ?? sha256(fs.readFileSync(file));
    const inboxName = inboxNameOf.get(name);
    const site = inboxName ? CAPTURE_NAME.exec(inboxName)?.[1] : undefined;
    const skipped = SKIPPED_NAME.exec(name);
    const entry =
      byHash.get(hash) ??
      (inboxName ? byInboxName.get(inboxName) : undefined) ??
      (skipped ? byKey.get(`${skipped[1]!.toLowerCase()}:${skipped[2]!.toLowerCase()}`) : undefined);

    if (entry?.source === "rico") rico++;
    else if (entry) free.set(`${entry.source}:${inboxId(entry.id)}`, entry);
    else if (site) sites.set(site, (sites.get(site) ?? 0) + 1);
    else manual++;
  }

  return {
    free: [...free.values()].sort(
      (a, b) => a.page.localeCompare(b.page) || a.id.localeCompare(b.id),
    ),
    rico,
    sites: [...sites].sort(([a], [b]) => a.localeCompare(b)),
    drawn,
    manual,
    scams: files.scam.length,
  };
}

// Une seule ligne, sans retour à la ligne : un auteur ne doit pas pouvoir ouvrir
// un titre ou une liste dans le fichier
const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();
const safeUrl = (url: string): string => oneLine(url).replace(/[<>() ]/g, encodeURIComponent);
const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

// Adresse du texte de la licence : celle de la plateforme si elle en donne une,
// sinon celle, officielle, de Creative Commons. Vide si on ne la connaît pas.
export function licenseLink(license: string, url = ""): string {
  if (url) return url;
  const name = oneLine(license).toLowerCase();
  if (name === "cc0") return "https://creativecommons.org/publicdomain/zero/1.0/";
  if (name === "pdm 1.0") return "https://creativecommons.org/publicdomain/mark/1.0/";
  const match = /^(?:cc[ -])?(by(?:-sa)?)[ -](\d\.\d)$/.exec(name);
  return match ? `https://creativecommons.org/licenses/${match[1]}/${match[2]}/` : "";
}

function freeLine(entry: ProvenanceEntry): string {
  const page = entry.page ? `<${safeUrl(entry.page)}>` : `(page inconnue, ${entry.source} ${oneLine(entry.id)})`;
  const name = oneLine(entry.license).replace(/[[\]]/g, "");
  const url = licenseLink(entry.license, entry.licenseUrl);
  const license = url ? `[${name}](${safeUrl(url)})` : name;
  return `- ${page} : ${oneLine(entry.author)}, ${license}`;
}

export function renderCredits(credits: Credits): string {
  const lines = [
    "# Crédits des images d'entraînement",
    "",
    "Ce fichier est écrit par `pnpm credits`. Les images ne sont pas publiées : seuls les poids du modèle et des empreintes visuelles le sont. Voici d'où viennent les images que le modèle a apprises.",
    "",
  ];

  if (credits.free.length > 0) {
    lines.push(
      "## Images sous licence libre",
      "",
      "Recadrées, réduites et recompressées avant l'analyse. Chaque ligne donne la page de l'image, son auteur et sa licence.",
      "",
      ...credits.free.map(freeLine),
      "",
    );
  }

  if (credits.rico > 0) {
    lines.push(
      "## Rico",
      "",
      `${plural(credits.rico, "image", "images")} de Rico (Deka et al., « Rico: A Mobile App Dataset for Building Data-Driven Design Applications », UIST 2017), des captures d'applications Android. Ces images viennent de la copie de Voxel51, publiée sous [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) : <https://huggingface.co/datasets/Voxel51/rico>. Ces images montrent des applications d'autres éditeurs et ne servent qu'à l'entraînement.`,
      "",
    );
  }

  if (credits.sites.length > 0) {
    lines.push(
      "## Captures de sites",
      "",
      "Pages publiques capturées en mode sombre par `scripts/capture_legit.py`, apprises comme exemples normaux.",
      "",
      ...credits.sites.map(([slug, n]) => `- ${slug} : ${plural(n, "capture", "captures")}`),
      "",
    );
  }

  lines.push(
    "## Autres images",
    "",
    `- ${plural(credits.drawn, "image dessinée", "images dessinées")} pour le projet.`,
    `- ${plural(credits.manual, "image normale ajoutée à la main", "images normales ajoutées à la main")} (captures et photos de l'auteur ou de modérateurs, non listées).`,
    `- ${plural(credits.scams, "scam", "scams")}. Une grande partie vient de la base communautaire maintenue par DJJEWL.`,
    "",
    "## Modèles utilisés",
    "",
    "- DINOv2-small (Meta AI, licence Apache 2.0), en version ONNX de [Xenova](https://huggingface.co/Xenova/dinov2-small), décrit l'apparence des images.",
    "- PP-OCRv6 tiny (PaddlePaddle, licence Apache 2.0) lit le texte.",
    "",
  );
  return lines.join("\n");
}
