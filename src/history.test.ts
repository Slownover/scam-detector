import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { type HistoryEntry, appendHistory, localDate, progressTable, readHistory } from "./history.js";

const counts = (scam: number, doubt: number, legit: number) => ({ scam, doubt, legit });
const none = counts(0, 0, 0);

function entry(decision: HistoryEntry["decision"], missed: number): HistoryEntry {
  return {
    date: "2026-12-19 10:00",
    decision,
    learned: { scams: 159, legits: 504 },
    before: { test: { scams: counts(200, 4, 4), legits: counts(0, 2, 190) } },
    after: {
      test: { scams: counts(205 - missed, 3, missed), legits: counts(0, 1, 191) },
      hard: { scams: none, legits: counts(1, 11, 15) },
      new: { scams: counts(3, 1, 2), legits: none },
    },
    better: 4,
    worse: 1,
    p: 0.97,
  };
}

test("appendHistory ajoute une ligne que readHistory relit", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "scam-detector-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  const file = path.join(root, "history.jsonl");
  assert.deepEqual(readHistory(file), []);
  appendHistory(file, entry("remplacé", 3));
  appendHistory(file, entry("gardé", 5));
  const entries = readHistory(file);
  assert.deepEqual(entries.map((e) => e.decision), ["remplacé", "gardé"]);
  assert.deepEqual(entries[0], entry("remplacé", 3));
});

test("readHistory saute une ligne abîmée au lieu de bloquer l'entraînement", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "scam-detector-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  const file = path.join(root, "history.jsonl");
  fs.writeFileSync(file, `${JSON.stringify(entry("forcé", 2))}\n{"date": "coup\n\n`);
  assert.deepEqual(readHistory(file).map((e) => e.decision), ["forcé"]);
});

test("localDate écrit la date et l'heure locales, à la minute", () => {
  assert.equal(localDate(new Date(2026, 11, 9, 7, 5, 59)), "2026-12-09 07:05");
});

test("progressTable montre les modèles mis en service, avec leurs résultats", () => {
  const first: HistoryEntry = { date: "2026-12-18 09:00", decision: "premier", learned: { scams: 150, legits: 480 }, after: {} };
  const lines = progressTable([first, entry("remplacé", 3), entry("gardé", 9), entry("forcé", 4)]);
  const cells = lines.map((line) => line.trim().split(/\s{2,}/));
  assert.deepEqual(cells[0], [
    "Date",
    "Apprises (scams/normales)",
    "Scams ratés",
    "Scams en doute",
    "Normales signalées",
    "Difficiles signalées",
    "Nouveaux scams ratés",
  ]);
  // Le modèle refusé (« gardé ») n'a jamais servi : pas de ligne
  assert.equal(lines.length, 4);
  assert.deepEqual(cells[1], ["2026-12-18 09:00", "150/480", "—", "—", "—", "—", "—"]);
  assert.deepEqual(cells[2], ["2026-12-19 10:00", "159/504", "3/208", "3", "1/192", "12/27", "2/6"]);
  assert.equal(cells[3]![2], "4/208");
});

test("progressTable garde les dernières lignes, et rien sans historique", () => {
  const entries = Array.from({ length: 12 }, (_, i) => entry("remplacé", i));
  const lines = progressTable(entries, 10);
  assert.equal(lines.length, 11);
  assert.match(lines[1]!, /\s2\/208/);
  assert.deepEqual(progressTable([]), []);
});
