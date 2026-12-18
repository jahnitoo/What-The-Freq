// Spectre moyen d'un jeu (LTAS, « long-term average spectrum ») par bandes en tiers d'octave, et accordage.
//
// Le MÊME code analyse la référence (un extrait en mémoire) et le micro (un flux) : trames de 8192 échantillons
// (~170 ms) avec un recouvrement de moitié, fenêtre de Hann, FFT zéro-paddée à 4 × (pour lire finement les pics
// de l'accordage). Les trames trop faibles (silences entre deux phrases) sont ignorées : on moyenne le son joué,
// pas le silence. La moyenne se fait en puissance, puis on passe en dB.
// Pur calcul, sans DOM ni Web Audio : tourne dans un Web Worker et dans Vitest.
import { bandPowers, NB } from "./bands";
import { getFFT, hann, toDb } from "./spectrum";
import { TuningAccumulator, type Tuning } from "./tuning";

export interface Ltas {
  /** Niveau par bande (dB, référence arbitraire mais identique pour tous les signaux). */
  bandsDb: number[];
  /** Durée de jeu prise en compte (s). */
  seconds: number;
  tuning: Tuning | null;
}

/** Longueur de trame selon la fréquence d'échantillonnage (environ 170 ms). */
export function frameSize(sampleRate: number): number {
  return sampleRate > 50000 ? 16384 : 8192;
}

const PAD = 4;
/** Constante de temps de la courbe « instantanée » (s). */
const INST_TAU = 1.2;

export const frameRmsDb = (x: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i] * x[i];
  return toDb(s / Math.max(1, x.length));
};

export class SpectrumAccumulator {
  readonly n: number;
  readonly hop: number;
  readonly binHz: number;
  private readonly fftSize: number;
  private readonly win: Float64Array;
  private readonly buf: Float64Array;
  private readonly power: Float64Array;
  private readonly bp = new Float64Array(NB);
  private readonly sum = new Float64Array(NB);
  private readonly inst = new Float64Array(NB);
  private readonly tuning = new TuningAccumulator();
  private readonly instAlpha: number;
  frames = 0;

  constructor(readonly sampleRate: number) {
    this.n = frameSize(sampleRate);
    this.hop = this.n / 2;
    this.fftSize = this.n * PAD;
    this.binHz = sampleRate / this.fftSize;
    this.win = hann(this.n);
    this.buf = new Float64Array(this.n);
    this.power = new Float64Array(this.fftSize / 2 + 1);
    this.instAlpha = Math.min(1, this.hop / sampleRate / INST_TAU);
  }

  reset(): void {
    this.sum.fill(0);
    this.inst.fill(0);
    this.tuning.reset();
    this.frames = 0;
  }

  /** Analyse une trame de `n` échantillons et l'ajoute à la moyenne. */
  addFrame(frame: ArrayLike<number>): void {
    for (let i = 0; i < this.n; i++) this.buf[i] = (frame[i] ?? 0) * this.win[i];
    getFFT(this.fftSize).powerSpectrum(this.buf, this.power);
    bandPowers(this.power, this.binHz, this.bp);
    const a = this.frames === 0 ? 1 : this.instAlpha;
    for (let b = 0; b < NB; b++) {
      this.sum[b] += this.bp[b];
      this.inst[b] += a * (this.bp[b] - this.inst[b]);
    }
    this.tuning.addSpectrum(this.power, this.binHz, PAD);
    this.frames++;
  }

  result(): Ltas {
    const bandsDb = Array.from(this.sum, (p) => toDb(p / Math.max(1, this.frames)));
    return { bandsDb, seconds: (this.frames * this.hop) / this.sampleRate, tuning: this.tuning.result() };
  }

  /** Courbe récente (moyenne exponentielle sur ~1 s), pour voir l'effet d'un réglage en direct. */
  instantDb(): number[] {
    return Array.from(this.inst, toDb);
  }
}

/** Écart sous la trame la plus forte au-delà duquel une trame de la référence est un silence. */
export const REF_GATE_RANGE_DB = 35;

/**
 * Analyse un extrait en mémoire (la référence). Porte relative : on ignore les trames à plus de 35 dB sous la plus
 * forte (et sous −70 dBFS dans tous les cas), quel que soit le niveau de l'enregistrement.
 */
export function analyzeBuffer(x: Float32Array, sampleRate: number): Ltas {
  const acc = new SpectrumAccumulator(sampleRate);
  const starts: number[] = [];
  const levels: number[] = [];
  for (let s = 0; s + acc.n <= x.length; s += acc.hop) {
    starts.push(s);
    levels.push(frameRmsDb(x.subarray(s, s + acc.n)));
  }
  const gate = Math.max(-70, Math.max(-Infinity, ...levels) - REF_GATE_RANGE_DB);
  starts.forEach((s, i) => {
    if (levels[i] >= gate) acc.addFrame(x.subarray(s, s + acc.n));
  });
  return acc.result();
}

/**
 * Découpe un flux (le micro) en trames avec recouvrement et les passe à l'accumulateur si elles dépassent le seuil
 * absolu `gateDb` (dBFS). Renvoie le niveau de chaque trame vue, pour le vumètre.
 */
export class Framer {
  private ring: Float32Array;
  private fill = 0;
  gateDb: number;
  paused = false;

  constructor(
    readonly acc: SpectrumAccumulator,
    gateDb: number,
  ) {
    this.ring = new Float32Array(acc.n);
    this.gateDb = gateDb;
  }

  /** Ajoute des échantillons ; renvoie le nombre de trames retenues. */
  push(block: Float32Array): number {
    let kept = 0;
    let i = 0;
    while (i < block.length) {
      const n = Math.min(block.length - i, this.acc.n - this.fill);
      this.ring.set(block.subarray(i, i + n), this.fill);
      this.fill += n;
      i += n;
      if (this.fill === this.acc.n) {
        if (!this.paused && frameRmsDb(this.ring) >= this.gateDb) {
          this.acc.addFrame(this.ring);
          kept++;
        }
        // Recouvrement de moitié : on garde la seconde moitié.
        this.ring.copyWithin(0, this.acc.hop);
        this.fill = this.acc.n - this.acc.hop;
      }
    }
    return kept;
  }
}
