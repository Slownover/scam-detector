import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { labelFromName } from "./labels.js";
import {
  type Candidate,
  commonsSearchUrl,
  extensionOf,
  inboxName,
  isAllowedCommonsLicense,
  loadSeen,
  openverseSearchUrl,
  parseCommons,
  parseOpenverse,
  parseRico,
  randomRico,
  ricoRowsUrl,
  ricoTotal,
  stripHtml,
} from "./open-sources.js";

test("licences Commons : libres acceptées, NC, ND et fair use refusées", () => {
  for (const ok of ["CC0", "Public domain", "CC BY 4.0", "CC BY-SA 3.0", "PD-self"]) {
    assert.equal(isAllowedCommonsLicense(ok), true, ok);
  }
  for (const bad of ["CC BY-NC 4.0", "CC BY-ND 2.0", "Fair use", "", "Copyrighted free use"]) {
    assert.equal(isAllowedCommonsLicense(bad), false, bad);
  }
});

test("parseCommons garde les images libres de type image et nettoie l'auteur", () => {
  const page = (pageid: number, mime: string, license: string) => ({
    pageid,
    imageinfo: [
      {
        thumburl: `https://upload.example/${pageid}.png`,
        mime,
        descriptionurl: `https://commons.example/${pageid}`,
        extmetadata: {
          LicenseShortName: { value: license },
          Artist: { value: '<a href="x">Jean &amp; Co</a>' },
        },
      },
    ],
  });
  const found = parseCommons({
    query: {
      pages: [
        page(1, "image/png", "CC BY-SA 4.0"),
        page(2, "image/svg+xml", "CC0"),
        page(3, "image/jpeg", "CC BY-NC 2.0"),
      ],
    },
  });
  assert.equal(found.length, 1);
  assert.equal(found[0]?.id, "1");
  assert.equal(found[0]?.author, "Jean & Co");
  assert.deepEqual(parseCommons({}), []);
});

test("parseOpenverse refuse les licences NC et ND et les formats non gérés", () => {
  const item = (id: string, license: string, filetype = "jpg") => ({
    id,
    url: `https://img.example/${id}`,
    license,
    license_version: "4.0",
    creator: null,
    filetype,
  });
  const found = parseOpenverse({
    results: [item("a", "by"), item("b", "by-nc"), item("c", "cc0", "gif"), item("d", "by-nd")],
  });
  assert.deepEqual(
    found.map((c) => [c.id, c.license, c.author]),
    [["a", "by 4.0", "inconnu"]],
  );
});

test("extensionOf lit le contenu, pas le nom", () => {
  assert.equal(extensionOf(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])), ".jpg");
  assert.equal(
    extensionOf(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    ".png",
  );
  assert.equal(extensionOf(Buffer.from("RIFF\0\0\0\0WEBPVP8 ")), ".webp");
  assert.equal(extensionOf(Buffer.from("<html>")), null);
});

test("inboxName donne un nom que `pnpm inbox` classe en legit", () => {
  const candidate: Candidate = {
    source: "openverse",
    id: "3f2a-9B_c",
    url: "",
    page: "",
    license: "cc0",
    licenseUrl: "",
    author: "",
  };
  const name = inboxName(candidate, ".png");
  assert.equal(name, "legit-openverse-3f2a9bc.png");
  assert.equal(labelFromName(name), "legit");
});

test("les URL de recherche restent dans les limites des plateformes", () => {
  const commons = new URL(commonsSearchUrl("dark mode", 40));
  assert.equal(commons.searchParams.get("gsrlimit"), "20");
  assert.equal(commons.searchParams.get("gsroffset"), "40");
  assert.equal(commons.searchParams.get("iiurlwidth"), "1280");
  const openverse = new URL(openverseSearchUrl("dark mode", 2));
  assert.equal(openverse.searchParams.get("page_size"), "20");
  assert.equal(openverse.searchParams.get("license"), "cc0,pdm,by,by-sa");
});

test("stripHtml retire les balises et les entités courantes", () => {
  assert.equal(stripHtml("<b>A</b> &amp; B  &quot;c&quot;"), 'A & B "c"');
});

test("loadSeen reprend seen.txt et le journal de provenance, sans planter", (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "scam-detector-"));
  t.after(() => fs.rmSync(folder, { recursive: true }));
  const seenFile = path.join(folder, "seen.txt");
  const provenance = path.join(folder, "provenance.jsonl");
  assert.equal(loadSeen(seenFile, provenance).size, 0);

  fs.writeFileSync(seenFile, "commons:1\r\ncommons:2\r\n\r\n");
  fs.writeFileSync(
    provenance,
    JSON.stringify({ source: "openverse", id: "abc" }) + "\nligne abîmée\n",
  );
  assert.deepEqual([...loadSeen(seenFile, provenance)].sort(), [
    "commons:1",
    "commons:2",
    "openverse:abc",
  ]);
});

test("parseCommons et parseOpenverse gardent l'adresse du texte de la licence", () => {
  const commons = parseCommons({
    query: {
      pages: [
        {
          pageid: 1,
          imageinfo: [
            {
              thumburl: "https://upload.example/1.png",
              mime: "image/png",
              descriptionurl: "https://commons.example/1",
              extmetadata: {
                LicenseShortName: { value: "CC BY-SA 4.0" },
                LicenseUrl: { value: "https://creativecommons.org/licenses/by-sa/4.0" },
                Artist: { value: "Jean" },
              },
            },
          ],
        },
        {
          // Domaine public : pas d'adresse de licence, ce n'est pas un refus
          pageid: 2,
          imageinfo: [
            {
              thumburl: "https://upload.example/2.png",
              mime: "image/png",
              extmetadata: { LicenseShortName: { value: "Public domain" } },
            },
          ],
        },
      ],
    },
  });
  assert.deepEqual(
    commons.map((c) => [c.id, c.licenseUrl]),
    [
      ["1", "https://creativecommons.org/licenses/by-sa/4.0"],
      ["2", ""],
    ],
  );
  const openverse = parseOpenverse({
    results: [
      {
        id: "a",
        url: "https://img.example/a",
        license: "by",
        license_version: "4.0",
        license_url: "https://creativecommons.org/licenses/by/4.0/",
      },
    ],
  });
  assert.equal(openverse[0]?.licenseUrl, "https://creativecommons.org/licenses/by/4.0/");
});

test("la recherche Commons demande l'adresse de la licence", () => {
  const filter = new URL(commonsSearchUrl("x", 0)).searchParams.get("iiextmetadatafilter");
  assert.match(filter ?? "", /LicenseUrl/);
});

test("ricoRowsUrl demande une seule ligne à la position voulue", () => {
  const url = new URL(ricoRowsUrl(31000, 1));
  assert.equal(url.hostname, "datasets-server.huggingface.co");
  assert.equal(url.searchParams.get("dataset"), "Voxel51/rico");
  assert.equal(url.searchParams.get("split"), "train");
  assert.equal(url.searchParams.get("offset"), "31000");
  assert.equal(url.searchParams.get("length"), "1");
});

const RICO_ROWS = {
  rows: [
    {
      row_idx: 31000,
      row: {
        image: {
          src: "https://huggingface.co/datasets/Voxel51/rico/resolve/a675f84/data/data_37/1004.jpg",
          height: 960,
          width: 540,
        },
      },
    },
    // Ligne sans image : ignorée
    { row_idx: 31001, row: {} },
  ],
  num_rows_total: 66262,
};

test("parseRico donne une image CC BY 4.0 dont l'identifiant est son numéro", () => {
  const found = parseRico(RICO_ROWS);
  assert.equal(found.length, 1);
  const [image] = found;
  assert.equal(image?.source, "rico");
  assert.equal(image?.id, "1004");
  assert.equal(image?.url, RICO_ROWS.rows[0]?.row.image?.src);
  assert.equal(image?.license, "CC BY 4.0");
  assert.equal(image?.licenseUrl, "https://creativecommons.org/licenses/by/4.0/");
  assert.equal(image?.page, "https://huggingface.co/datasets/Voxel51/rico");
  assert.match(image?.author ?? "", /Rico.*Deka/);
  assert.deepEqual(parseRico({}), []);
});

test("ricoTotal lit le nombre de lignes, sans planter sur une réponse inattendue", () => {
  assert.equal(ricoTotal(RICO_ROWS), 66262);
  assert.equal(ricoTotal({}), null);
  assert.equal(ricoTotal({ num_rows_total: "beaucoup" }), null);
});

test("une image Rico reçoit un nom que `pnpm inbox` classe en legit", () => {
  const [image] = parseRico(RICO_ROWS);
  assert.ok(image);
  const name = inboxName(image, ".jpg");
  assert.equal(name, "legit-rico-1004.jpg");
  assert.equal(labelFromName(name), "legit");
});

// Faux serveur : la ligne demandée à la position N est l'image numéro N + 100
function fakeRico(total: number | null, requests: string[]) {
  return async (url: string): Promise<Response> => {
    const offset = new URL(url).searchParams.get("offset") ?? "?";
    requests.push(offset);
    if (total === -1) return new Response("{}", { status: 500 });
    const row = {
      row: { image: { src: `https://hf.example/data_1/${Number(offset) + 100}.jpg` } },
    };
    const body = { rows: [row], ...(total === null ? {} : { num_rows_total: total }) };
    return new Response(JSON.stringify(body));
  };
}

async function collect(source: AsyncIterable<Candidate>, count: number): Promise<string[]> {
  const ids: string[] = [];
  for await (const candidate of source) {
    ids.push(candidate.id);
    if (ids.length === count) break;
  }
  return ids;
}

test("randomRico tire des positions au hasard, sans jamais redemander la même", async () => {
  const requests: string[] = [];
  const draws = [3, 3, 1, 4];
  const ids = await collect(
    randomRico(fakeRico(5, requests), () => draws.shift() ?? 0),
    3,
  );
  // La position 0 sert à connaître la taille du jeu, son image n'est pas gardée
  assert.deepEqual(requests, ["0", "3", "1", "4"]);
  assert.deepEqual(ids, ["103", "101", "104"]);
});

test("randomRico tire dans tout le jeu, la position maximale comprise", async () => {
  const bounds: number[] = [];
  const requests: string[] = [];
  await collect(
    randomRico(fakeRico(66262, requests), (max) => (bounds.push(max), max - 1)),
    1,
  );
  assert.deepEqual(bounds, [66262]);
  assert.deepEqual(requests, ["0", "66261"]);
});

test("randomRico s'arrête sans planter si Hugging Face refuse ou répond de travers", async () => {
  assert.deepEqual(await collect(randomRico(fakeRico(-1, []), () => 0), 1), []);
  assert.deepEqual(await collect(randomRico(fakeRico(null, []), () => 0), 1), []);
});

test("randomRico s'arrête quand tout le jeu a été tiré", async () => {
  const requests: string[] = [];
  let next = 0;
  const ids = await collect(randomRico(fakeRico(3, requests), () => next++ % 3), 10);
  // La position 0 a déjà été lue pour connaître la taille du jeu : elle ne revient pas
  assert.deepEqual(ids, ["101", "102"]);
  assert.deepEqual(requests, ["0", "1", "2"]);
});
