// Protocole des navigateurs pour parler à un programme du PC, par son entrée et
// sa sortie standard : la taille sur 4 octets, puis le message en JSON
const HEADER = 4;

// Au-delà, le navigateur coupe la connexion
export const MAX_SENT = 1024 * 1024;

// Ce que Chromium accepte d'envoyer au plus
const MAX_RECEIVED = 64 * 1024 * 1024;

export function encode(message: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(message));
  if (body.length > MAX_SENT) throw new Error(`Message trop lourd : ${body.length} octets`);
  const header = Buffer.alloc(HEADER);
  header.writeUInt32LE(body.length);
  return Buffer.concat([header, body]);
}

// Les octets arrivent par morceaux, sans rapport avec les limites des messages
export function createDecoder(
  onMessage: (message: unknown) => void,
  maxBytes = MAX_RECEIVED,
): (chunk: Buffer) => void {
  let chunks: Buffer[] = [];
  let size = 0;
  let needed = HEADER;
  let inBody = false;

  return (chunk) => {
    chunks.push(chunk);
    size += chunk.length;
    while (size >= needed) {
      const bytes = Buffer.concat(chunks);
      const part = bytes.subarray(0, needed);
      chunks = [bytes.subarray(needed)];
      size -= needed;

      if (inBody) {
        needed = HEADER;
        onMessage(JSON.parse(part.toString()));
      } else {
        needed = part.readUInt32LE();
        if (needed > maxBytes) throw new Error(`Message trop lourd : ${needed} octets`);
      }
      inBody = !inBody;
    }
  };
}
