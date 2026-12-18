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
