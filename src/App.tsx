import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { analyzeSamples, renderDemo } from "./audio/analysis";
import { audioContext, resumeAudio } from "./audio/ctx";
import { decodeFile, type Decoded } from "./audio/decode";
import { Engine } from "./audio/engine";
import { isBluetooth, listInputs, MicError, type AppliedSettings } from "./audio/mic";
import { Player } from "./audio/player";
import { BandChart } from "./components/BandChart";
import { ImportScreen, LENGTHS } from "./components/ImportScreen";
import { SafeSlider } from "./components/SafeSlider";
import { RTA_FREQS, type Ltas } from "./dsp/analyzer";
import { advice, applyCuts, compare, cutMask, cutPowerGain, cutWeightsDb, type HighCut, type LowCut, type Verdict } from "./dsp/compare";
import { DEMOS } from "./dsp/demo";
import { cutSegment, loudestStart } from "./dsp/segment";
import { tuningDelta } from "./dsp/tuning";
import { MIC_HELP } from "./lib/micHelp";
import { GATE_MAX, GATE_MIN, loadPrefs, savePrefs, type Prefs } from "./lib/prefs";
import { ANALYSIS_VERSION, deleteClip, loadClip, saveClip, type StoredClip } from "./lib/store";
import { useWakeLock } from "./lib/wakeLock";

/** Durée de jeu minimale avant d'afficher un verdict (s). */
const MIN_SECONDS = 3;
const TUNING_MIN_CONF = 0.35;
const TUNING_SAME_C = 5;
const CHART_H = 196;
const IMPORT_ID = "import";
const TEST = typeof location !== "undefined" && new URLSearchParams(location.search).has("test");

interface RefSound {
  id: string;
  name: string;
  desc: string;
  samples: Float32Array;
  sampleRate: number;
  ltas: Ltas;
}

interface Live {
  ltas: Ltas;
  instDb: number[];
}

type MicState = "off" | "starting" | "on";

const fmtSec = (s: number) => `${s.toFixed(1).replace(".", ",")} s`;
const fmtC = (c: number) => `${c >= 0 ? "+" : "−"}${Math.abs(Math.round(c))} c`;
const fmtDb = (d: number) => {
  const r = Math.round(d);
  return r === 0 ? "0" : `${r > 0 ? "+" : "−"}${Math.abs(r)}`;
};
const scoreVerdict = (s: number): Verdict => (s >= 80 ? "good" : s >= 50 ? "warn" : "bad");

export function App() {
  const [prefs, setPrefsState] = useState<Prefs>(loadPrefs);
  const setPrefs = useCallback((p: Partial<Prefs>) => {
    setPrefsState((old) => {
      const next = { ...old, ...p };
      savePrefs(next);
      return next;
    });
  }, []);

  // ---------- Références : démos (fabriquées à la demande) et extrait importé ----------
  const [clip, setClip] = useState<StoredClip | null>(null);
  const [clipLoaded, setClipLoaded] = useState(false);
  const [ref, setRef] = useState<RefSound | null>(null);
  const [refError, setRefError] = useState("");
  const demoCache = useRef(new Map<string, RefSound>());

  useEffect(() => {
    loadClip().then(async (c) => {
      if (c && c.analysisVersion !== ANALYSIS_VERSION) {
        c.ltas = await analyzeSamples(c.samples, c.sampleRate);
        c.analysisVersion = ANALYSIS_VERSION;
        saveClip(c).catch(() => {});
      }
      setClip(c);
      setClipLoaded(true);
    });
  }, []);

  const refList = useMemo(
    () => [
      ...DEMOS.map((d) => ({ id: d.id, name: d.name, desc: d.desc })),
      ...(clip ? [{ id: IMPORT_ID, name: clip.name, desc: `Mon extrait, ${Math.round(clip.samples.length / clip.sampleRate)} s` }] : []),
    ],
    [clip],
  );
  const refId = refList.some((r) => r.id === prefs.refId) ? prefs.refId : clipLoaded ? DEMOS[0].id : prefs.refId;

  useEffect(() => {
    if (!clipLoaded && refId === IMPORT_ID) return;
    let cancelled = false;
    setRefError("");
    if (refId === IMPORT_ID && clip) {
      setRef({ id: IMPORT_ID, name: clip.name, desc: "Mon extrait", samples: clip.samples, sampleRate: clip.sampleRate, ltas: clip.ltas });
      return;
    }
    const def = DEMOS.find((d) => d.id === refId) ?? DEMOS[0];
    const cached = demoCache.current.get(def.id);
    if (cached) {
      setRef(cached);
      return;
    }
    setRef(null);
    renderDemo(def.id)
      .then((a) => {
        const r = { id: def.id, name: def.name, desc: def.desc, ...a };
        demoCache.current.set(def.id, r);
        if (!cancelled) setRef(r);
      })
      .catch((e) => !cancelled && setRefError(String(e?.message ?? e)));
    return () => {
      cancelled = true;
    };
  }, [refId, clip, clipLoaded]);

  const stepRef = (dir: number) => {
    const i = refList.findIndex((r) => r.id === refId);
    const next = refList[(i + dir + refList.length) % refList.length];
    setPrefs({ refId: next.id });
  };

  // ---------- Écoute de la référence ----------
  const player = useRef(new Player());
  const [playing, setPlaying] = useState<"" | "ref" | "import">("");
  const stopPlay = useCallback(() => {
    player.current.stop();
    setPlaying("");
  }, []);
  const playRef = () => {
    if (!ref) return;
    if (playing === "ref") return stopPlay();
    const ctx = audioContext();
    player.current.play(ctx, ref.samples, ref.sampleRate, prefs.lowCut, prefs.highCut, () => setPlaying(""));
    setPlaying("ref");
  };
  useEffect(() => player.current.setCuts(prefs.lowCut, prefs.highCut), [prefs.lowCut, prefs.highCut]);
  useEffect(() => {
    if (playing === "ref") stopPlay();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref?.id]);

  // ---------- Micro ----------
  const engine = useRef(new Engine());
  const [mic, setMic] = useState<MicState>("off");
  const [micError, setMicError] = useState<MicError | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [level, setLevel] = useState(-100);
  const [recording, setRecording] = useState(false);
  const [rtaRaw, setRtaRaw] = useState<Float64Array | null>(null);
  const [settings, setSettings] = useState<AppliedSettings | null>(null);
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  const wake = useWakeLock(prefs.keepAwake && mic === "on");

  const startMic = async (): Promise<boolean> => {
    setMicError(null);
    setMic("starting");
    const ctx = audioContext(); // dans le clic, avant tout await
    try {
      await engine.current.start(ctx, prefs.deviceId || undefined, prefs.gateDb, {
        onLive: (ltas, instDb) => setLive({ ltas, instDb }),
        onLevel: setLevel,
        onRta: setRtaRaw,
      });
      engine.current.setRta(prefs.rta);
      engine.current.setPaused(true);
      setSettings(engine.current.settings);
      setMic("on");
      setInputs(await listInputs());
      return true;
    } catch (e) {
      setMicError(e instanceof MicError ? e : new MicError("unknown", String(e)));
      setMic("off");
      return false;
    }
  };
  const stopMic = () => {
    engine.current.stop();
    setMic("off");
    setRecording(false);
    setLevel(-100);
    setRtaRaw(null);
  };
  const toggleRecord = async () => {
    if (recording) return setRecording(false);
    if (mic === "off" && !(await startMic())) return;
    if (playing) stopPlay();
    setRecording(true);
  };
  const resetLive = () => {
    engine.current.reset();
    setLive(null);
  };
  useEffect(() => engine.current.setGate(prefs.gateDb), [prefs.gateDb]);
  // Pas d'analyse pendant que la référence joue : le micro l'entendrait.
  // L'analyse n'accumule que pendant l'enregistrement.
  useEffect(() => engine.current.setPaused(!recording || playing !== ""), [recording, playing, mic]);
  useEffect(() => {
    engine.current.setRta(prefs.rta);
    if (!prefs.rta) setRtaRaw(null);
  }, [prefs.rta]);
  useEffect(() => {
    const onVis = () => document.visibilityState === "visible" && resumeAudio();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      engine.current.stop();
      player.current.stop();
    };
  }, []);

  // ---------- Import ----------
  const fileInput = useRef<HTMLInputElement>(null);
  const [imp, setImp] = useState<{ name: string; decoded: Decoded; start: number; len: number } | null>(null);
  const [impBusy, setImpBusy] = useState(false);
  const [impError, setImpError] = useState("");
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setImpError("");
    setImpBusy(true);
    try {
      const decoded = await decodeFile(f);
      const len = decoded.duration >= LENGTHS[1] ? LENGTHS[1] : LENGTHS[0];
      const start = loudestStart(decoded.samples, decoded.sampleRate, Math.min(len, decoded.duration));
      setImp({ name: f.name.replace(/\.[^.]+$/, ""), decoded, start, len });
      history.pushState({ screen: "import" }, "", "#import");
    } catch (e) {
      setImpError(String((e as Error)?.message ?? e));
    } finally {
      setImpBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };
  const closeImport = useCallback(() => {
    if (playing === "import") stopPlay();
    setImp(null);
  }, [playing, stopPlay]);
  const cancelImport = () => {
    if (location.hash === "#import") history.back();
    else closeImport();
  };
  useEffect(() => {
    const onPop = () => closeImport();
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [closeImport]);
  const playImport = (start: number, len: number) => {
    if (!imp) return;
    const ctx = audioContext();
    const seg = cutSegment(imp.decoded.samples, imp.decoded.sampleRate, start, len);
    player.current.play(ctx, seg, imp.decoded.sampleRate, 0, 0, () => setPlaying(""));
    setPlaying("import");
  };
  const validateImport = async (start: number, len: number) => {
    if (!imp) return;
    setImpBusy(true);
    try {
      const samples = cutSegment(imp.decoded.samples, imp.decoded.sampleRate, start, len);
      const ltas = await analyzeSamples(samples, imp.decoded.sampleRate);
      const c: StoredClip = { name: imp.name, sampleRate: imp.decoded.sampleRate, samples, start, importedAt: Date.now(), ltas, analysisVersion: ANALYSIS_VERSION };
      await saveClip(c).catch(() => setImpError("Extrait utilisable maintenant, mais pas enregistré dans le téléphone (stockage refusé)."));
      setClip(c);
      setPrefs({ refId: IMPORT_ID });
      cancelImport();
    } catch (e) {
      setImpError(String((e as Error)?.message ?? e));
    } finally {
      setImpBusy(false);
    }
  };
  const removeClip = async () => {
    await deleteClip().catch(() => {});
    setClip(null);
    if (prefs.refId === IMPORT_ID) setPrefs({ refId: DEMOS[0].id });
  };

  // ---------- Comparaison ----------
  const inCut = useMemo(() => cutMask(prefs.lowCut, prefs.highCut), [prefs.lowCut, prefs.highCut]);
  // Coupures appliquées pour de vrai aux deux spectres (Butterworth ordre 4, comme à l'écoute) :
  // pour un spectre moyen, filtrer le signal revient à ajouter le gain du filtre à chaque bande.
  const cutW = useMemo(() => cutWeightsDb(prefs.lowCut, prefs.highCut), [prefs.lowCut, prefs.highCut]);
  const rtaW = useMemo(() => RTA_FREQS.map((f) => 10 * Math.log10(cutPowerGain(f, prefs.lowCut, prefs.highCut) + 1e-30)), [prefs.lowCut, prefs.highCut]);
  const refDb = useMemo(() => (ref ? applyCuts(ref.ltas.bandsDb, cutW) : null), [ref, cutW]);
  const userDb = useMemo(() => (live ? applyCuts(live.ltas.bandsDb, cutW) : null), [live, cutW]);
  const instDb = useMemo(() => (live ? applyCuts(live.instDb, cutW) : null), [live, cutW]);
  const rtaDb = useMemo(() => (prefs.rta && rtaRaw && mic === "on" ? Array.from(rtaRaw, (v, k) => v + rtaW[k]) : null), [prefs.rta, rtaRaw, rtaW, mic]);
  const seconds = live?.ltas.seconds ?? 0;
  const ready = !!refDb && !!userDb && seconds >= MIN_SECONDS;
  const cmp = useMemo(() => (ready ? compare(refDb!, userDb!, prefs.lowCut, prefs.highCut) : null), [ready, refDb, userDb, prefs.lowCut, prefs.highCut]);
  const refTuning = ref?.ltas.tuning && ref.ltas.tuning.confidence >= TUNING_MIN_CONF ? ref.ltas.tuning.cents : null;
  const userTuning = ready && live!.ltas.tuning && live!.ltas.tuning.confidence >= TUNING_MIN_CONF ? live!.ltas.tuning.cents : null;
  const tDelta = refTuning !== null && userTuning !== null ? tuningDelta(refTuning, userTuning) : null;

  let message: string;
  if (!ref) message = refError || "Préparation de la référence…";
  else if (playing === "ref") message = "Écoute de la référence : l’analyse du micro est en pause.";
  else if (!recording) message = live ? "Enregistrement arrêté. Reprenez pour continuer la même prise, ou « Effacer »." : mic === "on" ? "Micro ouvert : le RTA montre ce qu’il entend. Touchez « Enregistrer mon son » pour comparer." : "Touchez « Enregistrer mon son », puis jouez le même passage.";
  else if (!ready) message = `Jouez le passage : ${fmtSec(seconds)} sur ${MIN_SECONDS} s minimum.`;
  else message = cmp?.worst ? advice(cmp.worst) : "Ambiance proche de la référence sur toute la zone comparée.";

  // Accès pour les tests de bout en bout : le faux micro rejoue la référence.
  useEffect(() => {
    if (TEST) (window as unknown as { __wtf: unknown }).__wtf = { ref: () => (ref ? { samples: ref.samples, sampleRate: ref.sampleRate } : null) };
  }, [ref]);

  const curRef = refList.find((r) => r.id === refId);
  const bt = settings && isBluetooth(settings.label);
  const gatePct = Math.max(0, Math.min(100, ((level - -80) / 80) * 100));
  const gateMark = ((prefs.gateDb - -80) / 80) * 100;

  return (
    <div className="app">
      <header className="hdr">
        <div className="brand">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path d="M3 18V12M7 18V7M11 18V10M15 18V5M19 18V9" fill="none" stroke="var(--accent)" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M2 14c3-6 6-8 10-5s7 1 10-4" fill="none" stroke="var(--voice)" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <span>What The Freq</span>
        </div>
        <span className="hdr-version" data-testid="version">
          v{__APP_VERSION__}
          <br />
          {__BUILD_DATE__} · {__COMMIT__}
        </span>
      </header>

      <section className="refsel" aria-label="Référence">
        <button className="arrow" onClick={() => stepRef(-1)} aria-label="Référence précédente">
          ◀
        </button>
        <div className="refsel-name">
          <span className="refsel-main" data-testid="ref-name">
            {curRef?.name ?? "…"}
          </span>
          <span className="refsel-sub">
            {curRef?.desc ?? ""}
            {ref ? ` · ${refTuning === null ? "accordage ?" : `La 440 ${fmtC(refTuning)}`}` : ""}
          </span>
        </div>
        <button className="arrow" onClick={() => stepRef(1)} aria-label="Référence suivante">
          ▶
        </button>
        <button className="pill refsel-import" onClick={() => fileInput.current?.click()} disabled={impBusy}>
          {impBusy && !imp ? "Lecture…" : "Importer"}
        </button>
        <input ref={fileInput} type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac" hidden data-testid="file" onChange={(e) => onFile(e.target.files?.[0])} />
      </section>

      <section className="well chart-well">
        <div className="legend">
          <span className="lg-ref">Référence</span>
          <span className="lg-you">Vous</span>
          <button className={`lg-rta${prefs.rta ? " on" : ""}`} onClick={() => setPrefs({ rta: !prefs.rta })} aria-pressed={prefs.rta} data-testid="rta">
            RTA
          </button>
          <span className="lg-time" data-testid="seconds">
            {live ? fmtSec(seconds) : ""}
          </span>
        </div>
        <BandChart refDb={refDb} userDb={userDb && seconds > 0 ? userDb : null} instDb={recording ? instDb : null} cmp={cmp} inCut={inCut} rtaDb={rtaDb} height={CHART_H} />
      </section>

      <section className="zones" aria-label="Écart par zone">
        {(cmp?.zones ?? []).length
          ? cmp!.zones.map((z) => (
              <div key={z.zone.id} className={`zone ${z.verdict ?? "off"}`} data-zone={z.zone.id} data-db={z.db === null ? "" : z.db.toFixed(1)}>
                <span className="zone-name">{z.zone.short}</span>
                <span className="zone-val">{z.db === null ? "—" : fmtDb(z.db)}</span>
              </div>
            ))
          : ["Graves", "Bas-méd.", "Médiums", "Haut-méd.", "Aigus"].map((n) => (
              <div key={n} className="zone off">
                <span className="zone-name">{n}</span>
                <span className="zone-val">—</span>
              </div>
            ))}
      </section>

      <section className="ro">
        <div className={`ro-score ${cmp ? scoreVerdict(cmp.score) : ""}`}>
          <span className="ro-label">Proximité</span>
          <span className="ro-big" data-testid="score">
            {cmp ? `${cmp.score} %` : "— %"}
          </span>
        </div>
        <div className="ro-tune">
          <span className="ro-label">Accordage</span>
          <span className="ro-tune-line">
            Vous <b data-testid="user-tuning">{userTuning === null ? "—" : fmtC(userTuning)}</b>
          </span>
          <span className={`ro-tune-verdict ${tDelta === null ? "" : Math.abs(tDelta) <= TUNING_SAME_C ? "good" : "warn"}`} data-testid="tuning">
            {tDelta === null ? "—" : Math.abs(tDelta) <= TUNING_SAME_C ? "Même accordage" : tDelta < 0 ? `Montez de ${Math.round(-tDelta)} c` : `Descendez de ${Math.round(tDelta)} c`}
          </span>
        </div>
      </section>

      <p className="advice" data-testid="advice">
        {message}
      </p>

      <section className="cuts" aria-label="Filtres">
        <div className={`cut low${prefs.lowCut ? " active" : ""}`}>
          <div className="cut-head">
            <svg viewBox="0 0 32 16" width="32" height="16" aria-hidden="true">
              <path d="M2 15 C8 15 9 3 14 3 L30 3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <span className="cut-label">Coupe-bas</span>
          </div>
          <div className="seg">
            {([0, 100, 150] as LowCut[]).map((v) => (
              <button key={v} className={`seg-btn${prefs.lowCut === v ? " on" : ""}`} data-low={v} onClick={() => setPrefs({ lowCut: v })}>
                {v ? `${v} Hz` : "Aucun"}
              </button>
            ))}
          </div>
        </div>
        <div className={`cut high${prefs.highCut ? " active" : ""}`}>
          <div className="cut-head">
            <svg viewBox="0 0 32 16" width="32" height="16" aria-hidden="true">
              <path d="M2 3 L18 3 C23 3 24 15 30 15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <span className="cut-label">Coupe-haut</span>
          </div>
          <div className="seg">
            {([0, 8000] as HighCut[]).map((v) => (
              <button key={v} className={`seg-btn${prefs.highCut === v ? " on" : ""}`} data-high={v} onClick={() => setPrefs({ highCut: v })}>
                {v ? "8 kHz" : "Aucun"}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="actions">
        <button className={`round play${playing === "ref" ? " on" : ""}`} onClick={playRef} disabled={!ref} aria-label="Écouter la référence">
          <span className="round-ico">{playing === "ref" ? "■" : "▶"}</span>
          <span className="round-txt">{playing === "ref" ? "Arrêter" : "Référence"}</span>
        </button>
        <button className={`round mic${mic === "on" ? " on" : ""}`} onClick={mic === "off" ? () => void startMic() : stopMic} disabled={mic === "starting"} aria-pressed={mic === "on"} data-testid="mic">
          <span className="round-ico">{mic === "on" ? "On" : "Off"}</span>
          <span className="round-txt">Micro</span>
        </button>
        <button className={`mic-btn${recording ? " on" : ""}`} onClick={() => void toggleRecord()} disabled={mic === "starting"}>
          <span className="mic-label">{recording ? "Arrêter l’enregistrement" : mic === "starting" ? "Ouverture…" : "Enregistrer mon son"}</span>
          <span className="level" aria-hidden="true">
            <span className="level-bar" style={{ width: `${gatePct}%` }} />
            <span className="level-gate" style={{ left: `${gateMark}%` }} />
          </span>
        </button>
        <button className="round" onClick={resetLive} disabled={!live} aria-label="Recommencer la prise">
          <span className="round-ico">↺</span>
          <span className="round-txt">Effacer</span>
        </button>
      </section>

      {micError && (
        <section className="help" role="alert">
          <b>{MIC_HELP[micError.code].title}</b>
          <ol>
            {MIC_HELP[micError.code].steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          {micError.detail && <small className="help-detail">{micError.detail}</small>}
        </section>
      )}
      {impError && (
        <section className="help" role="alert">
          <b>Import impossible.</b> {impError}
        </section>
      )}

      <section className="settings">
        <h2>Réglages</h2>
        <div className="set">
          <div className="set-head">
            <span>Micro</span>
            <span className="set-val">{settings ? settings.label || "micro par défaut" : "—"}</span>
          </div>
          {inputs.length > 1 && (
            <select value={prefs.deviceId} onChange={(e) => setPrefs({ deviceId: e.target.value })} disabled={mic !== "off"} aria-label="Entrée audio">
              <option value="">Micro par défaut</option>
              {inputs.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || "Entrée sans nom"}
                </option>
              ))}
            </select>
          )}
          {bt && <div className="set-warn">Micro Bluetooth : il coupe les graves et les aigus. Utilisez le micro du téléphone ou une interface USB.</div>}
          {settings && (
            <div className="set-note">
              Traitements du navigateur : écho {settings.echoCancellation ? "actif" : "coupé"}, bruit {settings.noiseSuppression ? "actif" : "coupé"}, gain auto{" "}
              {settings.autoGainControl ? "actif" : "coupé"}.
            </div>
          )}
        </div>
        <div className="set">
          <div className="set-head">
            <span>Seuil d’écoute</span>
            <span className="set-val">{prefs.gateDb} dB</span>
          </div>
          <SafeSlider value={prefs.gateDb} min={GATE_MIN} max={GATE_MAX} step={1} onChange={(v) => setPrefs({ gateDb: v })} ariaLabel="Seuil d’écoute" valueText={`${prefs.gateDb} dB`} />
          <div className="set-note">En dessous du trait sur le vumètre, le son est ignoré (silences, bruit de la pièce).</div>
        </div>
        <div className="set">
          <label className="set-check">
            <input type="checkbox" checked={prefs.keepAwake} onChange={(e) => setPrefs({ keepAwake: e.target.checked })} />
            <span>Garder l’écran allumé pendant l’écoute</span>
            <span className="set-val">{wake === "on" ? "actif" : wake === "unsupported" ? "non pris en charge" : "inactif"}</span>
          </label>
        </div>
        <div className="set">
          <div className="set-head">
            <span>Mon extrait</span>
            <span className="set-val">{clip ? clip.name : "aucun"}</span>
          </div>
          {clip && (
            <button className="pill" onClick={removeClip}>
              Supprimer l’extrait du téléphone
            </button>
          )}
        </div>
        <div className="set howto">
          <div className="set-head">
            <span>Mode d’emploi</span>
          </div>
          <ol>
            <li>Choisissez une référence (démo ou extrait importé) et écoutez-la au casque.</li>
            <li>« Micro » ouvre le micro et affiche le RTA en direct. « Enregistrer mon son » lance la prise : jouez le même passage, le téléphone à un mètre de l’ampli.</li>
            <li>Lisez les écarts par zone : on compare des formes, pas des volumes. Réglez l’ampli, rejouez, « Effacer » pour une nouvelle prise.</li>
            <li>Coupe-bas et coupe-haut filtrent les deux sons (référence et micro), comme un égaliseur, pour retirer ce que le micro du téléphone capte mal.</li>
          </ol>
          <div className="set-note">Les démos sont jouées avec de vraies notes de guitare et de basse enregistrées (Karoryfer Lecolds, domaine public CC0).</div>
        </div>
      </section>

      {imp && (
        <ImportScreen
          name={imp.name}
          decoded={imp.decoded}
          initialStart={imp.start}
          initialLen={imp.len}
          busy={impBusy}
          playing={playing === "import"}
          onPlay={playImport}
          onStop={stopPlay}
          onValidate={validateImport}
          onCancel={cancelImport}
        />
      )}
    </div>
  );
}
