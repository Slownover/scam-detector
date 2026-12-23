import assert from "node:assert/strict";
import { test } from "node:test";

import { readSettings } from "./settings.js";

test("sans variable, le serveur reste local, sur le port 3000 et sans clé", () => {
  assert.deepEqual(readSettings({}), {
    host: "127.0.0.1",
    port: 3000,
    apiKey: undefined,
    cacheDir: undefined,
  });
});

test("PORT passe avant SERVER_PORT, le port attribué par Pterodactyl", () => {
  assert.equal(readSettings({ SERVER_PORT: "25565" }).port, 25565);
  assert.equal(readSettings({ PORT: "8080", SERVER_PORT: "25565" }).port, 8080);
});

test("un port invalide est refusé", () => {
  for (const PORT of ["abc", "-1", "65536", "3000.5", "0x50"]) {
    assert.throws(() => readSettings({ PORT }), /Port invalide/, PORT);
  }
});

test("une variable vide compte comme absente", () => {
  const settings = readSettings({ HOST: "", PORT: "", API_KEY: " ", CACHE_DIR: "" });
  assert.deepEqual(settings, readSettings({}));
});

test("hors de la machine, la clé est obligatoire", () => {
  for (const HOST of ["0.0.0.0", "::", "192.168.1.10"]) {
    assert.throws(() => readSettings({ HOST }), /API_KEY/, HOST);
    assert.equal(readSettings({ HOST, API_KEY: "secret" }).apiKey, "secret");
  }
  for (const HOST of ["127.0.0.1", "::1", "localhost"]) {
    assert.equal(readSettings({ HOST }).host, HOST);
  }
});
