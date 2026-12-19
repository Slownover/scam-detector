// Suivi des entraînements : une ligne par « pnpm train », dans data/history.jsonl.
// Que des nombres : ni nom d'image, ni chemin.

import fs from "fs";

type LevelCounts = { scam: number; doubt: number; legit: number };

// Réponses du programme entier sur les images nues d'un jeu de test
export interface SetCounts {
  scams: LevelCounts;
  legits: LevelCounts;
}

// « premier » : pas d'ancien modèle ou pas d'images de test, rien à comparer
export type Decision = "remplacé" | "gardé" | "forcé" | "premier";

export interface HistoryEntry {
  date: string; // heure locale, « 2026-12-19 14:05 »
  decision: Decision;
  learned: { scams: number; legits: number };
  before?: Record<string, SetCounts>; // ancien modèle, par jeu : test, hard, new
  after: Record<string, SetCounts>; // nouveau modèle
  better?: number; // images mieux traitées par le nouveau modèle
  worse?: number;
  p?: number;
}

export function appendHistory(file: string, entry: HistoryEntry): void {
  fs.appendFileSync(file, `${JSON.stringify(entry)}\n`);
}

// Une ligne abîmée, par exemple coupée par une panne, est sautée : le suivi ne
// doit pas empêcher d'entraîner
export function readHistory(file: string): HistoryEntry[] {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf-8")
    .split("\n")
    .flatMap((line) => {
      try {
        return line.trim() ? [JSON.parse(line) as HistoryEntry] : [];
      } catch {
        return [];
      }
    });
}

export function localDate(date = new Date()): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

const HEADERS = [
  "Date",
  "Apprises (scams/normales)",
  "Scams ratés",
  "Scams en doute",
  "Normales signalées",
  "Difficiles signalées",
  "Nouveaux scams ratés",
];

// « — » quand le jeu manque ou est vide
function ratio(count: (set: SetCounts) => number, total: (set: SetCounts) => number, set?: SetCounts): string {
  return set && total(set) > 0 ? `${count(set)}/${total(set)}` : "—";
}

const sum = ({ scam, doubt, legit }: LevelCounts) => scam + doubt + legit;

// Une ligne par modèle mis en service, avec ses réponses au moment où il l'a
// été. Les modèles refusés n'ont jamais servi : ils n'y sont pas. Les jeux de
// test grandissent : comparer les fractions, pas seulement les erreurs.
export function progressTable(entries: HistoryEntry[], last = 10): string[] {
  const served = entries.filter(({ decision }) => decision !== "gardé").slice(-last);
  if (served.length === 0) return [];
  const rows = served.map(({ date, learned, after: { test, hard, new: fresh } }) => [
    date,
    `${learned.scams}/${learned.legits}`,
    ratio((s) => s.scams.legit, (s) => sum(s.scams), test),
    test && sum(test.scams) > 0 ? String(test.scams.doubt) : "—",
    ratio((s) => s.legits.scam + s.legits.doubt, (s) => sum(s.legits), test),
    ratio((s) => s.legits.scam + s.legits.doubt, (s) => sum(s.legits), hard),
    ratio((s) => s.scams.legit, (s) => sum(s.scams), fresh),
  ]);
  const widths = HEADERS.map((header, i) => Math.max(header.length, ...rows.map((row) => row[i]!.length)));
  return [HEADERS, ...rows].map((row) =>
    row.map((cell, i) => cell.padEnd(widths[i]!)).join("  ").trimEnd(),
  );
}
