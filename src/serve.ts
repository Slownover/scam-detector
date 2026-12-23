import { createDetector } from "./detector.js";
import { createServer } from "./server.js";
import { readSettings } from "./settings.js";

// Avant les modèles : un mauvais réglage doit se voir tout de suite
const { host, port, apiKey, cacheDir } = readSettings(process.env);

// Dans un conteneur, Node ignore ces signaux si personne ne les écoute, et le
// bouton d'arrêt du panel resterait sans effet
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => process.exit(0));
}

const detector = await createDetector(cacheDir === undefined ? {} : { cacheDir });
createServer(detector, apiKey === undefined ? {} : { apiKey }).listen(port, host, () => {
  console.log(`Écoute sur http://${host.includes(":") ? `[${host}]` : host}:${port}`);
});
