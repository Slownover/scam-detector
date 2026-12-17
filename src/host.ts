import type { Readable, Writable } from "stream";

import { createDecoder, encode } from "./native-messaging.js";
import type { Answer } from "./requests.js";

// Relie l'extension au détecteur, jusqu'à ce que le navigateur ferme « input ».
// Les demandes reçues pendant « load » attendent.
export async function runHost({
  input,
  output,
  load,
}: {
  input: Readable;
  output: Writable;
  load: () => Promise<(message: unknown) => Promise<Answer>>;
}): Promise<void> {
  // Attend que le message soit parti : quitter juste après le perdrait
  const send = (message: object) =>
    new Promise<void>((resolve) => output.write(encode(message), () => resolve()));

  const ready = load();
  const pending = new Set<Promise<void>>();

  async function respond(message: unknown): Promise<void> {
    const answer = await (await ready)(message);
    try {
      await send(answer);
    } catch (error) {
      await send({ id: answer.id, ok: false, error: (error as Error).message });
    }
  }

  const decode = createDecoder((message) => {
    const task = respond(message)
      .catch(() => {}) // démarrage raté : déjà annoncé
      .finally(() => pending.delete(task));
    pending.add(task);
  });
  const listening = (async () => {
    for await (const chunk of input) decode(chunk as Buffer);
  })();

  try {
    await ready;
  } catch (error) {
    await send({ type: "failed", error: (error as Error).message });
    input.destroy();
    await listening.catch(() => {}); // coupée volontairement
    return;
  }
  await send({ type: "ready" });
  await listening;
  await Promise.all(pending);
}
