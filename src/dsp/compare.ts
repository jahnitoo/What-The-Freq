// Comparaison de deux spectres moyens : la référence et le son de l'utilisateur.
//
// Le but n'est pas d'être chirurgical mais de retrouver l'ambiance : on compare des FORMES, pas des niveaux.
//  - Seules les bandes de la zone de comparaison comptent : coupe-bas (100 ou 150 Hz) et coupe-haut (8 kHz) en
//    retirent ce que le micro d'un téléphone et la pièce faussent le plus ;
//  - les bandes où la référence n'a presque rien (plus de 40 dB sous sa bande la plus forte : coupure d'un MP3 à
//    16 kHz, par exemple) sont ignorées aussi ;
//  - on aligne le niveau de l'utilisateur sur celui de la référence par la MÉDIANE des écarts : une bande qui
//    ronfle ne décale pas tout le reste ;
//  - les écarts sont regroupés en 5 zones lisibles à l'oreille (graves, bas-médiums, médiums, haut-médiums, aigus).
// Pur calcul, testé par Vitest.
import { BANDS, NB } from "./bands";

export type LowCut = 0 | 100 | 150;
export type HighCut = 0 | 8000;
export type Verdict = "good" | "warn" | "bad";

/** Une bande de référence plus faible que ça sous la plus forte est « vide » : hors comparaison. */
export const EMPTY_BAND_DB = 40;
/** Seuils de verdict (dB) : ±2 juste, ±5 presque. */
export const GOOD_DB = 2;
export const WARN_DB = 5;

export interface ZoneDef {
  id: "graves" | "basmed" | "med" | "hautmed" | "aigus";
  name: string;
  short: string;
  /** Bornes sur la fréquence nominale des bandes : [lo, hi). */
  lo: number;
  hi: number;
  more: string;
  less: string;
}

export const ZONES: ZoneDef[] = [
  { id: "graves", name: "Graves", short: "Graves", lo: 0, hi: 250, more: "Baissez les basses.", less: "Montez les basses." },
  {
    id: "basmed",
    name: "Bas-médiums",
    short: "Bas-méd.",
    lo: 250,
    hi: 800,
    more: "Creusez les bas-médiums : le son devient boueux.",
    less: "Remontez les bas-médiums : il manque du corps.",
  },
  {
    id: "med",
    name: "Médiums",
    short: "Médiums",
    lo: 800,
    hi: 2000,
    more: "Baissez les médiums : le son devient nasillard.",
    less: "Montez les médiums : le son se perd dans le mix.",
  },
  {
    id: "hautmed",
    name: "Haut-médiums",
    short: "Haut-méd.",
    lo: 2000,
    hi: 5000,
    more: "Baissez la présence : le son devient agressif.",
    less: "Montez la présence : il manque d'attaque et de définition.",
  },
  { id: "aigus", name: "Aigus", short: "Aigus", lo: 5000, hi: Infinity, more: "Baissez les aigus : le son devient strident.", less: "Montez les aigus : il manque de brillance." },
];

/**
 * Bandes comparées selon les coupures : une bande compte si elle est entièrement du bon côté de la coupure (son centre
 * à plus d'un sixième d'octave de la fréquence de coupure). Coupe-bas 100 Hz : à partir de 125 ; 150 Hz : à partir de
 * 200 ; coupe-haut 8 kHz : jusqu'à 6,3 k (la bande 8 k, 7,1 à 8,9 kHz, déborderait au-dessus de la coupure).
 */
export function cutMask(lowCut: LowCut, highCut: HighCut): boolean[] {
  const sixth = Math.pow(2, 1 / 6);
  return BANDS.map((b) => (lowCut === 0 || b.center >= lowCut * sixth) && (highCut === 0 || b.center <= highCut / sixth));
}

/**
 * Gain en puissance des coupures à la fréquence f : Butterworth d'ordre 4 (24 dB par octave), le même filtre que
 * l'écoute de la référence. |H|² = 1 / (1 + (fc / f)^8) pour le coupe-bas, 1 / (1 + (f / fc)^8) pour le coupe-haut.
 */
export function cutPowerGain(f: number, lowCut: LowCut, highCut: HighCut): number {
  let g = 1;
  if (lowCut) g /= 1 + Math.pow(lowCut / f, 8);
  if (highCut) g /= 1 + Math.pow(f / highCut, 8);
  return g;
}

/**
 * Effet des coupures sur chaque bande (dB), moyenné sur la largeur de la bande. Ajouté au spectre moyen, il donne
 * exactement le spectre moyen du signal filtré (filtre linéaire, moyenne en puissance) : appliquer ce gain revient à
 * filtrer le son du micro et la référence, sans les réanalyser quand on change de coupure.
 */
export function cutWeightsDb(lowCut: LowCut, highCut: HighCut): number[] {
  return BANDS.map((b) => {
    const steps = 24;
    let s = 0;
    for (let i = 0; i < steps; i++) s += cutPowerGain(b.lo * Math.pow(b.hi / b.lo, (i + 0.5) / steps), lowCut, highCut);
    return 10 * Math.log10(s / steps);
  });
}

/** Applique les coupures à une courbe par bande (dB). */
export const applyCuts = (db: number[], w: number[]) => db.map((v, i) => v + w[i]);

export interface ZoneResult {
  zone: ZoneDef;
  /** Écart moyen (dB), positif = trop par rapport à la référence ; null si aucune bande comparée dans la zone. */
  db: number | null;
  verdict: Verdict | null;
}

export interface Comparison {
  /** Bande comparée (dans les coupures et non vide dans la référence). */
  used: boolean[];
  /** Bande dans les coupures (affichée normalement, sinon assombrie). */
  inCut: boolean[];
  /** Décalage de niveau retiré au son de l'utilisateur (dB). */
  offset: number;
  /** Écart par bande après alignement (dB), null hors comparaison. */
  diffs: (number | null)[];
  zones: ZoneResult[];
  /**
   * Proximité de 0 à 100 : 100 − 10 × écart quadratique moyen des bandes (dB). Quadratique et non absolu : un gros
   * écart sur une seule zone (+7 dB de graves) doit faire baisser le score nettement, pas se diluer dans la moyenne.
   */
  score: number;
  /** Zone la plus éloignée de la référence, si elle dépasse ±2 dB. */
  worst: ZoneResult | null;
}

export const verdictOf = (db: number): Verdict => (Math.abs(db) <= GOOD_DB ? "good" : Math.abs(db) <= WARN_DB ? "warn" : "bad");

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Bandes de la référence assez fournies pour être comparées. */
export function contentMask(refDb: number[]): boolean[] {
  const top = Math.max(...refDb);
  return refDb.map((v) => v >= top - EMPTY_BAND_DB);
}

export function compare(refDb: number[], userDb: number[], lowCut: LowCut, highCut: HighCut): Comparison {
  const inCut = cutMask(lowCut, highCut);
  const content = contentMask(refDb);
  const used = inCut.map((c, b) => c && content[b]);
  // L'utilisateur peut n'avoir rien dans une bande : on borne à 60 dB sous sa bande la plus forte.
  const uTop = Math.max(...userDb);
  const u = userDb.map((v) => Math.max(v, uTop - 60));
  const raw: number[] = [];
  for (let b = 0; b < NB; b++) if (used[b]) raw.push(u[b] - refDb[b]);
  const offset = raw.length ? median(raw) : 0;
  const diffs = u.map((v, b) => (used[b] ? v - refDb[b] - offset : null));
  const zones = ZONES.map((zone) => {
    const vals: number[] = [];
    BANDS.forEach((band, b) => {
      if (band.nominal >= zone.lo && band.nominal < zone.hi && diffs[b] !== null) vals.push(diffs[b] as number);
    });
    const db = vals.length ? vals.reduce((a, c) => a + c, 0) / vals.length : null;
    return { zone, db, verdict: db === null ? null : verdictOf(db) };
  });
  const sq = diffs.filter((d): d is number => d !== null).map((d) => d * d);
  const rms = sq.length ? Math.sqrt(sq.reduce((a, c) => a + c, 0) / sq.length) : 0;
  const score = sq.length ? Math.max(0, Math.min(100, Math.round(100 - 10 * rms))) : 0;
  let worst: ZoneResult | null = null;
  for (const z of zones) if (z.db !== null && Math.abs(z.db) > GOOD_DB && (!worst || Math.abs(z.db) > Math.abs(worst.db as number))) worst = z;
  return { used, inCut, offset, diffs, zones, score, worst };
}

/** Phrase de conseil pour une zone : « Trop de graves (+6 dB). Baissez les basses. » */
export function advice(z: ZoneResult): string {
  if (z.db === null) return "";
  const d = Math.round(z.db);
  const name = z.zone.name.toLowerCase();
  const de = /^[aeiou]/.test(name) ? `d’${name}` : `de ${name}`;
  const sign = d > 0 ? `+${d}` : `−${Math.abs(d)}`;
  return d > 0 ? `Trop ${de} (${sign} dB). ${z.zone.more}` : `Pas assez ${de} (${sign} dB). ${z.zone.less}`;
}
