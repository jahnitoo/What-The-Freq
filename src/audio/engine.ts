// Écoute du micro : micro → AudioWorklet (capture brute) → Web Worker (spectre moyen, accordage).
// Repris de Tune That Drum MF, sans AnalyserNode : tout l'affichage vient du worker.
import workletUrl from "./capture.worklet.ts?worker&url";
import type { Ltas } from "../dsp/analyzer";
import { appliedSettings, MicError, openMic, type AppliedSettings } from "./mic";
import type { FromWorker, ToWorker } from "./protocol";

export interface EngineHandlers {
  onLive: (ltas: Ltas, instDb: number[]) => void;
  onLevel: (db: number) => void;
  onRta: (db: Float64Array) => void;
}

export class Engine {
  private stream: MediaStream | null = null;
  private worker: Worker | null = null;
  private node: AudioWorkletNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private mute: GainNode | null = null;
  settings: AppliedSettings | null = null;

  /** `ctx` doit avoir été créé dans le gestionnaire du clic (voir audioContext()). */
  async start(ctx: AudioContext, deviceId: string | undefined, gateDb: number, h: EngineHandlers): Promise<void> {
    try {
      this.stream = await openMic(deviceId);
      await ctx.resume().catch(() => {});
      this.settings = appliedSettings(this.stream);
      const source = ctx.createMediaStreamSource(this.stream);
      this.source = source;
      await ctx.audioWorklet.addModule(workletUrl);
      const node = new AudioWorkletNode(ctx, "capture", { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: "explicit" });
      this.node = node;
      const chan = new MessageChannel();
      node.port.postMessage({ type: "port", port: chan.port1 }, [chan.port1]);
      source.connect(node);
      // Une sortie muette garde le worklet dans le graphe actif sur tous les navigateurs.
      const mute = ctx.createGain();
      mute.gain.value = 0;
      node.connect(mute).connect(ctx.destination);
      this.mute = mute;

      const worker = new Worker(new URL("./dsp.worker.ts", import.meta.url), { type: "module" });
      this.worker = worker;
      worker.onmessage = (e: MessageEvent<FromWorker>) => {
        const m = e.data;
        if (m.type === "live") h.onLive(m.ltas, m.instDb);
        else if (m.type === "level") h.onLevel(m.db);
        else if (m.type === "rta") h.onRta(m.db);
      };
      const init: ToWorker = { type: "live", port: chan.port2, sampleRate: ctx.sampleRate, gateDb };
      worker.postMessage(init, [chan.port2]);
    } catch (e) {
      this.stop();
      if (e instanceof MicError) throw e;
      throw new MicError("unknown", String((e as Error)?.message ?? e));
    }
  }

  private send(m: ToWorker) {
    this.worker?.postMessage(m);
  }
  setGate(gateDb: number) {
    this.send({ type: "gate", gateDb });
  }
  setPaused(paused: boolean) {
    this.send({ type: "pause", paused });
  }
  setRta(on: boolean) {
    this.send({ type: "rta", on });
  }
  reset() {
    this.send({ type: "reset" });
  }

  stop(): void {
    this.worker?.terminate();
    this.node?.disconnect();
    this.source?.disconnect();
    this.mute?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.worker = null;
    this.node = null;
    this.source = null;
    this.mute = null;
    this.stream = null;
    this.settings = null;
  }
}
