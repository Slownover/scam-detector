import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import {
  type JournalEntry,
  type ProvenanceEntry,
  collectCredits,
  licenseLink,
  readJsonl,
  renderCredits,
} from "./credits.js";
import { sha256 } from "./utils.js";

const PNG = Buffer.from("89504e470d0a1a0a", "hex");

// Un faux dossier data/ : « legit » et « scam » reçoivent des fichiers dont le
// contenu est unique, nommés comme `pnpm inbox` les nomme (empreinte SHA-256)
function workspace(t: { after: (fn: () => void) => void }) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "scam-detector-"));
  t.after(() => fs.rmSync(folder, { recursive: true }));
  let counter = 0;
  const put = (kind: "legit" | "scam", name?: string): { file: string; hash: string } => {
    const content = Buffer.concat([PNG, Buffer.from(String(counter++))]);
    const hash = sha256(content);
    const dir = path.join(folder, kind);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, name ?? `${hash}.png`);
    fs.writeFileSync(file, content);
    return { file, hash };
  };
  return { folder, put };
}

const free = (id: string, extra: Partial<ProvenanceEntry> = {}): ProvenanceEntry => ({
  file: `legit-commons-${id}.png`,
  source: "commons",
  id,
  page: `https://commons.example/File:${id}`,
  license: "CC BY-SA 4.0",
  licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0",
  author: `Auteur ${id}`,
  ...extra,
});

const collect = (
  files: { legit: string[]; scam: string[] },
  provenance: ProvenanceEntry[],
  journal: JournalEntry[] = [],
) => renderCredits(collectCredits(files, { provenance, journal }));

test("une image libre est créditée d'après son empreinte dans la provenance", (t) => {
  const { put } = workspace(t);
  const image = put("legit");
  const text = collect({ legit: [image.file], scam: [] }, [free("1", { sha256: image.hash })]);
  assert.match(text, /https:\/\/commons\.example\/File:1/);
  assert.match(text, /Auteur 1/);
  assert.match(text, /CC BY-SA 4\.0/);
  assert.match(text, /https:\/\/creativecommons\.org\/licenses\/by-sa\/4\.0/);
});

test("une image sans empreinte notée est retrouvée par le journal de l'inbox", (t) => {
  const { put } = workspace(t);
  const image = put("legit");
  const journal = [{ name: "legit-commons-2.png", file: `data\\legit\\${image.hash}.png` }];
  const text = collect({ legit: [image.file], scam: [] }, [free("2")], journal);
  assert.match(text, /Auteur 2/);
});

test("une image remise à la main depuis skipped est retrouvée par son nom, même sans journal", (t) => {
  const { put } = workspace(t);
  const image = put("legit", "legit-openverse-abcd1234-8228cfcf.jpg");
  const entry = free("abcd-1234", { source: "openverse", file: "legit-openverse-abcd1234.jpg" });
  const text = collect({ legit: [image.file], scam: [] }, [entry]);
  assert.match(text, /Auteur abcd-1234/);
});

test("une image téléchargée mais non apprise n'est pas créditée", (t) => {
  const { put } = workspace(t);
  const image = put("legit");
  const text = collect({ legit: [image.file], scam: [] }, [
    free("1", { sha256: image.hash }),
    free("99", { sha256: "0".repeat(64) }),
  ]);
  assert.match(text, /Auteur 1/);
  assert.doesNotMatch(text, /Auteur 99/);
});

test("une même image n'est créditée qu'une fois", (t) => {
  const { put } = workspace(t);
  const a = put("legit");
  const b = put("legit", "legit-commons-7-aaaaaaaa.png");
  const entry = free("7", { sha256: a.hash });
  const text = collect({ legit: [a.file, b.file], scam: [] }, [entry]);
  assert.equal(text.match(/Auteur 7/g)?.length, 1);
});

test("Rico, les captures de sites et les images dessinées sont comptés, pas listés", (t) => {
  const { put } = workspace(t);
  const rico = [put("legit"), put("legit")];
  const captures = [put("legit"), put("legit"), put("legit")];
  const drawn = put("legit", "generated_legit_noise_001.png");
  const provenance = rico.map((image, i) =>
    free(String(100 + i), {
      source: "rico",
      file: `legit-rico-${100 + i}.jpg`,
      sha256: image.hash,
      license: "CC BY 4.0",
      author: "Rico (Deka et al.)",
    }),
  );
  const journal = [
    { name: "legit-capture-github-com-torvalds-linux-pc.png", file: `legit\\${captures[0]!.hash}.png` },
    { name: "legit-capture-github-com-torvalds-linux-tel.png", file: `legit\\${captures[1]!.hash}.png` },
    { name: "legit-capture-vercel-com-pc.png", file: `legit\\${captures[2]!.hash}.png` },
  ];
  const text = collect(
    { legit: [...rico, ...captures, drawn].map((i) => i.file), scam: [] },
    provenance,
    journal,
  );
  assert.match(text, /2 images de Rico/);
  assert.match(text, /github-com-torvalds-linux.*2/);
  assert.match(text, /vercel-com.*1/);
  assert.match(text, /1 image dessinée/);
  // Rico est crédité une fois pour tout le jeu, pas image par image
  assert.doesNotMatch(text, /legit-rico-100/);
});

test("les images ajoutées à la main sont comptées sans que leur nom apparaisse", (t) => {
  const { put } = workspace(t);
  const secret = put("legit");
  const text = collect(
    { legit: [secret.file], scam: [put("scam").file, put("scam").file] },
    [],
    [{ name: "capture-du-salon-prive-legit.png", file: `data\\legit\\${secret.hash}.png` }],
  );
  assert.match(text, /1 image normale ajoutée à la main/);
  assert.match(text, /2 scams/);
  assert.doesNotMatch(text, /salon-prive/);
  assert.doesNotMatch(text, new RegExp(secret.hash));
});

test("le fichier de crédits ne dépend pas de l'ordre des images ni de la provenance", (t) => {
  const { put } = workspace(t);
  const images = [put("legit"), put("legit"), put("legit")];
  const provenance = images.map((image, i) => free(String(i + 1), { sha256: image.hash }));
  const files = images.map((i) => i.file);
  const forward = collect({ legit: files, scam: [] }, provenance);
  const backward = collect({ legit: [...files].reverse(), scam: [] }, [...provenance].reverse());
  assert.equal(forward, backward);
});

test("l'auteur et la licence ne peuvent pas casser la mise en page", (t) => {
  const { put } = workspace(t);
  const image = put("legit");
  const text = collect({ legit: [image.file], scam: [] }, [
    free("1", { sha256: image.hash, author: "Jean\n## Faux titre\r\n- intrus" }),
  ]);
  assert.doesNotMatch(text, /^## Faux titre/m);
  assert.doesNotMatch(text, /^- intrus/m);
});

test("readJsonl saute les lignes vides ou abîmées et accepte un fichier absent", (t) => {
  const { folder } = workspace(t);
  const file = path.join(folder, "journal.jsonl");
  assert.deepEqual(readJsonl(file), []);
  fs.writeFileSync(file, `{"a":1}\r\n\r\nligne abîmée\r\n{"a":2}\n`);
  assert.deepEqual(readJsonl(file), [{ a: 1 }, { a: 2 }]);
});

test("une licence Creative Commons sans adresse reçoit son adresse officielle", () => {
  const cases: [string, string][] = [
    ["CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"],
    ["by 2.0", "https://creativecommons.org/licenses/by/2.0/"],
    ["by-sa 2.0", "https://creativecommons.org/licenses/by-sa/2.0/"],
    ["CC BY-SA 3.0", "https://creativecommons.org/licenses/by-sa/3.0/"],
    ["CC0", "https://creativecommons.org/publicdomain/zero/1.0/"],
    ["cc0", "https://creativecommons.org/publicdomain/zero/1.0/"],
    ["pdm 1.0", "https://creativecommons.org/publicdomain/mark/1.0/"],
    // Aucune adresse à deviner : on ne met pas de lien plutôt qu'un faux
    ["Public domain", ""],
    ["PD-self", ""],
    ["CC BY-NC 4.0", ""],
  ];
  for (const [license, expected] of cases) assert.equal(licenseLink(license), expected, license);
});

test("l'adresse donnée par la plateforme passe avant celle qu'on déduit", () => {
  assert.equal(licenseLink("CC BY 4.0", "https://commons.example/by"), "https://commons.example/by");
  assert.equal(licenseLink("CC BY 4.0", ""), "https://creativecommons.org/licenses/by/4.0/");
});

test("une ligne de crédit ancienne, sans adresse de licence, reçoit quand même un lien", (t) => {
  const { put } = workspace(t);
  const image = put("legit");
  const entry = free("5", { sha256: image.hash, license: "by-sa 2.0" });
  delete entry.licenseUrl;
  const text = collect({ legit: [image.file], scam: [] }, [entry]);
  assert.match(text, /\[by-sa 2\.0\]\(https:\/\/creativecommons\.org\/licenses\/by-sa\/2\.0\/\)/);
});
