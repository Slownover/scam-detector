// L'extension n'est pas compilée : ses fichiers sont chargés tels quels
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import sharp from "sharp";

import { PROJECT } from "./utils.js";

const EXTENSION = path.join(PROJECT, "extension");
const load = (file: string) => import(pathToFileURL(path.join(EXTENSION, file)).href);

const { createQueue, isCandidate } = await load("images.js");

const response = (changes: { headers?: Record<string, string>; [field: string]: unknown } = {}) => {
  const { headers = { "content-type": "image/png", "content-length": "60000" }, ...rest } = changes;
  return {
    type: "image",
    tabId: 3,
    statusCode: 200,
    responseHeaders: Object.entries(headers).map(([name, value]) => ({ name, value })),
    ...rest,
  };
};

test("une image affichée dans un onglet est à analyser", () => {
  assert.equal(isCandidate(response()), true);
  assert.equal(isCandidate(response({ type: "imageset" })), true);
  assert.equal(isCandidate(response({ headers: {} })), true);
  // Certains serveurs n'annoncent pas le bon type
  assert.equal(isCandidate(response({ headers: { "Content-Type": "binary/octet-stream" } })), true);
});

test("une image ouverte seule dans un onglet est à analyser, pas une page web", () => {
  const type = "main_frame";
  assert.equal(isCandidate(response({ type })), true);
  assert.equal(isCandidate(response({ type, headers: { "content-type": "text/html" } })), false);
  assert.equal(isCandidate(response({ type, headers: {} })), false);
});

test("les icônes, dessins, erreurs et demandes hors d'un onglet sont ignorés", () => {
  for (const changes of [
    { headers: { "Content-Type": "image/svg+xml" } },
    { headers: { "content-type": "image/png", "Content-Length": "4999" } },
    { headers: { "content-type": "image/png", "Content-Length": "99000000" } },
    { statusCode: 404 },
    { tabId: -1 },
  ]) {
    assert.equal(isCandidate(response(changes)), false, JSON.stringify(changes));
  }
});

test("une adresse n'est mise en attente qu'une fois", () => {
  const queue = createQueue();
  assert.equal(queue.add("a"), true);
  assert.equal(queue.add("b"), true);
  assert.equal(queue.add("a"), false);
  assert.equal(queue.next(), "a");
  assert.equal(queue.add("a"), false); // déjà analysée
  assert.equal(queue.next(), "b");
  assert.equal(queue.next(), undefined);
});

test("une file trop longue abandonne les images les plus anciennes", () => {
  const queue = createQueue({ max: 2 });
  for (const url of ["a", "b", "c"]) queue.add(url);
  assert.equal(queue.size, 2);
  assert.equal(queue.next(), "b");
  assert.equal(queue.add("a"), true); // jamais analysée : elle peut revenir
});

test("la mémoire des adresses reste limitée", () => {
  const queue = createQueue({ remembered: 2 });
  for (const url of ["a", "b", "c"]) {
    queue.add(url);
    queue.next();
  }
  assert.equal(queue.add("c"), false);
  assert.equal(queue.add("a"), true);
});

test("les fichiers cités par l'extension existent, icônes à la bonne taille", async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(EXTENSION, "manifest.json"), "utf-8"));
  for (const [size, file] of Object.entries<string>({
    ...manifest.icons,
    ...manifest.action.default_icon,
  })) {
    const { width, height, format } = await sharp(path.join(EXTENSION, file)).metadata();
    assert.deepEqual({ width, height, format }, { width: +size, height: +size, format: "png" });
  }
  // Firefox et Chromium lisent chacun leur champ
  const { service_worker, scripts } = manifest.background;
  assert.deepEqual(scripts, [service_worker]);

  const pages = fs.readdirSync(EXTENSION).filter((file) => file.endsWith(".html"));
  assert.ok(pages.includes(manifest.action.default_popup));
  for (const page of pages) {
    const html = fs.readFileSync(path.join(EXTENSION, page), "utf-8");
    for (const [, file] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      assert.ok(fs.existsSync(path.join(EXTENSION, file!)), `${page} cite ${file}`);
    }
    assert.doesNotMatch(html, /\son\w+=|<script>/, "les navigateurs bloquent le code dans la page");
  }
});
