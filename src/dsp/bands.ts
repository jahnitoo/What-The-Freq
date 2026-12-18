// Bandes en tiers d'octave (normalisées, base 1000 Hz), de 50 Hz à 16 kHz : 26 bandes.
// C'est la résolution de la comparaison : assez fine pour lire « trop de graves, pas assez de présence »,
// assez large pour lisser les différences de micro, de pièce et de jeu. Pur calcul, testé par Vitest.

/** Fréquences nominales (étiquettes) des 26 bandes. */
export const NOMINALS = [
  50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000,
  10000, 12500, 16000,
];

export interface Band {
  nominal: number;
  /** Centre exact : 1000 × 2^(k/3). */
  center: number;
  lo: number;
  hi: number;
}

export const BANDS: Band[] = NOMINALS.map((nominal, i) => {
  const center = 1000 * Math.pow(2, (i - 13) / 3);
  return { nominal, center, lo: center * Math.pow(2, -1 / 6), hi: center * Math.pow(2, 1 / 6) };
});

export const NB = BANDS.length;

/**
 * Puissance par bande : somme des cases du spectre de puissance dont la fréquence tombe dans la bande.
 * `power[k]` correspond à la fréquence k × binHz. Écrit dans `out` (longueur NB).
 */
export function bandPowers(power: ArrayLike<number>, binHz: number, out: Float64Array): void {
  out.fill(0);
  const last = power.length - 1;
  for (let b = 0; b < NB; b++) {
    const k0 = Math.max(1, Math.ceil(BANDS[b].lo / binHz));
    const k1 = Math.min(last, Math.ceil(BANDS[b].hi / binHz) - 1);
    let s = 0;
    for (let k = k0; k <= k1; k++) s += power[k];
    out[b] = s;
  }
}

/** Étiquette courte : 63, 250, 1k, 2,5k, 16k. */
export function bandLabel(nominal: number): string {
  if (nominal < 1000) return String(nominal);
  const k = nominal / 1000;
  return `${String(k).replace(".", ",")}k`;
}
