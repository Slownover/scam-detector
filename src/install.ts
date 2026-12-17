import { execFileSync } from "child_process";
import { createHash } from "crypto";
import fs from "fs";
import path from "path";

// Nom par lequel l'extension demande le détecteur au navigateur
const NAME = "scam_detector";

// LibreWolf lit la même clé que Firefox
const BROWSERS = [
  { name: "Brave", key: "BraveSoftware\\Brave-Browser", file: "chromium.json" },
  { name: "Chrome", key: "Google\\Chrome", file: "chromium.json" },
  { name: "Chromium", key: "Chromium", file: "chromium.json" },
  { name: "Edge", key: "Microsoft\\Edge", file: "chromium.json" },
  { name: "Firefox et LibreWolf", key: "Mozilla", file: "firefox.json" },
].map((browser) => ({ ...browser, key: `HKCU\\Software\\${browser.key}` }));

const entryOf = (key: string) => `${key}\\NativeMessagingHosts\\${NAME}`;

export interface Registry {
  exists(key: string): boolean;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export interface ExtensionManifest {
  key: string;
  browser_specific_settings: { gecko: { id: string } };
}

// Chromium tire l'identifiant d'une extension de sa clé publique, écrit avec
// les lettres de a à p
export function chromiumId(key: string): string {
  const hash = createHash("sha256").update(Buffer.from(key, "base64")).digest("hex");
  return Array.from(hash.slice(0, 32), (digit) =>
    String.fromCharCode("a".charCodeAt(0) + parseInt(digit, 16)),
  ).join("");
}

// Écrit le lanceur et ses fiches dans « folder », puis les déclare aux
// navigateurs présents. Renvoie leurs noms.
export function install({
  folder,
  registry,
  node,
  script,
  manifest,
}: {
  folder: string;
  registry: Registry;
  node: string;
  script: string;
  manifest: ExtensionManifest;
}): string[] {
  const browsers = BROWSERS.filter(({ key }) => registry.exists(key));
  if (browsers.length === 0) throw new Error("Aucun navigateur compatible trouvé.");

  fs.mkdirSync(folder, { recursive: true });
  const launcher = path.join(folder, "host.bat");
  const command = `"${node}" "${script}"`.replaceAll("%", "%%");
  // Lancé dans « folder », il en sort : sinon Windows refuserait de l'effacer
  const lines = ["@echo off", "cd /d %~d0\\", "chcp 65001 >nul <nul", command, ""];
  fs.writeFileSync(launcher, lines.join("\r\n"));

  const common = {
    name: NAME,
    description: "Détecteur de scams",
    type: "stdio",
    path: launcher,
  };
  const write = (file: string, allowed: object) =>
    fs.writeFileSync(path.join(folder, file), JSON.stringify({ ...common, ...allowed }, null, 2));
  write("chromium.json", {
    allowed_origins: [`chrome-extension://${chromiumId(manifest.key)}/`],
  });
  write("firefox.json", {
    allowed_extensions: [manifest.browser_specific_settings.gecko.id],
  });

  for (const { key, file } of browsers) registry.set(entryOf(key), path.join(folder, file));
  return browsers.map(({ name }) => name);
}

export function uninstall({ folder, registry }: { folder: string; registry: Registry }): string[] {
  const browsers = BROWSERS.filter(({ key }) => registry.exists(entryOf(key)));
  for (const { key } of browsers) registry.remove(entryOf(key));
  fs.rmSync(folder, { recursive: true, force: true });
  return browsers.map(({ name }) => name);
}

const reg = (...args: string[]) => execFileSync("reg", args, { stdio: "pipe" });

export const windowsRegistry: Registry = {
  exists(key) {
    try {
      reg("query", key, "/ve");
      return true;
    } catch {
      return false; // « reg » sort en erreur si la clé est absente
    }
  },
  set: (key, value) => void reg("add", key, "/ve", "/t", "REG_SZ", "/d", value, "/f"),
  remove: (key) => void reg("delete", key, "/f"),
};
