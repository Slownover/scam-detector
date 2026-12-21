// Indices d'arnaque dans le texte d'une image, ligne par ligne

export type Signal =
  | "withdrawal" // retrait d'argent réussi
  | "bonus" // code promo, bonus ou récompense à réclamer
  | "gambling" // casino ou paris
  | "giveaway" // distribution d'argent
  | "amount" // somme d'au moins 100
  | "crypto"
  | "celebrity"; // souvent imitées par les scams

// Sans espaces, car le lecteur colle souvent les mots : « Enterthepromocode »
const COMPACT: [Signal, RegExp][] = [
  [
    "withdrawal",
    /withdraw(?!.*(?:consent|application))|cash-?out|betransferredtoyour|retrait(reussi|effectue|valide)/,
  ],
  [
    "bonus",
    /promo(tional)?code|codepromo|bonuscode|activatecode|activateyour|redeemyour|exclusivereward|(get|claim|cash|welcome|free)(your)?(bonus|reward|money)|freespins|voucher/,
  ],
  ["gambling", /casino|rakeback|betsplaced|jackpot|vip-?club|gambling/],
  ["giveaway", /givingaway|giveaway|everyonewhoregisters/],
  ["crypto", /crypto|bitcoin|usdt|ethereum/],
  ["celebrity", /mrbeast|elonmusk|kaicenat|andrewtate|cobratate|cristiano|mellstroy/],
];

// Mots courts, cherchés entiers : « bet » est aussi dans « alphabet »
const WORDS: [Signal, RegExp][] = [["gambling", /\b(bet|bets|slots)\b/]];

const AMOUNT = /[$€£]\s?(\d[\d\s.,]*)|(\d[\d\s.,]*)\s?(?:[$€£]|usdt?\b|eur\b)/g;
const MIN_AMOUNT = 100;

// « 2,500.00 », « 10 000 » ou « 4,99 » -> partie entière
function wholePart(amount: string): number {
  return Number(amount.trim().replace(/[.,]\d{1,2}$/, "").replace(/\D/g, ""));
}

export function signalsIn(line: string): Set<Signal> {
  const text = line.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const compact = text.replace(/\s/g, "");

  const found = new Set<Signal>();
  for (const [signal, pattern] of COMPACT) if (pattern.test(compact)) found.add(signal);
  for (const [signal, pattern] of WORDS) if (pattern.test(text)) found.add(signal);
  for (const [, after, before] of text.matchAll(AMOUNT)) {
    if (wholePart(after ?? before ?? "") >= MIN_AMOUNT) found.add("amount");
  }
  return found;
}

// Indices de toute une lecture, ligne par ligne
export function signalsInLines(lines: readonly string[]): Set<Signal> {
  return new Set(lines.flatMap((line) => [...signalsIn(line)]));
}

// Une page normale peut parler de cryptomonnaies, de prix ou de célébrités
const SCAM_ONLY: Signal[] = ["withdrawal", "bonus", "gambling", "giveaway"];

// Nombre d'indices propres aux scams
export function scamOnlyCount(signals: ReadonlySet<Signal>): number {
  return SCAM_ONLY.filter((signal) => signals.has(signal)).length;
}

// Deux indices différents, dont un propre aux scams
export function isSuspicious(signals: ReadonlySet<Signal>): boolean {
  return signals.size >= 2 && scamOnlyCount(signals) > 0;
}
