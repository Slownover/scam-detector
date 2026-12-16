import { ImageFeatureExtractionPipeline } from "@huggingface/transformers";
import sharp from "sharp";
import fs from "fs";
import path from "path";

export interface LinearClassifierModel {
  weights: number[];
  bias: number;
}

// Probabilité au-delà de laquelle une image est signalée comme scam
export const SCAM_THRESHOLD = 0.5;

// Relatif au projet (src/ ou dist/), quel que soit le dossier de lancement
export const MODEL_PATH = path.resolve(
  import.meta.dirname,
  "../models/scam-classifier.json",
);

let cachedModel: LinearClassifierModel | null = null;

// Le préprocesseur DINOv2 redimensionne à 256 puis recadre le centre en 224.
// On place l'image entière dans ce centre pour que rien ne soit coupé.
export async function prepareImage(imagePath: string): Promise<Buffer> {
  const background = "#808080";
  return sharp(imagePath)
    .rotate() // applique l'orientation EXIF
    .resize(224, 224, { fit: "contain", background })
    .flatten({ background })
    .extend({ top: 16, bottom: 16, left: 16, right: 16, background })
    .png()
    .toBuffer();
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

  return normalize(meanPoolTokens(rawData, dims));
}

// Normalise à une norme fixe pour que l'entraînement soit stable
function normalize(vector: number[]): number[] {
  const norm = Math.hypot(...vector);
  const scale = norm === 0 ? 0 : Math.sqrt(vector.length) / 4 / norm;
  return vector.map((v) => v * scale);
}

export function predict(model: LinearClassifierModel, x: number[]): number {
  let z = model.bias;
  for (let i = 0; i < x.length; i++) {
    z += (model.weights[i] ?? 0) * (x[i] ?? 0);
  }
  return 1 / (1 + Math.exp(-z));
}

function getModel(): LinearClassifierModel {
  if (!cachedModel) {
    if (!fs.existsSync(MODEL_PATH)) {
      throw new Error(
        `Modèle introuvable : ${MODEL_PATH}. Lance d'abord l'entraînement.`,
      );
    }
    cachedModel = JSON.parse(
      fs.readFileSync(MODEL_PATH, "utf-8"),
    ) as LinearClassifierModel;
  }
  return cachedModel;
}

// Probabilité (0 à 1) que l'image soit un scam
export async function checkPhoto(
  extractor: ImageFeatureExtractionPipeline,
  imagePath: string,
): Promise<number> {
  const model = getModel();
  const vector = await extractEmbedding(
    extractor,
    await prepareImage(imagePath),
  );
  return predict(model, vector);
}
