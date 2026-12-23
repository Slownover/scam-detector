import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { type TestContext, test } from "node:test";

import { type Detector, UnreadableImageError, type Verdict } from "./detector.js";
import { createServer } from "./server.js";

const verdict: Verdict = {
  score: 0.97,
  level: "scam",
  isScam: true,
  known: false,
  reasons: ["bonus", "amount"],
};

async function start(t: TestContext, check: Detector["check"], limits = {}) {
  const server = createServer({ check }, limits);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const post = (url: string, body: string) =>
  fetch(`${url}/check`, { method: "POST", body });

test("POST /check transmet l'image et renvoie le verdict", async (t) => {
  const received: string[] = [];
  const url = await start(t, async (image) => {
    received.push(image.toString());
    return verdict;
  });
  const response = await post(url, "pixels");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), verdict);
  assert.deepEqual(received, ["pixels"]);
});

test("une image illisible donne 400", async (t) => {
  const url = await start(t, async () => {
    throw new UnreadableImageError("format inconnu");
  });
  assert.equal((await post(url, "x")).status, 400);
});

test("un corps vide donne 400", async (t) => {
  const url = await start(t, async () => verdict);
  assert.equal((await post(url, "")).status, 400);
});

test("une image trop lourde donne 413", async (t) => {
  const url = await start(t, async () => verdict, { maxBytes: 10 });
  assert.equal((await post(url, "x".repeat(11))).status, 413);
  // Sans Content-Length, la limite s'applique pendant la lecture
  const body = new Blob(["x".repeat(11)]).stream();
  const response = await fetch(`${url}/check`, { method: "POST", body, duplex: "half" } as RequestInit);
  assert.equal(response.status, 413);
});

test("une panne interne donne 500 sans détail", async (t) => {
  t.mock.method(console, "error", () => {});
  const url = await start(t, async () => {
    throw new Error("secret");
  });
  const response = await post(url, "x");
  assert.equal(response.status, 500);
  assert.doesNotMatch(await response.text(), /secret/);
});

test("les images sont analysées une par une, et l'excédent donne 503", async (t) => {
  let running = 0;
  let most = 0;
  const url = await start(
    t,
    async () => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 100));
      running--;
      return verdict;
    },
    { maxWaiting: 2 },
  );
  const statuses = (await Promise.all([1, 2, 3].map(() => post(url, "x")))).map((r) => r.status);
  assert.equal(most, 1);
  assert.deepEqual(statuses.sort(), [200, 200, 503]);
});

test("GET /health répond, le reste donne 404 ou 405", async (t) => {
  const url = await start(t, async () => verdict);
  assert.equal((await fetch(`${url}/health`)).status, 200);
  assert.equal((await fetch(`${url}/autre`)).status, 404);
  assert.equal((await fetch(`${url}/check`)).status, 405);
});

test("une adresse invalide donne 400 sans arrêter le serveur", async (t) => {
  const url = await start(t, async () => verdict);
  const { hostname, port } = new URL(url);
  // fetch corrigerait l'adresse avant de l'envoyer
  const status = await new Promise((resolve, reject) => {
    http
      .get({ hostname, port, path: "//", timeout: 2000 }, (response) => {
        response.resume();
        resolve(response.statusCode);
      })
      .on("timeout", () => reject(new Error("pas de réponse")))
      .on("error", reject);
  });
  assert.equal(status, 400);
  assert.equal((await fetch(`${url}/health`)).status, 200);
});

test("avec une clé, /check la demande et /health reste ouvert", async (t) => {
  let checked = 0;
  const url = await start(
    t,
    async () => {
      checked++;
      return verdict;
    },
    { apiKey: "secret" },
  );
  const send = (authorization?: string) =>
    fetch(`${url}/check`, {
      method: "POST",
      body: "x",
      headers: authorization === undefined ? {} : { authorization },
    });
  const wrong = [undefined, "", "Bearer", "Bearer autre", "Basic secret"];
  for (const value of wrong) assert.equal((await send(value)).status, 401, value);
  assert.equal(checked, 0);
  assert.equal((await fetch(`${url}/health`)).status, 200);
});

test("la bonne clé est acceptée, quelle que soit la casse de Bearer", async (t) => {
  const url = await start(t, async () => verdict, { apiKey: "secret" });
  for (const scheme of ["Bearer", "bearer"]) {
    const headers = { authorization: `${scheme} secret` };
    const response = await fetch(`${url}/check`, { method: "POST", body: "x", headers });
    assert.equal(response.status, 200);
  }
});
