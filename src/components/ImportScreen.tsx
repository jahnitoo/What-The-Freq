// Écran plein d'import : choix du passage (début, durée) dans le fichier décodé, écoute, validation.
// Un seul extrait à la fois : il remplace le précédent et reste dans le téléphone (IndexedDB).
import { useEffect, useMemo, useRef, useState } from "react";
import type { Decoded } from "../audio/decode";
import { SafeSlider } from "./SafeSlider";

export const LENGTHS = [10, 20, 30];

interface Props {
  name: string;
  decoded: Decoded;
  initialStart: number;
  initialLen: number;
  busy: boolean;
  playing: boolean;
  onPlay: (start: number, len: number) => void;
  onStop: () => void;
  onValidate: (start: number, len: number) => void;
  onCancel: () => void;
}

const fmtS = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function ImportScreen({ name, decoded, initialStart, initialLen, busy, playing, onPlay, onStop, onValidate, onCancel }: Props) {
  const dur = decoded.duration;
  const [len, setLen] = useState(initialLen);
  const [start, setStart] = useState(initialStart);
  const maxStart = Math.max(0, Math.floor((dur - len) * 2) / 2);
  const s = Math.min(start, maxStart);
  const effLen = Math.min(len, dur);

  // Arrêter l'écoute quand le passage change : on réécoute le nouveau.
  useEffect(() => {
    if (playing) onStop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, len]);

  return (
    <div className="imp" role="dialog" aria-label="Importer un extrait">
      <div className="imp-hdr">
        <button className="pill" onClick={onCancel}>
          Retour
        </button>
        <span className="imp-title">Importer un extrait</span>
      </div>
      <div className="imp-name" title={name}>
        {name}
      </div>
      <div className="imp-sub">Durée du fichier : {fmtS(dur)}</div>
      <Wave samples={decoded.samples} duration={dur} start={s} len={effLen} />
      <div className="set">
        <div className="set-head">
          <span>Début du passage</span>
          <span className="set-val">
            {fmtS(s)} → {fmtS(s + effLen)}
          </span>
        </div>
        {maxStart > 0 ? (
          <SafeSlider value={s} min={0} max={maxStart} step={0.5} onChange={setStart} ariaLabel="Début du passage" valueText={`${s} s`} />
        ) : (
          <div className="set-note">Le fichier est plus court que le passage : il est pris en entier.</div>
        )}
      </div>
      <div className="set">
        <div className="set-head">
          <span>Durée du passage</span>
        </div>
        <div className="pills">
          {LENGTHS.map((l) => (
            <button key={l} className={`pill${l === len ? " on" : ""}`} disabled={l > dur && l !== LENGTHS[0]} onClick={() => setLen(l)}>
              {l} s
            </button>
          ))}
        </div>
      </div>
      <p className="imp-hint">
        Choisissez un passage où l’instrument joue sans interruption. Un seul extrait à la fois : il remplace le précédent et reste dans ce
        téléphone.
      </p>
      <div className="imp-actions">
        <button className="pill imp-listen" onClick={() => (playing ? onStop() : onPlay(s, effLen))} disabled={busy}>
          {playing ? "Arrêter l’écoute" : "Écouter le passage"}
        </button>
        <button className="primary" onClick={() => onValidate(s, effLen)} disabled={busy}>
          {busy ? "Analyse…" : "Valider"}
        </button>
      </div>
    </div>
  );
}

/** Vue d'ensemble du fichier (enveloppe min / max) avec le passage choisi en ambre. */
function Wave({ samples, duration, start, len }: { samples: Float32Array; duration: number; start: number; len: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const W = 360;
  const H = 64;
  const env = useMemo(() => {
    const cols = W;
    const step = Math.max(1, Math.floor(samples.length / cols));
    const out = new Float32Array(cols);
    for (let c = 0; c < cols; c++) {
      let m = 0;
      const a = c * step;
      for (let i = a; i < Math.min(samples.length, a + step); i += 4) m = Math.max(m, Math.abs(samples[i]));
      out[c] = m;
    }
    const peak = Math.max(1e-6, ...out);
    return out.map((v) => v / peak);
  }, [samples]);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = W * dpr;
    c.height = H * dpr;
    const g = c.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const a = (start / duration) * W;
    const b = ((start + len) / duration) * W;
    g.fillStyle = "rgba(255, 176, 59, 0.14)";
    g.fillRect(a, 0, b - a, H);
    for (let i = 0; i < W; i++) {
      const h = Math.max(1, env[i] * (H - 6));
      g.fillStyle = i >= a && i <= b ? "#ffb03b" : "#3a4658";
      g.fillRect(i, (H - h) / 2, 1, h);
    }
  }, [env, start, len, duration]);
  return <canvas className="imp-wave well" ref={ref} style={{ width: "100%", height: H }} aria-hidden="true" />;
}
