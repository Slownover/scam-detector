// Lance scam-detector sur un serveur Pterodactyl. Guide :
// https://github.com/Slownover/scam-detector/blob/main/docs/pterodactyl.md
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import * as util from "node:util";

if (Number(process.versions.node.split(".")[0]) < 22) {
  console.error(
    `Node.js ${process.versions.node} est trop ancien : choisis une image Docker Node.js 22 ou plus récente, dans l'onglet Startup du panel.`,
  );
  process.exit(1);
}

const file = path.join(import.meta.dirname, ".env");
const readFile = () => (fs.existsSync(file) ? fs.readFileSync(file, "utf-8") : "");

// Les variables du panel passent avant celles du fichier
function loadFile() {
  for (const [name, value] of Object.entries(util.parseEnv(readFile()))) {
    process.env[name] ||= value;
  }
}

if (!fs.existsSync(path.join(import.meta.dirname, "node_modules", "scam-detector"))) {
  console.error(
    "L'installation n'a pas abouti : lis les lignes « npm error » plus haut. Si npm n'a pas été lancé, vérifie que l'archive est extraite à la racine du serveur.",
  );
  process.exit(1);
}

loadFile();
if (!process.env.API_KEY?.trim()) {
  const content = readFile();
  const separator = content === "" || content.endsWith("\n") ? "" : "\n";
  const key = randomBytes(32).toString("base64url");
  fs.appendFileSync(file, `${separator}API_KEY=${key}\n`, { mode: 0o600 });
  process.env.API_KEY = key;
  console.log("Une clé d'accès a été créée. Elle est dans le fichier .env, à la ligne API_KEY.");
}
process.env.HOST ||= "0.0.0.0";

console.log("Chargement des modèles. Le premier lancement les télécharge (30 Mo).");
await import("scam-detector/serve");
