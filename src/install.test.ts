import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type TestContext, test } from "node:test";

import { type Registry, chromiumId, install, uninstall } from "./install.js";
import { PROJECT } from "./utils.js";

const BRAVE = "HKCU\\Software\\BraveSoftware\\Brave-Browser";
const MOZILLA = "HKCU\\Software\\Mozilla";

function start(t: TestContext, browsers: string[]) {
  const folder = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "scam-detector-")), "installé");
  t.after(() => fs.rmSync(path.dirname(folder), { recursive: true }));
  const values = new Map<string, string>();
  const registry: Registry = {
    exists: (key) => browsers.includes(key) || values.has(key),
    set: (key, value) => void values.set(key, value),
    remove: (key) => void values.delete(key),
  };
  const options = {
    folder,
    registry,
    node: "C:\\Program Files\\nodejs\\node.exe",
    script: "C:\\Projets\\détecteur\\dist\\start-host.js",
    manifest: {
      key: generateKeyPairSync("rsa", { modulusLength: 2048 })
        .publicKey.export({ type: "spki", format: "der" })
        .toString("base64"),
      browser_specific_settings: { gecko: { id: "essai@exemple" } },
    },
  };
  return { folder, values, registry, options };
}

const readJson = (file: string) => JSON.parse(fs.readFileSync(file, "utf-8"));

// Identifiant affiché par Chromium une fois l'extension chargée
test("chromiumId calcule l'identifiant de l'extension", () => {
  const { key } = readJson(path.join(PROJECT, "extension", "manifest.json"));
  assert.equal(chromiumId(key), "dpdocfimeogkgngmbnjbebhihocjkmmd");
});

test("le détecteur est déclaré seulement aux navigateurs présents", (t) => {
  const { folder, values, options } = start(t, [BRAVE, MOZILLA]);
  assert.deepEqual(install(options), ["Brave", "Firefox et LibreWolf"]);
  assert.deepEqual(
    [...values],
    [
      [`${BRAVE}\\NativeMessagingHosts\\scam_detector`, path.join(folder, "chromium.json")],
      [`${MOZILLA}\\NativeMessagingHosts\\scam_detector`, path.join(folder, "firefox.json")],
    ],
  );
});

test("seule notre extension a le droit de lancer le détecteur", (t) => {
  const { folder, options } = start(t, [BRAVE, MOZILLA]);
  install(options);
  const common = { name: "scam_detector", type: "stdio", path: path.join(folder, "host.bat") };
  const { description: _, ...chromium } = readJson(path.join(folder, "chromium.json"));
  assert.deepEqual(chromium, {
    ...common,
    allowed_origins: [`chrome-extension://${chromiumId(options.manifest.key)}/`],
  });
  const { description: __, ...firefox } = readJson(path.join(folder, "firefox.json"));
  assert.deepEqual(firefox, { ...common, allowed_extensions: ["essai@exemple"] });
});

test("le lanceur accepte les espaces et les accents dans les chemins", (t) => {
  const { folder, options } = start(t, [BRAVE]);
  install(options);
  const bat = fs.readFileSync(path.join(folder, "host.bat"), "utf-8");
  assert.ok(bat.includes(`"${options.node}" "${options.script}"`));
  assert.match(bat, /^@echo off\r\n/);
  assert.match(bat, /chcp 65001/); // sinon Windows lit mal les accents
});

test("sans navigateur connu, rien n'est installé", (t) => {
  const { folder, options } = start(t, []);
  assert.throws(() => install(options), /Aucun navigateur/);
  assert.equal(fs.existsSync(folder), false);
});

test("désinstaller retire tout, même deux fois de suite", (t) => {
  const { folder, values, registry, options } = start(t, [BRAVE, MOZILLA]);
  install(options);
  assert.deepEqual(uninstall({ folder, registry }), ["Brave", "Firefox et LibreWolf"]);
  assert.equal(values.size, 0);
  assert.equal(fs.existsSync(folder), false);
  assert.deepEqual(uninstall({ folder, registry }), []);
});

// Windows refuse d'effacer le dossier d'où un programme a été lancé
test(
  "désinstaller marche pendant que le détecteur tourne",
  { skip: process.platform !== "win32" },
  async (t) => {
    const { folder, registry, options } = start(t, [BRAVE]);
    const script = path.join(path.dirname(folder), "détecteur.js");
    fs.writeFileSync(script, 'process.stdout.write("prêt"); process.stdin.resume();');
    install({ ...options, node: process.execPath, script });

    const host = spawn("cmd.exe", ["/d", "/c", path.join(folder, "host.bat")], { cwd: folder });
    const closed = once(host, "close");
    try {
      const [ready] = await Promise.race([once(host.stdout, "data"), closed]);
      assert.equal(String(ready), "prêt");
      uninstall({ folder, registry });
      assert.equal(fs.existsSync(folder), false);
    } finally {
      host.stdin.end();
      await closed;
    }
  },
);
