// pnpm extension:install, pnpm extension:uninstall
import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";

import { type ExtensionManifest, install, uninstall, windowsRegistry } from "./install.js";
import { PROJECT } from "./utils.js";

const { LOCALAPPDATA, SystemRoot = "C:\\Windows" } = process.env;
if (process.platform !== "win32" || !LOCALAPPDATA) {
  console.error("L'installation ne marche que sous Windows.");
  process.exit(1);
}

const folder = path.join(LOCALAPPDATA, "scam-detector");
const registry = windowsRegistry;

if (process.argv.includes("--uninstall")) {
  const browsers = uninstall({ folder, registry });
  console.log(
    browsers.length === 0
      ? "Le détecteur n'était pas installé."
      : `Détecteur retiré de : ${browsers.join(", ")}. Tes images ne sont pas touchées.`,
  );
} else {
  const extension = path.join(PROJECT, "extension");
  const manifest = JSON.parse(
    fs.readFileSync(path.join(extension, "manifest.json"), "utf-8"),
  ) as ExtensionManifest;
  const browsers = install({
    folder,
    registry,
    // Chemin réel : celui d'un gestionnaire de versions peut être temporaire
    node: fs.realpathSync(process.execPath),
    script: path.join(PROJECT, "dist", "start-host.js"),
    manifest,
  });

  // Fichier unique (un zip) : à installer dans LibreWolf, ou à faire signer par
  // Mozilla pour Firefox. Le tar de Windows, car celui de Git ne sait pas faire de zip.
  const bundle = path.join(folder, "scam-detector.xpi");
  const tar = path.join(SystemRoot, "System32", "tar.exe");
  execFileSync(tar, ["--format=zip", "-cf", bundle, ...fs.readdirSync(extension)], {
    cwd: extension,
  });

  console.log(`Détecteur installé pour : ${browsers.join(", ")}.`);
  console.log(`Extension à charger dans Brave et Firefox : ${extension}`);
  console.log(`Extension en un seul fichier, pour LibreWolf : ${bundle}`);
}
