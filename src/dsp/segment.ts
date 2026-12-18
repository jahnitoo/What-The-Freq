// Préparation d'un extrait importé : passage en mono, choix du passage le plus fort, découpe, normalisation.
// Pur calcul, testé par Vitest.

/** Moyenne des canaux. */
export function toMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0];
  const n = channels[0].length;
  const out = new Float32Array(n);
  for (const ch of channels) for (let i = 0; i < n; i++) out[i] += ch[i];
  const k = 1 / channels.length;
  for (let i = 0; i < n; i++) out[i] *= k;
  return out;
}

/**
 * Début (s) du passage de `len` secondes le plus fort, par blocs de 0,5 s : un bon point de départ pour un extrait
 * qui commence par un silence ou un décompte.
 */
export function loudestStart(x: Float32Array, sampleRate: number, len: number): number {
  const block = Math.round(sampleRate / 2);
  const nb = Math.floor(x.length / block);
  const want = Math.round(len * 2);
  if (nb <= want) return 0;
  const e = new Float64Array(nb);
  for (let b = 0; b < nb; b++) {
    let s = 0;
    for (let i = b * block; i < (b + 1) * block; i++) s += x[i] * x[i];
    e[b] = s;
  }
  let cur = 0;
  for (let b = 0; b < want; b++) cur += e[b];
  let best = cur;
  let bestB = 0;
  for (let b = want; b < nb; b++) {
    cur += e[b] - e[b - want];
    if (cur > best) {
      best = cur;
      bestB = b - want + 1;
    }
  }
  return bestB / 2;
}

/** Copie du passage [start, start + len] (s), crête ramenée à 0,9 pour l'écoute (l'analyse ignore le niveau). */
export function cutSegment(x: Float32Array, sampleRate: number, start: number, len: number): Float32Array {
  const a = Math.max(0, Math.min(x.length, Math.round(start * sampleRate)));
  const b = Math.max(a, Math.min(x.length, Math.round((start + len) * sampleRate)));
  const out = x.slice(a, b);
  let peak = 0;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0) {
    const g = 0.9 / peak;
    for (let i = 0; i < out.length; i++) out[i] *= g;
  }
  return out;
}
