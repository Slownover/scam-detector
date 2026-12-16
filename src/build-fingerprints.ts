import fs from "fs";

import { fingerprintsOf, toHex } from "./fingerprint.js";
import { KNOWN_SCAMS_PATH, listImages } from "./utils.js";
import { loadImage } from "./views.js";

// Sans nom d'image ni lien vers elle : seulement les empreintes, triées
const files = ["./data/scam", "./data/test/scam", "./data/community/images"]
  .filter((folder) => fs.existsSync(folder))
  .flatMap(listImages);
if (files.length === 0) throw new Error("Aucune image de scam trouvée.");

const prints = new Set<string>();
for (const [i, file] of files.entries()) {
  try {
    for (const print of await fingerprintsOf(await loadImage(file))) prints.add(toHex(print));
  } catch (error) {
    console.error(`Ignorée : ${file} (${(error as Error).message})`);
  }
  if ((i + 1) % 100 === 0) console.log(`${i + 1}/${files.length}`);
}

fs.writeFileSync(KNOWN_SCAMS_PATH, JSON.stringify([...prints].sort(), null, 0));
console.log(`${prints.size} empreintes de ${files.length} images dans ${KNOWN_SCAMS_PATH}`);
