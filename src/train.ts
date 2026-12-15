import {
  ImageFeatureExtractionPipeline,
  pipeline,
} from "@huggingface/transformers";
import sharp from "sharp";
import fs from "fs";
import path from "path";

import { type ScamEntry, extractEmbedding } from "./utils.js";

// 2. Génère des variantes inclinées pour simuler une photo prise au téléphone
async function generateAugmentedBuffers(imagePath: string): Promise<Buffer[]> {
  const base = sharp(imagePath).resize(512, 512, { fit: "inside" });

  return Promise.all([
    base.clone().toBuffer(), // Originale
    base.clone().rotate(8, { background: "#222222" }).blur(0.8).toBuffer(), // Penchée à droite + léger flou
    base
      .clone()
      .rotate(-8, { background: "#222222" })
      .modulate({ brightness: 1.15 })
      .toBuffer(), // Penchée à gauche + reflet lumineux
  ]);
}

// 3. Indexation des scams connus
async function indexScams(
  extractor: ImageFeatureExtractionPipeline,
  folderPath: string,
): Promise<void> {
  const files = fs.readdirSync(folderPath);
  const database: ScamEntry[] = [];

  for (const file of files) {
    const fullPath = path.join(folderPath, file);
    if (!fs.statSync(fullPath).isFile()) continue;

    const buffers = await generateAugmentedBuffers(fullPath);

    for (let i = 0; i < buffers.length; i++) {
      const buf = buffers[i];
      if (!buf) continue;

      const vector = await extractEmbedding(extractor, buf);
      database.push({
        source: file,
        variant: i,
        vector,
      });
    }
  }

  const outputPath = path.resolve("../models/dinov2-scams.json");
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(database));
  console.log(`${database.length} empreintes de scams indexées.`);
}

// Exécution
async function main() {
  const extractor = await pipeline(
    "image-feature-extraction",
    "Xenova/dinov2-small",
    {
      dtype: "q8",
    },
  );

  await indexScams(extractor, "./data/scam");
}

main();
