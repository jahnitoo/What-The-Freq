// Préférences dans localStorage, clé versionnée. Lecture dans un try/catch, fusion avec les défauts,
// bornage de chaque valeur lue. Changer une valeur par défaut = migration explicite (defaultsVersion).
import type { HighCut, LowCut } from "../dsp/compare";

export const PREFS_KEY = "whatthefreq.prefs.v1";

export interface Prefs {
  /** Référence choisie : identifiant de démo, ou "import" pour l'extrait importé. */
  refId: string;
  lowCut: LowCut;
  highCut: HighCut;
  /** Seuil d'écoute du micro (dBFS) : en dessous, le son est ignoré (silence, bruit de la pièce). */
  gateDb: number;
  keepAwake: boolean;
  /** Courbe fine en direct (RTA) superposée au graphique. */
  rta: boolean;
  deviceId: string;
  defaultsVersion: number;
}

export const DEFAULTS: Prefs = {
  refId: "demo-poppunk",
  lowCut: 100,
  highCut: 8000,
  gateDb: -50,
  keepAwake: true,
  rta: true,
  deviceId: "",
  defaultsVersion: 1,
};

export const GATE_MIN = -70;
export const GATE_MAX = -30;

const pick = <T,>(v: unknown, allowed: readonly T[], d: T): T => (allowed.includes(v as T) ? (v as T) : d);

export function sanitize(raw: unknown): Prefs {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const gate = typeof r.gateDb === "number" && Number.isFinite(r.gateDb) ? Math.round(r.gateDb) : DEFAULTS.gateDb;
  return {
    refId: typeof r.refId === "string" && r.refId ? r.refId : DEFAULTS.refId,
    lowCut: pick(r.lowCut, [0, 100, 150] as const, DEFAULTS.lowCut),
    highCut: pick(r.highCut, [0, 8000] as const, DEFAULTS.highCut),
    gateDb: Math.max(GATE_MIN, Math.min(GATE_MAX, gate)),
    keepAwake: typeof r.keepAwake === "boolean" ? r.keepAwake : DEFAULTS.keepAwake,
    rta: typeof r.rta === "boolean" ? r.rta : DEFAULTS.rta,
    deviceId: typeof r.deviceId === "string" ? r.deviceId : "",
    defaultsVersion: DEFAULTS.defaultsVersion,
  };
}

export function loadPrefs(): Prefs {
  try {
    return sanitize(JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null"));
  } catch {
    return { ...DEFAULTS };
  }
}

export function savePrefs(p: Prefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {
    /* stockage plein ou interdit : tant pis, on garde la session */
  }
}
