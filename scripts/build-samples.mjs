// Prépare les vraies notes d'instruments des démos (à lancer à la main, jamais par le build ; résultat versionné).
// Source : bibliothèques Karoryfer Samples, licence CC0 1.0 (domaine public), dépôts GitHub sfzinstruments :
//  - karoryfer.black-and-green-guitars : Höfner Club (black, notes « twang ») et Gretsch Anniversary (green, staccato) ;
//  - karoryfer.black-and-blue-basses : basse « darkblack », notes « reg ».
// Les fichiers sont tirés un par un (clone sans blobs puis git checkout des seuls fichiers voulus).
// Usage : node scripts/build-samples.mjs <dossier black-and-green-guitars> <dossier black-and-blue-basses>
// Sortie : public/samples/<nom>.wav, mono, 32 kHz, 16 bits, découpé et fondu en fin ; affiche la hauteur mesurée.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const [gtr, bass] = process.argv.slice(2);
if (!gtr || !bass) throw new Error("Usage : node scripts/build-samples.mjs <guitares> <basses>");
const OUT = path.resolve("public/samples");
const RATE = 32000;
mkdirSync(OUT, { recursive: true });

// [nom de sortie, fichier source, durée gardée (s)]. Nom de sortie = note réelle (MIDI standard, La 440 = A4).
// Dans ces bibliothèques, le nom de fichier est une octave au-dessus de la note réelle (twang_e3 = touche 40 = Mi2).
const NOTES = [
  ...[["F2", "f3"], ["G2", "g3"], ["A2", "a3"], ["C3", "c4"], ["D3", "d4"], ["E3", "e4"], ["F3", "f4"], ["G3", "g4"], ["A3", "a4"], ["C4", "c5"]].map(
    ([n, f]) => [`gtr-${n}`, `${gtr}/Samples/black/ord/twang_${f}_f_rr1.wav`, 1.2],
  ),
  ...[["Ab3", "ab4"], ["D4", "d5"], ["Gb4", "gb5"], ["B4", "b5"], ["Db4", "db5"], ["G4", "g5"], ["E5", "e6"]].map(([n, f]) => [
    `stac-${n}`,
    `${gtr}/Samples/green/stac/staccato_${f}_rr1.wav`,
    0.5,
  ]),
  ...[["E1", "e2"], ["G1", "g2"], ["A1", "a2"], ["B1", "b2"], ["Bb1", "bb2"], ["D2", "d3"], ["E2", "e3"]].map(([n, f]) => [
    `bass-${n}`,
    `${bass}/Samples/darkblack/reg/darkblack_${f}_f_rr1.wav`,
    1.2,
  ]),
];

const NAMES = { C: 0, Db: 1, D: 2, Eb: 3, E: 4, F: 5, Gb: 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11 };
const hz = (n) => {
  const m = /^([A-G]b?)(\d)$/.exec(n);
  return 440 * 2 ** ((NAMES[m[1]] + 12 * (+m[2] + 1) - 69) / 12);
};

/** Fondamentale par autocorrélation normalisée, sur 200 ms après l'attaque. */
function f0(x, sr, lo = 25, hi = 1000) {
  const a = Math.round(0.08 * sr);
  const n = Math.round(0.2 * sr);
  let best = 0;
  let bl = 0;
  for (let lag = Math.floor(sr / hi); lag <= Math.ceil(sr / lo); lag++) {
    let s = 0, e1 = 0, e2 = 0;
    for (let i = a; i < a + n; i++) {
      s += x[i] * x[i + lag];
      e1 += x[i] * x[i];
      e2 += x[i + lag] * x[i + lag];
    }
    const r = s / Math.sqrt(e1 * e2 + 1e-12);
    if (r > best + 0.02) {
      best = r;
      bl = lag;
    }
  }
  return sr / bl;
}

for (const [name, src, sec] of NOTES) {
  // ffmpeg : rééchantillonnage soxr, mono, flottant brut.
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", src, "-ac", "1", "-ar", String(RATE), "-af", "aresample=resampler=soxr", "-f", "f32le", "-"]);
  const x = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
  // Début calé sur l'attaque (premier échantillon à plus de 2 % de la crête).
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  let s0 = 0;
  while (s0 < x.length && Math.abs(x[s0]) < 0.02 * peak) s0++;
  s0 = Math.max(0, s0 - Math.round(0.002 * RATE));
  const len = Math.min(x.length - s0, Math.round(sec * RATE));
  const y = x.slice(s0, s0 + len);
  const fade = Math.round(0.05 * RATE);
  for (let i = 0; i < fade; i++) y[len - 1 - i] *= i / fade;
  const g = 0.9 / peak;
  const pcm = Buffer.alloc(44 + len * 2);
  pcm.write("RIFF", 0);
  pcm.writeUInt32LE(36 + len * 2, 4);
  pcm.write("WAVEfmt ", 8);
  pcm.writeUInt32LE(16, 16);
  pcm.writeUInt16LE(1, 20);
  pcm.writeUInt16LE(1, 22);
  pcm.writeUInt32LE(RATE, 24);
  pcm.writeUInt32LE(RATE * 2, 28);
  pcm.writeUInt16LE(2, 32);
  pcm.writeUInt16LE(16, 34);
  pcm.write("data", 36);
  pcm.writeUInt32LE(len * 2, 40);
  for (let i = 0; i < len; i++) pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, y[i] * g)) * 32767), 44 + i * 2);
  writeFileSync(path.join(OUT, `${name}.wav`), pcm);
  const note = name.split("-")[1];
  const measured = f0(y, RATE, name.startsWith("bass") ? 25 : 60);
  const cents = 1200 * Math.log2(measured / hz(note));
  console.log(`${name.padEnd(10)} ${String(len * 2 + 44).padStart(7)} o  attendu ${hz(note).toFixed(1)} Hz, mesuré ${measured.toFixed(1)} Hz (${cents >= 0 ? "+" : ""}${cents.toFixed(0)} c)`);
}
