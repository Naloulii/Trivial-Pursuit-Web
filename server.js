import express from "express";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;

export const app = express();
app.use(express.static(__dirname));
app.get("/health", (_req, res) => res.json({ ok: true }));

export let server = null;
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`\n🎲 Trivial Pursuit 3D (mode statique / P2P) démarré sur http://localhost:${PORT}\n`);
  });
}
