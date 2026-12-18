// Un seul AudioContext pour toute l'appli (micro et écoute de la référence).
// Leçon Holy Pitch! : il doit être créé DANS le gestionnaire du clic, avant tout await, puis relancé (resume) ;
// créé après une attente (autorisation du micro), il démarre en pause et tout reste muet.
let ctx: AudioContext | null = null;

export function audioContext(): AudioContext {
  if (!ctx || ctx.state === "closed") ctx = new AudioContext({ latencyHint: "interactive" });
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

/** Relance le contexte s'il a été suspendu (retour sur l'onglet). */
export function resumeAudio(): void {
  if (ctx?.state === "suspended") ctx.resume().catch(() => {});
}
