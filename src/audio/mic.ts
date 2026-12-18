// Accès micro, repris de Holy Pitch! : traduit les erreurs navigateur en codes exploitables par l'UI.
// Leçon Holy Pitch! : tout traitement vocal coupé (écho, bruit, gain auto), y compris dans le repli.

export type MicErrorCode = "iframe" | "insecure" | "denied" | "system" | "notfound" | "busy" | "unknown";

export class MicError extends Error {
  constructor(
    public code: MicErrorCode,
    public detail = "",
  ) {
    super(code);
  }
}

export async function listInputs(): Promise<MediaDeviceInfo[]> {
  try {
    return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput");
  } catch {
    return [];
  }
}

/** Micro Bluetooth reconnu à son libellé : profil téléphone, bande étroite, inutilisable pour comparer un son. */
export function isBluetooth(label: string): boolean {
  return /bluetooth|airpods|buds|headset|hands-?free|\bbt\b|sco|mains libres/i.test(label);
}

const PROCESSING: MediaTrackConstraints = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
};

/** Ouvre le micro. À appeler pendant le geste utilisateur, juste après la création de l'AudioContext. */
export async function openMic(deviceId?: string): Promise<MediaStream> {
  const inIframe = window.self !== window.top;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    throw new MicError(inIframe ? "iframe" : "insecure");
  }
  const device: MediaTrackConstraints = deviceId ? { deviceId: { exact: deviceId } } : {};
  try {
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: { ...device, ...PROCESSING } });
    } catch (e) {
      const err = e as DOMException;
      if (err.name !== "OverconstrainedError" && err.name !== "TypeError") throw e;
      // Repli sans contrainte de périphérique, MAIS en gardant les trois contraintes de traitement :
      // sans elles, Chrome réactive annulation d'écho, réduction de bruit et gain automatique.
      return await navigator.mediaDevices.getUserMedia({ audio: { ...PROCESSING } });
    }
  } catch (e) {
    const err = e as DOMException;
    const detail = `${err.name}${err.message ? " : " + err.message : ""}`;
    if (inIframe && err.name === "NotAllowedError") throw new MicError("iframe", detail);
    if (err.name === "NotAllowedError" || err.name === "SecurityError") {
      throw new MicError(/system/i.test(err.message) ? "system" : "denied", detail);
    }
    if (err.name === "NotFoundError" || err.name === "OverconstrainedError") throw new MicError("notfound", detail);
    if (err.name === "NotReadableError" || err.name === "AbortError") throw new MicError("busy", detail);
    throw new MicError("unknown", detail);
  }
}

/** Ce que le navigateur a réellement appliqué (il peut ignorer la demande). */
export interface AppliedSettings {
  label: string;
  deviceId: string;
  echoCancellation: boolean | null;
  noiseSuppression: boolean | null;
  autoGainControl: boolean | null;
  sampleRate: number | null;
}

export function appliedSettings(stream: MediaStream): AppliedSettings {
  const t = stream.getAudioTracks()[0];
  const s = (t?.getSettings() ?? {}) as MediaTrackSettings;
  const b = (v: unknown) => (typeof v === "boolean" ? v : null);
  return {
    label: t?.label ?? "",
    deviceId: s.deviceId ?? "",
    echoCancellation: b(s.echoCancellation),
    noiseSuppression: b(s.noiseSuppression),
    autoGainControl: b(s.autoGainControl),
    sampleRate: typeof s.sampleRate === "number" ? s.sampleRate : null,
  };
}
