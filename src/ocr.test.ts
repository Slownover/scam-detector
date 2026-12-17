import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { type TestContext, test } from "node:test";

import { download, parseDictionary } from "./ocr.js";

test("parseDictionary lit les caractères du modèle, guillemets et espaces compris", () => {
  const yml = "PostProcess:\n  name: X\n  character_dict:\n  - '!'\n  - $\n  - ''''\n  - '0'\n  - é\n  - 　\n";
  assert.deepEqual(parseDictionary(yml), ["!", "$", "'", "0", "é", "　"]);
  assert.throws(() => parseDictionary("PostProcess:\n  name: X\n"), /dictionnaire/i);
});

async function serve(t: TestContext, content: string, status = 200) {
  let requests = 0;
  const server = http.createServer((_request, response) => {
    requests++;
    response.writeHead(status).end(content);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "scam-detector-"));
  t.after(() => {
    server.closeAllConnections();
    server.close();
    fs.rmSync(folder, { recursive: true });
  });
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/modele`,
    file: path.join(folder, "sous-dossier", "modele"),
    count: () => requests,
  };
}

const hash = (content: string) => createHash("sha256").update(content).digest("hex");

test("download garde le fichier et ne le redemande pas", async (t) => {
  const { url, file, count } = await serve(t, "poids");
  assert.equal((await download(url, hash("poids"), file)).toString(), "poids");
  assert.equal((await download(url, hash("poids"), file)).toString(), "poids");
  assert.equal(count(), 1);
});

test("download remplace un fichier abîmé sur le disque", async (t) => {
  const { url, file } = await serve(t, "poids");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "poi");
  assert.equal((await download(url, hash("poids"), file)).toString(), "poids");
  assert.equal(fs.readFileSync(file, "utf-8"), "poids");
});

test("download refuse un contenu inattendu et ne garde rien", async (t) => {
  const { url, file } = await serve(t, "autre chose");
  await assert.rejects(download(url, hash("poids"), file), /inattendu/);
  assert.equal(fs.existsSync(file), false);
});

test("download signale une réponse en erreur", async (t) => {
  const { url, file } = await serve(t, "absent", 404);
  await assert.rejects(download(url, hash("poids"), file), /404/);
});
