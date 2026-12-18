import fs from "fs";
import path from "path";

import {
  type JournalEntry,
  type ProvenanceEntry,
  collectCredits,
  readJsonl,
  renderCredits,
} from "./credits.js";
import { PROJECT, listImages } from "./utils.js";

const INBOX = "./data/inbox";
const PROVENANCE = path.join(INBOX, "provenance.jsonl");
const JOURNAL = path.join(INBOX, "journal.jsonl");
const OUTPUT = path.join(PROJECT, "models", "CREDITS.md");

// data/test n'y est pas : ces images ne sont jamais apprises
const images = (folder: string) => (fs.existsSync(folder) ? listImages(folder) : []);
const files = { legit: images("./data/legit"), scam: images("./data/scam") };
if (files.legit.length + files.scam.length === 0) {
  throw new Error("Aucune image dans data/legit ni data/scam : lance le programme à la racine du projet.");
}

for (const file of [PROVENANCE, JOURNAL]) {
  if (!fs.existsSync(file)) {
    console.warn(`${file} est absent : les images qui en dépendent seront comptées comme ajoutées à la main.`);
  }
}

const credits = collectCredits(files, {
  provenance: readJsonl<ProvenanceEntry>(PROVENANCE),
  journal: readJsonl<JournalEntry>(JOURNAL),
});
fs.writeFileSync(OUTPUT, renderCredits(credits));
console.log(
  `${credits.free.length} images libres, ${credits.rico} de Rico, ${credits.sites.length} sites capturés, ` +
    `${credits.drawn} dessinées, ${credits.manual} ajoutées à la main : ${OUTPUT}`,
);
