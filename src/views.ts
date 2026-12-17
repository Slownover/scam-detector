import { RawImage } from "@huggingface/transformers";
import sharp, { type Sharp } from "sharp";

// Chemin d'un fichier, ou son contenu
export type ImageInput = string | Buffer;

// Pixels RVB bruts
export interface Bitmap {
  data: Buffer;
  width: number;
  height: number;
}

const BACKGROUND = "#808080";

// Assez pour que chaque carré dépasse les 224 pixels lus par DINOv2
const MAX_SIDE = 1200;

// Une image minuscule une fois compressée peut contenir des milliards de pixels
export const MAX_PIXELS = 100_000_000;

// Écart de couleur toléré dans un bord uni (la compression le rend irrégulier)
const BORDER_TOLERANCE = 20;

// En dessous de cette part de l'image, ce qui reste n'est plus la vraie image
const MIN_TRIMMED_AREA = 0.05;

// Rapport entre les côtés à partir duquel l'image est aussi lue par morceaux
const ELONGATED = 1.15;

export function toSharp({ data, width, height }: Bitmap): Sharp {
  return sharp(data, { raw: { width, height, channels: 3 } });
}

export async function toBitmap(image: Sharp): Promise<Bitmap> {
  const { data, info } = await image
    .toColourspace("srgb")
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

// « page » : numéro de l'image à lire dans une animation
export async function loadImage(input: ImageInput, page = 0): Promise<Bitmap> {
  return toBitmap(
    sharp(input, { limitInputPixels: MAX_PIXELS, page })
      .rotate() // applique l'orientation EXIF
      .resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: BACKGROUND }),
  );
}

// Retire les bords unis : un scam entouré de bandes noires devient trop petit
// pour être reconnu
export async function trimBorders(image: Bitmap): Promise<Bitmap> {
  const trimmed = await toBitmap(
    toSharp(image).trim({ threshold: BORDER_TOLERANCE }),
  );
  const kept = (trimmed.width * trimmed.height) / (image.width * image.height);
  return kept < MIN_TRIMMED_AREA ? image : trimmed;
}

// Début, milieu et fin d'une image allongée, comme une capture de téléphone
export async function squares(image: Bitmap): Promise<Bitmap[]> {
  const side = Math.min(image.width, image.height);
  const extra = Math.max(image.width, image.height) - side;
  if ((side + extra) / side < ELONGATED) return [];

  return Promise.all(
    [0, 0.5, 1].map((position) => {
      const offset = Math.round(extra * position);
      const wide = image.width > image.height;
      return toBitmap(
        toSharp(image).extract({
          left: wide ? offset : 0,
          top: wide ? 0 : offset,
          width: side,
          height: side,
        }),
      );
    }),
  );
}

// Toutes les vues à analyser : le score d'une image est le plus élevé de ses vues
export async function viewsOf(image: Bitmap): Promise<Bitmap[]> {
  const trimmed = await trimBorders(image);
  return [trimmed, ...(await squares(trimmed))];
}

// Le préprocesseur DINOv2 redimensionne à 256 puis recadre le centre en 224.
// On place l'image entière dans ce centre pour que rien ne soit coupé.
export async function toModelInput(image: Bitmap): Promise<RawImage> {
  const { data, width, height } = await toBitmap(
    sharp(
      await toSharp(image)
        .resize(224, 224, { fit: "contain", background: BACKGROUND })
        .raw()
        .toBuffer(),
      { raw: { width: 224, height: 224, channels: 3 } },
    ).extend({ top: 16, bottom: 16, left: 16, right: 16, background: BACKGROUND }),
  );
  return new RawImage(new Uint8ClampedArray(data), width, height, 3);
}
