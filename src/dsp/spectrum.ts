// Fenêtre de Hann et FFT mises en cache (reprises de Tune That Drum MF). Pur calcul.
import { FFT } from "./fft";

const hannCache = new Map<number, Float64Array>();

/** Fenêtre de Hann de longueur n (mise en cache). */
export function hann(n: number): Float64Array {
  let w = hannCache.get(n);
  if (!w) {
    w = new Float64Array(n);
    for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    hannCache.set(n, w);
  }
  return w;
}

const fftCache = new Map<number, FFT>();
export function getFFT(n: number): FFT {
  let f = fftCache.get(n);
  if (!f) {
    f = new FFT(n);
    fftCache.set(n, f);
  }
  return f;
}

export const toDb = (p: number) => 10 * Math.log10(p + 1e-30);
