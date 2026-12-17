import { type Bitmap, toSharp, trimBorders } from "./views.js";

// Empreinte visuelle (pHash) de 256 bits : deux copies d'une même image ont
// presque la même, même redimensionnées, recompressées ou éclaircies.
export type Fingerprint = Uint32Array;

// Sur 256 bits. Sur 507 images normales, la plus proche d'un scam connu est à 60.
export const MAX_DISTANCE = 32;

const SIZE = 64;
const FREQUENCIES = 16;

// Transformée en cosinus, limitée aux basses fréquences : la forme générale
const COSINES = Array.from({ length: FREQUENCIES }, (_, u) =>
  Array.from({ length: SIZE }, (_, x) => Math.cos((Math.PI * (2 * x + 1) * u) / (2 * SIZE))),
);

export async function fingerprint(image: Bitmap): Promise<Fingerprint> {
  const pixels = await toSharp(image)
    .resize(SIZE, SIZE, { fit: "fill" })
    .greyscale()
    .raw()
    .toBuffer();

  const rows = COSINES.map((cosines) =>
    Array.from({ length: SIZE }, (_, y) =>
      cosines.reduce((sum, c, x) => sum + c * pixels[y * SIZE + x]!, 0),
    ),
  );
  // La première valeur est la luminosité moyenne : elle ne dit rien de la forme
  const values = COSINES.flatMap((cosines) =>
    rows.map((row) => cosines.reduce((sum, c, y) => sum + c * row[y]!, 0)),
  ).slice(1);
  const median = [...values].sort((a, b) => a - b)[values.length >> 1]!;

  const bits = new Uint32Array((SIZE * 4) / 32);
  values.forEach((value, i) => {
    if (value > median) bits[i >> 5]! |= 1 << (i & 31);
  });
  return bits;
}

// Avec et sans les bords unis, pour reconnaître aussi les copies encadrées
export async function fingerprintsOf(image: Bitmap): Promise<Fingerprint[]> {
  const trimmed = await trimBorders(image);
  const whole = await fingerprint(image);
  return trimmed.data.length === image.data.length
    ? [whole]
    : [whole, await fingerprint(trimmed)];
}

export function distance(a: Fingerprint, b: Fingerprint): number {
  let count = 0;
  for (let i = 0; i < a.length; i++) {
    let x = a[i]! ^ b[i]!;
    for (; x !== 0; x &= x - 1) count++;
  }
  return count;
}

export function isKnown(known: Fingerprint[], prints: Fingerprint[]): boolean {
  return known.some((k) => prints.some((p) => distance(k, p) <= MAX_DISTANCE));
}

export function toHex(print: Fingerprint): string {
  return Array.from(print, (word) => word.toString(16).padStart(8, "0")).join("");
}

// Une empreinte trop courte serait à moins de MAX_DISTANCE de toutes les images
export function fromHex(hex: string): Fingerprint {
  if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error(`Empreinte invalide : « ${hex} »`);
  return Uint32Array.from(hex.match(/.{8}/g) ?? [], (word) => parseInt(word, 16));
}
