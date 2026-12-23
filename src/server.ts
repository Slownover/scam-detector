import { createHash, timingSafeEqual } from "crypto";
import http from "http";

import { type Detector, UnreadableImageError, type Verdict } from "./detector.js";

export interface ServerLimits {
  maxBytes?: number;
  maxWaiting?: number; // images acceptées en même temps, analyse en cours comprise
  apiKey?: string; // demandée par /check. Absente : tout le monde peut l'appeler
}

const digest = (text: string) => createHash("sha256").update(text).digest();

// Comparaison à durée constante : le temps de réponse n'aide pas à deviner la clé
function isAuthorized(header: string | undefined, apiKey: string): boolean {
  const key = /^Bearer +(.+)$/i.exec(header ?? "")?.[1];
  return key !== undefined && timingSafeEqual(digest(key), digest(apiKey));
}

// Corps de la requête, ou null s'il dépasse la limite
async function readBody(
  request: http.IncomingMessage,
  maxBytes: number,
): Promise<Buffer | null> {
  if (Number(request.headers["content-length"] ?? 0) > maxBytes) return null;
  const chunks: Buffer[] = [];
  let size = 0;
  // La connexion doit rester ouverte pour pouvoir répondre 413
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += (chunk as Buffer).length;
    if (size > maxBytes) return null;
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

export function createServer(
  detector: Detector,
  { maxBytes = 25_000_000, maxWaiting = 20, apiKey }: ServerLimits = {},
): http.Server {
  let waiting = 0;
  let queue: Promise<unknown> = Promise.resolve();

  // Une image à la fois : l'analyse occupe déjà tous les cœurs
  function enqueue(image: Buffer): Promise<Verdict> {
    const result = queue.then(() => detector.check(image));
    queue = result.catch(() => {});
    return result;
  }

  async function handle(
    request: http.IncomingMessage,
  ): Promise<[status: number, body: object]> {
    // « GET // » n'est pas une adresse valide : new URL() lèverait une erreur
    const pathname = URL.parse(request.url ?? "/", "http://localhost")?.pathname;
    if (pathname === undefined) return [400, { error: "Adresse invalide" }];
    if (pathname === "/health") return [200, { status: "ok" }];
    if (pathname !== "/check") return [404, { error: "Adresse inconnue" }];
    if (request.method !== "POST") return [405, { error: "Utilise POST" }];
    if (apiKey !== undefined && !isAuthorized(request.headers.authorization, apiKey)) {
      return [401, { error: "Clé manquante ou fausse" }];
    }
    if (waiting >= maxWaiting) return [503, { error: "Trop d'images en attente" }];

    waiting++;
    try {
      const image = await readBody(request, maxBytes);
      if (image === null) return [413, { error: "Image trop lourde" }];
      if (image.length === 0) return [400, { error: "Image manquante" }];
      return [200, await enqueue(image)];
    } catch (error) {
      if (error instanceof UnreadableImageError) {
        return [400, { error: "Image illisible" }];
      }
      console.error(error);
      return [500, { error: "Erreur interne" }];
    } finally {
      waiting--;
    }
  }

  return http.createServer(async (request, response) => {
    const [status, body] = await handle(request);
    response.writeHead(status, {
      "content-type": "application/json",
      // Corps pas entièrement lu : la connexion ne peut pas resservir
      ...(request.complete ? {} : { connection: "close" }),
    });
    response.end(JSON.stringify(body));
  });
}
