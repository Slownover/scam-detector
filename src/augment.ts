import { createHash } from "crypto";

import { type Bitmap, toBitmap, toSharp } from "./views.js";
import sharp from "sharp";

// Versions modifiées des images, pour que le modèle apprenne le contenu et non
// le cadrage : sans elles, il retient que « vertical » veut dire « normal ».

export type Random = () => number;

// Suite pseudo-aléatoire fixée par la graine (mulberry32) : la même image donne
// toujours les mêmes versions, donc des entraînements comparables
export function seededRandom(seed: string): Random {
  let state = createHash("sha256").update(seed).digest().readUInt32LE();
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const pick = <T>(random: Random, values: readonly T[]): T =>
  values[Math.floor(random() * values.length)]!;
const between = (random: Random, min: number, max: number): number =>
  min + random() * (max - min);

const BAND_COLORS = ["#000000", "#000000", "#ffffff", "#313338", "#17212b", "#777777"];

// Image entre deux bandes unies, comme une capture en plein écran
export async function withBands(image: Bitmap, random: Random): Promise<Bitmap> {
  const height = Math.round(image.width * between(random, 1.7, 2.3));
  const extra = Math.max(Math.round(image.height / 4), height - image.height);
  const top = Math.round(extra * between(random, 0.3, 0.7));
  return toBitmap(
    toSharp(image).extend({
      top,
      bottom: extra - top,
      background: pick(random, BAND_COLORS),
    }),
  );
}

interface Theme {
  background: string;
  panel: string;
  text: string;
  accent: string;
}

const TRAIN_THEMES: Theme[] = [
  { background: "#313338", panel: "#383a40", text: "#b5bac1", accent: "#5865f2" },
  { background: "#ffffff", panel: "#ebedef", text: "#4e5058", accent: "#5865f2" },
  { background: "#000000", panel: "#202327", text: "#e7e9ea", accent: "#1d9bf0" },
  { background: "#1a1a1b", panel: "#272729", text: "#d7dadc", accent: "#ff4500" },
];
const TEST_THEMES: Theme[] = [
  { background: "#0b141a", panel: "#005c4b", text: "#e9edef", accent: "#00a884" },
  { background: "#efeae2", panel: "#d9fdd3", text: "#111b21", accent: "#008069" },
  { background: "#17212b", panel: "#2b5278", text: "#f5f5f5", accent: "#6ab3f3" },
];

const WORDS = "salut regarde ça marche vraiment bro merci demain ok the new update is out lol je viens de voir on joue ce soir".split(" ");

const WIDTH = 600;

// Image dans une fausse capture de téléphone. Le décor « test » n'est jamais
// appris : il mesure si le modèle a compris, ou seulement retenu le décor.
export async function inScreenshot(
  image: Bitmap,
  random: Random,
  decor: "train" | "test",
): Promise<Bitmap> {
  const theme = pick(random, decor === "train" ? TRAIN_THEMES : TEST_THEMES);
  const height = Math.round(WIDTH * between(random, 1.8, 2.2));
  const content = await toSharp(image)
    .resize({
      width: Math.round(WIDTH * between(random, 0.65, 0.95)),
      height: Math.round(height * 0.6),
      fit: "inside",
    })
    .png()
    .toBuffer({ resolveWithObject: true });

  const free = height - content.info.height;
  const top = Math.round(free * between(random, 0.35, 0.65));
  const bottom = top + content.info.height;
  const draw = decor === "train" ? feed : bubbles;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" font-family="Segoe UI, Roboto, Arial, sans-serif">
    <rect width="100%" height="100%" fill="${theme.background}"/>
    ${draw(theme, random, 60, top - 20)}${draw(theme, random, bottom + 20, height - 90)}
    <text x="28" y="36" font-size="22" fill="${theme.text}">${Math.floor(between(random, 10, 23))}:${Math.floor(between(random, 10, 59))}</text>
    <rect x="530" y="20" width="42" height="18" rx="5" fill="${theme.text}"/>
    <rect x="16" y="${height - 74}" width="${WIDTH - 32}" height="54" rx="27" fill="${theme.panel}"/>
  </svg>`;

  return toBitmap(
    sharp(Buffer.from(svg)).composite([
      {
        input: content.data,
        left:
          decor === "train"
            ? Math.min(84, WIDTH - content.info.width)
            : WIDTH - content.info.width - 14,
        top,
      },
    ]),
  );
}

function sentence(random: Random, words: number): string {
  return Array.from({ length: words }, () => pick(random, WORDS)).join(" ");
}

// Fil de messages avec avatars, aligné à gauche
function feed(theme: Theme, random: Random, from: number, to: number): string {
  let svg = "";
  for (let y = from; y + 76 < to; y += 96) {
    svg += `<circle cx="44" cy="${y + 28}" r="24" fill="${pick(random, [theme.accent, "#f0b232", "#23a55a", "#eb459e"])}"/>
      <text x="84" y="${y + 20}" font-size="20" font-weight="bold" fill="${theme.text}">${sentence(random, 1)}</text>
      <text x="84" y="${y + 50}" font-size="20" fill="${theme.text}">${sentence(random, Math.ceil(between(random, 2, 8)))}</text>`;
  }
  return svg;
}

// Bulles de conversation, des deux côtés
function bubbles(theme: Theme, random: Random, from: number, to: number): string {
  let svg = "";
  for (let y = from; y + 60 < to; y += 78) {
    const width = Math.round(between(random, 160, 420));
    const mine = random() < 0.5;
    const x = mine ? WIDTH - width - 14 : 14;
    svg += `<rect x="${x}" y="${y}" width="${width}" height="60" rx="14" fill="${mine ? theme.panel : theme.accent}" fill-opacity="${mine ? 1 : 0.25}"/>
      <text x="${x + 16}" y="${y + 37}" font-size="20" fill="${theme.text}">${sentence(random, Math.max(1, Math.floor(width / 85)))}</text>`;
  }
  return svg;
}
