import assert from "node:assert/strict";
import { test } from "node:test";

import { MAX_SENT, createDecoder, encode } from "./native-messaging.js";

function decodeAll(chunks: Buffer[], maxBytes?: number): unknown[] {
  const received: unknown[] = [];
  const decode = createDecoder((message) => received.push(message), maxBytes);
  for (const chunk of chunks) decode(chunk);
  return received;
}

test("un message commence par sa taille en octets, sur 4 octets", () => {
  const encoded = encode({ text: "é" });
  assert.equal(encoded.readUInt32LE(0), Buffer.byteLength('{"text":"é"}'));
  assert.equal(encoded.subarray(4).toString(), '{"text":"é"}');
});

test("un message reçu en plusieurs morceaux est reconstitué", () => {
  const bytes = encode({ id: 1, text: "déjà vu" });
  const pieces = Array.from(bytes, (_, i) => bytes.subarray(i, i + 1));
  assert.deepEqual(decodeAll(pieces), [{ id: 1, text: "déjà vu" }]);
});

test("plusieurs messages reçus d'un coup sont séparés", () => {
  const bytes = Buffer.concat([encode({ id: 1 }), encode({ id: 2 }), encode({ id: 3 })]);
  assert.deepEqual(decodeAll([bytes.subarray(0, 20), bytes.subarray(20)]), [
    { id: 1 },
    { id: 2 },
    { id: 3 },
  ]);
});

test("une taille annoncée trop grande est refusée", () => {
  assert.throws(() => decodeAll([encode({ text: "x".repeat(50) })], 20), /trop lourd/);
});

// Le navigateur coupe la connexion au-delà de 1 Mo
test("un message trop lourd pour le navigateur n'est pas envoyé", () => {
  assert.throws(() => encode("x".repeat(MAX_SENT)), /trop lourd/);
});
