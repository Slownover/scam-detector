// Connexion au détecteur, un programme que le navigateur lance sur le PC

const INSTALL =
  "Le détecteur n'est pas installé pour ce navigateur. Lance « pnpm extension:install » dans le dossier du projet, puis réessaie.";

function explain(error) {
  if (/not found|forbidden|no such native application/i.test(error ?? "")) return INSTALL;
  console.warn("Détecteur coupé :", error);
  return "Le détecteur s'est arrêté tout seul. Relance-le, ou refais « pnpm extension:install ».";
}

// « open » lance le détecteur, « readError » donne la raison du navigateur en
// cas de coupure, « onClose » est appelée si l'arrêt n'était pas voulu
export function createConnection({ open, readError, onClose }) {
  let current = null;
  let lastId = 0;

  function end(connection, reason) {
    if (current === connection) current = null;
    for (const { reject } of connection.requests.values()) reject(new Error(reason));
    connection.requests.clear();
  }

  function connect() {
    const connection = { port: open(), requests: new Map(), failure: undefined };
    connection.port.onMessage.addListener((message) => {
      if (message.type === "failed") connection.failure = message.error;
      const request = connection.requests.get(message.id);
      if (!request) return;
      connection.requests.delete(message.id);
      if (message.ok) request.resolve(message);
      else request.reject(new Error(message.error));
    });
    connection.port.onDisconnect.addListener((port) => {
      const reason = connection.failure ?? explain(readError(port));
      end(connection, reason);
      onClose(reason);
    });
    return connection;
  }

  return {
    get isOpen() {
      return current !== null;
    },
    // Lance le détecteur si besoin
    ask(type, fields = {}) {
      current ??= connect();
      const { port, requests } = current;
      const id = ++lastId;
      return new Promise((resolve, reject) => {
        requests.set(id, { resolve, reject });
        port.postMessage({ ...fields, id, type });
      });
    },
    close() {
      if (!current) return;
      const connection = current;
      connection.port.disconnect();
      end(connection, "Le détecteur est arrêté.");
    },
  };
}
