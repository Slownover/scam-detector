// Connexion de l'extension au détecteur, avec un faux navigateur
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import { PROJECT } from "./utils.js";

const { createConnection } = await import(
  pathToFileURL(path.join(PROJECT, "extension", "connection.js")).href
);

interface Sent {
  id: number;
  type: string;
}

function start() {
  const ports: ReturnType<typeof openPort>[] = [];
  const closed: string[] = [];
  let browserError: string | undefined;

  function openPort() {
    const listeners = { message: [] as Function[], disconnect: [] as Function[] };
    return {
      sent: [] as Sent[],
      disconnected: false,
      onMessage: { addListener: (f: Function) => listeners.message.push(f) },
      onDisconnect: { addListener: (f: Function) => listeners.disconnect.push(f) },
      postMessage(message: Sent) {
        this.sent.push(message);
      },
      disconnect() {
        this.disconnected = true; // le navigateur ne prévient pas celui qui coupe
      },
      receive: (message: object) => listeners.message.forEach((f) => f(message)),
      crash(error?: string) {
        browserError = error;
        listeners.disconnect.forEach((f) => f());
      },
    };
  }
  const connection = createConnection({
    open: () => {
      const port = openPort();
      ports.push(port);
      return port;
    },
    readError: () => browserError,
    onClose: (reason: string) => closed.push(reason),
  });
  return { connection, ports, closed };
}

test("chaque réponse va à sa demande, dans n'importe quel ordre", async () => {
  const { connection, ports } = start();
  const first = connection.ask("check", { image: "abc" });
  const second = connection.ask("list");
  assert.equal(ports.length, 1);
  const [a, b] = ports[0]!.sent;
  assert.deepEqual({ ...a, id: 0 }, { id: 0, type: "check", image: "abc" });
  ports[0]!.receive({ type: "ready" });
  ports[0]!.receive({ id: b!.id, ok: true, items: [] });
  ports[0]!.receive({ id: a!.id, ok: false, error: "mémoire pleine" });
  assert.deepEqual((await second).items, []);
  await assert.rejects(first, /mémoire pleine/);
});

test("si le détecteur s'arrête, les demandes échouent et la suivante le relance", async () => {
  const { connection, ports, closed } = start();
  const lost = connection.ask("check");
  ports[0]!.crash("Native host has exited.");
  await assert.rejects(lost, /arrêté tout seul\. /); // sans l'anglais du navigateur
  assert.equal(connection.isOpen, false);
  assert.equal(closed.length, 1);

  const next = connection.ask("list");
  ports[1]!.receive({ id: ports[1]!.sent[0]!.id, ok: true });
  await next;
});

test("un détecteur pas installé est expliqué", async () => {
  for (const error of [
    "Specified native messaging host not found.",
    "Access to the specified native messaging host is forbidden.",
    "No such native application scam_detector",
  ]) {
    const { connection, ports } = start();
    const lost = connection.ask("start");
    ports[0]!.crash(error);
    await assert.rejects(lost, /pnpm extension:install/);
  }
});

test("la raison donnée par le détecteur passe avant celle du navigateur", async () => {
  const { connection, ports, closed } = start();
  const lost = connection.ask("start");
  ports[0]!.receive({ type: "failed", error: "Fichier abîmé" });
  ports[0]!.crash("Native host has exited.");
  await assert.rejects(lost, /^Error: Fichier abîmé$/);
  assert.deepEqual(closed, ["Fichier abîmé"]);
});

test("un arrêt voulu n'est pas signalé comme une panne", async () => {
  const { connection, ports, closed } = start();
  const lost = connection.ask("check");
  connection.close();
  await assert.rejects(lost, /arrêté/);
  assert.equal(ports[0]!.disconnected, true);
  assert.equal(connection.isOpen, false);
  connection.close();
  assert.deepEqual(closed, []);
});
