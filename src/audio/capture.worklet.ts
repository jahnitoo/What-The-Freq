// AudioWorklet de capture : ne fait AUCUN calcul, il regroupe les blocs de 128 échantillons
// en paquets de 1024 (~21 ms à 48 kHz) et les envoie au Web Worker DSP par un MessagePort dédié.
// Le thread de rendu (React, canvas) n'est jamais sur le chemin des échantillons.

// Types minimaux de la portée AudioWorkletGlobalScope (absents de lib.dom).
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

const PACKET = 1024;

class CaptureProcessor extends AudioWorkletProcessor {
  private out: MessagePort | null = null;
  private buf = new Float32Array(PACKET);
  private fill = 0;

  constructor() {
    super();
    // Le thread principal nous transfère une extrémité d'un MessageChannel (l'autre va au worker).
    this.port.onmessage = (e: MessageEvent) => {
      if (e.data?.type === "port") this.out = e.data.port as MessagePort;
    };
  }

  process(inputs: Float32Array[][]): boolean {
    const ch = inputs[0]?.[0];
    if (ch && this.out) {
      let i = 0;
      while (i < ch.length) {
        const n = Math.min(ch.length - i, PACKET - this.fill);
        this.buf.set(ch.subarray(i, i + n), this.fill);
        this.fill += n;
        i += n;
        if (this.fill === PACKET) {
          // Transfert sans copie, puis nouveau tampon.
          this.out.postMessage(this.buf, [this.buf.buffer]);
          this.buf = new Float32Array(PACKET);
          this.fill = 0;
        }
      }
    }
    return true; // rester actif même pendant un silence
  }
}

registerProcessor("capture", CaptureProcessor);
