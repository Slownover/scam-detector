import {
  type ImageFeatureExtractionPipeline,
  type RawImage,
  pipeline,
} from "@huggingface/transformers";
import { createHash } from "crypto";
import fs from "fs";
import os from "os";
import path from "path";

import type { LinearClassifierModel } from "./classifier.js";

// Probabilité au-delà de laquelle une image est signalée comme scam
export const SCAM_THRESHOLD = 0.8;

// Relatif au projet (src/ ou dist/), quel que soit le dossier de lancement
const MODELS = path.resolve(import.meta.dirname, "../models");
export const MODEL_PATH = path.join(MODELS, "scam-classifier.json");
export const KNOWN_SCAMS_PATH = path.join(MODELS, "known-scams.json");

// Révision fixée : une autre version de DINOv2 changerait tous les scores
const EXTRACTOR = "Xenova/dinov2-small";
const EXTRACTOR_REVISION = "c2bb04a51fab207c420665f1946016107bffc701";
const EMBEDDING_SIZE = 384;

// Hors de node_modules : le modèle survit aux réinstallations, et le chemin
// reste sous la limite de 260 caractères de Windows
export const DEFAULT_CACHE = path.join(os.homedir(), ".cache", "scam-detector");

const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);

export function isImageFile(fileName: string): boolean {
  return IMAGE_EXTENSIONS.has(path.extname(fileName).toLowerCase());
}

export function listImages(folder: string): string[] {
  return fs
    .readdirSync(folder)
    .filter(isImageFile)
    .map((file) => path.join(folder, file));
}

export function sha256(content: Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

export async function loadExtractor(
  cacheDir = DEFAULT_CACHE,
): Promise<ImageFeatureExtractionPipeline> {
  return pipeline("image-feature-extraction", EXTRACTOR, {
    dtype: "q8",
    revision: EXTRACTOR_REVISION,
    cache_dir: cacheDir,
  });
}

// Moyenne des tokens sur [1, tokens, dimension] -> vecteur [dimension]
export async function extractEmbedding(
  extractor: ImageFeatureExtractionPipeline,
  image: RawImage,
): Promise<number[]> {
  const output = await extractor(image);
  const data = output.data as Float32Array;
  const size = output.dims.at(-1)!;
  const tokens = data.length / size;

  const mean = new Array<number>(size).fill(0);
  for (let i = 0; i < data.length; i++) mean[i % size]! += data[i]! / tokens;
  return normalize(mean);
}

// Normalise à une norme fixe pour que l'entraînement soit stable
export function normalize(vector: number[]): number[] {
  const norm = Math.hypot(...vector);
  const scale = norm === 0 ? 0 : Math.sqrt(vector.length) / 4 / norm;
  return vector.map((v) => v * scale);
}

export function loadModel(modelPath = MODEL_PATH): LinearClassifierModel {
  if (!fs.existsSync(modelPath)) {
    throw new Error(
      `Modèle introuvable : ${modelPath}. Lance d'abord l'entraînement.`,
    );
  }
  const model = JSON.parse(fs.readFileSync(modelPath, "utf-8")) as LinearClassifierModel | null;
  const numbers = [...(model?.weights ?? []), model?.bias];
  if (numbers.length !== EMBEDDING_SIZE + 1 || !numbers.every(Number.isFinite)) {
    throw new Error(`Modèle abîmé : ${modelPath}. Réinstalle le module ou relance l'entraînement.`);
  }
  return model!;
}
