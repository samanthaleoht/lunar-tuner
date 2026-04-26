const {
  useState,
  useEffect,
  useRef,
  useMemo,
  useCallback
} = React;

// ─── Standard tuning ──────────────────────────────────────────────────
const STRINGS = [{
  note: 'E',
  oct: 2,
  freq: 82.41
}, {
  note: 'A',
  oct: 2,
  freq: 110.00
}, {
  note: 'D',
  oct: 3,
  freq: 146.83
}, {
  note: 'G',
  oct: 3,
  freq: 196.00
}, {
  note: 'B',
  oct: 3,
  freq: 246.94
}, {
  note: 'E',
  oct: 4,
  freq: 329.63
}];
const FONT_MONO = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
const FONT_DISPLAY = '"Space Grotesk", ui-sans-serif, system-ui, sans-serif';
const ACCENT = 'oklch(0.78 0.12 215 / 1)';
const ACCENT_DEEP = 'oklch(0.6 0.14 215 / 1)';
const ACCENT_BRIGHT = 'oklch(0.85 0.14 215 / 1)';

// ─── Pitch detection (autocorrelation) ────────────────────────────────
function autoCorrelate(buf, sampleRate) {
  const SIZE = buf.length;
  let rms = 0;
  for (let i = 0; i < SIZE; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / SIZE);
  if (rms < 0.01) return {
    freq: -1,
    clarity: 0
  };

  // Skip edge-trimming — it cuts low-frequency signals (e.g. low E at 82 Hz)
  // whose period exceeds the remaining window.
  const trimmed = buf;
  const N = trimmed.length;
  if (N < 512) return {
    freq: -1,
    clarity: 0
  };
  const c = new Float32Array(N);
  for (let lag = 0; lag < N; lag++) {
    let sum = 0;
    for (let i = 0; i < N - lag; i++) sum += trimmed[i] * trimmed[i + lag];
    c[lag] = sum;
  }
  let d = 0;
  while (d < N - 1 && c[d] > c[d + 1]) d++;
  let maxval = -1,
    maxpos = -1;
  for (let i = d; i < N; i++) {
    if (c[i] > maxval) {
      maxval = c[i];
      maxpos = i;
    }
  }
  if (maxpos <= 0) return {
    freq: -1,
    clarity: 0
  };
  const x1 = c[maxpos - 1] || 0,
    x2 = c[maxpos],
    x3 = c[maxpos + 1] || 0;
  const a = (x1 + x3 - 2 * x2) / 2;
  const b = (x3 - x1) / 2;
  const shift = a ? -b / (2 * a) : 0;
  const period = maxpos + shift;
  const freq = sampleRate / period;
  const clarity = maxval / c[0];
  if (freq < 40 || freq > 1200) return {
    freq: -1,
    clarity
  };
  return {
    freq,
    clarity
  };
}
function usePitchDetector() {
  const [freq, setFreq] = useState(-1);
  const [clarity, setClarity] = useState(0);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState(null);
  const ctxRef = useRef(null);
  const analyserRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const bufRef = useRef(null);
  const loop = useCallback(() => {
    const a = analyserRef.current,
      ctx = ctxRef.current,
      buf = bufRef.current;
    if (!a || !ctx || !buf) return;
    a.getFloatTimeDomainData(buf);
    const {
      freq: f,
      clarity: cl
    } = autoCorrelate(buf, ctx.sampleRate);
    if (f > 0 && cl > 0.6) {
      setFreq(f);
      setClarity(cl);
    } else {
      setClarity(c => c * 0.92);
      if (cl < 0.3) setFreq(-1);
    }
    rafRef.current = requestAnimationFrame(loop);
  }, []);
  const start = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        },
        video: false
      });
      streamRef.current = stream;
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      ctxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 8192;
      analyser.smoothingTimeConstant = 0;
      source.connect(analyser);
      analyserRef.current = analyser;
      bufRef.current = new Float32Array(analyser.fftSize);
      setListening(true);
      setError(null);
      loop();
    } catch (e) {
      setError(e.message || 'Microphone permission denied');
      setListening(false);
    }
  }, [loop]);
  const stop = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    if (ctxRef.current) {
      ctxRef.current.close().catch(() => {});
      ctxRef.current = null;
    }
    setListening(false);
    setFreq(-1);
    setClarity(0);
  }, []);
  useEffect(() => () => stop(), [stop]);
  return {
    freq,
    clarity,
    listening,
    start,
    stop,
    error
  };
}
function matchString(freq, strings) {
  if (freq <= 0) return {
    idx: -1,
    cents: 0
  };
  // Try freq, freq/2, freq*2 — recovers from octave-error pitch detection.
  const candidates = [freq, freq / 2, freq * 2];
  let best = -1,
    bestCents = 9999;
  for (const f of candidates) {
    for (let i = 0; i < strings.length; i++) {
      const c = 1200 * Math.log2(f / strings[i].freq);
      if (Math.abs(c) < Math.abs(bestCents)) {
        bestCents = c;
        best = i;
      }
    }
  }
  // Widen match window to 150 cents so a badly-detuned string still registers.
  if (Math.abs(bestCents) > 150) return {
    idx: -1,
    cents: bestCents
  };
  return {
    idx: best,
    cents: bestCents
  };
}

// ─── Crescent background ──────────────────────────────────────────────
function StageBackground() {
  return /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      inset: 0
    }
  }, /*#__PURE__*/React.createElement("img", {
    src: "assets/moon-crescent.jpg",
    alt: "",
    style: {
      position: 'absolute',
      inset: 0,
      width: '100%',
      height: '100%',
      objectFit: 'cover',
      filter: 'brightness(0.55) contrast(1.1)'
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      inset: 0,
      background: 'linear-gradient(180deg, rgba(0,0,0,.35) 0%, rgba(0,0,0,.7) 100%)'
    }
  }));
}

// ─── Orb metaphor ─────────────────────────────────────────────────────
function OrbMetaphor({
  cents,
  inTune,
  idle
}) {
  const offsetX = Math.max(-70, Math.min(70, cents * 1.4));
  return /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'relative',
      width: 220,
      height: 220,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      width: 180,
      height: 180,
      borderRadius: '50%',
      background: `radial-gradient(circle, ${ACCENT} 0%, transparent 65%)`,
      opacity: idle ? 0.2 : inTune ? 1 : 0.55,
      filter: `blur(${inTune ? 8 : 14}px)`,
      transition: 'opacity .4s, filter .4s'
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'relative',
      width: 140,
      height: 140,
      borderRadius: '50%',
      background: 'radial-gradient(circle at 35% 35%, #2a2a2e 0%, #0a0a0c 70%, #000 100%)',
      boxShadow: inTune ? `0 0 60px ${ACCENT}, inset -10px -10px 30px rgba(0,0,0,.8)` : 'inset -10px -10px 30px rgba(0,0,0,.8), 0 4px 20px rgba(0,0,0,.5)',
      transform: `translateX(${offsetX}px) scale(${idle ? 0.85 : 1})`,
      transition: idle ? 'transform .6s' : 'transform .15s cubic-bezier(.2,.8,.2,1)',
      border: '0.5px solid rgba(255,255,255,.08)'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      top: '25%',
      left: '30%',
      width: 10,
      height: 10,
      borderRadius: '50%',
      background: 'rgba(0,0,0,.4)',
      boxShadow: 'inset 1px 1px 2px rgba(255,255,255,.08)'
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      top: '55%',
      left: '50%',
      width: 6,
      height: 6,
      borderRadius: '50%',
      background: 'rgba(0,0,0,.35)'
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      top: '40%',
      left: '65%',
      width: 4,
      height: 4,
      borderRadius: '50%',
      background: 'rgba(0,0,0,.3)'
    }
  })), /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      top: '50%',
      left: '50%',
      transform: 'translate(-50%,-50%)',
      width: 1,
      height: 220,
      background: inTune ? ACCENT : 'rgba(255,255,255,.15)',
      opacity: inTune ? 0.8 : 0.4,
      transition: 'all .3s'
    }
  }));
}

// ─── String buttons ───────────────────────────────────────────────────
function StringButton({
  label,
  octave,
  state,
  side
}) {
  const isActive = state === 'active';
  const isTuned = state === 'tuned';
  return /*#__PURE__*/React.createElement("div", {
    style: {
      width: 56,
      height: 56,
      borderRadius: '50%',
      background: isTuned ? `radial-gradient(circle at 30% 30%, ${ACCENT_BRIGHT} 0%, ${ACCENT} 100%)` : isActive ? 'rgba(255,255,255,.18)' : 'rgba(255,255,255,.06)',
      border: isTuned ? `1px solid ${ACCENT}` : '0.5px solid rgba(255,255,255,.15)',
      color: isTuned ? '#0a0a0c' : 'rgba(255,255,255,.9)',
      fontFamily: FONT_MONO,
      fontSize: 17,
      fontWeight: 500,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      boxShadow: isTuned ? `0 0 28px ${ACCENT}, inset 0 0 20px rgba(255,255,255,.2)` : isActive ? `0 0 18px ${ACCENT}40, inset 0 0 12px rgba(255,255,255,.1)` : 'none',
      transform: isActive ? 'scale(1.08)' : 'scale(1)',
      transition: 'all .25s',
      position: 'relative',
      letterSpacing: '.02em'
    }
  }, label, /*#__PURE__*/React.createElement("span", {
    style: {
      position: 'absolute',
      [side === 'left' ? 'right' : 'left']: -18,
      top: '50%',
      transform: 'translateY(-50%)',
      fontSize: 9,
      color: isTuned ? ACCENT : 'rgba(255,255,255,.35)',
      fontFamily: FONT_MONO,
      letterSpacing: '.08em'
    }
  }, octave));
}

// ─── Eclipse celebration ──────────────────────────────────────────────
function EclipseCelebration() {
  return /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      inset: 0,
      zIndex: 100,
      background: 'radial-gradient(circle at 50% 45%, rgba(0,0,0,.3) 0%, rgba(0,0,0,.85) 100%)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      flexDirection: 'column',
      animation: 'fadeIn .4s ease-out'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'relative',
      width: 280,
      height: 280,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      width: 240,
      height: 240,
      borderRadius: '50%',
      background: `radial-gradient(circle, ${ACCENT} 0%, ${ACCENT}80 30%, transparent 70%)`,
      filter: 'blur(24px)',
      animation: 'coronaPulse 2.2s ease-in-out infinite'
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      width: 200,
      height: 200,
      borderRadius: '50%',
      border: `1px solid ${ACCENT}`,
      boxShadow: `0 0 40px ${ACCENT}, inset 0 0 40px ${ACCENT}80`
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      width: 170,
      height: 170,
      borderRadius: '50%',
      background: 'radial-gradient(circle at 35% 35%, #1a1a1e 0%, #000 80%)',
      boxShadow: 'inset -8px -8px 30px rgba(0,0,0,.9)',
      animation: 'eclipseOrbit 1.6s cubic-bezier(.4,.0,.2,1) forwards',
      position: 'relative',
      zIndex: 2,
      border: '0.5px solid rgba(255,255,255,.06)'
    }
  })), /*#__PURE__*/React.createElement("div", {
    style: {
      marginTop: 36,
      fontFamily: FONT_DISPLAY,
      fontSize: 26,
      letterSpacing: '.04em',
      color: '#fff',
      animation: 'riseUp .6s .9s ease-out both'
    }
  }, "Total eclipse"), /*#__PURE__*/React.createElement("div", {
    style: {
      marginTop: 8,
      fontFamily: FONT_MONO,
      fontSize: 11,
      color: 'rgba(255,255,255,.55)',
      letterSpacing: '.3em',
      textTransform: 'uppercase',
      animation: 'riseUp .6s 1.1s ease-out both'
    }
  }, "All six strings aligned"));
}

// ─── Main ─────────────────────────────────────────────────────────────
function App() {
  const {
    freq,
    clarity,
    listening,
    start,
    stop,
    error
  } = usePitchDetector();
  const {
    idx: matchedIdx,
    cents: rawCents
  } = useMemo(() => matchString(freq, STRINGS), [freq]);
  const [smoothedCents, setSmoothedCents] = useState(0);
  const [activeIdx, setActiveIdx] = useState(null);
  const lastHeardRef = useRef(0);
  const candidateRef = useRef({
    idx: -1,
    count: 0
  });
  useEffect(() => {
    if (matchedIdx >= 0 && clarity > 0.6) {
      // Require 3 consecutive frames of the same string before switching —
      // prevents flicker between e.g. E2 fundamental and harmonic misreads.
      if (candidateRef.current.idx === matchedIdx) {
        candidateRef.current.count += 1;
      } else {
        candidateRef.current = {
          idx: matchedIdx,
          count: 1
        };
      }
      if (candidateRef.current.count >= 3 || matchedIdx === activeIdx) {
        setActiveIdx(matchedIdx);
        setSmoothedCents(c => c + (rawCents - c) * 0.25);
        lastHeardRef.current = Date.now();
      }
    } else if (Date.now() - lastHeardRef.current > 800) {
      setActiveIdx(null);
      setSmoothedCents(c => c * 0.7);
      candidateRef.current = {
        idx: -1,
        count: 0
      };
    }
  }, [matchedIdx, rawCents, clarity, activeIdx]);
  const cents = smoothedCents;
  const [tunedSet, setTunedSet] = useState(new Set());
  const [celebrating, setCelebrating] = useState(false);
  const holdRef = useRef(0);
  const holdForIdxRef = useRef(null);
  useEffect(() => {
    if (activeIdx === null || !listening) {
      holdRef.current = 0;
      holdForIdxRef.current = null;
      return;
    }
    if (holdForIdxRef.current !== activeIdx) {
      holdForIdxRef.current = activeIdx;
      holdRef.current = 0;
    }
    if (Math.abs(cents) < 5 && clarity > 0.65) {
      holdRef.current += 1;
      if (holdRef.current > 18 && !tunedSet.has(activeIdx)) {
        const next = new Set(tunedSet);
        next.add(activeIdx);
        setTunedSet(next);
      }
    } else {
      holdRef.current = Math.max(0, holdRef.current - 1);
    }
  }, [cents, activeIdx, tunedSet, clarity, listening]);
  useEffect(() => {
    if (tunedSet.size === 6 && !celebrating) {
      setCelebrating(true);
      setTimeout(() => {
        setCelebrating(false);
        setTunedSet(new Set());
      }, 3800);
    }
  }, [tunedSet, celebrating]);
  const inTune = activeIdx !== null && Math.abs(cents) < 5 && clarity > 0.65;
  const idle = activeIdx === null || !listening;
  const activeStr = activeIdx !== null ? STRINGS[activeIdx] : null;

  // Direction guidance: sharp → tune down; flat → tune up
  let guidance = '';
  if (!listening) guidance = 'Tap the mic to begin';else if (idle) guidance = 'Play any string';else if (inTune) guidance = '✓ In tune';else if (cents > 0) guidance = `Tune down · ${cents.toFixed(1)}¢ sharp`;else guidance = `Tune up · ${Math.abs(cents).toFixed(1)}¢ flat`;
  const leftIdxs = [0, 1, 2];
  const rightIdxs = [3, 4, 5];
  return /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'fixed',
      inset: 0,
      color: '#fff',
      fontFamily: FONT_MONO,
      overflow: 'hidden'
    }
  }, /*#__PURE__*/React.createElement(StageBackground, null), /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      top: 48,
      left: 0,
      right: 0,
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      zIndex: 5
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      border: '0.5px solid rgba(255,255,255,.18)',
      background: 'rgba(255,255,255,.06)',
      backdropFilter: 'blur(20px)',
      WebkitBackdropFilter: 'blur(20px)',
      color: '#fff',
      padding: '8px 16px',
      borderRadius: 999,
      fontFamily: FONT_MONO,
      fontSize: 11,
      letterSpacing: '.14em',
      textTransform: 'uppercase',
      display: 'flex',
      alignItems: 'center',
      gap: 8
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      opacity: .55
    }
  }, "Tuning"), /*#__PURE__*/React.createElement("span", {
    style: {
      fontWeight: 500
    }
  }, "Standard"))), /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      inset: 0,
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      paddingBottom: 80
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: FONT_DISPLAY,
      fontSize: 84,
      fontWeight: 300,
      lineHeight: 1,
      color: inTune ? ACCENT : '#fff',
      textShadow: inTune ? `0 0 40px ${ACCENT}` : 'none',
      transition: 'all .3s',
      letterSpacing: '-.02em',
      minHeight: 84
    }
  }, activeStr ? activeStr.note : '—', /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: 22,
      opacity: .5,
      marginLeft: 4,
      verticalAlign: 'top'
    }
  }, activeStr ? activeStr.oct : '')), /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: FONT_MONO,
      fontSize: 12,
      color: inTune ? ACCENT : 'rgba(255,255,255,.6)',
      letterSpacing: '.2em',
      marginTop: 4,
      marginBottom: 28,
      textTransform: 'uppercase',
      minHeight: 16,
      transition: 'color .2s'
    }
  }, guidance), /*#__PURE__*/React.createElement(OrbMetaphor, {
    cents: cents,
    inTune: inTune,
    idle: idle
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: FONT_MONO,
      fontSize: 10,
      color: 'rgba(255,255,255,.45)',
      marginTop: 20,
      letterSpacing: '.2em',
      display: 'flex',
      gap: 16
    }
  }, /*#__PURE__*/React.createElement("span", null, freq > 0 ? `${freq.toFixed(1)} Hz` : '— Hz'), activeStr && /*#__PURE__*/React.createElement("span", {
    style: {
      opacity: .5
    }
  }, "\u2192 ", activeStr.freq.toFixed(2))), !listening && /*#__PURE__*/React.createElement("button", {
    onClick: start,
    style: {
      marginTop: 24,
      appearance: 'none',
      border: '0.5px solid rgba(255,255,255,.2)',
      padding: '14px 24px',
      borderRadius: 999,
      background: `linear-gradient(135deg, ${ACCENT} 0%, ${ACCENT_DEEP} 100%)`,
      color: '#050608',
      fontFamily: FONT_MONO,
      fontSize: 11,
      letterSpacing: '.2em',
      textTransform: 'uppercase',
      fontWeight: 600,
      display: 'flex',
      alignItems: 'center',
      gap: 10,
      boxShadow: `0 0 30px ${ACCENT}60, inset 0 1px 0 rgba(255,255,255,.3)`
    }
  }, /*#__PURE__*/React.createElement("svg", {
    width: "12",
    height: "14",
    viewBox: "0 0 12 14",
    fill: "currentColor"
  }, /*#__PURE__*/React.createElement("rect", {
    x: "3.5",
    y: "1",
    width: "5",
    height: "8",
    rx: "2.5"
  }), /*#__PURE__*/React.createElement("path", {
    d: "M1 7v1a5 5 0 0010 0V7M6 13v-1",
    stroke: "currentColor",
    strokeWidth: "1.3",
    fill: "none",
    strokeLinecap: "round"
  })), "Enable Microphone"), listening && /*#__PURE__*/React.createElement("button", {
    onClick: stop,
    style: {
      marginTop: 20,
      appearance: 'none',
      padding: '8px 16px',
      borderRadius: 999,
      background: 'rgba(255,255,255,.06)',
      border: '0.5px solid rgba(255,255,255,.15)',
      color: 'rgba(255,255,255,.7)',
      fontFamily: FONT_MONO,
      fontSize: 9,
      letterSpacing: '.24em',
      textTransform: 'uppercase',
      display: 'flex',
      alignItems: 'center',
      gap: 8
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      width: 6,
      height: 6,
      borderRadius: '50%',
      background: '#ff4757',
      boxShadow: '0 0 8px #ff4757',
      animation: 'micPulse 1.4s ease-in-out infinite'
    }
  }), "Listening"), error && /*#__PURE__*/React.createElement("div", {
    style: {
      marginTop: 18,
      padding: '10px 16px',
      borderRadius: 10,
      background: 'rgba(255, 71, 87, .12)',
      border: '0.5px solid rgba(255,71,87,.3)',
      color: '#ffabb4',
      fontFamily: FONT_MONO,
      fontSize: 10,
      letterSpacing: '.1em',
      maxWidth: 320,
      textAlign: 'center'
    }
  }, error)), /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      left: 0,
      top: '50%',
      transform: 'translateY(-50%)',
      padding: '0 36px',
      display: 'flex',
      flexDirection: 'column',
      gap: 18,
      zIndex: 4
    }
  }, leftIdxs.map(i => {
    const s = STRINGS[i];
    const state = activeIdx === i ? 'active' : tunedSet.has(i) ? 'tuned' : 'idle';
    return /*#__PURE__*/React.createElement(StringButton, {
      key: i,
      label: s.note,
      octave: s.oct,
      state: state,
      side: "left"
    });
  })), /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      right: 0,
      top: '50%',
      transform: 'translateY(-50%)',
      padding: '0 36px',
      display: 'flex',
      flexDirection: 'column',
      gap: 18,
      zIndex: 4
    }
  }, rightIdxs.map(i => {
    const s = STRINGS[i];
    const state = activeIdx === i ? 'active' : tunedSet.has(i) ? 'tuned' : 'idle';
    return /*#__PURE__*/React.createElement(StringButton, {
      key: i,
      label: s.note,
      octave: s.oct,
      state: state,
      side: "right"
    });
  })), /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      bottom: 40,
      left: 0,
      right: 0,
      display: 'flex',
      justifyContent: 'center',
      gap: 10,
      zIndex: 4
    }
  }, STRINGS.map((s, i) => /*#__PURE__*/React.createElement("div", {
    key: i,
    style: {
      width: 5,
      height: 5,
      borderRadius: '50%',
      background: tunedSet.has(i) ? ACCENT : 'rgba(255,255,255,.2)',
      boxShadow: tunedSet.has(i) ? `0 0 8px ${ACCENT}` : 'none',
      transition: 'all .3s'
    }
  }))), celebrating && /*#__PURE__*/React.createElement(EclipseCelebration, null));
}
ReactDOM.createRoot(document.getElementById('root')).render(/*#__PURE__*/React.createElement(App, null));
