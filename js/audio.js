// Procedural Web Audio API Engine: SFX + Theme-Reactive Ambience + Adaptive Music.
// Zero external audio files required, 100% browser-native & autoplay-safe.

const STORAGE_KEY = "tp3d_audio_v1";

function loadPrefs() {
  const defaults = {
    music: true,
    ambient: true,
    sfx: true,
    musicVol: 0.3,
    ambientVol: 0.28,
    sfxVol: 0.65
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const p = JSON.parse(raw);
    return {
      music: p.music !== undefined ? Boolean(p.music) : defaults.music,
      ambient: p.ambient !== undefined ? Boolean(p.ambient) : defaults.ambient,
      sfx: p.sfx !== undefined ? Boolean(p.sfx) : defaults.sfx,
      musicVol: typeof p.musicVol === "number" ? Math.max(0, Math.min(1, p.musicVol)) : defaults.musicVol,
      ambientVol: typeof p.ambientVol === "number" ? Math.max(0, Math.min(1, p.ambientVol)) : defaults.ambientVol,
      sfxVol: typeof p.sfxVol === "number" ? Math.max(0, Math.min(1, p.sfxVol)) : defaults.sfxVol
    };
  } catch {
    return defaults;
  }
}

function savePrefs(prefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage limits
  }
}

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function createAudioEngine() {
  const prefs = loadPrefs();
  let ctx = null;
  let unlocked = false;
  let currentTheme = "sky";
  let isDuelMode = false;

  // Gain buses
  let masterGain = null;
  let musicGain = null;
  let ambientGain = null;
  let sfxGain = null;

  // Active ambience handles
  let ambientCleanup = null;
  let ambientTimer = null;

  // Music sequencer handles
  let musicTimer = null;
  let musicStep = 0;

  function ensureContext() {
    if (ctx) return ctx;
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return null;

    ctx = new AudioCtx();
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.9;
    masterGain.connect(ctx.destination);

    musicGain = ctx.createGain();
    ambientGain = ctx.createGain();
    sfxGain = ctx.createGain();

    musicGain.connect(masterGain);
    ambientGain.connect(masterGain);
    sfxGain.connect(masterGain);

    applyGains();
    return ctx;
  }

  function applyGains() {
    if (!ctx) return;
    const now = ctx.currentTime;
    musicGain.gain.setTargetAtTime(prefs.music ? prefs.musicVol : 0, now, 0.08);
    ambientGain.gain.setTargetAtTime(prefs.ambient ? prefs.ambientVol : 0, now, 0.12);
    sfxGain.gain.setTargetAtTime(prefs.sfx ? prefs.sfxVol : 0, now, 0.04);
  }

  function createNoiseBuffer(seconds = 3, type = "pink") {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);

    if (type === "white") {
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    } else {
      // Paul Kellet's pink noise approximation
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.07;
        b6 = white * 0.115926;
      }
    }
    return buffer;
  }

  // Soft tone helper
  function playTone(freq, {
    type = "sine",
    duration = 0.2,
    gain = 0.18,
    delay = 0,
    attack = 0.012,
    endFreq = null,
    bus = sfxGain
  } = {}) {
    if (!ctx || !bus) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
    }

    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(g);
    g.connect(bus);
    osc.start(t0);
    osc.stop(t0 + duration + 0.03);
  }

  // Filtered noise burst helper
  function playNoiseBurst({
    duration = 0.14,
    gain = 0.12,
    delay = 0,
    filterType = "bandpass",
    freq = 1200,
    endFreq = null,
    q = 1.4,
    bus = sfxGain
  } = {}) {
    if (!ctx || !bus) return;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = createNoiseBuffer(Math.max(0.25, duration + 0.05), "white");

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, t0);
    if (endFreq !== null) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(60, endFreq), t0 + duration);
    }
    filter.Q.value = q;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(bus);
    src.start(t0);
    src.stop(t0 + duration + 0.03);
  }

  // ============================================================
  // Theme-Reactive Ambient Soundscapes
  // ============================================================
  function stopAmbience() {
    if (ambientTimer) {
      clearInterval(ambientTimer);
      ambientTimer = null;
    }
    if (ambientCleanup) {
      ambientCleanup();
      ambientCleanup = null;
    }
  }

  function startAmbience() {
    if (!ctx || !unlocked) return;
    stopAmbience();

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = createNoiseBuffer(5, "pink");
    noiseSrc.loop = true;

    const filter = ctx.createBiquadFilter();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const layerGain = ctx.createGain();

    if (currentTheme === "wood") {
      // Cozy warm fireplace rumble + gentle wood crackles
      filter.type = "lowpass";
      filter.frequency.value = 340;
      filter.Q.value = 0.8;
      lfo.frequency.value = 0.14;
      lfoGain.gain.value = 95;
      layerGain.gain.value = 0.34;

      ambientTimer = setInterval(() => {
        if (!prefs.ambient || ctx.state !== "running") return;
        if (Math.random() < 0.52) {
          playNoiseBurst({
            duration: 0.035 + Math.random() * 0.03,
            gain: 0.045 + Math.random() * 0.04,
            filterType: "highpass",
            freq: 2200 + Math.random() * 2000,
            q: 2.2,
            bus: ambientGain
          });
        }
      }, 420);
    } else if (currentTheme === "casino") {
      // Warm soft lounge murmur + occasional distant glass chime
      filter.type = "bandpass";
      filter.frequency.value = 520;
      filter.Q.value = 0.7;
      lfo.frequency.value = 0.09;
      lfoGain.gain.value = 120;
      layerGain.gain.value = 0.28;

      ambientTimer = setInterval(() => {
        if (!prefs.ambient || ctx.state !== "running") return;
        if (Math.random() < 0.28) {
          const chimeFreq = midiToFreq([76, 79, 83, 86, 88][Math.floor(Math.random() * 5)]);
          playTone(chimeFreq, { type: "sine", duration: 1.4, gain: 0.025, attack: 0.03, bus: ambientGain });
        }
      }, 2400);
    } else {
      // Sky Liquid Glass: soft airy breeze + rare crystalline shimmer
      filter.type = "bandpass";
      filter.frequency.value = 680;
      filter.Q.value = 0.9;
      lfo.frequency.value = 0.11;
      lfoGain.gain.value = 260;
      layerGain.gain.value = 0.24;

      ambientTimer = setInterval(() => {
        if (!prefs.ambient || ctx.state !== "running") return;
        if (Math.random() < 0.25) {
          const note = [72, 76, 79, 84, 86][Math.floor(Math.random() * 5)];
          playTone(midiToFreq(note), { type: "triangle", duration: 1.8, gain: 0.018, attack: 0.12, bus: ambientGain });
        }
      }, 2800);
    }

    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    noiseSrc.connect(filter);
    filter.connect(layerGain);
    layerGain.connect(ambientGain);

    noiseSrc.start();
    lfo.start();

    ambientCleanup = () => {
      try { noiseSrc.stop(); } catch { /* ignore */ }
      try { lfo.stop(); } catch { /* ignore */ }
      try { noiseSrc.disconnect(); filter.disconnect(); layerGain.disconnect(); } catch { /* ignore */ }
    };
  }

  // ============================================================
  // Adaptive Background Music Sequencer (Lounge vs Duel)
  // ============================================================
  const LOUNGE_CHORDS = [
    { bass: 48, notes: [60, 64, 67, 71, 74] }, // Cmaj9
    { bass: 45, notes: [57, 60, 64, 67, 71] }, // Am9
    { bass: 50, notes: [62, 65, 69, 72, 76] }, // Dm9
    { bass: 43, notes: [55, 59, 65, 69, 74] }  // G13
  ];

  const DUEL_CHORDS = [
    { bass: 45, notes: [57, 60, 64, 67] }, // Am7
    { bass: 41, notes: [53, 57, 60, 64] }, // Fmaj7
    { bass: 43, notes: [55, 59, 62, 65] }, // G7
    { bass: 40, notes: [52, 56, 59, 62] }  // E7
  ];

  function scheduleMusicTick() {
    if (!ctx || !unlocked || !prefs.music || ctx.state !== "running") return;

    const prog = isDuelMode ? DUEL_CHORDS : LOUNGE_CHORDS;
    const bar = Math.floor(musicStep / 4) % prog.length;
    const beat = musicStep % 4;
    const chord = prog[bar];

    if (isDuelMode) {
      // Suspenseful minor-key duel pulse
      if (beat === 0 || beat === 2) {
        playTone(midiToFreq(chord.bass), { type: "triangle", duration: 0.42, gain: 0.14, attack: 0.01, bus: musicGain });
      }
      const n = chord.notes[beat % chord.notes.length];
      playTone(midiToFreq(n + 12), { type: "sine", duration: 0.24, gain: 0.055, attack: 0.01, bus: musicGain });
      if (beat === 0) {
        chord.notes.forEach((m) => {
          playTone(midiToFreq(m), { type: "sine", duration: 1.5, gain: 0.032, attack: 0.06, bus: musicGain });
        });
      }
    } else {
      // Warm cozy Rhodes/marimba lounge groove
      if (beat === 0) {
        playTone(midiToFreq(chord.bass), { type: "sine", duration: 2.2, gain: 0.12, attack: 0.05, bus: musicGain });
        chord.notes.slice(0, 4).forEach((m, i) => {
          playTone(midiToFreq(m), {
            type: "sine",
            duration: 2.4,
            gain: 0.038,
            delay: i * 0.045,
            attack: 0.06,
            bus: musicGain
          });
        });
      }
      // Gentle marimba sparkle on beats 1, 2, 3
      const arpNote = chord.notes[(beat + bar) % chord.notes.length];
      if (beat === 1 || beat === 3) {
        playTone(midiToFreq(arpNote + 12), {
          type: "triangle",
          duration: 0.34,
          gain: 0.035,
          attack: 0.012,
          bus: musicGain
        });
      }
    }

    musicStep++;
  }

  function restartMusicLoop() {
    if (musicTimer) {
      clearInterval(musicTimer);
      musicTimer = null;
    }
    if (!ctx || !unlocked) return;
    const beatMs = isDuelMode ? 430 : 710; // ~140 BPM duel pulse / ~84 BPM lounge
    musicTimer = setInterval(scheduleMusicTick, beatMs);
  }

  // ============================================================
  // Public API: Unlock & Controls
  // ============================================================
  function unlock() {
    const c = ensureContext();
    if (!c) return;
    if (c.state === "suspended") {
      c.resume().catch(() => {});
    }
    if (!unlocked) {
      unlocked = true;
      startAmbience();
      restartMusicLoop();
    }
  }

  function setPref(key, value) {
    if (key in prefs) {
      prefs[key] = value;
      savePrefs(prefs);
      applyGains();
      if (key === "ambient" && value && unlocked) startAmbience();
    }
  }

  function toggleAllMute() {
    const anyOn = prefs.music || prefs.ambient || prefs.sfx;
    prefs.music = !anyOn;
    prefs.ambient = !anyOn;
    prefs.sfx = !anyOn;
    savePrefs(prefs);
    applyGains();
    if (!anyOn && unlocked) startAmbience();
    return !anyOn;
  }

  function isAnyEnabled() {
    return prefs.music || prefs.ambient || prefs.sfx;
  }

  function setTheme(themeKey) {
    const next = ["sky", "wood", "casino"].includes(themeKey) ? themeKey : "sky";
    if (next === currentTheme) return;
    currentTheme = next;
    if (unlocked) startAmbience();
  }

  function setDuelMode(active) {
    const next = Boolean(active);
    if (next === isDuelMode) return;
    isDuelMode = next;
    if (unlocked) restartMusicLoop();
  }

  // ============================================================
  // SFX Library
  // ============================================================
  function sfxReady() {
    if (!prefs.sfx) return false;
    const c = ensureContext();
    if (!c || c.state !== "running") return false;
    return true;
  }

  function playClick() {
    if (!sfxReady()) return;
    playTone(620, { type: "sine", duration: 0.055, gain: 0.09, endFreq: 420 });
  }

  function playDiceRoll() {
    if (!sfxReady()) return;
    const times = [0, 0.07, 0.145, 0.23, 0.33, 0.45, 0.6];
    times.forEach((delay, idx) => {
      const vol = 0.13 * (1 - idx * 0.08);
      const baseF = 240 + Math.random() * 140;
      playTone(baseF, { type: "triangle", duration: 0.045, gain: vol, delay, endFreq: baseF * 0.55 });
      playNoiseBurst({ duration: 0.03, gain: vol * 0.55, delay, filterType: "bandpass", freq: 1700 + Math.random() * 800, q: 2.8 });
    });
  }

  function playPawnHop(stepIndex = 0) {
    if (!sfxReady()) return;
    const scale = [60, 62, 64, 67, 69, 72];
    const midi = scale[stepIndex % scale.length];
    playTone(midiToFreq(midi), { type: "triangle", duration: 0.12, gain: 0.13, endFreq: midiToFreq(midi + 2) });
  }

  function playCardFlip() {
    if (!sfxReady()) return;
    playNoiseBurst({ duration: 0.18, gain: 0.16, filterType: "bandpass", freq: 650, endFreq: 2400, q: 1.5 });
    playTone(460, { type: "sine", duration: 0.09, gain: 0.06, endFreq: 680 });
  }

  function playCorrect() {
    if (!sfxReady()) return;
    [64, 68, 71, 76].forEach((m, i) => {
      playTone(midiToFreq(m), { type: "triangle", duration: 0.32, gain: 0.15, delay: i * 0.075 });
    });
  }

  function playWrong() {
    if (!sfxReady()) return;
    playTone(290, { type: "sawtooth", duration: 0.2, gain: 0.08, endFreq: 220 });
    playTone(215, { type: "sawtooth", duration: 0.28, gain: 0.08, delay: 0.15, endFreq: 165 });
  }

  function playWedgeGain() {
    if (!sfxReady()) return;
    [60, 64, 67, 72, 76, 79].forEach((m, i) => {
      playTone(midiToFreq(m), { type: "triangle", duration: 0.42, gain: 0.16, delay: i * 0.07 });
    });
  }

  function playRollAgain() {
    if (!sfxReady()) return;
    playTone(midiToFreq(72), { type: "sine", duration: 0.16, gain: 0.14 });
    playTone(midiToFreq(79), { type: "sine", duration: 0.24, gain: 0.14, delay: 0.11 });
  }

  function playDuelStart() {
    if (!sfxReady()) return;
    playTone(146.8, { type: "sawtooth", duration: 0.42, gain: 0.11, endFreq: 110 });
    playTone(220, { type: "triangle", duration: 0.45, gain: 0.13, delay: 0.1 });
    playNoiseBurst({ duration: 0.22, gain: 0.14, delay: 0.08, filterType: "bandpass", freq: 1400, endFreq: 420, q: 2.2 });
  }

  function playDuelWin() {
    if (!sfxReady()) return;
    [57, 64, 69, 73, 76].forEach((m, i) => {
      playTone(midiToFreq(m), { type: "triangle", duration: 0.48, gain: 0.15, delay: i * 0.075 });
    });
  }

  function playTimerTick() {
    if (!sfxReady()) return;
    playTone(980, { type: "square", duration: 0.032, gain: 0.055, endFreq: 640 });
  }

  function playVictory() {
    if (!sfxReady()) return;
    const notes = [
      [60, 0.0], [64, 0.11], [67, 0.22], [72, 0.34],
      [67, 0.52], [72, 0.66], [76, 0.8], [79, 0.96], [84, 1.15]
    ];
    notes.forEach(([m, d], idx) => {
      playTone(midiToFreq(m), {
        type: idx === notes.length - 1 ? "triangle" : "sine",
        duration: idx === notes.length - 1 ? 1.1 : 0.32,
        gain: 0.17,
        delay: d
      });
    });
  }

  function playJoin() {
    if (!sfxReady()) return;
    playTone(midiToFreq(67), { type: "sine", duration: 0.16, gain: 0.1 });
    playTone(midiToFreq(72), { type: "sine", duration: 0.24, gain: 0.11, delay: 0.09 });
  }

  return {
    unlock,
    getPrefs: () => ({ ...prefs }),
    setPref,
    toggleAllMute,
    isAnyEnabled,
    setTheme,
    setDuelMode,
    playClick,
    playDiceRoll,
    playPawnHop,
    playCardFlip,
    playCorrect,
    playWrong,
    playWedgeGain,
    playRollAgain,
    playDuelStart,
    playDuelWin,
    playTimerTick,
    playVictory,
    playJoin
  };
}
