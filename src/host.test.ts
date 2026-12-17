import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { test } from "node:test";

import { runHost } from "./host.js";
import { createDecoder, encode } from "./native-messaging.js";
import type { Answer } from "./requests.js";

type Respond = (message: unknown) => Promise<Answer>;

function start(load: () => Promise<Respond>) {
  const input = new PassThrough();
  const output = new PassThrough();
  const sent: unknown[] = [];
  output.on("data", createDecoder((message) => sent.push(message)));
  const ended = runHost({ input, output, load });
  return { input, sent, ended };
}

const echo: Respond = async (message) => ({ id: (message as Answer).id, ok: true });

test("annonce qu'il est prêt, puis répond", async () => {
  const { input, sent, ended } = start(async () => echo);
  input.end(encode({ id: 1 }));
  await ended;
  assert.deepEqual(sent, [{ type: "ready" }, { id: 1, ok: true }]);
});

test("une demande reçue pendant le démarrage attend", async () => {
  const loading = Promise.withResolvers<Respond>();
  const { input, sent, ended } = start(() => loading.promise);
  input.write(encode({ id: 1 }));
  await new Promise(setImmediate);
  assert.deepEqual(sent, []);
  loading.resolve(echo);
  input.end();
  await ended;
  assert.deepEqual(sent, [{ type: "ready" }, { id: 1, ok: true }]);
});

test("un démarrage raté donne sa raison, puis s'arrête sans attendre", async () => {
  const { sent, ended } = start(async () => {
    throw new Error("Modèle introuvable");
  });
  await ended;
  assert.deepEqual(sent, [{ type: "failed", error: "Modèle introuvable" }]);
});

test("une réponse trop lourde pour le navigateur devient une erreur", async () => {
  const { input, sent, ended } = start(async () => async () => ({
    id: 7,
    ok: true,
    data: "x".repeat(2_000_000),
  }));
  input.end(encode({ id: 7 }));
  await ended;
  const answer = sent[1] as Answer;
  assert.equal(answer.id, 7);
  assert.equal(answer.ok, false);
  assert.match(answer.error!, /trop lourd/);
});
