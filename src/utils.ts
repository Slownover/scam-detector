import {
  ImageFeatureExtractionPipeline,
  pipeline,
} from "@huggingface/transformers";
import sharp from "sharp";
import fs from "fs";
import path from "path";

export interface ScamEntry {
  source: string;
  variant: number;
  vector: number[];
}

// Moyenne des tokens sur [batch, numTokens, hiddenSize] -> vecteur [hiddenSize]
function meanPoolTokens(
  data: Float32Array | ArrayLike<number>,
  dims: number[],
): number[] {
  const hiddenSize = dims[dims.length - 1] ?? 0;
  if (hiddenSize === 0) return [];

  const numTokens = Math.floor(data.length / hiddenSize);
  if (numTokens <= 1) {
    return Array.from(data).slice(0, hiddenSize);
  }

  const pooled = new Array<number>(hiddenSize).fill(0);
  for (let t = 0; t < numTokens; t++) {
    const offset = t * hiddenSize;
    for (let h = 0; h < hiddenSize; h++) {
      pooled[h] = (pooled[h] ?? 0) + (data[offset + h] ?? 0);
    }
  }

  for (let h = 0; h < hiddenSize; h++) {
    pooled[h] = (pooled[h] ?? 0) / numTokens;
  }

  return pooled;
}

export async function extractEmbedding(
  extractor: ImageFeatureExtractionPipeline,
  buffer: Buffer,
): Promise<number[]> {
  const blob = new Blob([new Uint8Array(buffer)]);
  const output = await extractor(blob);
  const rawData = output.data as Float32Array;
  const dims = Array.isArray(output.dims) ? output.dims : [];

  return meanPoolTokens(rawData, dims);
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const len = Math.min(a.length, b.length);

  for (let i = 0; i < len; i++) {
    const valA = a[i] ?? 0;
    const valB = b[i] ?? 0;
    dot += valA * valB;
    normA += valA * valA;
    normB += valB * valB;
  }

  const denominator = Math.sqrt(normA) * Math.sqrt(normB);
  return denominator === 0 ? 0 : dot / denominator;
}

export async function checkPhoto(
  extractor: ImageFeatureExtractionPipeline,
  testImagePath: string,
): Promise<number> {
  const indexPath = path.resolve("./models/dinov2-scams.json");
  const database = JSON.parse(
    fs.readFileSync(indexPath, "utf-8"),
  ) as ScamEntry[];

  const buffer = await sharp(testImagePath)
    .resize(512, 512, { fit: "inside" })
    .toBuffer();

  const targetVector = await extractEmbedding(extractor, buffer);

  let bestScore = 0;
  let matchedFile = "";

  for (const entry of database) {
    const score = cosineSimilarity(targetVector, entry.vector);
    if (score > bestScore) {
      bestScore = score;
      matchedFile = entry.source;
    }
  }

  return bestScore;

  console.log(
    `Score de ressemblance : ${(bestScore * 100).toFixed(1)}% (Modèle : ${matchedFile})`,
  );

  if (bestScore > 0.82) {
    console.log("🚨 SCAM DÉTECTÉ");
  } else {
    console.log("✅ Légitime");
  }
}
