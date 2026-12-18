import fs from "fs";
import path from "path";
import { parseArgs } from "util";

import {
  type Candidate,
  type Fetcher,
  type Source,
  USER_AGENT,
  commonsSearchUrl,
  extensionOf,
  inboxName,
  loadSeen,
  openverseSearchUrl,
  openverseToken,
  parseCommons,
  parseOpenverse,
  randomRico,
} from "./open-sources.js";
import { listImages, sha256 } from "./utils.js";

const INBOX = "./data/inbox";
const PROVENANCE = path.join(INBOX, "provenance.jsonl");
// Une clé « source:id » par ligne : images déjà récupérées ou écartées
const SEEN = path.join(INBOX, "seen.txt");
// Pages de 20 résultats : Openverse coupe à 240 sans clé, Commons va plus loin
const MAX_PAGES = { commons: 50, openverse: 12 };
const KNOWN = [
  "./data/scam",
  "./data/legit",
  "./data/test/scam",
  "./data/test/legit",
  "./data/test/hard/legit",
  INBOX,
  path.join(INBOX, "skipped"),
];

// Ce que le détecteur rate : des captures d'écran sombres, pas des paysages
const DEFAULT_QUERIES = [
  "dark mode screenshot",
  "website screenshot",
  "web hosting control panel screenshot",
  "Discord screenshot",
  "mobile app screenshot",
];

const PAUSE_MS = 1100; // une requête par seconde, comme l'exige Openverse
const MAX_BYTES = 15 * 1024 * 1024;
const HARD_LIMIT = 500;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Une requête à la fois, espacée, avec une seule reprise après un 429
export function politeFetcher(
  base: Fetcher = fetch,
  pause = PAUSE_MS,
): Fetcher {
  let last = 0;
  return async (url, init) => {
    for (let attempt = 0; ; attempt++) {
      await sleep(Math.max(0, last + pause - Date.now()));
      last = Date.now();
      const headers = {
        "User-Agent": USER_AGENT,
        ...(init?.headers as object),
      };
      const response = await base(url, { ...init, headers });
      if (response.status !== 429 || attempt > 0) return response;
      const wait = Number(response.headers.get("retry-after")) || 30;
      console.warn(`Limite atteinte, attente de ${wait} s`);
      await sleep(wait * 1000);
    }
  };
}

async function* search(
  source: Exclude<Source, "rico">,
  query: string,
  fetcher: Fetcher,
  token: string | null,
): AsyncGenerator<Candidate> {
  for (let page = 0; page < MAX_PAGES[source]; page++) {
    const url =
      source === "commons"
        ? commonsSearchUrl(query, page * 20)
        : openverseSearchUrl(query, page + 1);
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    const response = await fetcher(url, { headers });
    if (!response.ok) {
      console.warn(
        `${source} « ${query} » : HTTP ${response.status}, requête abandonnée`,
      );
      return;
    }
    const json: unknown = await response.json();
    const found =
      source === "commons" ? parseCommons(json) : parseOpenverse(json);
    const raw =
      (json as { results?: unknown[] }).results ??
      (json as { query?: { pages?: unknown[] } }).query?.pages ??
      [];
    if (raw.length === 0) return;
    yield* found;
  }
}

function knownHashes(): Set<string> {
  const hashes = new Set<string>();
  for (const folder of KNOWN.filter((f) => fs.existsSync(f))) {
    for (const file of listImages(folder))
      hashes.add(sha256(fs.readFileSync(file)));
  }
  return hashes;
}

async function download(
  candidate: Candidate,
  fetcher: Fetcher,
): Promise<Buffer | null> {
  const response = await fetcher(candidate.url);
  if (!response.ok) return null;
  const length = Number(response.headers.get("content-length"));
  if (length > MAX_BYTES) return null;
  const data = Buffer.from(await response.arrayBuffer());
  return data.length <= MAX_BYTES ? data : null;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      source: { type: "string", default: "all" },
      query: { type: "string", multiple: true },
      limit: { type: "string", default: "50" },
      "dry-run": { type: "boolean", default: false },
    },
  });
  const limit = Math.min(Number(values.limit) || 50, HARD_LIMIT);
  const queries = values.query?.length ? values.query : DEFAULT_QUERIES;
  const sources: Source[] =
    values.source === "commons"
      ? ["commons"]
      : values.source === "openverse"
        ? ["openverse"]
        : values.source === "rico"
          ? ["rico"]
          : ["commons", "openverse"];

  fs.mkdirSync(INBOX, { recursive: true });
  const fetcher = politeFetcher();
  const have = knownHashes();
  const seen = loadSeen(SEEN, PROVENANCE);

  const { OPENVERSE_CLIENT_ID: id, OPENVERSE_CLIENT_SECRET: secret } =
    process.env;
  const token = id && secret ? await openverseToken(fetcher, id, secret) : null;

  // Rico ne se cherche pas par mots : tirage au hasard, jamais mêlé aux autres
  type Job = { source: Source; query: string };
  const jobs: Job[] = sources.includes("rico")
    ? [{ source: "rico", query: "tirage au hasard" }]
    : queries.flatMap((query) => sources.map((source) => ({ source, query })));

  let saved = 0;
  for (const { source, query } of jobs) {
    // Part égale par recherche : une seule ne doit pas tout prendre
    let quota = Math.ceil(limit / jobs.length);
    const candidates =
      source === "rico"
        ? randomRico(fetcher)
        : search(source, query, fetcher, token);
    for await (const candidate of candidates) {
      if (saved >= limit || quota <= 0) break;
      const key = `${candidate.source}:${candidate.id}`;
      if (seen.has(key)) continue;
      seen.add(key);

      if (values["dry-run"]) {
        console.log(
          `${key} | ${candidate.license} | ${candidate.author} | ${candidate.page}`,
        );
        quota--;
        saved++;
        continue;
      }
      const data = await download(candidate, fetcher).catch(() => null);
      if (!data) continue; // échec de téléchargement : elle sera retentée
      fs.appendFileSync(SEEN, key + "\n");
      const ext = extensionOf(data);
      if (!ext) continue;
      const hash = sha256(data);
      if (have.has(hash)) continue;
      have.add(hash);

      const name = inboxName(candidate, ext);
      fs.writeFileSync(path.join(INBOX, name), data);
      fs.appendFileSync(
        PROVENANCE,
        JSON.stringify({
          date: new Date().toISOString(),
          file: name,
          sha256: hash,
          query,
          ...candidate,
        }) + "\n",
      );
      console.log(`⬇️  ${name} | ${candidate.license} | ${candidate.author}`);
      quota--;
      saved++;
    }
  }
  console.log(
    values["dry-run"]
      ? `${saved} images trouvées (rien n'est téléchargé)`
      : `${saved} images déposées dans ${INBOX}. Lance « pnpm inbox » pour les analyser et les trier.`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
