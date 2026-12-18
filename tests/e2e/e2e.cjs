// Test de bout en bout (Playwright, Chromium headless, écran 412 × 780 du Galaxy A36).
// Lancer : npm run build && npm run e2e   (sert dist/ en local sur le port 4173, en HTTPS auto-signé).
// Un faux micro rejoue la référence elle-même, avec ou sans graves en trop (voir fakeMic.js).
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");

const ROOT = path.resolve(__dirname, "../..");
const OUT = process.env.E2E_OUT || path.join(ROOT, "tests/e2e/out");
const URL = "https://localhost:4173/?test";
let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${msg}`);
  if (!ok) failures++;
};

/** WAV mono 16 bits : 5 s de silence puis 20 s d'un accord avec harmoniques (pour l'import). */
function testWav(file) {
  const sr = 44100;
  const n = sr * 25;
  const data = Buffer.alloc(44 + n * 2);
  const w = (s, o) => data.write(s, o, "ascii");
  w("RIFF", 0);
  data.writeUInt32LE(36 + n * 2, 4);
  w("WAVE", 8);
  w("fmt ", 12);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(sr, 24);
  data.writeUInt32LE(sr * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  w("data", 36);
  data.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let v = 0;
    if (t >= 5) for (const f of [110, 165, 220]) for (let h = 1; h <= 6; h++) v += (0.05 / h) * Math.sin(2 * Math.PI * f * h * t);
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2);
  }
  fs.writeFileSync(file, data);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const server = spawn("npx", ["vite", "preview", "--port", "4173", "--strictPort"], { cwd: ROOT, stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 2500));
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--ignore-certificate-errors"] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, ignoreHTTPSErrors: true });
    await ctx.addInitScript({ path: path.join(__dirname, "fakeMic.js") });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(URL);
    await page.waitForFunction(() => /La 440/.test(document.querySelector(".refsel-sub").textContent), null, { timeout: 15000 });
    const txt = async (sel) => (await page.textContent(sel)).trim();
    const refSub = await txt(".refsel-sub");
    check((await txt("[data-testid=ref-name]")) === "Démo pop-punk", `référence par défaut : Démo pop-punk (${refSub})`);
    check(/v0\.\d+\.\d+\s*\d\d\/\d\d\/\d{4}/.test(await txt("[data-testid=version]")), `version affichée : ${await txt("[data-testid=version]")}`);

    // --- Mise en page : tout tient dans le premier écran, rien ne déborde, cibles ≥ 44 px. ---
    const layout = async (label) => {
      const r = await page.evaluate(() => {
        const bottom = (s) => document.querySelector(s).getBoundingClientRect().bottom;
        const small = [...document.querySelectorAll(".arrow, .seg-btn, .refsel-import, .round, .mic-btn")]
          .map((e) => e.getBoundingClientRect())
          .filter((b) => b.height < 44 || b.width < 44).length;
        return { mic: bottom(".mic-btn"), actions: bottom(".actions"), overflow: document.documentElement.scrollWidth > innerWidth, small };
      });
      check(r.actions <= 780, `${label} : bas des boutons d'action à ${Math.round(r.actions)} px (≤ 780)`);
      check(!r.overflow, `${label} : pas de débordement horizontal`);
      check(r.small === 0, `${label} : cibles tactiles ≥ 44 px (${r.small} trop petite(s))`);
    };
    await layout("accueil");
    await page.screenshot({ path: path.join(OUT, "1-accueil.png") });
    const blocks = [".refsel", ".chart-well", ".zones", ".ro", ".advice", ".cuts", ".actions"];
    const rects = () => page.evaluate((b) => b.map((s) => JSON.stringify(document.querySelector(s).getBoundingClientRect())), blocks);
    const before = await rects();

    // --- Même son que la référence : proximité élevée, zones justes, même accordage. ---
    await page.evaluate(() => (window.__fakeSrc = window.__wtf.ref()));
    // Micro seul : le RTA s'affiche, la prise n'avance pas.
    await page.tap("[data-testid=mic]");
    await page.waitForFunction(() => document.querySelector(".chart canvas").dataset.rta === "1", null, { timeout: 8000 });
    check((await txt("[data-testid=seconds]")) === "", "micro ouvert sans enregistrer : RTA affiché, pas de prise");
    await page.screenshot({ path: path.join(OUT, "1b-rta.png") });
    await page.tap("[data-testid=rta]");
    await page.waitForFunction(() => document.querySelector(".chart canvas").dataset.rta === "0", null, { timeout: 3000 });
    check(true, "RTA désactivable");
    await page.tap("[data-testid=rta]");
    await page.tap(".mic-btn");
    await page.waitForFunction(() => document.querySelector(".mic-label").textContent.includes("Arrêter"), null, { timeout: 8000 });
    await page.waitForFunction(() => document.querySelector("[data-testid=score]").textContent.trim() !== "— %", null, { timeout: 20000 });
    check(/Jouez|proche|Trop|Pas assez/.test(await txt("[data-testid=advice]")), `message : ${await txt("[data-testid=advice]")}`);
    await page.waitForTimeout(5000);
    let score = parseInt(await txt("[data-testid=score]"), 10);
    const zones = async () => page.$$eval(".zone", (z) => z.map((e) => [e.dataset.zone, parseFloat(e.dataset.db)]));
    const zs = await zones();
    check(score >= 85, `même son : proximité ${score} % (≥ 85)`);
    check(zs.every(([, d]) => Math.abs(d) <= 3), `même son : toutes les zones à ±3 dB (${zs.map(([z, d]) => `${z} ${d}`).join(", ")})`);
    check((await txt("[data-testid=tuning]")) === "Même accordage", `accordage : ${await txt("[data-testid=tuning]")} (vous ${await txt("[data-testid=user-tuning]")})`);
    check(JSON.stringify(before) === JSON.stringify(await rects()), "aucun bloc ne bouge quand les résultats arrivent");
    await layout("écoute");
    await page.screenshot({ path: path.join(OUT, "2-meme-son.png") });

    // --- +10 dB de graves : « Trop de graves ». ---
    await page.evaluate(() => (window.__fakeLowDb = 10));
    await page.waitForTimeout(400);
    await page.tap(".actions .round:last-child");
    await page.waitForFunction(() => document.querySelector("[data-testid=score]").textContent.trim() === "— %", null, { timeout: 3000 }).catch(() => {});
    await page.waitForFunction(() => document.querySelector("[data-testid=score]").textContent.trim() !== "— %", null, { timeout: 20000 });
    await page.waitForTimeout(9000); // une boucle entière : passages étouffés ET ouverts
    const g = (await zones()).find(([z]) => z === "graves")[1];
    const adv = await txt("[data-testid=advice]");
    check(g >= 4, `graves +10 dB sous 200 Hz : zone Graves à ${g} dB (≥ 4)`);
    check(adv.startsWith("Trop de graves"), `conseil : ${adv} (${(await zones()).map(([z, d]) => `${z} ${d}`).join(", ")})`);
    score = parseInt(await txt("[data-testid=score]"), 10);
    check(score < 80, `proximité en baisse sous 80 % (score orange ou rouge) : ${score} %`);
    await page.screenshot({ path: path.join(OUT, "3-trop-de-graves.png") });

    // --- Écoute de la référence : l'analyse du micro est en pause. ---
    await page.tap(".round.play");
    await page.waitForFunction(() => document.querySelector("[data-testid=advice]").textContent.includes("pause"), null, { timeout: 3000 });
    const s0 = await txt("[data-testid=seconds]");
    await page.waitForTimeout(1500);
    check((await txt("[data-testid=seconds]")) === s0, `pendant l'écoute, la prise n'avance pas (${s0})`);
    await page.tap(".round.play");

    // --- Coupures : mémorisées d'une visite à l'autre. ---
    await page.tap("[data-low='150']");
    await page.tap("[data-high='0']");
    await page.tap("[data-testid=mic]");
    await page.reload();
    await page.waitForFunction(() => /La 440/.test(document.querySelector(".refsel-sub").textContent), null, { timeout: 15000 });
    const on = await page.$$eval(".seg-btn.on", (b) => b.map((e) => e.textContent));
    check(JSON.stringify(on) === JSON.stringify(["150 Hz", "Aucun"]), `coupures retrouvées après rechargement : ${on.join(", ")}`);

    // --- Autre référence avec le même son : la funk est plus claire, nos graves sont « en trop ». ---
    await page.evaluate(() => {
      window.__fakeSrc = window.__wtf.ref();
      window.__fakeLowDb = 0;
    });
    await page.tap("[data-low='100']");
    await page.tap("[data-high='8000']");
    await page.tap(".refsel .arrow:nth-of-type(2)");
    await page.waitForFunction(() => document.querySelector("[data-testid=ref-name]").textContent === "Démo funk" && /La 440/.test(document.querySelector(".refsel-sub").textContent), null, { timeout: 15000 });
    await page.tap(".mic-btn");
    await page.waitForFunction(() => document.querySelector("[data-testid=score]").textContent.trim() !== "— %", null, { timeout: 20000 });
    await page.waitForTimeout(3000);
    const gf = (await zones()).find(([z]) => z === "graves")[1];
    check(gf > 3, `pop-punk joué sur la référence funk : graves à ${gf} dB (> 3)`);
    await page.tap("[data-testid=mic]");

    // --- Import d'un fichier : passage choisi, analysé, gardé après rechargement, puis supprimé. ---
    const wav = path.join(OUT, "test-import.wav");
    testWav(wav);
    await page.setInputFiles("[data-testid=file]", wav);
    await page.waitForSelector(".imp", { timeout: 10000 });
    check((await txt(".imp-name")) === "test-import", "écran d'import ouvert avec le nom du fichier");
    const range = await txt(".imp .set-val");
    check(range.startsWith("0:05"), `passage le plus fort proposé (${range}, le son commence à 5 s)`);
    await page.screenshot({ path: path.join(OUT, "4-import.png") });
    await page.tap(".imp .primary");
    await page.waitForSelector(".imp", { state: "detached", timeout: 10000 });
    check((await txt("[data-testid=ref-name]")) === "test-import", "l'extrait importé devient la référence");
    check((await page.evaluate(() => location.hash)) === "", "l'entrée d'historique #import est refermée");
    await page.reload();
    await page.waitForFunction(() => document.querySelector("[data-testid=ref-name]").textContent === "test-import", null, { timeout: 10000 });
    check(/Mon extrait, 20 s/.test(await txt(".refsel-sub")), `extrait retrouvé après rechargement (IndexedDB) : ${await txt(".refsel-sub")}`);
    await page.click("text=Supprimer l’extrait du téléphone");
    await page.waitForFunction(() => document.querySelector("[data-testid=ref-name]").textContent === "Démo pop-punk", null, { timeout: 5000 });
    check(true, "extrait supprimé, retour à la première démo");

    // --- Refus du micro : aide pas à pas. ---
    await page.evaluate(() => (window.__fakeDeny = "NotAllowedError"));
    await page.tap(".mic-btn");
    await page.waitForSelector(".help", { timeout: 5000 });
    check((await txt(".help b")).includes("Chrome a bloqué le micro"), `aide affichée : ${await txt(".help b")}`);

    check(errors.length === 0, `aucune erreur JavaScript (${errors.join(" | ")})`);

    // --- Capture ordinateur. ---
    const desk = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1, ignoreHTTPSErrors: true });
    const dp = await desk.newPage();
    await dp.goto(URL);
    await dp.waitForFunction(() => /La 440/.test(document.querySelector(".refsel-sub").textContent), null, { timeout: 15000 });
    await dp.screenshot({ path: path.join(OUT, "5-ordinateur.png") });
    await desk.close();
  } catch (e) {
    console.log("FAIL exception :", e.message);
    failures++;
  } finally {
    await browser.close();
    server.kill();
  }
  console.log(failures ? `${failures} échec(s)` : "Tout est vert.");
  process.exit(failures ? 1 : 0);
})();
