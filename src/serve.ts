import { createDetector } from "./detector.js";
import { createServer } from "./server.js";

const { HOST = "127.0.0.1", PORT = "3000", CACHE_DIR } = process.env;

const detector = await createDetector(CACHE_DIR ? { cacheDir: CACHE_DIR } : {});
createServer(detector).listen(Number(PORT), HOST, () => {
  console.log(`Écoute sur http://${HOST}:${PORT}`);
});
