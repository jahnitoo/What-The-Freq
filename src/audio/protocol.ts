// Messages échangés entre le thread principal et le Web Worker d'analyse.
import type { Ltas } from "../dsp/analyzer";

export type ToWorker =
  /** Écoute du micro : le worklet envoie ses paquets d'échantillons sur `port`. */
  | { type: "live"; port: MessagePort; sampleRate: number; gateDb: number }
  | { type: "gate"; gateDb: number }
  | { type: "pause"; paused: boolean }
  | { type: "reset" }
  /** Analyse d'un extrait en mémoire (la référence). */
  | { type: "analyze"; id: number; samples: Float32Array; sampleRate: number }
  /** Fabrique et analyse un extrait de démonstration. */
  | { type: "demo"; id: number; demoId: string };

export type FromWorker =
  | { type: "level"; db: number }
  | { type: "live"; ltas: Ltas; instDb: number[] }
  | { type: "analyzed"; id: number; ltas: Ltas; samples?: Float32Array; sampleRate?: number }
  | { type: "error"; id: number; message: string };
