// Extraits de démonstration rejoués à partir de VRAIES notes d'instruments enregistrées :
// bibliothèques Karoryfer Samples, licence CC0 1.0 (domaine public) :
//  - guitare Höfner Club (notes « twang ») pour le pop-punk, passée dans une saturation et un baffle simulés
//    (les notes sont enregistrées en clair) ;
//  - guitare Gretsch Anniversary (notes staccato) pour la funk, en clair ;
//  - basse « darkblack » pour la basse funk.
// Les notes, préparées par scripts/build-samples.mjs (mono, 32 kHz, 16 bits), sont dans public/samples/ et chargées
// à la demande. Ici on les place en rythme (riffs écrits pour l'appli) : pur calcul, déterministe, testé par Vitest.
import { chain } from "./biquad";

export const DEMO_RATE = 32000;

export type Bank = Record<string, Float32Array>;

export interface DemoDef {
  id: string;
  name: string;
  /** Sous-titre : instrument et tempo. */
  desc: string;
  /** Notes nécessaires (noms de fichiers de public/samples, sans extension). */
  notes: string[];
  render: (bank: Bank) => Float32Array;
}

/** Copie une note dans `out` à l'instant t (s), coupée après `dur` secondes avec un fondu de 8 ms. */
export function place(out: Float32Array, t: number, note: Float32Array, dur: number, gain: number): void {
  const at = Math.round(t * DEMO_RATE);
  const len = Math.min(note.length, out.length - at, Math.round(dur * DEMO_RATE));
  const fade = Math.min(len, Math.round(0.008 * DEMO_RATE));
  for (let i = 0; i < len; i++) out[at + i] += gain * note[i] * (i >= len - fade ? (len - i) / fade : 1);
}

function normalize(x: Float32Array, peak = 0.9): Float32Array {
  let m = 0;
  for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
  if (m > 0) for (let i = 0; i < x.length; i++) x[i] *= peak / m;
  const f = Math.min(x.length, Math.round(0.06 * DEMO_RATE));
  for (let i = 0; i < f; i++) x[x.length - 1 - i] *= i / f;
  return x;
}

function saturate(x: Float32Array, drive: number, bias = 0): void {
  const off = Math.tanh(bias);
  for (let i = 0; i < x.length; i++) x[i] = Math.tanh(drive * x[i] + bias) - off;
}

const need = (bank: Bank, n: string) => {
  const s = bank[n];
  if (!s) throw new Error(`Note manquante : ${n}`);
  return s;
};

const SR = DEMO_RATE;

/** Pop-punk : power chords à 180 BPM, 4 mesures étouffées (palm mute) puis 4 ouvertes, saturation et baffle 4 × 12. */
function popPunk(bank: Bank): Float32Array {
  const eighth = 60 / 180 / 2;
  const chords = [
    ["C3", "G3", "C4"],
    ["G2", "D3", "G3"],
    ["A2", "E3", "A3"],
    ["F2", "C3", "F3"],
  ];
  const n = Math.round((8 * 8 * eighth + 0.6) * SR);
  const muted = new Float32Array(n);
  const open = new Float32Array(n);
  for (let bar = 0; bar < 8; bar++) {
    const isOpen = bar >= 4;
    for (let e = 0; e < 8; e++) {
      const t = (bar * 8 + e) * eighth;
      const accent = e % 2 === 0 ? 1 : 0.8;
      chords[bar % 4].forEach((m, k) => {
        const dur = isOpen ? (bar === 7 && e === 7 ? 0.6 : eighth + 0.01) : 0.12;
        place(isOpen ? open : muted, t + k * 0.004, need(bank, `gtr-${m}`), dur, accent * (k === 0 ? 1 : 0.8));
      });
    }
  }
  // La paume sur les cordes étouffe les aigus.
  chain(muted, SR, [{ kind: "lowpass", f: 900 }]);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = 1.6 * muted[i] + open[i];
  chain(out, SR, [
    { kind: "highpass", f: 100 },
    { kind: "peaking", f: 800, q: 0.8, gainDb: 6 },
  ]);
  normalize(out, 1);
  saturate(out, 8, 0.15);
  return normalize(
    chain(out, SR, [
      { kind: "highpass", f: 80 },
      { kind: "lowshelf", f: 200, gainDb: 4 },
      { kind: "peaking", f: 450, q: 1, gainDb: -4 },
      { kind: "peaking", f: 2200, q: 1, gainDb: 3 },
      { kind: "lowpass", f: 5500 },
      { kind: "lowpass", f: 7000 },
    ]),
  );
}

/** Funk : guitare claire en doubles croches à 100 BPM, accords de neuvième staccato et cordes étouffées (chicken scratch). */
function funkGuitar(bank: Bank): Float32Array {
  const six = 60 / 100 / 4;
  const chords = [
    ["Ab3", "D4", "Gb4", "B4"], // Mi 9 sans fondamentale
    ["Db4", "G4", "B4", "E5"], // La 9 sans fondamentale
  ];
  const pattern = "x.mc.mc.m.c.x.mc";
  const n = Math.round((4 * 16 * six + 0.4) * SR);
  const hits = new Float32Array(n);
  const scratch = new Float32Array(n);
  for (let bar = 0; bar < 4; bar++) {
    const notes = chords[bar < 2 ? 0 : 1];
    for (let s = 0; s < 16; s++) {
      const c = pattern[s];
      if (c === ".") continue;
      const t = (bar * 16 + s) * six;
      const up = s % 2 === 1;
      (up ? [...notes].reverse() : notes).forEach((m, k) => {
        const note = need(bank, `stac-${m}`);
        if (c === "m") place(scratch, t + k * 0.003, note, 0.03, 0.9);
        else place(hits, t + k * 0.003, note, 0.12, (c === "x" ? 1 : 0.75) * (up ? 0.85 : 1));
      });
    }
  }
  // Corde étouffée : il ne reste que le bruit de médiator, sans la note.
  chain(scratch, SR, [{ kind: "highpass", f: 1200 }]);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = hits[i] + scratch[i];
  normalize(out, 1);
  saturate(out, 1.2);
  return normalize(chain(out, SR, [{ kind: "highpass", f: 110 }]));
}

/** Funk : basse aux doigts à 100 BPM, Mi grave et octaves. */
function funkBass(bank: Bank): Float32Array {
  const six = 60 / 100 / 4;
  // [pas, note, durée (pas), accent]
  const bars: [number, string, number, number][][] = [
    [
      [0, "E1", 3, 1],
      [3, "E2", 1, 0.9],
      [4, "E1", 1, 0.8],
      [6, "G1", 1, 0.9],
      [7, "A1", 2, 0.9],
      [10, "E1", 1, 0.8],
      [11, "E2", 1, 0.9],
      [12, "D2", 2, 0.9],
      [14, "B1", 1, 0.85],
      [15, "Bb1", 1, 0.85],
    ],
    [
      [0, "E1", 3, 1],
      [3, "E2", 1, 0.9],
      [4, "E1", 1, 0.8],
      [6, "G1", 1, 0.9],
      [7, "A1", 2, 0.9],
      [10, "E1", 1, 0.8],
      [11, "E2", 1, 0.9],
      [12, "G1", 1, 0.85],
      [13, "A1", 1, 0.85],
      [14, "B1", 2, 0.9],
    ],
  ];
  const out = new Float32Array(Math.round((4 * 16 * six + 0.4) * SR));
  for (let bar = 0; bar < 4; bar++) {
    for (const [step, m, steps, g] of bars[bar % 2]) place(out, (bar * 16 + step) * six, need(bank, `bass-${m}`), steps * six - 0.01, g);
  }
  normalize(out, 1);
  saturate(out, 1.3);
  return normalize(chain(out, SR, [{ kind: "highpass", f: 30 }]));
}

const uniq = (a: string[]) => [...new Set(a)];

export const DEMOS: DemoDef[] = [
  {
    id: "demo-poppunk",
    name: "Démo pop-punk",
    desc: "Guitare électrique saturée, 180 BPM",
    notes: uniq(["C3", "G3", "C4", "G2", "D3", "A2", "E3", "A3", "F2", "F3"].map((n) => `gtr-${n}`)),
    render: popPunk,
  },
  {
    id: "demo-funk",
    name: "Démo funk",
    desc: "Guitare électrique claire, 100 BPM",
    notes: ["Ab3", "D4", "Gb4", "B4", "Db4", "G4", "E5"].map((n) => `stac-${n}`),
    render: funkGuitar,
  },
  {
    id: "demo-bass",
    name: "Démo basse funk",
    desc: "Basse aux doigts, 100 BPM",
    notes: ["E1", "E2", "G1", "A1", "D2", "B1", "Bb1"].map((n) => `bass-${n}`),
    render: funkBass,
  },
];
