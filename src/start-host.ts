// Programme lancé par le navigateur quand l'extension démarre le détecteur
import os from "os";
import path from "path";

import { buildDetector, createEmbed, loadKnownScams } from "./detector.js";
import { runHost } from "./host.js";
import { createReader } from "./ocr.js";
import { createAnswer } from "./requests.js";
import { openReview } from "./review.js";
import { KNOWN_SCAMS_PATH, PROJECT, loadModel } from "./utils.js";

// La sortie standard est réservée aux messages : un seul texte en trop et le
// navigateur coupe la connexion
console.log = console.error;

// Le navigateur a fermé la connexion pendant une réponse
process.stdout.on("error", () => process.exit());

const data = (folder: string) => path.join(PROJECT, "data", folder);

await runHost({
  input: process.stdin,
  output: process.stdout,
  load: async () => {
    const known = loadKnownScams();
    const review = openReview(
      {
        review: data("review"),
        scam: data("scam"),
        legit: data("legit"),
        tests: [data("test/scam"), data("test/legit"), data("test/hard/legit")],
        knownScams: KNOWN_SCAMS_PATH,
      },
      known,
    );
    const loadDetector = async () => {
      const detector = buildDetector({
        embed: await createEmbed(),
        readText: await createReader(),
        model: loadModel(),
        known,
      });
      // L'analyse occupe tous les cœurs : la navigation doit passer avant. Pas
      // plus tôt : le démarrage traînerait sur un PC déjà chargé.
      os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
      return detector;
    };
    return createAnswer(loadDetector, review);
  },
});
process.exit();
