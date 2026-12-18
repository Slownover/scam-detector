import { toBase64 } from "./images.js";
import { REASONS, ask } from "./messages.js";

// Au-delà, l'image masquée pèserait trop lourd. Le détecteur la réduit de toute
// façon à 1200 pixels.
const MAX_SIDE = 3000;

// Un clic sans glisser n'est pas un rectangle
const MIN_RECTANGLE = 4;

const $ = (id) => document.getElementById(id);
const canvas = $("canvas");
const context = canvas.getContext("2d");

let items = [];
let current = null; // { id, bitmap, rectangles }
let drawing = null; // rectangle en cours
let busy = false;

// Boutons selon l'origine de l'image : celles tirées au hasard vont au test
const TRAINING = ["scam", "legit", "hard"];
const TESTING = ["test-legit", "test-scam", "random-hint"];

function verdictOf({ level, score }) {
  if (level === "random") return "Tirée au hasard";
  if (level === "doubt") return "Le détecteur hésite";
  if (score !== null) return "Le détecteur dit : scam";
  return level === "scam" ? "Ajoutée comme scam" : "Ajoutée comme image normale";
}

function detailsOf({ score, reasons, date }) {
  return [
    score !== null && ["Apparence de scam", `${Math.round(score * 100)} %`],
    reasons.length > 0 && ["Trouvé dans le texte", reasons.map((r) => REASONS[r] ?? r).join(", ")],
    ["Date", new Date(date).toLocaleString("fr", { dateStyle: "long", timeStyle: "short" })],
  ].filter(Boolean);
}

function paint() {
  context.drawImage(current.bitmap, 0, 0, canvas.width, canvas.height);
  context.fillStyle = "#000";
  for (const { x, y, width, height } of [...current.rectangles, ...(drawing ? [drawing.shape] : [])]) {
    context.fillRect(x, y, width, height);
  }
  $("undo").setAttribute("aria-disabled", String(current.rectangles.length === 0));
}

// Une image passe en plusieurs parties : un message est limité à 1 Mo
async function loadBitmap(id) {
  const parts = [];
  for (let part = 0, count = 1; part < count; part++) {
    const answer = await ask("image", { item: id, part });
    count = answer.parts;
    parts.push(Uint8Array.from(atob(answer.data), (char) => char.charCodeAt(0)));
  }
  return createImageBitmap(new Blob(parts));
}

async function show(index) {
  const item = items[index];
  $("work").hidden = !item;
  $("empty").hidden = Boolean(item);
  $("position").textContent = item ? `${index + 1} sur ${items.length}` : "";
  current = null;
  if (!item) return;

  $("verdict").textContent = verdictOf(item);
  const random = item.level === "random";
  for (const id of TRAINING) $(id).hidden = random;
  for (const id of TESTING) $(id).hidden = !random;
  $("details").replaceChildren(
    ...detailsOf(item).map(([name, value]) => {
      const group = document.createElement("div");
      const term = document.createElement("dt");
      const description = document.createElement("dd");
      term.textContent = name;
      description.textContent = value;
      group.append(term, description);
      return group;
    }),
  );

  context.clearRect(0, 0, canvas.width, canvas.height);
  const bitmap = await loadBitmap(item.id);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  current = { id: item.id, bitmap, rectangles: [] };
  paint();
}

// Une seule action à la fois. Les boutons gardent le focus du clavier.
async function run(action) {
  if (busy) return;
  busy = true;
  document.body.setAttribute("aria-busy", "true");
  $("error").hidden = true;
  try {
    await action();
  } catch (error) {
    $("error").textContent = error.message;
    $("error").hidden = false;
  } finally {
    busy = false;
    document.body.removeAttribute("aria-busy");
  }
}

async function refresh() {
  ({ items } = await ask("list"));
  await show(0);
}

// Traite l'image affichée, puis passe à la suivante
async function finish(done, type, fields = {}) {
  if (!current) return;
  const index = items.findIndex(({ id }) => id === current.id);
  await ask(type, { item: current.id, ...fields });
  $("done").textContent = done;
  items.splice(index, 1);
  if (items.length === 0) await refresh(); // d'autres ont pu arriver entre-temps
  else await show(index % items.length);
}

async function keep(to, done) {
  if (!current) return;
  const fields = { to };
  if (current.rectangles.length > 0) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    fields.image = await toBase64(blob);
  }
  await finish(done, "keep", fields);
}

async function skip() {
  if (!current) return;
  const index = items.findIndex(({ id }) => id === current.id);
  $("done").textContent = "";
  await show((index + 1) % items.length);
}

// Position dans l'image, quelle que soit sa taille à l'écran
function positionOf(event) {
  const { left, top, width, height } = canvas.getBoundingClientRect();
  const clamp = (value, max) => Math.round(Math.min(Math.max(value, 0), 1) * max);
  return {
    x: clamp((event.clientX - left) / width, canvas.width),
    y: clamp((event.clientY - top) / height, canvas.height),
  };
}

function undo() {
  if (!current || busy) return;
  current.rectangles.pop();
  paint();
}

canvas.addEventListener("pointerdown", (event) => {
  if (!current || busy || event.button !== 0) return;
  canvas.setPointerCapture(event.pointerId);
  drawing = { start: positionOf(event), shape: { x: 0, y: 0, width: 0, height: 0 } };
});
canvas.addEventListener("pointermove", (event) => {
  if (!drawing) return;
  const { start } = drawing;
  const end = positionOf(event);
  drawing.shape = {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  };
  paint();
});
canvas.addEventListener("pointerup", () => {
  if (!drawing) return;
  const { shape } = drawing;
  drawing = null;
  if (shape.width >= MIN_RECTANGLE && shape.height >= MIN_RECTANGLE) current.rectangles.push(shape);
  paint();
});
canvas.addEventListener("pointercancel", () => {
  drawing = null;
  if (current) paint();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "z" && (event.ctrlKey || event.metaKey)) undo();
});

$("undo").addEventListener("click", undo);
$("scam").addEventListener("click", () => run(() => keep("scam", "Gardée comme scam.")));
$("legit").addEventListener("click", () => run(() => keep("legit", "Gardée comme image normale.")));
$("hard").addEventListener("click", () =>
  run(() => keep("test/hard/legit", "Gardée comme normale difficile, pour les tests.")),
);
$("test-legit").addEventListener("click", () =>
  run(() => keep("test/legit", "Gardée comme image normale de test.")),
);
$("test-scam").addEventListener("click", () => run(() => keep("test/scam", "Gardée comme scam de test.")));
$("delete").addEventListener("click", () => run(() => finish("Supprimée.", "delete")));
$("skip").addEventListener("click", () => run(skip));

// Nouvelles images trouvées pendant que la page est ouverte et vide
chrome.storage.onChanged.addListener(({ review }) => {
  if (review && items.length === 0) run(refresh);
});

await run(refresh);
