import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type TestContext, test } from "node:test";
import sharp from "sharp";

import { type Detector, UnreadableImageError, type Verdict } from "./detector.js";
import { type Answer, createAnswer } from "./requests.js";
import { openReview } from "./review.js";

// Un disque blanc dont la place change avec le numéro
const svg = (n: number, size = 300) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80" width="${size}" height="${size}"><rect width="80" height="80" fill="#123"/><circle cx="${15 + ((n * 23) % 50)}" cy="${15 + ((n * 37) % 50)}" r="14" fill="#fff"/></svg>`,
  );
const drawing = (n: number, size?: number) => sharp(svg(n, size)).png().toBuffer();
const base64 = async (image: Promise<Buffer>) => (await image).toString("base64");

const legit: Verdict = { score: 0.1, level: "legit", isScam: false, known: false, reasons: [] };
const scam: Verdict = { score: 0.97, level: "scam", isScam: true, known: false, reasons: ["bonus"] };
const doubt: Verdict = { ...scam, level: "doubt", isScam: false };

function start(t: TestContext, check: (image: Buffer) => Promise<Verdict> | Verdict) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "scam-detector-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  const knownScams = path.join(root, "known.json");
  fs.writeFileSync(knownScams, "[]");
  const data = path.join(root, "data");
  const review = openReview(
    { review: path.join(root, "review"), data, knownScams, model: path.join(root, "model.json") },
    [],
  );
  const analysed: Buffer[] = [];
  let loads = 0;
  const load = async (): Promise<Detector> => {
    loads++;
    return {
      check: async (image) => {
        analysed.push(image as Buffer);
        return check(image as Buffer);
      },
    };
  };
  const answer = createAnswer(load, review);
  let id = 0;
  const ask = (type: string, fields: object = {}): Promise<Answer> =>
    answer({ id: ++id, type, ...fields });
  return { ask, answer, analysed, review, data, loads: () => loads };
}

test("une image normale est analysée, sans être enregistrée", async (t) => {
  const { ask, review } = start(t, () => legit);
  assert.deepEqual(await ask("check", { image: await base64(drawing(1)) }), {
    id: 1,
    ok: true,
    result: "legit",
    review: { scam: 0, doubt: 0, legit: 0, random: 0 },
    progress: { testLegit: 0, goal: 200, untrained: 0 },
  });
  assert.deepEqual(review.list(), []);
});

test("un scam et un doute sont enregistrés, avec le score et les indices", async (t) => {
  const verdicts = [scam, doubt];
  const { ask, review } = start(t, () => verdicts.shift()!);
  const first = await ask("check", { image: await base64(drawing(1)) });
  const second = await ask("check", { image: await base64(drawing(2)) });
  assert.equal(first.result, "scam");
  assert.equal(second.result, "doubt");
  assert.deepEqual(second.review, { scam: 1, doubt: 1, legit: 0, random: 0 });
  assert.deepEqual(
    review.list().map(({ level, score, reasons }) => ({ level, score, reasons })).sort((a, b) => a.level.localeCompare(b.level)),
    [
      { level: "doubt", score: 0.97, reasons: ["bonus"] },
      { level: "scam", score: 0.97, reasons: ["bonus"] },
    ],
  );
});

test("un scam déjà connu n'est pas enregistré", async (t) => {
  const { ask, review } = start(t, () => ({ ...scam, known: true }));
  assert.equal((await ask("check", { image: await base64(drawing(1)) })).result, "known");
  assert.deepEqual(review.list(), []);
});

test("une petite image n'est pas analysée", async (t) => {
  const { ask, analysed } = start(t, () => scam);
  assert.equal((await ask("check", { image: await base64(drawing(1, 249)) })).result, "small");
  assert.equal((await ask("check", { image: await base64(drawing(1, 250)) })).result, "scam");
  assert.equal(analysed.length, 1);
});

test("la même image n'est analysée qu'une fois", async (t) => {
  const { ask, analysed } = start(t, () => legit);
  const image = await base64(drawing(1));
  assert.equal((await ask("check", { image })).result, "legit");
  assert.equal((await ask("check", { image })).result, "seen");
  assert.equal(analysed.length, 1);
});

test("une image supprimée ne revient pas, même dans une autre taille", async (t) => {
  const { ask, analysed, review } = start(t, () => scam);
  await ask("check", { image: await base64(drawing(1)) });
  const [{ id } = { id: "" }] = review.list();
  assert.equal((await ask("delete", { item: id })).ok, true);
  assert.equal((await ask("check", { image: await base64(drawing(1, 500)) })).result, "seen");
  assert.equal(analysed.length, 1);
  assert.deepEqual(review.list(), []);
});

test("une animation est enregistrée avec son image la plus suspecte", async (t) => {
  const { ask, analysed, review } = start(t, () => (analysed.length === 2 ? scam : legit));
  const frames = await Promise.all([1, 2, 3].map((n) => drawing(n)));
  const image = await sharp(frames, { join: { animated: true } }).gif().toBuffer();
  assert.equal((await ask("check", { image: image.toString("base64") })).result, "scam");
  assert.equal(analysed.length, 3);
  const [item] = review.list();
  assert.deepEqual(review.read(item!.id), analysed[1]);
});

test("une image illisible est signalée sans erreur", async (t) => {
  const { ask } = start(t, () => {
    throw new UnreadableImageError("tronquée");
  });
  const garbage = Buffer.from("bonjour").toString("base64");
  assert.equal((await ask("check", { image: garbage })).result, "unreadable");
  assert.equal((await ask("check", { image: await base64(drawing(1)) })).result, "unreadable");
});

test("une panne du détecteur est renvoyée comme une erreur", async (t) => {
  const { ask } = start(t, () => {
    throw new Error("mémoire pleine");
  });
  const { id, ok, error } = await ask("check", { image: await base64(drawing(1)) });
  assert.deepEqual({ id, ok, error }, { id: 1, ok: false, error: "mémoire pleine" });
});

test("une image ajoutée à la main est enregistrée sans analyse, même petite", async (t) => {
  const { ask, analysed, review } = start(t, () => legit);
  const image = await base64(drawing(1, 60));
  assert.deepEqual((await ask("add", { image, label: "legit" })).review, { scam: 0, doubt: 0, legit: 1, random: 0 });
  assert.deepEqual((await ask("add", { image, label: "scam" })).review, { scam: 1, doubt: 0, legit: 0, random: 0 });
  assert.equal(analysed.length, 0);
  assert.equal(review.list()[0]!.score, null);
});

test("une grande image est envoyée en plusieurs parties, sous la limite du navigateur", async (t) => {
  const { ask, review } = start(t, () => scam);
  const pixels = Buffer.from(Array.from({ length: 700 * 700 * 3 }, () => Math.random() * 256));
  const image = await sharp(pixels, { raw: { width: 700, height: 700, channels: 3 } }).png().toBuffer();
  const item = await review.add({ content: image, ext: ".png" }, "scam");

  const received: Buffer[] = [];
  for (let part = 0, parts = 1; part < parts; part++) {
    const answer = await ask("image", { item, part });
    assert.ok(JSON.stringify(answer).length < 1024 * 1024);
    parts = answer.parts as number;
    received.push(Buffer.from(answer.data as string, "base64"));
  }
  assert.ok(received.length > 1);
  assert.deepEqual(Buffer.concat(received), image);
});

test("garder envoie l'image masquée à l'entraînement", async (t) => {
  const { ask, data } = start(t, () => scam);
  await ask("check", { image: await base64(drawing(1)) });
  const items = (await ask("list")).items as { id: string }[];
  const edited = await drawing(2);
  const answer = await ask("keep", {
    item: items[0]!.id,
    to: "scam",
    image: edited.toString("base64"),
  });
  assert.deepEqual(answer.review, { scam: 0, doubt: 0, legit: 0, random: 0 });
  const [file] = fs.readdirSync(path.join(data, "scam"));
  assert.deepEqual(fs.readFileSync(path.join(data, "scam", file!)), edited);
});

test("garder envoie l'image vers le dossier de test demandé", async (t) => {
  const { ask, data } = start(t, () => legit);
  await ask("check", { image: await base64(drawing(1)), sample: true });
  const [item] = (await ask("list")).items as { id: string }[];
  assert.equal((await ask("keep", { item: item!.id, to: "test/hard/legit" })).ok, true);
  assert.equal(fs.readdirSync(path.join(data, "test", "hard", "legit")).length, 1);
});

test("garder refuse une destination inconnue, sans rien déplacer", async (t) => {
  const { ask, data, review } = start(t, () => scam);
  await ask("check", { image: await base64(drawing(1)) });
  const [{ id } = { id: "" }] = review.list();
  for (const fields of [{ to: "../scam" }, { to: "test" }, { to: "scam/../legit" }, { label: "scam" }]) {
    assert.equal((await ask("keep", { item: id, ...fields })).ok, false, JSON.stringify(fields));
  }
  assert.equal(review.list().length, 1);
  assert.equal(fs.existsSync(data), false);
});

test("une image tirée au sort est mise de côté quel que soit l'avis", async (t) => {
  const verdicts = [legit, scam];
  const { ask, review } = start(t, () => verdicts.shift()!);
  assert.equal((await ask("check", { image: await base64(drawing(1)), sample: true })).result, "legit");
  const answer = await ask("check", { image: await base64(drawing(2)), sample: true });
  assert.equal(answer.result, "scam");
  // Un scam tiré au sort sert au test, pas à l'entraînement
  assert.deepEqual(answer.review, { scam: 0, doubt: 0, legit: 0, random: 2 });
  assert.deepEqual(review.list().map(({ score }) => score).sort(), [0.1, 0.97]);
});

test("le tirage s'arrête à l'objectif, images en attente comprises", async (t) => {
  const { ask, data, review } = start(t, () => legit);
  const tests = path.join(data, "test", "legit");
  fs.mkdirSync(tests, { recursive: true });
  for (let i = 0; i < 199; i++) fs.writeFileSync(path.join(tests, `${i}.png`), "");
  await ask("check", { image: await base64(drawing(1)), sample: true });
  const answer = await ask("check", { image: await base64(drawing(2)), sample: true });
  assert.equal(answer.result, "legit");
  assert.deepEqual(answer.review, { scam: 0, doubt: 0, legit: 0, random: 1 });
  assert.deepEqual(answer.progress, { testLegit: 199, goal: 200, untrained: 0 });
  assert.equal(review.list().length, 1);
});

test("un scam connu tiré au sort n'est pas enregistré", async (t) => {
  const { ask, review } = start(t, () => ({ ...scam, known: true }));
  assert.equal((await ask("check", { image: await base64(drawing(1)), sample: true })).result, "known");
  assert.deepEqual(review.list(), []);
});

test("chaque réponse donne la progression", async (t) => {
  const { ask } = start(t, () => scam);
  assert.deepEqual((await ask("list")).progress, { testLegit: 0, goal: 200, untrained: 0 });
  await ask("check", { image: await base64(drawing(1)) });
  const [item] = (await ask("list")).items as { id: string }[];
  // Pas encore de modèle : l'image gardée n'a pas été apprise
  assert.deepEqual((await ask("keep", { item: item!.id, to: "legit" })).progress, {
    testLegit: 0,
    goal: 200,
    untrained: 1,
  });
});

test("une demande mal formée donne une erreur, sans rien enregistrer", async (t) => {
  const { answer, ask, review } = start(t, () => scam);
  const image = await base64(drawing(1));
  for (const [type, fields] of [
    ["inconnu", {}],
    ["toString", {}],
    ["check", {}],
    ["add", { image }],
    ["add", { image, label: "../scam" }],
    ["keep", { item: "absent", to: "scam" }],
    ["image", { item: 5, part: 0 }],
  ] as const) {
    assert.equal((await ask(type, fields)).ok, false, `${type} ${JSON.stringify(fields).slice(0, 40)}`);
  }
  for (const message of [null, 5, "bonjour", []]) assert.equal((await answer(message)).ok, false);
  assert.deepEqual(review.list(), []);
});

test("les modèles ne sont chargés que pour analyser, et une seule fois", async (t) => {
  const { ask, loads } = start(t, () => legit);
  await ask("add", { image: await base64(drawing(1)), label: "scam" });
  await ask("list");
  await ask("check", { image: await base64(drawing(1, 60)) });
  assert.equal(loads(), 0);
  assert.equal((await ask("start")).ok, true);
  await ask("check", { image: await base64(drawing(2)) });
  await ask("check", { image: await base64(drawing(3)) });
  assert.equal(loads(), 1);
});
