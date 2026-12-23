// Réglages du serveur, lus dans les variables d'environnement
export interface Settings {
  host: string;
  port: number;
  apiKey: string | undefined;
  cacheDir: string | undefined;
}

const LOCAL_HOSTS = new Set(["127.0.0.1", "::1", "localhost"]);

function toPort(value: string): number {
  const port = Number(value);
  if (!/^\d+$/.test(value) || port > 65535) {
    throw new Error(`Port invalide : ${value}. Il faut un nombre entre 0 et 65535.`);
  }
  return port;
}

export function readSettings(env: NodeJS.ProcessEnv): Settings {
  const read = (name: string) => env[name]?.trim() || undefined;
  const host = read("HOST") ?? "127.0.0.1";
  const apiKey = read("API_KEY");
  if (apiKey === undefined && !LOCAL_HOSTS.has(host)) {
    throw new Error(
      `Avec HOST=${host}, d'autres machines peuvent appeler le serveur : choisis une clé dans la variable API_KEY.`,
    );
  }
  return {
    host,
    // Pterodactyl donne le port attribué dans SERVER_PORT
    port: toPort(read("PORT") ?? read("SERVER_PORT") ?? "3000"),
    apiKey,
    cacheDir: read("CACHE_DIR"),
  };
}
