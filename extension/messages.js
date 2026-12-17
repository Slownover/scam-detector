// Pour les pages de l'extension : parler à background.js, et ses mots en français

export async function send(type, fields = {}) {
  const { ok, value, error } = await chrome.runtime.sendMessage({ ...fields, type });
  if (!ok) throw new Error(error);
  return value;
}

// Demande transmise au détecteur, qui est lancé si besoin
export const ask = (type, fields) => send("ask", { request: { ...fields, type } });

const plural = (count, one, many) => `${count} ${count > 1 ? many : one}`;

export function describeReview({ scam, doubt, legit }) {
  const parts = [
    scam && plural(scam, "scam", "scams"),
    doubt && plural(doubt, "doute", "doutes"),
    legit && plural(legit, "image normale", "images normales"),
  ].filter(Boolean);
  return parts.length === 0 ? "Rien à revoir." : `À revoir : ${parts.join(", ")}.`;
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
