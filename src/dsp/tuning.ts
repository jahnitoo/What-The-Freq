// Accordage global d'un extrait : de combien de cents l'instrument est décalé par rapport au tempérament égal
// La = 440 Hz, entre −50 et +50 cents.
//
// Principe : on relève, trame par trame, les pics nets du spectre (100 Hz – 2 kHz), on calcule l'écart de chacun
// à la note tempérée la plus proche, puis on fait une moyenne CIRCULAIRE (un écart de +49 c et un de −49 c sont
// voisins, pas opposés), pondérée par l'amplitude. On ne sait pas quelles notes sont jouées, et on n'en a pas besoin :
// seul compte le décalage commun. Limite : un accordage un demi-ton plus bas (Mi♭) donne 0 c, comme l'accordage
// standard ; on ne mesure que le décalage fin.
//
// Biais connu : les harmoniques 5 et 7 d'une note tombent à −14 et −31 c du tempérament. Comme on ne garde que les
// pics les plus forts (souvent fondamentale, ×2, ×3, ×4, très proches du tempérament), le biais reste de quelques cents.
// Pur calcul, testé par Vitest.

export interface Tuning {
  /** Décalage moyen (cents), dans ]−50, 50]. */
  cents: number;
  /** Cohérence de 0 à 1 (longueur du vecteur moyen). Sous ~0,35, l'accordage n'est pas lisible. */
  confidence: number;
}

export const TUNING_MIN = 100;
export const TUNING_MAX = 2000;
const MAX_PEAKS = 6;
/** Un pic doit être à moins de ce nombre de dB du pic le plus fort de la trame. */
const PEAK_RANGE_DB = 30;

/** Somme vectorielle accumulée sur plusieurs trames. */
export class TuningAccumulator {
  x = 0;
  y = 0;
  w = 0;

  reset(): void {
    this.x = this.y = this.w = 0;
  }

  /** Ajoute les pics d'un spectre de puissance (case k = k × binHz). */
  addSpectrum(power: ArrayLike<number>, binHz: number, pad: number): void {
    for (const p of spectralPeaks(power, binHz, pad)) {
      const c = 1200 * Math.log2(p.f / 440);
      const a = (2 * Math.PI * c) / 100;
      this.x += p.amp * Math.cos(a);
      this.y += p.amp * Math.sin(a);
      this.w += p.amp;
    }
  }

  result(): Tuning | null {
    if (this.w <= 0) return null;
    const r = Math.hypot(this.x, this.y) / this.w;
    let cents = (Math.atan2(this.y, this.x) * 100) / (2 * Math.PI);
    if (cents <= -50) cents += 100;
    return { cents, confidence: r };
  }
}

export interface Peak {
  f: number;
  amp: number;
}

/**
 * Pics nets d'un spectre de puissance zéro-paddé (`pad` cases par vraie case de résolution) : maxima locaux sur
 * ± 2 vraies cases, à moins de 30 dB du plus fort, raffinés par interpolation parabolique sur le log.
 */
export function spectralPeaks(power: ArrayLike<number>, binHz: number, pad: number): Peak[] {
  const k0 = Math.max(2, Math.floor(TUNING_MIN / binHz));
  const k1 = Math.min(power.length - 3, Math.ceil(TUNING_MAX / binHz));
  const span = Math.max(2, Math.round(2 * pad));
  let maxP = 0;
  for (let k = k0; k <= k1; k++) if (power[k] > maxP) maxP = power[k];
  if (maxP <= 0) return [];
  const floor = maxP * Math.pow(10, -PEAK_RANGE_DB / 10);
  const peaks: Peak[] = [];
  for (let k = k0; k <= k1; k++) {
    const p = power[k];
    if (p < floor) continue;
    let isMax = true;
    for (let j = 1; j <= span && isMax; j++) {
      if ((k - j >= 0 && power[k - j] > p) || (k + j < power.length && power[k + j] >= p)) isMax = false;
    }
    if (!isMax) continue;
    const l = Math.log(power[k - 1] + 1e-30);
    const c = Math.log(p + 1e-30);
    const r = Math.log(power[k + 1] + 1e-30);
    const d = l - 2 * c + r;
    const off = d < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (l - r)) / d)) : 0;
    peaks.push({ f: (k + off) * binHz, amp: Math.sqrt(p) });
  }
  peaks.sort((a, b) => b.amp - a.amp);
  return peaks.slice(0, MAX_PEAKS);
}

/** Écart d'accordage de b par rapport à a, ramené dans ]−50, 50]. */
export function tuningDelta(a: number, b: number): number {
  let d = b - a;
  while (d > 50) d -= 100;
  while (d <= -50) d += 100;
  return d;
}
