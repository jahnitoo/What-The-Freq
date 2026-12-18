// Écoute de la référence en boucle, à travers les mêmes coupures que la comparaison (coupe-bas, coupe-haut) :
// on entend ce que l'on compare. Filtres Butterworth d'ordre 4 (deux biquads par coupure).
import type { HighCut, LowCut } from "../dsp/compare";

const BUTTER4_Q = [0.5411961001461969, 1.3065629648763766];

export class Player {
  private src: AudioBufferSourceNode | null = null;
  private filters: BiquadFilterNode[] = [];
  private ctx: AudioContext | null = null;

  get playing(): boolean {
    return this.src !== null;
  }

  play(ctx: AudioContext, samples: Float32Array, sampleRate: number, lowCut: LowCut, highCut: HighCut, onEnded: () => void): void {
    this.stop();
    this.ctx = ctx;
    const buf = ctx.createBuffer(1, samples.length, sampleRate);
    buf.getChannelData(0).set(samples);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    this.filters = [
      ...BUTTER4_Q.map((Q) => new BiquadFilterNode(ctx, { type: "highpass", Q })),
      ...BUTTER4_Q.map((Q) => new BiquadFilterNode(ctx, { type: "lowpass", Q })),
    ];
    this.setCuts(lowCut, highCut);
    let node: AudioNode = src;
    for (const f of this.filters) node = node.connect(f);
    node.connect(ctx.destination);
    src.onended = () => {
      if (this.src === src) {
        this.src = null;
        onEnded();
      }
    };
    src.start();
    this.src = src;
  }

  setCuts(lowCut: LowCut, highCut: HighCut): void {
    if (!this.ctx) return;
    const nyq = this.ctx.sampleRate / 2;
    this.filters.forEach((f, i) => {
      if (i < 2) f.frequency.value = lowCut || 10;
      else f.frequency.value = highCut ? highCut : Math.min(20000, nyq - 100);
    });
  }

  stop(): void {
    const s = this.src;
    this.src = null;
    if (s) {
      try {
        s.stop();
      } catch {
        /* déjà arrêtée */
      }
      s.disconnect();
    }
    this.filters.forEach((f) => f.disconnect());
    this.filters = [];
  }
}
