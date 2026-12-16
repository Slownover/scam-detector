import { pipeline } from "@huggingface/transformers";
import fs from "fs";
import path from "path";

import { SCAM_THRESHOLD, checkPhoto } from "./utils.js";

const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);

function isImageFile(fileName: string): boolean {
  return IMAGE_EXTENSIONS.has(path.extname(fileName).toLowerCase());
}

async function main(): Promise<void> {
  const extractor = await pipeline(
    "image-feature-extraction",
    "Xenova/dinov2-small",
    {
      dtype: "q8",
    },
  );

  const folderPath = path.resolve("./data/legit");
  if (!fs.existsSync(folderPath)) {
    throw new Error(`Dossier introuvable : ${folderPath}`);
  }

  const files = fs.readdirSync(folderPath).filter((file) => {
    const fullPath = path.join(folderPath, file);
    return fs.statSync(fullPath).isFile() && isImageFile(file);
  });

  for (const file of files) {
    const fullPath = path.join(folderPath, file);

    try {
      const score = await checkPhoto(extractor, fullPath);
      const isFlagged = score > SCAM_THRESHOLD;
      console.log(
        `file ${file}: ${isFlagged ? "🚨" : "✅"} | score: ${score.toFixed(4)}`,
      );
    } catch (err) {
      console.error(`Erreur sur ${file} :`, err);
    }
  }
}

main();
