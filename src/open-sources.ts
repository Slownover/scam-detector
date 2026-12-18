import fs from "fs";

// Plateformes qui autorisent ce téléchargement : API publique, images sous
// licence libre. Unsplash (entraînement de modèles interdit), Pexels (collecte
// pour le machine learning interdite) et Pixabay (téléchargements massifs
// interdits) sont volontairement absents.

export const USER_AGENT =
  "scam-detector-dataset/2.0 (https://github.com/Slownover/scam-detector)";

export type Source = "commons" | "openverse";
export type Extension = ".jpg" | ".png" | ".webp";

export interface Candidate {
  source: Source;
  id: string; // lettres et chiffres seulement : le nom du fichier en dépend
  url: string;
  page: string; // page de l'image, pour l'attribution
  license: string;
  author: string;
}

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

const COMMONS_API = "https://commons.wikimedia.org/w/api.php";
const OPENVERSE_API = "https://api.openverse.org/v1";

// Licences acceptées pour entraîner un modèle : pas de NC (non commercial)
// ni de ND (pas de modification : les images sont recadrées et recompressées)
const OPENVERSE_LICENSES = ["cc0", "pdm", "by", "by-sa"];
const COMMONS_LICENSE = /^(cc0|public domain|pd\b|cc[- ]by(-sa)?\b)/i;
const FORBIDDEN_LICENSE = /(^|[- ])(nc|nd)\b|fair use/i;

export function isAllowedCommonsLicense(name: string): boolean {
  return COMMONS_LICENSE.test(name.trim()) && !FORBIDDEN_LICENSE.test(name);
}

// Commons renvoie des extraits de HTML dans l'auteur
export function stripHtml(text: string): string {
  return text
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

// Type réel d'après le contenu, comme scripts/download_scams.py
export function extensionOf(data: Uint8Array): Extension | null {
  const at = (...bytes: number[]) => bytes.every((b, i) => data[i] === b);
  if (at(0xff, 0xd8, 0xff)) return ".jpg";
  if (at(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return ".png";
  const text = (from: number, to: number) =>
    String.fromCharCode(...data.slice(from, to));
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return ".webp";
  return null;
}

// « legit » doit rester un mot isolé pour que `pnpm inbox` lise le nom
export function inboxName(candidate: Candidate, ext: Extension): string {
  const id = candidate.id.replace(/[^a-z0-9]/gi, "").toLowerCase();
  return `legit-${candidate.source}-${id}${ext}`;
}

interface CommonsPage {
  pageid?: number;
  imageinfo?: {
    thumburl?: string;
    url?: string;
    mime?: string;
    descriptionurl?: string;
    extmetadata?: {
      LicenseShortName?: { value?: string };
      Artist?: { value?: string };
    };
  }[];
}

export function parseCommons(json: unknown): Candidate[] {
  const pages =
    (json as { query?: { pages?: CommonsPage[] } }).query?.pages ?? [];
  const found: Candidate[] = [];
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    const url = info?.thumburl ?? info?.url;
    const license = info?.extmetadata?.LicenseShortName?.value ?? "";
    if (!page.pageid || !info || !url) continue;
    if (!["image/jpeg", "image/png", "image/webp"].includes(info.mime ?? ""))
      continue;
    if (!isAllowedCommonsLicense(license)) continue;
    found.push({
      source: "commons",
      id: String(page.pageid),
      url,
      page: info.descriptionurl ?? "",
      license,
      author: stripHtml(info.extmetadata?.Artist?.value ?? "inconnu"),
    });
  }
  return found;
}

interface OpenverseResult {
  id?: string;
  url?: string;
  license?: string;
  license_version?: string;
  creator?: string | null;
  foreign_landing_url?: string;
  filetype?: string | null;
}

export function parseOpenverse(json: unknown): Candidate[] {
  const results = (json as { results?: OpenverseResult[] }).results ?? [];
  const found: Candidate[] = [];
  for (const item of results) {
    const license = item.license ?? "";
    if (!item.id || !item.url || !OPENVERSE_LICENSES.includes(license))
      continue;
    if (
      item.filetype &&
      !["jpg", "jpeg", "png", "webp"].includes(item.filetype)
    )
      continue;
    found.push({
      source: "openverse",
      id: item.id,
      url: item.url,
      page: item.foreign_landing_url ?? "",
      license: `${license}${item.license_version ? ` ${item.license_version}` : ""}`,
      author: item.creator ?? "inconnu",
    });
  }
  return found;
}

export function commonsSearchUrl(query: string, offset: number): string {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    generator: "search",
    gsrnamespace: "6", // fichiers
    gsrsearch: `${query} filetype:bitmap`,
    gsrlimit: "20",
    gsroffset: String(offset),
    prop: "imageinfo",
    iiprop: "url|mime|extmetadata",
    iiextmetadatafilter: "LicenseShortName|Artist",
    iiurlwidth: "1280", // largeur prévue par Wikimedia : les autres sont limitées
  });
  return `${COMMONS_API}?${params}`;
}

export function openverseSearchUrl(query: string, page: number): string {
  const params = new URLSearchParams({
    q: query,
    license: OPENVERSE_LICENSES.join(","),
    page: String(page),
    page_size: "20", // maximum sans clé
  });
  return `${OPENVERSE_API}/images/?${params}`;
}

// Clé facultative : les limites sont un peu plus hautes une fois enregistré
export async function openverseToken(
  fetcher: Fetcher,
  id: string,
  secret: string,
): Promise<string> {
  const response = await fetcher(`${OPENVERSE_API}/auth_tokens/token/`, {
    method: "POST",
    headers: { "User-Agent": USER_AGENT },
    body: new URLSearchParams({
      client_id: id,
      client_secret: secret,
      grant_type: "client_credentials",
    }),
  });
  if (!response.ok)
    throw new Error(`Openverse a refusé la clé (HTTP ${response.status})`);
  return ((await response.json()) as { access_token: string }).access_token;
}

// Images déjà vues : clés « source:id » de seen.txt, plus celles du journal
// de provenance (téléchargées avant l'existence de seen.txt)
export function loadSeen(
  seenFile: string,
  provenanceFile: string,
): Set<string> {
  const lines = (file: string) =>
    fs.existsSync(file) ? fs.readFileSync(file, "utf8").split(/\r?\n/) : [];
  const seen = new Set(lines(seenFile).filter(Boolean));
  for (const line of lines(provenanceFile)) {
    try {
      const { source, id } = JSON.parse(line) as Candidate;
      seen.add(`${source}:${id}`);
    } catch {
      // ligne vide ou abîmée : ignorée
    }
  }
  return seen;
}
