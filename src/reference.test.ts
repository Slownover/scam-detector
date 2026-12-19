import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import { createDetector } from "./detector.js";
import { createReader } from "./ocr.js";
import { signalsIn } from "./text-signals.js";
import { loadImage } from "./views.js";

// Images dessinées pour le projet, notées par le vrai modèle. Si un score bouge
// après une mise à jour de sharp ou de transformers, tous les autres aussi :
// il faut refaire l'entraînement. Après un entraînement, note les nouveaux sur
// le PC : GitHub donne les mêmes.
const EXPECTED = {
  "legit.png": { score: 0.005, level: "legit" },
  // Capture propre : seul le texte la trahit
  "scam.png": { score: 0.008, level: "doubt" },
  // Dessinée, elle ressemble moins aux vrais scams que les photos d'écran :
  // c'est son texte qui la fait passer en scam
  "scam-photo.jpg": { score: 0.648, level: "scam" },
};

// Les processeurs ne calculent pas DINOv2 tout à fait pareil : avec AVX-512, sur
// le VPS, scam-photo.jpg obtient 0,611 au lieu de 0,648 (décembre 2026). L'écart
// grandit quand le modèle tranche plus nettement.
const TOLERANCE = 0.05;

const FIXTURES = path.resolve(import.meta.dirname, "../fixtures");

test("les vrais modèles donnent toujours les mêmes réponses aux images témoins", async () => {
  const detector = await createDetector();
  for (const [name, expected] of Object.entries(EXPECTED)) {
    const { score, level } = await detector.check(path.join(FIXTURES, name));
    assert.ok(Math.abs(score - expected.score) < TOLERANCE, `${name} : ${score}, ${expected.score} attendu`);
    assert.equal(level, expected.level, name);
  }
});

test("le texte d'une image témoin est lu, sans indice dans l'image normale", async () => {
  const readText = await createReader();
  const read = async (name: string) =>
    Array.fromAsync(readText(await loadImage(path.join(FIXTURES, name))));
  assert.ok((await read("scam.png")).includes("Withdrawal successful"));
  const lines = await read("legit.png");
  assert.ok(lines.length >= 8);
  assert.deepEqual(lines.flatMap((line) => [...signalsIn(line)]), []);
});

// Dans un programme neuf : la bibliothèque retient ce qu'elle a déjà cherché. Les
// tests précédents ont téléchargé les modèles.
test("une fois les modèles téléchargés, le démarrage se passe d'Internet", () => {
  const detector = pathToFileURL(path.resolve(import.meta.dirname, "detector.js")).href;
  const script = `
    globalThis.fetch = async (url) => { throw new Error("demande à Internet : " + url); };
    const { env } = await import("@huggingface/transformers");
    env.cacheDir = "./absent"; // son cache par défaut masquerait le problème
    const { createDetector } = await import(${JSON.stringify(detector)});
    await createDetector();
  `;
  execFileSync(process.execPath, ["--input-type=module", "-e", script], { stdio: "pipe" });
});
