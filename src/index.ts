import { pipeline } from "@huggingface/transformers";
import fs from "fs";
import path from "path";

import { SCAM_THRESHOLD, checkPhoto } from "./utils.js";

(async () => {
  const extractor = await pipeline(
    "image-feature-extraction",
    "Xenova/dinov2-small",
    {
      dtype: "q8",
    },
  );
  const score = await checkPhoto(extractor, "./image.png");

  if (score > SCAM_THRESHOLD) {
    console.log("🚨 SCAM DÉTECTÉ");
  } else {
    console.log("✅ Légitime");
  }
})();
