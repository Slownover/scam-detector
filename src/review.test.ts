import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type TestContext, test } from "node:test";
import sharp from "sharp";

import { loadKnownScams } from "./detector.js";
import { type Fingerprint, fingerprintsOf, isKnown } from "./fingerprint.js";
import { type Destination, type Review, TEST_GOAL, openReview } from "./review.js";
import { sha256 } from "./utils.js";
import { loadImage } from "./views.js";

// Un disque blanc dont la place change avec le numéro
const drawing = (n: number, size = 300) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80" width="${size}" height="${size}"><rect width="80" height="80" fill="#123"/><circle cx="${15 + ((n * 23) % 50)}" cy="${15 + ((n * 37) % 50)}" r="14" fill="#fff"/></svg>`,
    ),
  )
    .png()
    .toBuffer();

const still = async (n: number) => ({ content: await drawing(n), ext: ".png" });

function open(t: TestContext) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "scam-detector-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  const folders = {
    review: path.join(root, "review"),
    data: path.join(root, "data"),
    knownScams: path.join(root, "known.json"),
    model: path.join(root, "model.json"),
  };
  fs.writeFileSync(folders.knownScams, "[]");
  const known: Fingerprint[] = [];
  const dir = (destination: Destination) => path.join(folders.data, destination);
  return { folders, dir, known, review: openReview(folders, known) };
}

const filesIn = (folder: string) => (fs.existsSync(folder) ? fs.readdirSync(folder).sort() : []);
const saved = (review: Review) => review.list().map(({ id, level }) => ({ id, level }));

test("une image enregistrée est rangée selon la réponse, avec son score et ses indices", async (t) => {
  const { folders, review } = open(t);
  const image = await still(1);
  const id = await review.add(image, "doubt", { score: 0.9, reasons: ["bonus"] });

  assert.deepEqual(fs.readFileSync(path.join(folders.review, "doubt", `${id}.png`)), image.content);
  const [item] = review.list();
  assert.deepEqual({ ...item, date: "" }, { id, level: "doubt", score: 0.9, reasons: ["bonus"], date: "" });
  assert.ok(Math.abs(Date.parse(item!.date) - Date.now()) < 60_000);
  assert.deepEqual(review.read(id), image.content);
});

test("la même image n'est enregistrée qu'une fois", async (t) => {
  const { review } = open(t);
  const first = await review.add(await still(1), "doubt");
  // Ajoutée ensuite à la main : le choix de l'utilisateur l'emporte
  const second = await review.add(await still(1), "scam");
  assert.equal(first, second);
  assert.deepEqual(saved(review), [{ id: first, level: "scam" }]);
});

test("une image posée à la main dans le dossier est listée aussi", async (t) => {
  const { folders, review } = open(t);
  fs.mkdirSync(path.join(folders.review, "scam"), { recursive: true });
  fs.writeFileSync(path.join(folders.review, "scam", "ma photo.png"), await drawing(1));
  assert.deepEqual(saved(review), [{ id: "ma photo", level: "scam" }]);
  assert.equal(review.list()[0]!.score, null);
});

test("une image déjà enregistrée est reconnue, même redimensionnée ou supprimée", async (t) => {
  const { folders, known, review } = open(t);
  const prints = await fingerprintsOf(await loadImage(await drawing(1, 500)));
  assert.equal(review.saw(prints), false);
  const id = await review.add(await still(1), "scam");
  assert.equal(review.saw(prints), true);
  review.remove(id);
  assert.equal(review.saw(prints), true);
  assert.equal(openReview(folders, known).saw(prints), true);
  assert.equal(review.saw(await fingerprintsOf(await loadImage(await drawing(2)))), false);
});

test("supprimer efface l'image et sa fiche", async (t) => {
  const { dir, folders, review } = open(t);
  const id = await review.add(await still(1), "scam");
  review.remove(id);
  assert.deepEqual(review.list(), []);
  assert.deepEqual(filesIn(path.join(folders.review, "scam")), []);
  assert.deepEqual(filesIn(dir("scam")), []);
});

test("garder un scam l'ajoute à l'entraînement, et ses copies sont reconnues tout de suite", async (t) => {
  const { dir, folders, known, review } = open(t);
  const { content, ext } = await still(1);
  const id = await review.add({ content, ext }, "doubt");
  await review.keep(id, "scam");

  assert.deepEqual(filesIn(dir("scam")), [`${sha256(content)}.png`]);
  assert.deepEqual(review.list(), []);
  const copy = await fingerprintsOf(await loadImage(await drawing(1, 500)));
  assert.equal(isKnown(known, copy), true);
  assert.equal(isKnown(loadKnownScams(folders.knownScams), copy), true);
});

test("garder une image normale ne touche pas aux scams connus", async (t) => {
  const { dir, folders, known, review } = open(t);
  const { content, ext } = await still(1);
  await review.keep(await review.add({ content, ext }, "scam"), "legit");
  assert.deepEqual(filesIn(dir("legit")), [`${sha256(content)}.png`]);
  assert.deepEqual(filesIn(dir("scam")), []);
  assert.equal(known.length, 0);
  assert.deepEqual(loadKnownScams(folders.knownScams), []);
});

test("une image masquée remplace l'originale, qui disparaît du PC", async (t) => {
  const { dir, folders, known, review } = open(t);
  const original = await still(1);
  const edited = await drawing(2);
  await review.keep(await review.add(original, "scam"), "scam", edited);

  assert.deepEqual(filesIn(dir("scam")), [`${sha256(edited)}.png`]);
  assert.deepEqual(filesIn(path.join(folders.review, "scam")), []);
  // Sur le web, c'est l'originale qui circule. Une image presque toute masquée
  // ressemblerait à n'importe quelle image noire.
  const knows = async (image: Buffer) => isKnown(known, await fingerprintsOf(await loadImage(image)));
  assert.equal(await knows(original.content), true);
  assert.equal(await knows(edited), false);
});

test("une image masquée illisible est refusée sans perdre l'originale", async (t) => {
  const { dir, review } = open(t);
  const id = await review.add(await still(1), "scam");
  for (const damaged of [Buffer.from("bonjour"), (await drawing(2)).subarray(0, 800)]) {
    await assert.rejects(review.keep(id, "scam", damaged));
  }
  assert.equal(review.list().length, 1);
  assert.deepEqual(filesIn(dir("scam")), []);
});

test("une image déjà classée ou réservée aux tests n'est pas apprise", async (t) => {
  const { dir, review } = open(t);
  const { content, ext } = await still(1);
  fs.mkdirSync(dir("test/legit"), { recursive: true });
  fs.writeFileSync(path.join(dir("test/legit"), "un test.png"), content);
  const id = await review.add({ content, ext }, "scam");
  await assert.rejects(review.keep(id, "scam"), /déjà classée.*un test\.png/);
  // Même masquée : ce serait presque la même image
  await assert.rejects(review.keep(id, "scam", await drawing(2)), /déjà classée/);
  assert.deepEqual(saved(review), [{ id, level: "scam" }]);
});

test("un identifiant inconnu est refusé, sans sortir du dossier", async (t) => {
  const { folders, review } = open(t);
  const secret = path.join(folders.review, "..", "secret.png");
  fs.writeFileSync(secret, "secret");
  for (const id of ["../../secret", "..\\..\\secret", "absent", ""]) {
    assert.throws(() => review.read(id), /introuvable/);
    assert.throws(() => review.remove(id), /introuvable/);
    await assert.rejects(review.keep(id, "scam"), /introuvable/);
  }
  assert.ok(fs.existsSync(secret));
});

test("counts compte les images par réponse", async (t) => {
  const { review } = open(t);
  assert.deepEqual(review.counts(), { scam: 0, doubt: 0, legit: 0, random: 0 });
  await review.add(await still(1), "scam");
  await review.add(await still(2), "scam");
  await review.add(await still(3), "doubt");
  assert.deepEqual(review.counts(), { scam: 2, doubt: 1, legit: 0, random: 0 });
});

test("une image tirée au hasard est rangée à part et comptée", async (t) => {
  const { folders, review } = open(t);
  const image = await still(1);
  const id = await review.add(image, "random", { score: 0.1, reasons: [] });
  assert.deepEqual(fs.readFileSync(path.join(folders.review, "random", `${id}.png`)), image.content);
  assert.deepEqual(saved(review), [{ id, level: "random" }]);
  assert.deepEqual(review.counts(), { scam: 0, doubt: 0, legit: 0, random: 1 });
});

test("garder pour le test range dans le bon dossier, et un scam de test est reconnu", async (t) => {
  const { dir, known, review } = open(t);
  const destinations: Destination[] = ["test/scam", "test/legit", "test/hard/legit"];
  for (const [i, to] of destinations.entries()) {
    const { content, ext } = await still(i + 1);
    await review.keep(await review.add({ content, ext }, "random"), to);
    assert.deepEqual(filesIn(dir(to)), [`${sha256(content)}.png`], to);
  }
  assert.deepEqual(filesIn(dir("scam")), []);
  assert.deepEqual(filesIn(dir("legit")), []);
  const knows = async (n: number) => isKnown(known, await fingerprintsOf(await loadImage(await drawing(n, 500))));
  assert.deepEqual([await knows(1), await knows(2), await knows(3)], [true, false, false]);
});

test("une image déjà apprise n'est pas gardée pour le test", async (t) => {
  const { dir, review } = open(t);
  const { content, ext } = await still(1);
  fs.mkdirSync(dir("legit"), { recursive: true });
  fs.writeFileSync(path.join(dir("legit"), "appris.png"), content);
  const id = await review.add({ content, ext }, "random");
  await assert.rejects(review.keep(id, "test/legit"), /déjà classée.*appris\.png/);
  assert.deepEqual(filesIn(dir("test/legit")), []);
});

test("progress compte les images de test et celles gardées depuis l'entraînement", async (t) => {
  const { dir, folders, review } = open(t);
  assert.deepEqual(review.progress(), { testLegit: 0, goal: TEST_GOAL, untrained: 0 });

  fs.mkdirSync(dir("test/legit"), { recursive: true });
  for (const n of [1, 2]) fs.writeFileSync(path.join(dir("test/legit"), `${n}.png`), await drawing(n));
  await review.keep(await review.add(await still(3), "doubt"), "legit");
  // Sans modèle entraîné, rien n'a encore été appris
  assert.deepEqual(review.progress(), { testLegit: 2, goal: 200, untrained: 1 });

  fs.writeFileSync(folders.model, "{}");
  const seconds = (offset: number) => Date.now() / 1000 + offset;
  fs.utimesSync(folders.model, seconds(60), seconds(60));
  assert.equal(review.progress().untrained, 0);
  fs.utimesSync(folders.model, seconds(-60), seconds(-60));
  await review.keep(await review.add(await still(4), "scam"), "scam");
  assert.equal(review.progress().untrained, 2);
});

test("une image ajoutée après l'entraînement compte, même avec une date ancienne", async (t) => {
  const { dir, folders, review } = open(t);
  fs.writeFileSync(folders.model, "{}");
  const seconds = (offset: number) => Date.now() / 1000 + offset;
  fs.utimesSync(folders.model, seconds(-60), seconds(-60));
  // L'inbox déplace les fichiers sans changer leur date de modification
  fs.mkdirSync(dir("legit"), { recursive: true });
  const moved = path.join(dir("legit"), "téléchargée.png");
  fs.writeFileSync(moved, await drawing(1));
  fs.utimesSync(moved, seconds(-86_400), seconds(-86_400));
  assert.equal(review.progress().untrained, 1);
});
