// Lecture d'un WAV PCM 16 bits mono (les notes des démos, préparées par scripts/build-samples.mjs). Pur calcul.
export interface Pcm {
  samples: Float32Array;
  sampleRate: number;
}

export function parseWav16(buf: ArrayBuffer): Pcm {
  const v = new DataView(buf);
  const tag = (o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("WAV illisible");
  let o = 12;
  let sampleRate = 0;
  let bits = 0;
  let channels = 0;
  while (o + 8 <= buf.byteLength) {
    const id = tag(o);
    const size = v.getUint32(o + 4, true);
    if (id === "fmt ") {
      channels = v.getUint16(o + 10, true);
      sampleRate = v.getUint32(o + 12, true);
      bits = v.getUint16(o + 22, true);
    } else if (id === "data") {
      if (bits !== 16 || channels !== 1) throw new Error("WAV attendu : mono 16 bits");
      const n = Math.floor(Math.min(size, buf.byteLength - o - 8) / 2);
      const samples = new Float32Array(n);
      for (let i = 0; i < n; i++) samples[i] = v.getInt16(o + 8 + i * 2, true) / 32768;
      return { samples, sampleRate };
    }
    o += 8 + size + (size & 1);
  }
  throw new Error("WAV sans données");
}
