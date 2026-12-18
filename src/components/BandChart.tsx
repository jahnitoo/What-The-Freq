// Graphique de comparaison : spectre moyen de la référence (ambre) et le vôtre (cyan), par tiers d'octave,
// axe des fréquences logarithmique. Votre courbe est alignée en niveau sur la référence (on compare des formes).
// La zone hors comparaison (coupe-bas, coupe-haut) est assombrie. Canvas 2D, redessiné à chaque mise à jour
// des données (4 fois par seconde au plus), pas de boucle d'animation.
import { useEffect, useRef, useState } from "react";
import { RTA_FREQS } from "../dsp/analyzer";
import { BANDS, NB } from "../dsp/bands";
import type { Comparison } from "../dsp/compare";

const F_MIN = 40;
const F_MAX = 20000;
const RANGE_DB = 48;
const AXIS_H = 16;
const AMBER = "#ffb03b";
const CYAN = "#46d2ff";
const TICKS = [50, 100, 200, 500, 1000, 2000, 5000, 10000];

interface Props {
  refDb: number[] | null;
  userDb: number[] | null;
  instDb: number[] | null;
  cmp: Comparison | null;
  inCut: boolean[];
  /** Courbe fine en direct (RTA), aux fréquences RTA_FREQS, coupures déjà appliquées. */
  rtaDb: number[] | null;
  height: number;
}

export function BandChart({ refDb, userDb, instDb, cmp, inCut, rtaDb, height }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  // Calage du RTA sur la référence, lissé pour que la courbe ne saute pas.
  const rtaShift = useRef<number | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = canvas.current;
    if (!c || width === 0) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(width * dpr);
    c.height = Math.round(height * dpr);
    const g = c.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, width, height);
    const plotH = height - AXIS_H;
    const x = (f: number) => (Math.log(f / F_MIN) / Math.log(F_MAX / F_MIN)) * width;

    // Zones hors comparaison.
    const first = inCut.indexOf(true);
    const last = inCut.lastIndexOf(true);
    g.fillStyle = "rgba(0, 0, 0, 0.5)";
    if (first > 0) g.fillRect(0, 0, x(BANDS[first].lo), plotH);
    if (last >= 0 && last < NB - 1) g.fillRect(x(BANDS[last].hi), 0, width - x(BANDS[last].hi), plotH);

    // Grille et graduations.
    g.strokeStyle = "rgba(132, 148, 168, 0.16)";
    g.lineWidth = 1;
    g.font = "500 10px 'JetBrains Mono', monospace";
    g.fillStyle = "#8494a8";
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (const f of TICKS) {
      const px = Math.round(x(f)) + 0.5;
      g.beginPath();
      g.moveTo(px, 0);
      g.lineTo(px, plotH);
      g.stroke();
      g.fillText(f >= 1000 ? `${f / 1000}k` : String(f), px, plotH + AXIS_H / 2);
    }
    for (let d = 12; d < RANGE_DB; d += 12) {
      const py = Math.round((d / RANGE_DB) * plotH) + 0.5;
      g.beginPath();
      g.moveTo(0, py);
      g.lineTo(width, py);
      g.stroke();
    }
    if (!refDb) return;

    const top = Math.max(...refDb) + 6;
    const y = (v: number) => Math.max(0, Math.min(plotH, ((top - v) / RANGE_DB) * plotH));
    const offset = cmp?.offset ?? 0;
    const pts = (db: number[], shift: number) => BANDS.map((b, i) => [x(b.center), y(db[i] - shift)] as const);
    const line = (p: ReadonlyArray<readonly [number, number]>, color: string, w: number, alpha = 1, dash: number[] = []) => {
      g.save();
      g.globalAlpha = alpha;
      g.strokeStyle = color;
      g.lineWidth = w;
      g.lineJoin = "round";
      g.setLineDash(dash);
      g.beginPath();
      p.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
      g.stroke();
      g.restore();
    };

    const rp = pts(refDb, 0);
    if (rtaDb) {
      const d: number[] = [];
      BANDS.forEach((b, i) => {
        if (!inCut[i]) return;
        const k = nearest(b.center);
        if (rtaDb[k] > -150) d.push(rtaDb[k] - refDb[i]);
      });
      if (d.length) {
        d.sort((p, q) => p - q);
        const s = d[d.length >> 1];
        rtaShift.current = rtaShift.current === null ? s : rtaShift.current + 0.25 * (s - rtaShift.current);
        const sh = rtaShift.current;
        g.save();
        g.beginPath();
        g.moveTo(x(RTA_FREQS[0]), plotH);
        RTA_FREQS.forEach((f, k) => g.lineTo(x(f), y(rtaDb[k] - sh)));
        g.lineTo(x(RTA_FREQS[RTA_FREQS.length - 1]), plotH);
        g.closePath();
        g.fillStyle = "rgba(70, 210, 255, 0.16)";
        g.fill();
        g.globalAlpha = 0.7;
        g.strokeStyle = CYAN;
        g.lineWidth = 1;
        g.beginPath();
        RTA_FREQS.forEach((f, k) => (k ? g.lineTo(x(f), y(rtaDb[k] - sh)) : g.moveTo(x(f), y(rtaDb[k] - sh))));
        g.stroke();
        g.restore();
      }
    } else rtaShift.current = null;
    if (userDb) {
      const up = pts(userDb, offset);
      // Écart rempli entre les deux courbes, bande par bande comparée.
      g.fillStyle = "rgba(70, 210, 255, 0.14)";
      g.beginPath();
      for (let i = 0; i < NB - 1; i++) {
        if (!(cmp?.used[i] && cmp?.used[i + 1])) continue;
        g.moveTo(rp[i][0], rp[i][1]);
        g.lineTo(rp[i + 1][0], rp[i + 1][1]);
        g.lineTo(up[i + 1][0], up[i + 1][1]);
        g.lineTo(up[i][0], up[i][1]);
        g.closePath();
      }
      g.fill();
      if (instDb) line(pts(instDb, offset + medianShift(instDb, userDb)), CYAN, 1, 0.45, [3, 3]);
      line(up, CYAN, 2.5);
    }
    line(rp, AMBER, 2.5);
    g.fillStyle = AMBER;
    for (const [px, py] of rp) {
      g.beginPath();
      g.arc(px, py, 2, 0, 2 * Math.PI);
      g.fill();
    }
  }, [width, height, refDb, userDb, instDb, cmp, inCut, rtaDb]);

  return (
    <div className="chart" ref={wrap} style={{ height }}>
      <canvas
        ref={canvas}
        style={{ width: "100%", height }}
        data-ref={refDb ? "1" : "0"}
        data-user={userDb ? "1" : "0"}
        data-rta={rtaDb ? "1" : "0"}
        data-offset={cmp ? cmp.offset.toFixed(1) : ""}
        aria-label="Spectre de la référence et le vôtre, par tiers d'octave"
        role="img"
      />
    </div>
  );
}

/** Décalage médian entre la courbe récente et la moyenne : la courbe récente est calée sur la moyenne. */
function medianShift(a: number[], b: number[]): number {
  const d = a.map((v, i) => v - b[i]).sort((p, q) => p - q);
  return d[d.length >> 1];
}

function nearest(f: number): number {
  let best = 0;
  for (let k = 1; k < RTA_FREQS.length; k++) if (Math.abs(Math.log(RTA_FREQS[k] / f)) < Math.abs(Math.log(RTA_FREQS[best] / f))) best = k;
  return best;
}
