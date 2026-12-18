// Toujours en arrière-plan : repère les images, les envoie au détecteur une par
// une et répond à la petite fenêtre et à la page de revue
import { createConnection } from "./connection.js";
import { MAX_BYTES, SAMPLE_RATE, createQueue, isCandidate, isDiscord, toBase64 } from "./images.js";

// Lancé seulement pour ajouter ou revoir une image, le détecteur est arrêté
// après ce délai sans demande
const IDLE_MS = 30_000;

const DOWNLOAD_MS = 30_000;

const MENUS = { scam: "Ajouter comme scam", legit: "Ajouter comme image normale" };

// Copié dans storage.session, que la petite fenêtre affiche
const state = {
  started: false, // par le bouton Démarrer
  ready: false, // modèles chargés
  paused: false,
  waiting: 0, // images en attente
  error: null,
};
let review = { scam: 0, doubt: 0, legit: 0, random: 0 }; // images à revoir
let progress = null; // images de test et images pas encore apprises

const queue = createQueue();
let working = false;
let idle;

const connection = createConnection({
  open: () => chrome.runtime.connectNative("scam_detector"),
  // Chromium, puis Firefox
  readError: (port) => chrome.runtime.lastError?.message ?? port?.error?.message,
  onClose: (reason) => (state.started ? stop(reason) : update({ error: reason })),
});

async function showBadge() {
  const count = review.scam + review.doubt + review.legit + (review.random ?? 0);
  await chrome.action.setBadgeText({ text: state.error ? "!" : count > 0 ? String(count) : "" });
}

async function update(changes) {
  Object.assign(state, changes);
  await chrome.storage.session.set({ state });
  await showBadge();
}

async function ask(type, fields) {
  clearTimeout(idle);
  try {
    const answer = await connection.ask(type, fields);
    if (answer.review && JSON.stringify(answer.review) !== JSON.stringify(review)) {
      review = answer.review;
      await chrome.storage.local.set({ review });
      await showBadge();
    }
    if (answer.progress && JSON.stringify(answer.progress) !== JSON.stringify(progress)) {
      progress = answer.progress;
      await chrome.storage.local.set({ progress });
    }
    return answer;
  } finally {
    clearTimeout(idle);
    if (!state.started) idle = setTimeout(() => !state.started && connection.close(), IDLE_MS);
  }
}

// handlerBehaviorChanged vide les images gardées en mémoire par le navigateur :
// sinon, réafficher une image ne serait pas signalé
async function start() {
  if (state.started) return;
  await update({ started: true, ready: false, paused: false, error: null });
  try {
    await ask("start");
    await chrome.webRequest.handlerBehaviorChanged();
    await update({ ready: true });
    work();
  } catch (error) {
    if (state.started) await stop(error.message); // sinon, arrêté entre-temps
  }
}

async function stop(error = null) {
  queue.clear();
  const updated = update({ started: false, ready: false, paused: false, waiting: 0, error });
  connection.close();
  await updated;
}

async function setPaused(paused) {
  if (!paused) await chrome.webRequest.handlerBehaviorChanged();
  await update({ paused });
  work();
}

async function download(url) {
  const response = await fetch(url, {
    credentials: "include", // les images privées demandent d'être connecté
    cache: "force-cache",
    signal: AbortSignal.timeout(DOWNLOAD_MS),
  });
  if (!response.ok) throw new Error(`Image inaccessible (erreur ${response.status}).`);
  const blob = await response.blob();
  if (blob.size > MAX_BYTES) throw new Error("Image trop lourde.");
  return toBase64(blob);
}

async function analyse(url) {
  let image;
  try {
    image = await download(url);
  } catch {
    return; // adresse expirée ou accès refusé : rien à faire
  }
  try {
    // Tirée au sort avant l'avis du détecteur : le test doit aussi contenir
    // les images normales qu'il signale à tort
    await ask("check", { image, sample: isDiscord(url) && Math.random() < SAMPLE_RATE });
    if (state.error) await update({ error: null });
  } catch (error) {
    if (state.started) await update({ error: error.message });
  }
}

// Une image à la fois : l'analyse occupe déjà tous les cœurs
async function work() {
  if (working) return;
  working = true;
  try {
    while (state.ready && !state.paused && queue.size > 0) {
      await analyse(queue.next());
      await update({ waiting: queue.size });
    }
  } finally {
    working = false;
  }
}

async function onResponse(details) {
  await restored;
  if (!state.started || state.paused || !isCandidate(details) || !queue.add(details.url)) return;
  await update({ waiting: queue.size });
  work();
}

async function addImage({ menuItemId, srcUrl }) {
  await restored;
  try {
    await ask("add", { image: await download(srcUrl), label: menuItemId });
    await update({ error: null });
    await chrome.action.setBadgeText({ text: "✓" });
    setTimeout(showBadge, 1500);
  } catch (error) {
    await update({ error: `Image non ajoutée. ${error.message}` });
  }
}

async function createMenus() {
  await chrome.contextMenus.removeAll();
  for (const [id, title] of Object.entries(MENUS)) {
    chrome.contextMenus.create({ id, title, contexts: ["image"] });
  }
}

// Le navigateur peut couper puis relancer ce script à tout moment
async function restore() {
  const saved = await chrome.storage.local.get(["review", "progress"]);
  review = saved.review ?? review;
  progress = saved.progress ?? null;
  const { state: previous } = await chrome.storage.session.get("state");
  await chrome.action.setBadgeBackgroundColor({ color: "#f5c211" });
  await chrome.action.setBadgeTextColor({ color: "#1b1d21" });
  if (previous?.started) {
    start();
    if (previous.paused) await update({ paused: true });
  } else {
    await update({ error: previous?.error ?? null });
  }
}
const restored = restore();

const actions = {
  status: () => ({ state, review, progress }),
  start,
  stop: () => stop(),
  pause: () => setPaused(true),
  resume: () => setPaused(false),
  ask: ({ request }) => ask(request.type, request),
};

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      await restored;
      sendResponse({ ok: true, value: await actions[message.type](message) });
    } catch (error) {
      sendResponse({ ok: false, error: error.message });
    }
  })();
  return true; // la réponse arrive plus tard
});

// Firefox range à part les images qui ont plusieurs tailles, Chromium refuse ce nom
const types = ["image", "imageset", "main_frame"].filter((type) =>
  Object.values(chrome.webRequest.ResourceType).includes(type),
);
chrome.webRequest.onCompleted.addListener(
  onResponse,
  { urls: ["http://*/*", "https://*/*"], types },
  ["responseHeaders"],
);
chrome.contextMenus.onClicked.addListener(addImage);
chrome.runtime.onInstalled.addListener(createMenus);
chrome.runtime.onStartup.addListener(createMenus);
