// Le lanceur de l'archive Pterodactyl, avec un faux serveur à la place du vrai
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type TestContext, test } from "node:test";

import { PROJECT } from "./utils.js";

function install(t: TestContext): string {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "scam-pterodactyl-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  for (const file of ["index.js", "package.json"]) {
    fs.copyFileSync(path.join(PROJECT, "pterodactyl", file), path.join(folder, file));
  }
  const fake = path.join(folder, "node_modules", "scam-detector");
  fs.mkdirSync(fake, { recursive: true });
  fs.writeFileSync(
    path.join(fake, "package.json"),
    JSON.stringify({ name: "scam-detector", type: "module", exports: { "./serve": "./serve.js" } }),
  );
  fs.writeFileSync(
    path.join(fake, "serve.js"),
    "const { HOST, API_KEY } = process.env; console.log('SERVE ' + JSON.stringify({ HOST, API_KEY }));",
  );
  return folder;
}

function launch(folder: string, env: Record<string, string> = {}) {
  const { API_KEY: _key, HOST: _host, ...clean } = process.env;
  const { status, stdout, stderr } = spawnSync(process.execPath, ["index.js"], {
    cwd: folder,
    env: { ...clean, ...env },
    encoding: "utf-8",
  });
  assert.equal(status, 0, stderr);
  const served = JSON.parse(stdout.split("SERVE ")[1]!) as { HOST: string; API_KEY: string };
  return { ...served, logs: stdout.split("SERVE ")[0]! };
}

const readEnv = (folder: string) => fs.readFileSync(path.join(folder, ".env"), "utf-8");

test("le premier lancement crée une clé, gardée ensuite, sans l'afficher", (t) => {
  const folder = install(t);
  const first = launch(folder);
  assert.match(first.API_KEY, /^[\w-]{40,}$/);
  assert.equal(first.HOST, "0.0.0.0");
  assert.ok(readEnv(folder).includes(first.API_KEY));
  assert.ok(!first.logs.includes(first.API_KEY));
  assert.match(first.logs, /\.env/);

  assert.equal(launch(folder).API_KEY, first.API_KEY);
});

test("un .env existant est complété, pas remplacé", (t) => {
  const folder = install(t);
  // Sans retour à la ligne final, et avec une clé laissée vide
  fs.writeFileSync(path.join(folder, ".env"), "API_KEY=\nHOST=127.0.0.1");
  const { HOST, API_KEY } = launch(folder);
  assert.equal(HOST, "127.0.0.1");
  assert.match(API_KEY, /^[\w-]{40,}$/);
  assert.ok(readEnv(folder).startsWith("API_KEY=\nHOST=127.0.0.1\n"));
  assert.equal(launch(folder).API_KEY, API_KEY);
});

test("une clé donnée par le panel est utilisée telle quelle", (t) => {
  const folder = install(t);
  assert.equal(launch(folder, { API_KEY: "du-panel" }).API_KEY, "du-panel");
  assert.ok(!fs.existsSync(path.join(folder, ".env")));
});

test("sans le module installé, le message le dit et aucune clé n'est créée", (t) => {
  const folder = install(t);
  fs.rmSync(path.join(folder, "node_modules"), { recursive: true });
  const { status, stderr } = spawnSync(process.execPath, ["index.js"], {
    cwd: folder,
    encoding: "utf-8",
  });
  assert.equal(status, 1);
  assert.match(stderr, /L'installation n'a pas abouti/);
  assert.ok(!fs.existsSync(path.join(folder, ".env")));
});
