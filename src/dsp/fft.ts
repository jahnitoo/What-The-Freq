// FFT radix-2 itérative (Cooley-Tukey), complexe, en place.
// Pur calcul : aucune dépendance au DOM ni à Web Audio, utilisable dans un Worker et dans Vitest.
//
// Pour 65536 points, une FFT complexe représente 16 étages de 32768 papillons, soit quelques
// millisecondes en JS sur un téléphone milieu de gamme. On garde donc la version complexe simple
// plutôt que l'astuce "FFT réelle via N/2 complexes" : le gain ne vaut pas la complexité.

export class FFT {
  readonly n: number;
  private readonly rev: Uint32Array;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  // Tampons de travail réutilisés : aucune allocation à chaque analyse.
  private readonly re: Float64Array;
  private readonly im: Float64Array;

  constructor(n: number) {
    if (n < 2 || (n & (n - 1)) !== 0) throw new Error(`Taille de FFT non puissance de 2 : ${n}`);
    this.n = n;
    const bits = Math.log2(n);
    this.rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
    // Facteurs de rotation e^{-2iπk/n}, k = 0..n/2-1.
    this.cos = new Float64Array(n / 2);
    this.sin = new Float64Array(n / 2);
    for (let k = 0; k < n / 2; k++) {
      this.cos[k] = Math.cos((2 * Math.PI * k) / n);
      this.sin[k] = Math.sin((2 * Math.PI * k) / n);
    }
    this.re = new Float64Array(n);
    this.im = new Float64Array(n);
  }

  /** Transformée directe en place de (re, im), tableaux de longueur n. */
  transform(re: Float64Array, im: Float64Array): void {
    const n = this.n;
    // Permutation par inversion de bits.
    for (let i = 0; i < n; i++) {
      const j = this.rev[i];
      if (j > i) {
        let t = re[i];
        re[i] = re[j];
        re[j] = t;
        t = im[i];
        im[i] = im[j];
        im[j] = t;
      }
    }
    // Étages successifs de papillons.
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const a = i + j;
          const b = a + half;
          const c = this.cos[k];
          const s = this.sin[k];
          // (re + i·im) · (c − i·s)
          const tr = re[b] * c + im[b] * s;
          const ti = im[b] * c - re[b] * s;
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
      }
    }
  }

  /**
   * Spectre de puissance |X[k]|², k = 0..n/2, d'un signal réel déjà fenêtré.
   * Si le signal est plus court que n, il est complété par des zéros (zero-padding) :
   * ça ne gagne pas de résolution réelle, mais ça échantillonne finement le lobe principal,
   * ce qui rend l'interpolation parabolique bien plus précise.
   */
  powerSpectrum(input: ArrayLike<number>, out: Float64Array): void {
    const n = this.n;
    const len = Math.min(input.length, n);
    const re = this.re;
    const im = this.im;
    for (let i = 0; i < len; i++) re[i] = input[i];
    re.fill(0, len);
    im.fill(0);
    this.transform(re, im);
    for (let k = 0; k <= n / 2; k++) out[k] = re[k] * re[k] + im[k] * im[k];
  }
}
