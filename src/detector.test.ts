import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import sharp from "sharp";

import { UnreadableImageError, addKnownScams, buildDetector, loadKnownScams } from "./detector.js";
import { fingerprintsOf, fromHex, toHex } from "./fingerprint.js";
import { type Bitmap, loadImage } from "./views.js";

const noise = await sharp(
  Buffer.from(Array.from({ length: 100 * 100 * 3 }, (_, i) => (i * 37 + (i >> 6) * 91) % 256)),
  { raw: { width: 100, height: 100, channels: 3 } },
)
  .png()
  .toBuffer();

const model = { weights: [1], bias: 0 };

test("check renvoie le score du modèle et applique le seuil", async () => {
  const options = { embed: async () => [1], model, known: [] };
  const { score, isScam, known } = await buildDetector(options).check(noise);
  assert.ok(Math.abs(score - 0.731) < 0.001);
  assert.equal(isScam, false);
  assert.equal(known, false);
  const strict = buildDetector({ ...options, threshold: 0.7 });
  assert.equal((await strict.check(noise)).isScam, true);
});

const tall = await sharp(noise).resize(100, 300, { fit: "fill" }).png().toBuffer();

test("check analyse chaque vue et retient la plus suspecte", async () => {
  const seen: Bitmap[] = [];
  const embed = async (view: Bitmap) => [seen.push(view) === 3 ? 5 : -3];
  const { score } = await buildDetector({ embed, model, known: [] }).check(tall);
  assert.equal(seen.length, 4);
  assert.ok(score > 0.99);
});

test("check ne découpe pas une image clairement normale", async () => {
  const seen: Bitmap[] = [];
  const embed = async (view: Bitmap) => [seen.push(view) === 1 ? -5 : 5];
  const { score } = await buildDetector({ embed, model, known: [] }).check(tall);
  assert.equal(seen.length, 1);
  assert.ok(score < 0.01);
});

test("check reconnaît un scam connu sans lancer le modèle", async () => {
  const known = await fingerprintsOf(await loadImage(noise));
  const embed = async () => assert.fail("le modèle ne devrait pas être lancé");
  const verdict = await buildDetector({ embed, model, known }).check(noise);
  assert.deepEqual(verdict, {
    score: 1,
    isScam: true,
    level: "scam",
    known: true,
    reasons: [],
  });
});

test("check signale clairement une image illisible", async () => {
  const detector = buildDetector({ embed: async () => [0], model, known: [] });
  await assert.rejects(detector.check(Buffer.from("bonjour")), UnreadableImageError);
});

test("un seuil hors de 0 à 1 est refusé", () => {
  const options = { embed: async () => [1], model, known: [] };
  for (const threshold of [80, -0.1, NaN, "0.8" as unknown as number]) {
    assert.throws(() => buildDetector({ ...options, threshold }), /threshold/);
  }
  for (const threshold of [0, 1]) buildDetector({ ...options, threshold });
});

test("loadKnownScams refuse une liste absente ou abîmée", async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "scam-detector-"));
  t.after(() => fs.rmSync(folder, { recursive: true }));
  const file = path.join(folder, "known.json");
  assert.throws(() => loadKnownScams(file), /introuvable/);

  const prints = await fingerprintsOf(await loadImage(noise));
  fs.writeFileSync(file, JSON.stringify(prints.map(toHex)));
  assert.deepEqual(loadKnownScams(file), prints);
  for (const damaged of [{}, [""], [toHex(prints[0]!).slice(8)], [5]]) {
    fs.writeFileSync(file, JSON.stringify(damaged));
    assert.throws(() => loadKnownScams(file), /abîmé/);
  }
});

test("check repère un scam caché dans la deuxième image d'un GIF", async () => {
  const red = { create: { width: 60, height: 60, channels: 3, background: "#f00" } } as const;
  const gif = await sharp([await sharp(red).png().toBuffer(), await sharp(noise).resize(60).png().toBuffer()], {
    join: { animated: true },
  })
    .gif({ delay: [20, 5000] })
    .toBuffer();
  // Le faux modèle ne trouve suspecte que l'image qui n'est pas rouge
  const embed = async ({ data }: Bitmap) => [data[0]! > 250 && data[1]! < 5 ? -5 : 5];
  const { score } = await buildDetector({ embed, model, known: [] }).check(gif);
  assert.ok(score > 0.99);
});

// Détecteur dont on choisit le score (en passant par la sigmoïde) et le texte lu
function fake(score: number, lines: string[], options = {}) {
  const read: string[] = [];
  const detector = buildDetector({
    embed: async () => [Math.log(score / (1 - score))],
    model,
    known: [],
    async *readText() {
      for (const line of lines) {
        read.push(line);
        yield line;
      }
    },
    ...options,
  });
  return { read, check: () => detector.check(noise) };
}

const SCAM_TEXT = ["Withdrawal Success!", "$2,500.00", "Continue"];
const NORMAL_TEXT = ["Something went wrong"];

test("il faut l'apparence et le texte pour répondre scam", async () => {
  const verdicts = [
    [0.95, SCAM_TEXT, "scam"],
    [0.95, NORMAL_TEXT, "doubt"],
    [0.3, SCAM_TEXT, "doubt"],
    [0.3, NORMAL_TEXT, "legit"],
  ] as const;
  for (const [score, lines, expected] of verdicts) {
    const { level, isScam } = await fake(score, [...lines]).check();
    assert.equal(level, expected, `${score} ${lines[0]}`);
    assert.equal(isScam, expected === "scam");
  }
});

test("avec un texte suspect, une apparence au-dessus de 0,5 suffit pour répondre scam", async () => {
  assert.equal((await fake(0.6, SCAM_TEXT).check()).level, "scam");
  assert.equal((await fake(0.45, SCAM_TEXT).check()).level, "doubt");
  assert.equal((await fake(0.6, NORMAL_TEXT).check()).level, "legit");
  // Un seuil plus bas que 0,5 reste le seul à compter
  assert.equal((await fake(0.45, SCAM_TEXT, { threshold: 0.4 }).check()).level, "scam");
});

test("deux indices propres aux scams suffisent dès 0,3 d'apparence", async () => {
  const strongText = ["Withdrawal Success!", "Activate Code for Bonus", "$2,500.00"];
  assert.equal((await fake(0.4, strongText).check()).level, "scam");
  assert.equal((await fake(0.25, strongText).check()).level, "doubt");
  // Un seul indice propre aux scams garde le seuil de 0,5
  assert.equal((await fake(0.4, ["Activate Code for Bonus", "$2,500.00"]).check()).level, "doubt");
});

test("reasons donne les indices lus, et la lecture s'arrête quand ils suffisent", async () => {
  const { check, read } = fake(0.95, SCAM_TEXT);
  assert.deepEqual((await check()).reasons.sort(), ["amount", "withdrawal"]);
  assert.deepEqual(read, SCAM_TEXT.slice(0, 2));
});

test("par défaut, le texte est lu même si l'apparence est banale", async () => {
  assert.equal((await fake(0.001, SCAM_TEXT).check()).level, "doubt");
});

test("readAbove choisit les images dont le texte est lu", async () => {
  const skipped = fake(0.2, SCAM_TEXT, { readAbove: 0.3 });
  assert.equal((await skipped.check()).level, "legit");
  assert.deepEqual(skipped.read, []);
  // Une image suspecte est toujours lue, même si readAbove dépasse le seuil
  const suspect = fake(0.6, NORMAL_TEXT, { readAbove: 0.9, threshold: 0.5 });
  assert.equal((await suspect.check()).level, "doubt");
  assert.throws(() => fake(0.5, [], { readAbove: 2 }), /readAbove/);
});

test("sans lecture du texte, l'apparence suffit", async () => {
  const options = { readText: undefined };
  assert.equal((await fake(0.95, [], options).check()).level, "scam");
  assert.equal((await fake(0.3, [], options).check()).level, "legit");
});
test("addKnownScams complète la liste sans perdre les ajouts d'un autre programme", async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "scam-detector-"));
  t.after(() => fs.rmSync(folder, { recursive: true }));
  const file = path.join(folder, "known.json");
  const [a, b, c] = ["c", "a", "b"].map((letter) => fromHex(letter.repeat(64)));
  fs.writeFileSync(file, JSON.stringify([toHex(a!)]));

  addKnownScams([b!, a!], file);
  addKnownScams([c!], file);
  assert.deepEqual(loadKnownScams(file), [b, c, a]); // triées, sans doublon
});
