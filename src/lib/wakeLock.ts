// Garde l'écran allumé pendant une séance (API Screen Wake Lock).
// Sans ça, Android éteint l'écran, met la page en pause et coupe le micro.
import { useEffect, useState } from "react";

export type WakeState = "on" | "off" | "unsupported";

interface Sentinel {
  release: () => Promise<void>;
  addEventListener: (type: "release", fn: () => void) => void;
}

export function useWakeLock(active: boolean): WakeState {
  const supported = typeof navigator !== "undefined" && "wakeLock" in navigator;
  const [state, setState] = useState<WakeState>(supported ? "off" : "unsupported");

  useEffect(() => {
    if (!supported || !active) return;
    let sentinel: Sentinel | null = null;
    let cancelled = false;

    const acquire = async () => {
      // Le navigateur refuse si la page n'est pas visible : on retentera au retour sur l'onglet.
      if (document.visibilityState !== "visible" || sentinel) return;
      try {
        const s = (await (navigator as unknown as { wakeLock: { request: (t: "screen") => Promise<Sentinel> } }).wakeLock.request(
          "screen",
        )) as Sentinel;
        if (cancelled) {
          s.release().catch(() => {});
          return;
        }
        sentinel = s;
        setState("on");
        // Relâché par le système (changement d'onglet, économie d'énergie) : on le note.
        s.addEventListener("release", () => {
          sentinel = null;
          if (!cancelled) setState("off");
        });
      } catch {
        setState("off");
      }
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") acquire();
    };

    acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      sentinel?.release().catch(() => {});
      sentinel = null;
      setState("off");
    };
  }, [active, supported]);

  return state;
}
