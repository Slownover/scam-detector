import { pipeline } from "@huggingface/transformers";
import fs from "fs";
import path from "path";

import { checkPhoto } from "./utils.js";

(async () => {
  const extractor = await pipeline(
    "image-feature-extraction",
    "Xenova/dinov2-small",
    {
      dtype: "q8",
    },
  );

  const folderPath = "./data/legit";

  const files = fs.readdirSync(folderPath);

  for (const file of files) {
    const fullPath = path.join(folderPath, file);
    if (!fs.statSync(fullPath).isFile()) continue;

    const score = await checkPhoto(extractor, fullPath);

    console.log(
      `file ${file}: ${score > 0.82 ? "🚨" : "✅"} | score: ${score}`,
    );
  }
})();
