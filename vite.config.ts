import { execSync } from "node:child_process";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import basicSsl from "@vitejs/plugin-basic-ssl";
import pkg from "./package.json";

function commit(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execSync("git rev-parse --short HEAD").toString().trim();
  } catch {
    return "local";
  }
}

// Date de build en heure de Paris, affichée dans l'en-tête pour savoir quelle version est servie.
const buildDate = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Europe/Paris",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
}).format(new Date());

// base "./" : fonctionne sous https://jahnitoo.github.io/What-The-Freq/ sans configurer le chemin.
// Pas de build en fichier unique : l'AudioWorklet et le Web Worker doivent rester des fichiers séparés.
// basic-ssl : HTTPS auto-signé en dev, pour ouvrir le micro depuis le téléphone sur le wifi local.
export default defineConfig({
  base: "./",
  plugins: [react(), basicSsl()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_DATE__: JSON.stringify(buildDate),
    __COMMIT__: JSON.stringify(commit()),
  },
  test: {
    include: ["tests/**/*.test.ts"],
  },
});
