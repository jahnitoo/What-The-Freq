// Extraits de démonstration, fabriqués par l'appli elle-même (aucun fichier, aucune question de droits) :
// cordes pincées par synthèse Karplus-Strong (accord exact par un passe-tout fractionnaire), saturation, baffle d'ampli
// simulé par des filtres. Ce n'est pas un vrai enregistrement : ces extraits servent à essayer la comparaison
// tout de suite ; pour les vrais sons d'artistes, l'utilisateur importe ses propres extraits.
// Déterministe (générateur à graine), pur calcul, testé par Vitest.
import { chain } from "./biquad";

export interface DemoDef {
  id: string;
  name: string;
  /** Sous-titre : instrument et réglage. */
  desc: string;
  render: (sampleRate: number) => Float32Array;
}

export const DEMO_RATE = 44100;

/** Générateur pseudo-aléatoire à graine (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

interface PluckOpts {
  /** Durée avant étouffement (s). */
  dur: number;
  /** Temps de décroissance de 60 dB de la fondamentale (s). */
  t60: number;
  /** Brillance de l'attaque, 0 à 1 (filtre de l'excitation). */
  bright: number;
  gain: number;
}

/** Ajoute à `out`, à partir de l'échantillon `at`, une corde pincée à la fréquence f. */
export function pluck(out: Float32Array, at: number, f: number, sr: number, rnd: () => number, o: PluckOpts): void {
  // Délai total de la boucle = N (ligne) + 0,5 (moyenne de deux échantillons) + d (passe-tout) = sr / f.
  const D = sr / f - 0.5;
  const N = Math.floor(D - 0.1);
  const d = D - N;
  const C = (1 - d) / (1 + d);
  const g = Math.pow(10, -3 / (o.t60 * f));
  const line = new Float64Array(N);
  let s = 0;
  let mean = 0;
  for (let i = 0; i < N; i++) {
    s += o.bright * (rnd() * 2 - 1 - s);
    line[i] = s;
    mean += s;
  }
  mean /= N;
  for (let i = 0; i < N; i++) line[i] -= mean;
  const len = Math.min(out.length - at, Math.round(o.dur * sr));
  const fade = Math.min(len, Math.round(0.008 * sr));
  let ptr = 0;
  let last = 0;
  let apIn = 0;
  let apOut = 0;
  for (let i = 0; i < len; i++) {
    const x = line[ptr];
    const avg = 0.5 * (x + last);
    last = x;
    const y = C * avg + apIn - C * apOut;
    apIn = avg;
    apOut = y;
    line[ptr] = g * y;
    ptr = ptr + 1 === N ? 0 : ptr + 1;
    const env = i >= len - fade ? (len - i) / fade : 1;
    out[at + i] += o.gain * x * env;
  }
}

function normalize(x: Float32Array, peak = 0.9): Float32Array {
  let m = 0;
  for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
  if (m > 0) for (let i = 0; i < x.length; i++) x[i] *= peak / m;
  // Fondu de sortie de 60 ms.
  const f = Math.min(x.length, Math.round(0.06 * DEMO_RATE));
  for (let i = 0; i < f; i++) x[x.length - 1 - i] *= i / f;
  return x;
}

function saturate(x: Float32Array, drive: number, bias = 0): void {
  const off = Math.tanh(bias);
  for (let i = 0; i < x.length; i++) x[i] = Math.tanh(drive * x[i] + bias) - off;
}

/** Pop-punk : power chords saturés à 180 BPM, 4 mesures étouffées (palm mute) puis 4 mesures ouvertes. */
function popPunk(sr: number): Float32Array {
  const rnd = rng(1977);
  const eighth = 60 / 180 / 2;
  const chords = [
    [48, 55, 60],
    [43, 50, 55],
    [45, 52, 57],
    [41, 48, 53],
  ];
  const out = new Float32Array(Math.round((8 * 8 * eighth + 0.6) * sr));
  for (let bar = 0; bar < 8; bar++) {
    const open = bar >= 4;
    const notes = chords[bar % 4];
    for (let e = 0; e < 8; e++) {
      const t = (bar * 8 + e) * eighth;
      const accent = e % 2 === 0 ? 1 : 0.75;
      notes.forEach((m, k) =>
        pluck(out, Math.round((t + k * 0.004) * sr), midiHz(m), sr, rnd, {
          dur: open ? (bar === 7 && e === 7 ? 0.6 : eighth + 0.01) : 0.13,
          t60: open ? 1.4 : 0.18,
          bright: open ? 0.75 : 0.35,
          gain: accent * (k === 0 ? 1 : 0.8),
        }),
      );
    }
  }
  chain(out, sr, [
    { kind: "highpass", f: 100 },
    { kind: "peaking", f: 800, q: 0.8, gainDb: 6 },
  ]);
  normalize(out, 1);
  saturate(out, 9, 0.15);
  return normalize(
    chain(out, sr, [
      { kind: "highpass", f: 80 },
      { kind: "lowshelf", f: 200, gainDb: 6 },
      { kind: "peaking", f: 110, q: 1, gainDb: 3 },
      { kind: "peaking", f: 450, q: 1, gainDb: -5 },
      { kind: "peaking", f: 2200, q: 1, gainDb: 4 },
      { kind: "lowpass", f: 5200 },
      { kind: "lowpass", f: 6500 },
    ]),
  );
}

/** Funk : guitare claire en doubles croches à 100 BPM, accords de neuvième et cordes étouffées (chicken scratch). */
function funkGuitar(sr: number): Float32Array {
  const rnd = rng(1971);
  const six = 60 / 100 / 4;
  const chords = [
    [56, 62, 66, 71], // Mi 9 sans fondamentale
    [61, 67, 71, 76], // La 9 sans fondamentale
  ];
  const pattern = "x.mc.mc.m.c.x.mc";
  const out = new Float32Array(Math.round((4 * 16 * six + 0.4) * sr));
  for (let bar = 0; bar < 4; bar++) {
    const notes = chords[bar < 2 ? 0 : 1];
    for (let s = 0; s < 16; s++) {
      const ch = pattern[s];
      if (ch === ".") continue;
      const t = (bar * 16 + s) * six;
      const up = s % 2 === 1;
      const order = up ? [...notes].reverse() : notes;
      order.forEach((m, k) =>
        pluck(out, Math.round((t + k * 0.003) * sr), midiHz(m), sr, rnd, {
          dur: ch === "m" ? 0.035 : 0.09,
          t60: ch === "m" ? 0.03 : 0.7,
          bright: ch === "m" ? 0.95 : 0.8,
          gain: (ch === "x" ? 1 : ch === "c" ? 0.75 : 0.5) * (up ? 0.85 : 1),
        }),
      );
    }
  }
  normalize(out, 1);
  saturate(out, 1.3);
  return normalize(
    chain(out, sr, [
      { kind: "highpass", f: 120 },
      { kind: "peaking", f: 300, q: 1, gainDb: -3 },
      { kind: "peaking", f: 1500, q: 1.2, gainDb: 5 },
      { kind: "peaking", f: 3500, q: 1, gainDb: 4 },
      { kind: "lowpass", f: 9000 },
    ]),
  );
}

/** Funk : basse aux doigts à 100 BPM, Mi grave et octaves tirées (pop). */
function funkBass(sr: number): Float32Array {
  const rnd = rng(1969);
  const six = 60 / 100 / 4;
  // [pas, note MIDI, durée (pas), pop]
  const bars: [number, number, number, boolean][][] = [
    [
      [0, 28, 3, false],
      [3, 40, 1, true],
      [4, 28, 1, false],
      [6, 31, 1, false],
      [7, 33, 2, false],
      [10, 28, 1, false],
      [11, 40, 1, true],
      [12, 38, 2, false],
      [14, 35, 1, false],
      [15, 34, 1, false],
    ],
    [
      [0, 28, 3, false],
      [3, 40, 1, true],
      [4, 28, 1, false],
      [6, 31, 1, false],
      [7, 33, 2, false],
      [10, 28, 1, false],
      [11, 40, 1, true],
      [12, 31, 1, false],
      [13, 33, 1, false],
      [14, 35, 2, false],
    ],
  ];
  const out = new Float32Array(Math.round((4 * 16 * six + 0.4) * sr));
  for (let bar = 0; bar < 4; bar++) {
    for (const [step, m, steps, pop] of bars[bar % 2]) {
      pluck(out, Math.round((bar * 16 + step) * six * sr), midiHz(m), sr, rnd, {
        dur: steps * six - 0.01,
        t60: pop ? 0.8 : 2.2,
        bright: pop ? 0.5 : 0.15,
        gain: pop ? 0.8 : 1,
      });
    }
  }
  normalize(out, 1);
  saturate(out, 1.6);
  return normalize(
    chain(out, sr, [
      { kind: "highpass", f: 35 },
      { kind: "peaking", f: 80, q: 1, gainDb: 3 },
      { kind: "peaking", f: 400, q: 1, gainDb: -3 },
      { kind: "lowpass", f: 450 },
      { kind: "lowpass", f: 800 },
    ]),
  );
}

export const DEMOS: DemoDef[] = [
  { id: "demo-poppunk", name: "Démo pop-punk", desc: "Guitare saturée, 180 BPM", render: popPunk },
  { id: "demo-funk", name: "Démo funk", desc: "Guitare claire, 100 BPM", render: funkGuitar },
  { id: "demo-bass", name: "Démo basse funk", desc: "Basse aux doigts, 100 BPM", render: funkBass },
];
