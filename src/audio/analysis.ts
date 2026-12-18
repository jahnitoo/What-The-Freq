// Analyse des références (extraits en mémoire, démos) dans un Web Worker dédié, par requête / réponse.
import type { Ltas } from "../dsp/analyzer";
import type { FromWorker, ToWorker } from "./protocol";

export interface Analyzed {
  ltas: Ltas;
  samples: Float32Array;
  sampleRate: number;
}

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, { resolve: (m: FromWorker) => void; reject: (e: Error) => void }>();

function get(): Worker {
  if (!worker) {
    worker = new Worker(new URL("./dsp.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      if (m.type !== "analyzed" && m.type !== "error") return;
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.type === "error") p.reject(new Error(m.message));
      else p.resolve(m);
    };
  }
  return worker;
}

function request(m: ToWorker & { id: number }): Promise<FromWorker> {
  return new Promise((resolve, reject) => {
    pending.set(m.id, { resolve, reject });
    get().postMessage(m);
  });
}

/** Spectre moyen d'un extrait (copié vers le worker, l'original reste utilisable). */
export async function analyzeSamples(samples: Float32Array, sampleRate: number): Promise<Ltas> {
  const m = await request({ type: "analyze", id: nextId++, samples, sampleRate });
  return (m as Extract<FromWorker, { type: "analyzed" }>).ltas;
}

/** Fabrique une démo et l'analyse, hors du thread de rendu. */
export async function renderDemo(demoId: string): Promise<Analyzed> {
  const m = (await request({ type: "demo", id: nextId++, demoId })) as Extract<FromWorker, { type: "analyzed" }>;
  return { ltas: m.ltas, samples: m.samples!, sampleRate: m.sampleRate! };
}
