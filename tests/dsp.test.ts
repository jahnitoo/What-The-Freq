import { describe, expect, it } from "vitest";
import { BANDS, NB, bandLabel } from "../src/dsp/bands";
// @ts-ignore : module Node (tests seulement, pas de @types/node)
import { readFileSync } from "node:fs";
import { analyzeBuffer, fineCurveDb, Framer, RTA_FREQS, SpectrumAccumulator } from "../src/dsp/analyzer";
import { advice, compare, contentMask, cutMask, cutPowerGain, cutWeightsDb } from "../src/dsp/compare";
import { parseWav16 } from "../src/dsp/wav";
import { biquad } from "../src/dsp/biquad";
import { DEMOS, DEMO_RATE, type Bank } from "../src/dsp/demo";

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function bankFor(notes: string[]): Bank {
  const b: Bank = {};
  for (const n of notes) {
    const buf = readFileSync(new URL(`../public/samples/${n}.wav`, import.meta.url));
    const w = parseWav16(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    expect(w.sampleRate).toBe(DEMO_RATE);
    b[n] = w.samples;
  }
  return b;
}
import { cutSegment, loudestStart, toMono } from "../src/dsp/segment";
import { tuningDelta } from "../src/dsp/tuning";

const SR = 48000;

function sine(f: number, sec: number, amp = 0.5, sr = SR): Float32Array {
  const x = new Float32Array(Math.round(sec * sr));
  for (let i = 0; i < x.length; i++) x[i] = amp * Math.sin((2 * Math.PI * f * i) / sr);
  return x;
}

/** Note avec harmoniques (amplitude 1/h), décalée de `cents` par rapport au tempérament. */
function note(midi: number, cents: number, sec: number, sr = SR): Float32Array {
  const f0 = 440 * Math.pow(2, (midi - 69) / 12) * Math.pow(2, cents / 1200);
  const x = new Float32Array(Math.round(sec * sr));
  for (let h = 1; h <= 8; h++) {
    const f = f0 * h;
    if (f > sr / 2) break;
    for (let i = 0; i < x.length; i++) x[i] += (0.3 / h) * Math.sin((2 * Math.PI * f * i) / sr);
  }
  return x;
}

function noise(sec: number, seed = 1, sr = SR): Float32Array {
  const r = rng(seed);
  const x = new Float32Array(Math.round(sec * sr));
  for (let i = 0; i < x.length; i++) x[i] = (r() * 2 - 1) * 0.3;
  return x;
}

describe("bandes en tiers d'octave", () => {
  it("26 bandes de 50 Hz à 16 kHz, contiguës", () => {
    expect(NB).toBe(26);
    expect(BANDS[13].center).toBeCloseTo(1000, 6);
    expect(BANDS[0].center).toBeCloseTo(49.6, 1);
    for (let b = 1; b < NB; b++) expect(BANDS[b].lo).toBeCloseTo(BANDS[b - 1].hi, 6);
    expect(bandLabel(2500)).toBe("2,5k");
    expect(bandLabel(630)).toBe("630");
  });
});

describe("spectre moyen", () => {
  it("une sinusoïde à 1 kHz tombe dans la bande 1k, 20 dB au-dessus de ses voisines", () => {
    const l = analyzeBuffer(sine(1000, 2), SR);
    const top = l.bandsDb.indexOf(Math.max(...l.bandsDb));
    expect(BANDS[top].nominal).toBe(1000);
    expect(l.bandsDb[13] - l.bandsDb[11]).toBeGreaterThan(20);
    expect(l.seconds).toBeGreaterThan(1.7);
  });

  it("le niveau ne change pas la forme : même signal à −20 dB = même courbe décalée de 20 dB", () => {
    const a = noise(2);
    const b = a.map((v) => v * 0.1);
    const la = analyzeBuffer(a, SR);
    const lb = analyzeBuffer(b, SR);
    for (let k = 0; k < NB; k++) expect(la.bandsDb[k] - lb.bandsDb[k]).toBeCloseTo(20, 1);
  });

  it("le même son à 44,1 et 48 kHz donne la même forme (à un décalage près)", () => {
    const a = analyzeBuffer(noise(3, 3, 44100), 44100);
    const b = analyzeBuffer(noise(3, 3, 48000), 48000);
    const c = compare(a.bandsDb, b.bandsDb, 100, 8000);
    expect(c.score).toBeGreaterThanOrEqual(92);
  });

  it("les silences de la référence sont ignorés", () => {
    const x = new Float32Array(SR * 4);
    x.set(sine(440, 1), SR); // 1 s de son au milieu de 4 s
    expect(analyzeBuffer(x, SR).seconds).toBeLessThan(1.3);
  });

  it("le flux du micro, découpé par blocs de 1024, donne le même résultat que l'analyse d'un bloc", () => {
    const x = note(52, 0, 3);
    const acc = new SpectrumAccumulator(SR);
    const fr = new Framer(acc, -70);
    for (let i = 0; i < x.length; i += 1024) fr.push(x.subarray(i, i + 1024));
    const a = acc.result();
    const b = analyzeBuffer(x, SR);
    for (let k = 0; k < NB; k++) expect(a.bandsDb[k]).toBeCloseTo(b.bandsDb[k], 0);
  });

  it("sous le seuil ou en pause, le micro n'ajoute rien", () => {
    const acc = new SpectrumAccumulator(SR);
    const fr = new Framer(acc, -30);
    fr.push(sine(440, 1, 0.001));
    expect(acc.frames).toBe(0);
    fr.gateDb = -70;
    fr.paused = true;
    fr.push(sine(440, 1));
    expect(acc.frames).toBe(0);
    fr.paused = false;
    fr.push(sine(440, 1));
    expect(acc.frames).toBeGreaterThan(5);
  });
});

describe("accordage", () => {
  for (const cents of [0, 20, -35, 45]) {
    it(`note avec harmoniques décalée de ${cents} c : lue à ±5 c`, () => {
      const x = new Float32Array(SR * 3);
      // Une petite mélodie (Mi, Sol, La) : l'accordage ne dépend pas des notes jouées.
      x.set(note(52, cents, 1), 0);
      x.set(note(55, cents, 1), SR);
      x.set(note(57, cents, 1), 2 * SR);
      const t = analyzeBuffer(x, SR).tuning!;
      expect(Math.abs(tuningDelta(cents, t.cents))).toBeLessThan(5);
      expect(t.confidence).toBeGreaterThan(0.6);
    });
  }

  it("bruit seul : accordage illisible (cohérence faible)", () => {
    const t = analyzeBuffer(noise(3), SR).tuning!;
    expect(t.confidence).toBeLessThan(0.35);
  });

  it("écart circulaire entre deux accordages", () => {
    expect(tuningDelta(45, -45)).toBeCloseTo(10);
    expect(tuningDelta(-10, 5)).toBeCloseTo(15);
  });
});

describe("comparaison", () => {
  const ref = analyzeBuffer(noise(3, 7), SR).bandsDb;

  it("même son à un autre niveau : proximité maximale, toutes les zones justes", () => {
    const c = compare(ref, ref.map((v) => v - 17), 0, 0);
    expect(c.score).toBe(100);
    expect(c.offset).toBeCloseTo(-17, 6);
    expect(c.zones.every((z) => z.verdict === "good")).toBe(true);
    expect(c.worst).toBeNull();
  });

  it("8 dB de trop sous 250 Hz : « trop de graves », les autres zones restent justes", () => {
    const user = ref.map((v, b) => v + (BANDS[b].nominal < 250 ? 8 : 0));
    const c = compare(ref, user, 100, 8000);
    const g = c.zones.find((z) => z.zone.id === "graves")!;
    expect(g.db).toBeCloseTo(8, 1);
    expect(g.verdict).toBe("bad");
    expect(c.zones.filter((z) => z.zone.id !== "graves").every((z) => z.verdict === "good")).toBe(true);
    expect(c.worst?.zone.id).toBe("graves");
    expect(advice(g)).toBe("Trop de graves (+8 dB). Baissez les basses.");
  });

  it("le coupe-bas et le coupe-haut retirent leurs bandes de la comparaison", () => {
    const user = ref.map((v, b) => v + (BANDS[b].nominal < 100 || BANDS[b].nominal > 8000 ? 15 : 0));
    expect(compare(ref, user, 0, 0).score).toBeLessThan(90);
    expect(compare(ref, user, 100, 8000).score).toBe(100);
    const m = cutMask(150, 8000);
    expect(BANDS.filter((_, b) => m[b]).map((b) => b.nominal)).toEqual(BANDS.map((b) => b.nominal).filter((n) => n >= 200 && n <= 6300));
  });

  it("coupures : gain Butterworth ordre 4, −3 dB à la coupure, −24 dB/octave, plat au milieu", () => {
    expect(10 * Math.log10(cutPowerGain(100, 100, 0))).toBeCloseTo(-3.01, 1);
    expect(10 * Math.log10(cutPowerGain(50, 100, 0))).toBeCloseTo(-24.1, 0);
    expect(10 * Math.log10(cutPowerGain(16000, 0, 8000))).toBeCloseTo(-24.1, 0);
    const w = cutWeightsDb(100, 8000);
    expect(Math.abs(w[13])).toBeLessThan(0.01);
    expect(w[0]).toBeLessThan(-15);
    expect(w[NB - 1]).toBeLessThan(-20);
    expect(cutWeightsDb(0, 0).every((v) => v === 0)).toBe(true);
  });

  it("une bande vide dans la référence (MP3 coupé à 16 kHz) n'est pas comparée", () => {
    const r = [...ref];
    r[NB - 1] -= 60;
    expect(contentMask(r)[NB - 1]).toBe(false);
    const c = compare(r, ref, 0, 0);
    expect(c.diffs[NB - 1]).toBeNull();
    expect(c.score).toBe(100);
  });

  it("une bande qui ronfle ne décale pas l'alignement (médiane)", () => {
    const user = [...ref];
    user[5] += 20;
    const c = compare(ref, user, 0, 0);
    expect(c.offset).toBeCloseTo(0, 6);
    expect(c.diffs[5]).toBeCloseTo(20, 6);
  });

  it("conseil avec élision : « Pas assez d'aigus »", () => {
    const user = ref.map((v, b) => v - (BANDS[b].nominal >= 5000 ? 6 : 0));
    const a = compare(ref, user, 0, 0).zones.find((z) => z.zone.id === "aigus")!;
    expect(advice(a)).toMatch(/^Pas assez d’aigus \(−6 dB\)/);
  });
});

describe("filtre biquad", () => {
  it("low-shelf +6 dB à 200 Hz : +6 dB à 50 Hz, presque rien à 2 kHz", () => {
    const lo = sine(50, 1);
    const hi = sine(2000, 1);
    biquad(lo, SR, { kind: "lowshelf", f: 200, gainDb: 6 });
    biquad(hi, SR, { kind: "lowshelf", f: 200, gainDb: 6 });
    const rms = (x: Float32Array) => Math.sqrt(x.subarray(SR / 2).reduce((a, v) => a + v * v, 0) / (SR / 2));
    expect(20 * Math.log10(rms(lo) / (0.5 / Math.SQRT2))).toBeCloseTo(6, 0);
    expect(Math.abs(20 * Math.log10(rms(hi) / (0.5 / Math.SQRT2)))).toBeLessThan(0.5);
  });
});

describe("découpe d'un extrait importé", () => {
  it("mono = moyenne des canaux", () => {
    const m = toMono([new Float32Array([1, 0]), new Float32Array([0, 1])]);
    expect(Array.from(m)).toEqual([0.5, 0.5]);
  });

  it("le passage le plus fort est trouvé, la découpe est normalisée à 0,9", () => {
    const sr = 8000;
    const x = new Float32Array(sr * 30);
    x.set(sine(440, 10, 0.5, sr), sr * 12);
    expect(loudestStart(x, sr, 10)).toBe(12);
    const seg = cutSegment(x, sr, 12, 10);
    expect(seg.length).toBe(sr * 10);
    expect(Math.max(...seg)).toBeCloseTo(0.9, 3);
  });
});

describe("extraits de démonstration", () => {
  const banks = Object.fromEntries(DEMOS.map((d) => [d.id, bankFor(d.notes)]));
  const renders = DEMOS.map((d) => ({ d, x: d.render(banks[d.id]) }));

  it("trois démos de 9 à 12 s, ni muettes ni saturées, déterministes", () => {
    for (const { d, x } of renders) {
      const sec = x.length / DEMO_RATE;
      expect(sec, d.id).toBeGreaterThan(9);
      expect(sec, d.id).toBeLessThan(12);
      const peak = x.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
      expect(peak, d.id).toBeLessThanOrEqual(0.9001);
      const rms = Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);
      expect(rms, d.id).toBeGreaterThan(0.05);
      expect(d.render(banks[d.id])[12345], d.id).toBe(x[12345]);
    }
  });

  it("démos (vraies notes, un peu hautes) : accordage lisible, entre −5 et +45 c", () => {
    for (const { d, x } of renders) {
      const t = analyzeBuffer(x, DEMO_RATE).tuning!;
      expect(t.confidence, d.id).toBeGreaterThan(0.35);
      expect(t.cents, `${d.id} ${t.cents.toFixed(1)} c`).toBeGreaterThan(-5);
      expect(t.cents, `${d.id} ${t.cents.toFixed(1)} c`).toBeLessThan(45);
    }
  });

  it("caractères distincts : la funk est plus brillante que le pop-punk, la basse est dans les graves", () => {
    const lt = Object.fromEntries(renders.map(({ d, x }) => [d.id, analyzeBuffer(x, DEMO_RATE).bandsDb]));
    const c = compare(lt["demo-poppunk"], lt["demo-funk"], 100, 8000);
    expect(c.zones.find((z) => z.zone.id === "graves")!.db!).toBeLessThan(-3);
    const bass = lt["demo-bass"];
    const top = bass.indexOf(Math.max(...bass));
    expect(BANDS[top].nominal).toBeLessThanOrEqual(200);
  });
});

import { DEFAULTS, sanitize } from "../src/lib/prefs";
describe("préférences", () => {
  it("valeurs inconnues ou hors bornes remplacées par les défauts, seuil borné", () => {
    expect(sanitize(null)).toEqual(DEFAULTS);
    const p = sanitize({ lowCut: 120, highCut: 8000, gateDb: -200, refId: "", keepAwake: "oui" });
    expect(p.lowCut).toBe(100);
    expect(p.highCut).toBe(8000);
    expect(p.gateDb).toBe(-70);
    expect(p.refId).toBe("demo-poppunk");
    expect(p.keepAwake).toBe(true);
    expect(sanitize({ lowCut: 0, highCut: 0, gateDb: -42 })).toMatchObject({ lowCut: 0, highCut: 0, gateDb: -42 });
  });
});

describe("RTA et WAV", () => {
  it("la courbe fine d'un bruit blanc tombe sur l'échelle des tiers d'octave", () => {
    const sr = 48000;
    const acc = new SpectrumAccumulator(sr);
    // bruit blanc : +3 dB par tiers d'octave en montant ; on compare la courbe fine à la bande à 1 kHz
    const x = noise(4, 3, sr);
    const out = new Float64Array(RTA_FREQS.length);
    const n = acc.n;
    const sum = new Float64Array(RTA_FREQS.length);
    let frames = 0;
    for (let s = 0; s + n <= x.length; s += acc.hop) {
      acc.addFrame(x.subarray(s, s + n));
      fineCurveDb(acc.lastPower, acc.binHz, out);
      out.forEach((v, i) => (sum[i] += Math.pow(10, v / 10)));
      frames++;
    }
    sum.forEach((v, i) => (out[i] = 10 * Math.log10(v / frames)));
    const lt = acc.result().bandsDb[13];
    let k = 0;
    RTA_FREQS.forEach((f, i) => Math.abs(Math.log2(f / 1000)) < Math.abs(Math.log2(RTA_FREQS[k] / 1000)) && (k = i));
    expect(Math.abs(out[k] - lt)).toBeLessThan(1.5);
  });

  it("lit un WAV mono 16 bits et refuse le reste", () => {
    const sr = 32000;
    const n = 4;
    const buf = new ArrayBuffer(44 + 2 * n);
    const v = new DataView(buf);
    const str = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    str(0, "RIFF"); v.setUint32(4, 36 + 2 * n, true); str(8, "WAVE");
    str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, "data"); v.setUint32(40, 2 * n, true);
    [0, 16384, -32768, 32767].forEach((s, i) => v.setInt16(44 + 2 * i, s, true));
    const w = parseWav16(buf);
    expect(w.sampleRate).toBe(sr);
    expect(Array.from(w.samples)).toEqual([0, 0.5, -1, 32767 / 32768]);
    v.setUint16(22, 2, true);
    expect(() => parseWav16(buf)).toThrow();
  });
});
