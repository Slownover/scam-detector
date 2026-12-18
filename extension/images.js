// Quelles images analyser, et dans quel ordre

// Les plus petits scams connus pèsent environ 40 Ko : en dessous de 5 Ko, ce
// sont des icônes
const MIN_BYTES = 5_000;
export const MAX_BYTES = 20_000_000;

// Part des images de Discord mises de côté pour les tests, quel que soit l'avis
// du détecteur
export const SAMPLE_RATE = 0.1;

// Serveurs des pièces jointes et des aperçus : c'est là que le détecteur sert
const DISCORD = ["discordapp.com", "discordapp.net"];

export function isDiscord(url) {
  let host;
  try {
    host = new URL(url).hostname;
  } catch {
    return false;
  }
  return DISCORD.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

function headerOf(headers, name) {
  return headers?.find((header) => header.name.toLowerCase() === name)?.value?.toLowerCase();
}

// « details » : réponse décrite par webRequest. La taille en pixels n'y est
// pas : le détecteur la vérifie ensuite.
export function isCandidate({ type, tabId, statusCode, responseHeaders }) {
  if (tabId < 0) return false; // demandé par une extension, dont celle-ci
  if (statusCode !== 200 && statusCode !== 304) return false;

  const contentType = headerOf(responseHeaders, "content-type") ?? "";
  if (contentType.startsWith("image/svg")) return false;
  // Image ouverte seule dans un onglet : rien d'autre ne la distingue d'une page
  if (type === "main_frame" && !contentType.startsWith("image/")) return false;

  const size = headerOf(responseHeaders, "content-length");
  return size === undefined || (Number(size) >= MIN_BYTES && Number(size) <= MAX_BYTES);
}

// File d'attente sans doublon. « remembered » : adresses déjà passées à retenir.
export function createQueue({ max = 500, remembered = 5000 } = {}) {
  const waiting = new Set();
  const done = new Set();
  const dropOldest = (set) => set.delete(set.values().next().value);

  return {
    get size() {
      return waiting.size;
    },
    add(url) {
      if (waiting.has(url) || done.has(url)) return false;
      waiting.add(url);
      if (waiting.size > max) dropOldest(waiting);
      return true;
    },
    next() {
      const [url] = waiting;
      if (url === undefined) return undefined;
      waiting.delete(url);
      done.add(url);
      if (done.size > remembered) dropOldest(done);
      return url;
    },
    clear() {
      waiting.clear();
    },
  };
}

export function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(",") + 1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
