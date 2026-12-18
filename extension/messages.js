// Pour les pages de l'extension : parler à background.js, et ses mots en français

export async function send(type, fields = {}) {
  const { ok, value, error } = await chrome.runtime.sendMessage({ ...fields, type });
  if (!ok) throw new Error(error);
  return value;
}

// Demande transmise au détecteur, qui est lancé si besoin
export const ask = (type, fields) => send("ask", { request: { ...fields, type } });

const plural = (count, one, many) => `${count} ${count > 1 ? many : one}`;

export function describeReview({ scam, doubt, legit, random = 0 }) {
  const parts = [
    scam && plural(scam, "scam", "scams"),
    doubt && plural(doubt, "doute", "doutes"),
    legit && plural(legit, "image normale", "images normales"),
    random && plural(random, "tirée au hasard", "tirées au hasard"),
  ].filter(Boolean);
  return parts.length === 0 ? "Rien à revoir." : `À revoir : ${parts.join(", ")}.`;
}

// Ce qu'il reste à faire pour améliorer le modèle, une phrase par ligne
export function describeProgress(progress) {
  if (!progress) return [];
  const { testLegit, goal, untrained } = progress;
  return [
    testLegit < goal && `Images normales de test : ${testLegit} sur ${goal}.`,
    untrained > 0 &&
      `${plural(untrained, "image gardée", "images gardées")} depuis le dernier entraînement : lance pnpm train.`,
  ].filter(Boolean);
}

export function describeWaiting(count) {
  return count === 0 ? "" : `${plural(count, "image", "images")} en attente.`;
}

export const REASONS = {
  withdrawal: "retrait d'argent réussi",
  bonus: "code promo ou bonus",
  gambling: "casino ou paris",
  giveaway: "distribution d'argent",
  amount: "somme d'argent",
  crypto: "cryptomonnaie",
  celebrity: "célébrité",
};
