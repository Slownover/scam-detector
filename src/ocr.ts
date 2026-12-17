import fs from "fs";
import * as ort from "onnxruntime-node";
import path from "path";
import { Image, PaddleOcrService, type PaddleOptions } from "paddleocr";

import { DEFAULT_CACHE, SESSION_OPTIONS, sha256 } from "./utils.js";
import type { Bitmap } from "./views.js";

// Les lignes de texte d'une image, des plus grandes aux plus petites
export type ReadText = (image: Bitmap) => AsyncIterable<string>;

// Au-delà, le texte est trop petit pour être celui du scam, et la lecture trop longue
const MAX_LINES = 40;

// PP-OCRv6 tiny (Apache 2.0), à une révision fixée et vérifiée
const HOST = "https://huggingface.co/PaddlePaddle";
const DETECTION = "PP-OCRv6_tiny_det_onnx/resolve/2ba1506c0380b8f0b03dd142459aac66d4421f6c";
const RECOGNITION = "PP-OCRv6_tiny_rec_onnx/resolve/2612ab37152ae0a677521bae4e1e3d4fb4cf7c30";
const FILES = {
  detection: {
    url: `${HOST}/${DETECTION}/inference.onnx`,
    hash: "193bab7a04fca699a6c82e6abb5b81bdb28177f0abd4062552b04908dafb19f8",
  },
  recognition: {
    url: `${HOST}/${RECOGNITION}/inference.onnx`,
    hash: "9ef676d6ed3c88256a2d92c640c44f25b0c40947e111b14b8be8f594091563e6",
  },
  dictionary: {
    url: `${HOST}/${RECOGNITION}/inference.yml`,
    hash: "66170210bad538e83fff3c4a3867e547d6bf20b50d64b20347c4b913f3034ea1",
  },
};

// Contenu d'un fichier, téléchargé seulement s'il est absent ou abîmé
export async function download(url: string, hash: string, file: string): Promise<Buffer> {
  if (fs.existsSync(file)) {
    const content = fs.readFileSync(file);
    if (sha256(content) === hash) return content;
  }

  const response = await fetch(url);
  if (!response.ok) throw new Error(`Téléchargement impossible (${response.status}) : ${url}`);
  const content = Buffer.from(await response.arrayBuffer());
  if (sha256(content) !== hash) throw new Error(`Contenu inattendu : ${url}`);

  // Écriture puis renommage : pas de fichier tronqué si on interrompt
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const part = `${file}.${process.pid}.part`;
  fs.writeFileSync(part, content);
  fs.renameSync(part, file);
  return content;
}

// Caractères que le modèle sait lire, un par ligne : « - a » ou « - '!' »
export function parseDictionary(yml: string): string[] {
  const list = yml.split("character_dict:\n")[1];
  if (list === undefined) throw new Error("Dictionnaire introuvable");
  return Array.from(list.matchAll(/^ *- (.+)$/gm), ([, value]) =>
    /^'.+'$/.test(value!) ? value!.slice(1, -1).replaceAll("''", "'") : value!,
  );
}

// Sans réserve de mémoire : elle grossit à chaque nouvelle taille d'image, et
// le programme prend alors 500 Mo au lieu de 250
const OCR_OPTIONS = { ...SESSION_OPTIONS, enableCpuMemArena: false };

// paddleocr ne permet pas de choisir les réglages des modèles qu'il charge.
// TypeScript trouve ses types trop différents de ceux d'onnxruntime.
const tunedOrt = {
  Tensor: ort.Tensor,
  InferenceSession: {
    create: (model: ArrayBuffer) => ort.InferenceSession.create(model, OCR_OPTIONS),
  },
} as unknown as NonNullable<PaddleOptions["ort"]>;

const toArrayBuffer = (content: Buffer): ArrayBuffer => new Uint8Array(content).buffer;

export async function createReader(cacheDir = DEFAULT_CACHE): Promise<ReadText> {
  const load = ({ url, hash }: { url: string; hash: string }) =>
    download(url, hash, path.join(cacheDir, "ocr", hash));
  const [detection, recognition, dictionary] = await Promise.all([
    load(FILES.detection),
    load(FILES.recognition),
    load(FILES.dictionary),
  ]);
  const { detectionService, recognitionService } = await PaddleOcrService.createInstance({
    ort: tunedOrt,
    modelPreset: "PP-OCRv6_tiny",
    detection: { modelBuffer: toArrayBuffer(detection) },
    recognition: {
      modelBuffer: toArrayBuffer(recognition),
      charactersDictionary: parseDictionary(dictionary.toString()),
    },
  });

  return async function* readText({ data, width, height }) {
    const image = new Image(width, height, 3, new Uint8Array(data));
    const boxes = (await detectionService!.run(image))
      .sort((a, b) => b.height - a.height)
      .slice(0, MAX_LINES);
    // Une par une : ensemble, chaque ligne coûterait autant que la plus longue
    for (const box of boxes) {
      for (const { text } of await recognitionService!.run(image, [box])) yield text;
    }
  };
}
