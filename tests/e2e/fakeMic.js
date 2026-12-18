// Faux micro injecté avant le chargement de la page : getUserMedia renvoie un flux Web Audio qui joue en boucle
// window.__fakeSrc ({ samples, sampleRate }, par exemple la référence elle-même via window.__wtf.ref()), sur un léger
// bruit de fond. window.__fakeLowDb règle en direct un low-shelf à 200 Hz (graves en trop ou en moins) ;
// window.__fakeDeny = "NotAllowedError" simule un refus.
(() => {
  window.__fakeLowDb = window.__fakeLowDb || 0;
  navigator.mediaDevices.enumerateDevices = async () => [
    { kind: "audioinput", deviceId: "fake", groupId: "g", label: "Micro de test (synthétique)", toJSON() {} },
  ];
  navigator.mediaDevices.getUserMedia = async () => {
    if (window.__fakeDeny) throw new DOMException("Permission denied", window.__fakeDeny);
    const ctx = new AudioContext();
    await ctx.resume();
    const sr = ctx.sampleRate;
    const dest = ctx.createMediaStreamDestination();
    const nb = ctx.createBuffer(1, sr * 2, sr);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * 0.001;
    const ns = ctx.createBufferSource();
    ns.buffer = nb;
    ns.loop = true;
    ns.connect(dest);
    ns.start();
    const src = window.__fakeSrc;
    if (src) {
      const b = ctx.createBuffer(1, src.samples.length, src.sampleRate);
      b.getChannelData(0).set(src.samples);
      const s = ctx.createBufferSource();
      s.buffer = b;
      s.loop = true;
      const shelf = ctx.createBiquadFilter();
      shelf.type = "lowshelf";
      shelf.frequency.value = 200;
      shelf.gain.value = window.__fakeLowDb;
      const gain = ctx.createGain();
      gain.gain.value = 0.3;
      s.connect(shelf).connect(gain).connect(dest);
      s.start();
      setInterval(() => (shelf.gain.value = window.__fakeLowDb), 50);
    }
    const track = dest.stream.getAudioTracks()[0];
    const orig = track.getSettings.bind(track);
    track.getSettings = () => ({ ...orig(), echoCancellation: false, noiseSuppression: false, autoGainControl: false, sampleRate: sr });
    Object.defineProperty(track, "label", { value: "Micro de test (synthétique)" });
    return dest.stream;
  };
})();
