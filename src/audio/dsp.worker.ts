// Web Worker d'analyse : spectre moyen du micro (flux) et de la référence (extrait en mémoire).
// Le thread de rendu (React, canvas) n'est jamais sur le chemin des échantillons.
import { analyzeBuffer, Framer, frameRmsDb, SpectrumAccumulator } from "../dsp/analyzer";
import { DEMO_RATE, DEMOS } from "../dsp/demo";
import type { FromWorker, ToWorker } from "./protocol";

let framer: Framer | null = null;
let lastPost = 0;
let lastLevel = 0;
let levelSum = 0;
let levelN = 0;

const post = (m: FromWorker, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  switch (m.type) {
    case "live": {
      framer = new Framer(new SpectrumAccumulator(m.sampleRate), m.gateDb);
      m.port.onmessage = (ev: MessageEvent<Float32Array>) => onSamples(ev.data);
      break;
    }
    case "gate":
      if (framer) framer.gateDb = m.gateDb;
      break;
    case "pause":
      if (framer) framer.paused = m.paused;
      break;
    case "reset":
      framer?.acc.reset();
      postLive();
      break;
    case "analyze":
      try {
        post({ type: "analyzed", id: m.id, ltas: analyzeBuffer(m.samples, m.sampleRate) });
      } catch (err) {
        post({ type: "error", id: m.id, message: String(err) });
      }
      break;
    case "demo": {
      const def = DEMOS.find((d) => d.id === m.demoId);
      if (!def) {
        post({ type: "error", id: m.id, message: `Démo inconnue : ${m.demoId}` });
        break;
      }
      const samples = def.render(DEMO_RATE);
      const ltas = analyzeBuffer(samples, DEMO_RATE);
      post({ type: "analyzed", id: m.id, ltas, samples, sampleRate: DEMO_RATE }, [samples.buffer]);
      break;
    }
  }
};

function postLive() {
  if (!framer) return;
  post({ type: "live", ltas: framer.acc.result(), instDb: framer.acc.instantDb() });
}

function onSamples(block: Float32Array) {
  if (!framer) return;
  const kept = framer.push(block);
  const now = performance.now();
  // Courbes envoyées 4 fois par seconde au plus, et seulement si une trame a été retenue.
  if (kept > 0 && now - lastPost > 250) {
    postLive();
    lastPost = now;
  }
  // Vumètre ~10 fois par seconde.
  levelSum += Math.pow(10, frameRmsDb(block) / 10);
  levelN++;
  if (now - lastLevel > 100) {
    post({ type: "level", db: 10 * Math.log10(levelSum / levelN + 1e-30) });
    levelSum = 0;
    levelN = 0;
    lastLevel = now;
  }
}
