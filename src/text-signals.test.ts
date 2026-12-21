import assert from "node:assert/strict";
import { test } from "node:test";

import { type Signal, isSuspicious, scamOnlyCount, signalsIn, signalsInLines } from "./text-signals.js";

const cases: [line: string, expected: Signal[]][] = [
  ["Withdrawal Success!", ["withdrawal"]],
  ["Your Withdrawal of $2500.00 Was Succsessfull!", ["withdrawal", "amount"]],
  ["Retrait réussi", ["withdrawal"]],
  ["Activate Code for Bonus", ["bonus"]],
  ["Enter the promo code and receive an exclusive reward", ["bonus"]],
  ["Ton code promo : RISK", ["bonus"]],
  ["VIP-Club", ["gambling"]],
  ["Your rakeback percent", ["gambling"]],
  ["EXAMPLE CASINO", ["gambling"]],
  ["mirox.bet", ["gambling"]],
  ["+2500 USDT", ["amount", "crypto"]],
  ["$3,000.00", ["amount"]],
  ["10 000 €", ["amount"]],
  ["MrBeast (@MrBeast) / X", ["celebrity"]],
  ["I'm giving away $2,500 to everyone who registers", ["giveaway", "amount"]],
  // Le lecteur colle souvent les mots
  ["WithdrawalSuccess!", ["withdrawal"]],
  ["Withdrawal submitted", ["withdrawal"]],
  ["Withdraw funds", ["withdrawal"]],
  ["Successful withdrawal", ["withdrawal"]],
  ["Cashout (46.50 x)", ["withdrawal"]],
  ["Enterthepromocode", ["bonus"]],
  // Rien de suspect
  ["Something went wrong", []],
  ["Recette : 4 pommes, 250 g de farine", []],
  ["$0.00", []],
  ["4,99 €", []],
  ["The alphabet is better", []],
  ["Withdraw your application", []],
  ["Manage or withdraw consent at any time", []],
  ["", []],
];

for (const [line, expected] of cases) {
  test(`« ${line} » -> ${expected.join(", ") || "rien"}`, () => {
    assert.deepEqual([...signalsIn(line)].sort(), [...expected].sort());
  });
}

test("il faut deux indices, dont un propre aux scams", () => {
  assert.equal(isSuspicious(new Set(["withdrawal", "amount"])), true);
  assert.equal(isSuspicious(new Set(["bonus", "gambling"])), true);
  assert.equal(isSuspicious(new Set(["withdrawal"])), false);
  // Une page normale sur les cryptomonnaies affiche aussi des montants
  assert.equal(isSuspicious(new Set(["crypto", "amount"])), false);
  assert.equal(isSuspicious(new Set()), false);
  assert.equal(scamOnlyCount(new Set(["withdrawal", "bonus", "amount"])), 2);
  assert.equal(scamOnlyCount(new Set(["crypto", "amount"])), 0);
});

test("signalsInLines réunit les indices de toutes les lignes lues", () => {
  assert.deepEqual([...signalsInLines(["Withdrawal Success!", "$2,500.00", "Merci"])].sort(), [
    "amount",
    "withdrawal",
  ]);
  assert.deepEqual([...signalsInLines([])], []);
});
