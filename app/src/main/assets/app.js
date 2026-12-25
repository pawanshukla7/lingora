'use strict';
/* ============================================================================
   LINGORA AI — Speak confidently. Learn professionally.
   Offline-first AI English coach (WebView SPA + native Android bridge)
   ============================================================================ */

/* ---------------------------------- utils --------------------------------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (s = '') => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const shuffle = arr => arr.slice().sort(() => Math.random() - 0.5);
const nowMs = () => Date.now();
const fmt1 = n => (Math.round(n * 10) / 10).toString();

function dayKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}
function shortDay(offset) {
  const d = new Date(Date.now() - offset * 86400000);
  return dayKey(d);
}
function dayLabel(key) {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
function timeAgo(ts) {
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  return dayLabel(dayKey(new Date(ts)));
}

let toastTimer = null;
function toast(msg, ms = 2600) {
  const t = $('#toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
function haptic(ms = 12) {
  try { if (window.Android && window.Android.vibrate) window.Android.vibrate(ms); } catch (e) {}
}
function tokenize(text) {
  return String(text || '').toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
}

/** Word-level alignment similarity (LCS based). Ratio 0..1 relative to target words. */
function wordSimilarity(target, spoken) {
  const t = tokenize(target), s = tokenize(spoken);
  if (!t.length) return { ratio: 1, matched: new Set(), missing: [], extra: [] };
  const n = t.length, m = s.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      dp[i][j] = t[i - 1] === s[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  const matched = new Set();
  const missing = [];
  let i = n, j = m;
  while (i > 0 && j > 0) {
    if (t[i - 1] === s[j - 1]) { matched.add(i - 1); i--; j--; }
    else if (dp[i - 1][j] >= dp[i][j - 1]) i--;
    else j--;
  }
  t.forEach((w, idx) => { if (!matched.has(idx)) missing.push(w); });
  return { ratio: dp[n][m] / n, matched, missing, extra: [] };
}

/* ---------------------------------- data ---------------------------------- */
const STORE_KEY = 'lingora_v1';
const APP_VERSION = '1.0.0';
const LEVELS = [
  { n: 1, name: 'Beginner', desc: 'Simple words, short sentences, gentle pace', maxWords: 6 },
  { n: 2, name: 'Elementary', desc: 'Everyday sentences, basic workplace talk', maxWords: 9 },
  { n: 3, name: 'Intermediate', desc: 'Longer answers, opinions and reasons', maxWords: 13 },
  { n: 4, name: 'Advanced', desc: 'Fluent discussion, nuance and idioms', maxWords: 18 },
  { n: 5, name: 'Professional', desc: 'Executive presence, persuasion, leadership', maxWords: 24 }
];
const TEACHERS = {
  alex: { id: 'alex', name: 'Alex', role: 'Professional English Coach', pitch: 0.86, focus: 'Business, interviews, presentations & workplace confidence', tag: 'Male voice · Business focus' },
  sophia: { id: 'sophia', name: 'Sophia', role: 'Conversation & Confidence Coach', pitch: 1.2, focus: 'Everyday conversation, fluency, social & customer confidence', tag: 'Female voice · Conversation focus' }
};
const PLAN_BUCKETS = ['vocab', 'conversation', 'grammar', 'pronunciation', 'professional'];
const PLAN_LABELS = {
  vocab: 'Vocabulary', conversation: 'Live conversation', grammar: 'Grammar correction',
  pronunciation: 'Pronunciation', professional: 'Professional module'
};
const PLAN_ICONS = { vocab: '📚', conversation: '🎤', grammar: '📝', pronunciation: '🗣️', professional: '💼' };

/* ============================================================================
   PERSISTENT STATE
   ============================================================================ */
function defaultState() {
  return {
    version: 1,
    user: null,
    onboarded: false,
    assessmentDone: false,
    assessmentScore: null,
    settings: {
      teacher: 'alex', accent: 'en-US', speed: 1.0, level: 1, hindi: false,
      theme: 'light', target: 30, reminder: true, backend: ''
    },
    stats: {
      minutesByDay: {}, sessions: 0, turns: 0, analyzedTurns: 0, cleanTurns: 0,
      corrections: 0, pronAttempts: 0, pronScoreSum: 0, wordsSpoken: 0,
      fillerWords: 0, speechSeconds: 0, moduleSessions: 0
    },
    vocab: {},
    history: { corrections: [], conversations: [], pron: [] },
    plan: null
  };
}
let _stateCache = null;
function loadState() {
  if (_stateCache) return _stateCache;
  let st = defaultState();
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      st = Object.assign(st, parsed);
      st.settings = Object.assign(defaultState().settings, parsed.settings || {});
      st.stats = Object.assign(defaultState().stats, parsed.stats || {});
      st.history = Object.assign({ corrections: [], conversations: [], pron: [] }, parsed.history || {});
    }
  } catch (e) { console.warn('state load failed', e); }
  _stateCache = st;
  return st;
}
function state() { return loadState(); }
function saveState() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state())); } catch (e) { console.warn('save failed', e); }
}
function today() { return dayKey(); }
function ensurePlan() {
  const st = state();
  const t = today();
  if (!st.plan || st.plan.day !== t) {
    st.plan = { day: t, done: { vocab: 0, conversation: 0, grammar: 0, pronunciation: 0, professional: 0 } };
  }
  // keep minutesByDay in sync with plan for today (in case of mismatch)
  return st.plan;
}
function planSplit(target) {
  target = Number(target) || 30;
  const out = {
    vocab: Math.round(target * 5 / 30),
    conversation: Math.round(target * 10 / 30),
    grammar: Math.round(target * 5 / 30),
    pronunciation: Math.round(target * 5 / 30)
  };
  out.professional = Math.max(1, target - (out.vocab + out.conversation + out.grammar + out.pronunciation));
  return out;
}
function minutesToday() {
  const st = state();
  const v = st.stats.minutesByDay[today()];
  return v ? v : 0;
}
/** Add practice minutes to a plan bucket and to today's minutes. */
function addMinutes(bucket, mins) {
  if (!mins || mins <= 0) return;
  const st = state();
  const plan = ensurePlan();
  if (plan.done[bucket] == null) plan.done[bucket] = 0;
  mins = Math.min(mins, 30);
  plan.done[bucket] = Math.round((plan.done[bucket] + mins) * 10) / 10;
  st.stats.minutesByDay[today()] = Math.round(((st.stats.minutesByDay[today()] || 0) + mins) * 10) / 10;
  saveState();
}
function computeStreak() {
  const st = state();
  let streak = 0;
  for (let i = 0; i < 400; i++) {
    const has = (st.stats.minutesByDay[shortDay(i)] || 0) >= 0.5;
    if (i === 0 && !has) continue; // today not yet counted, check from yesterday
    if (has) streak++; else break;
  }
  return streak;
}

/* ============================================================================
   AVATARS
   ============================================================================ */
function avatarSVG(who) {
  if (who === 'sophia') {
    return `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Sophia">
      <defs>
        <radialGradient id="avSBg" cx="30%" cy="25%" r="85%"><stop offset="0" stop-color="#C4B5FD"/><stop offset="1" stop-color="#7C3AED"/></radialGradient>
        <linearGradient id="avSTop" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8B5CF6"/><stop offset="1" stop-color="#6D28D9"/></linearGradient>
      </defs>
      <circle cx="60" cy="60" r="58" fill="url(#avSBg)"/>
      <path d="M29,62 C24,28 44,14 60,14 C78,14 96,28 91,64 L96,95 C90,101 82,97 80,88 L80,52 C74,38 47,38 41,54 L40,88 C38,97 30,101 24,95 Z" fill="#7B3B2C"/>
      <path d="M14,120 C15,97 34,84 60,84 C86,84 105,97 106,120 Z" fill="url(#avSTop)"/>
      <path d="M46,86 L60,104 L74,86 C68,90 52,90 46,86 Z" fill="#F5D0B5"/>
      <rect x="52" y="71" width="16" height="16" rx="7" fill="#E0A47F"/>
      <circle cx="37" cy="60" r="4.5" fill="#E8B48F"/><circle cx="83" cy="60" r="4.5" fill="#E8B48F"/>
      <circle cx="37" cy="66" r="2.6" fill="#FBBF24"/><circle cx="83" cy="66" r="2.6" fill="#FBBF24"/>
      <ellipse cx="60" cy="55" rx="23" ry="27" fill="#F2C29C"/>
      <path d="M36,52 C34,28 50,20 62,20 C76,20 87,31 85,54 C80,41 70,37 58,39 C48,40 41,45 36,52 Z" fill="#8A4433"/>
      <path class="browL" d="M44,48 Q50,45 56,48" stroke="#5B2A20" stroke-width="2.4" stroke-linecap="round" fill="none"/>
      <path class="browR" d="M64,48 Q70,45 76,48" stroke="#5B2A20" stroke-width="2.4" stroke-linecap="round" fill="none"/>
      <ellipse class="eyeL" cx="50" cy="56" rx="3.2" ry="4" fill="#252A34"/>
      <ellipse class="eyeR" cx="70" cy="56" rx="3.2" ry="4" fill="#252A34"/>
      <circle cx="51.2" cy="54.6" r="1" fill="#fff"/><circle cx="71.2" cy="54.6" r="1" fill="#fff"/>
      <path d="M60,59 Q58,63 61,64" stroke="#D49473" stroke-width="1.8" stroke-linecap="round" fill="none"/>
      <path class="mouth" d="M51,69 Q60,77 69,69 Q60,71 51,69 Z" fill="#C4506B" stroke="#B0415C" stroke-width="1.4"/>
      <circle class="ring" cx="60" cy="60" r="56.5" fill="none" stroke="#8B5CF6" stroke-width="3.4"/>
    </svg>`;
  }
  return `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Alex">
      <defs>
        <radialGradient id="avABg" cx="30%" cy="25%" r="85%"><stop offset="0" stop-color="#93C5FD"/><stop offset="1" stop-color="#1D4ED8"/></radialGradient>
        <linearGradient id="avASuit" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22386B"/><stop offset="1" stop-color="#14213D"/></linearGradient>
      </defs>
      <circle cx="60" cy="60" r="58" fill="url(#avABg)"/>
      <path d="M12,120 C13,96 33,83 60,83 C87,83 107,96 108,120 Z" fill="url(#avASuit)"/>
      <path d="M47,84 L60,110 L73,84 C67,88 53,88 47,84 Z" fill="#FFFFFF"/>
      <path d="M56,88 L64,88 L62,112 L60,118 L58,112 Z" fill="#3A86FF"/>
      <path d="M47,84 L42,120 M73,84 L78,120" stroke="#0F1A33" stroke-width="2" stroke-linecap="round"/>
      <rect x="52" y="71" width="16" height="15" rx="6" fill="#B97F5C"/>
      <circle cx="36.5" cy="58" r="4.6" fill="#C68B66"/><circle cx="83.5" cy="58" r="4.6" fill="#C68B66"/>
      <ellipse cx="60" cy="54" rx="23" ry="27" fill="#D19A74"/>
      <path d="M36,52 C33,28 48,18 61,18 C76,18 88,31 84,54 C81,43 74,37 62,36 C50,35 41,41 36,52 Z" fill="#1E2433"/>
      <path d="M36,50 C36,58 38,62 40,64 L41,48 Z M84,50 C84,58 82,62 80,64 L79,48 Z" fill="#1E2433"/>
      <path class="browL" d="M44,48 Q50,45 56,48" stroke="#1E2433" stroke-width="2.8" stroke-linecap="round" fill="none"/>
      <path class="browR" d="M64,48 Q70,45 76,48" stroke="#1E2433" stroke-width="2.8" stroke-linecap="round" fill="none"/>
      <ellipse class="eyeL" cx="50" cy="56" rx="3.3" ry="4.1" fill="#1B1F2A"/>
      <ellipse class="eyeR" cx="70" cy="56" rx="3.3" ry="4.1" fill="#1B1F2A"/>
      <circle cx="51.2" cy="54.6" r="1" fill="#fff"/><circle cx="71.2" cy="54.6" r="1" fill="#fff"/>
      <path d="M60,59 Q58,64 62,64.5" stroke="#A66A48" stroke-width="1.8" stroke-linecap="round" fill="none"/>
      <path class="mouth" d="M50,69 Q60,76 70,69" stroke="#7C3B2B" stroke-width="2.6" stroke-linecap="round" fill="none"/>
      <path d="M44,72 Q60,88 76,72 Q60,82 44,72 Z" fill="#1E2433" opacity="0.14"/>
      <circle class="ring" cx="60" cy="60" r="56.5" fill="none" stroke="#3A86FF" stroke-width="3.4"/>
    </svg>`;
}
function renderAvatar(el, teacherId) {
  if (!el) return;
  el.innerHTML = avatarSVG(teacherId || state().settings.teacher);
}

/* ============================================================================
   NATIVE BRIDGE — TTS + Speech recognition (with browser fallback)
   ============================================================================ */
const hasNative = () => typeof window.Android !== 'undefined' && window.Android !== null;
const Native = {
  get(fn, fallback) {
    try { if (hasNative() && typeof window.Android[fn] === 'function') return window.Android[fn](); } catch (e) { console.warn('native call failed', fn, e); }
    return fallback;
  },
  call(fn, ...args) {
    try { if (hasNative() && typeof window.Android[fn] === 'function') return window.Android[fn](...args); } catch (e) { console.warn('native call failed', fn, e); }
    return null;
  }
};

const voice = {
  ttsOk: null, speechOk: null, speaking: false, muted: false,
  listenHandlers: null, pendingListen: null, pendingSpeak: null,
  speakTimer: null, currentId: null, recognition: null, nativeSpeaking: false
};

const voiceLog = [];
function vlog(msg) { try { voiceLog.push(new Date().toISOString().slice(11, 19) + ' ' + msg); if (voiceLog.length > 60) voiceLog.shift(); } catch (e) {} }

function cleanForSpeech(text) {
  return String(text || '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ' ')
    .replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ').trim();
}
function speechRate() {
  const s = state().settings;
  return clamp(Number(s.speed) || 1, 0.5, 2);
}
function speechPitch(teacherId) {
  const t = TEACHERS[teacherId || state().settings.teacher] || TEACHERS.alex;
  return t.pitch;
}
function stopButtonSpeech() {
  try {
    if (voice.nativeSpeaking) { Native.call('stopSpeaking'); }
    else if (window.speechSynthesis) window.speechSynthesis.cancel();
  } catch (e) {}
  finishSpeak();
}
function estimateSpeechMs(text) {
  const rate = speechRate();
  return Math.max(1400, Math.round((cleanForSpeech(text).length / (13 * rate) + 1.6) * 1000));
}
function markSpeaking(on) {
  $$('.avatar').forEach(el => el.classList.toggle('speaking', !!on));
  const ls = $('#liveStage');
  if (ls) ls.classList.toggle('teacher-speaking', !!on);
}
function finishSpeak() {
  if (voice.speakTimer) { clearTimeout(voice.speakTimer); voice.speakTimer = null; }
  const was = voice.speaking;
  voice.speaking = false;
  if (voice.nativeSpeaking) { voice.nativeSpeaking = false; }
  voice.currentId = null;
  markSpeaking(false);
  if (was && typeof voice._onSpeakEnd === 'function') {
    const cb = voice._onSpeakEnd; voice._onSpeakEnd = null;
    try { cb(); } catch (e) { console.warn(e); }
  } else {
    voice._onSpeakEnd = null;
  }
}
/**
 * Speak text using teacher voice.
 * opts: { teacher, onEnd, force, silent }
 */
function speak(text, opts = {}) {
  const clean = cleanForSpeech(text);
  if (!clean) { if (opts.onEnd) opts.onEnd(); return; }
  if ((voice.muted && !opts.force) || opts.silent) {
    // muted: simulate short end
    if (opts.onEnd) setTimeout(opts.onEnd, 300);
    return;
  }
  stopButtonSpeech();
  const teacher = opts.teacher || state().settings.teacher;
  const locale = state().settings.accent || 'en-US';
  const rate = speechRate();
  const pitch = speechPitch(teacher);
  voice._onSpeakEnd = opts.onEnd || null;
  voice.speaking = true;
  markSpeaking(true);
  // master safety timer
  voice.speakTimer = setTimeout(() => { vlog('speak safety timeout'); finishSpeak(); }, estimateSpeechMs(clean) + 6000);

  // TTS availability is independent from speech-recognition availability.
  if (voice.ttsOk !== false) {
    if (hasNative() && voice.ttsOk !== false) {
      const id = Native.call('speak', clean, locale, rate, pitch);
      vlog('speak -> ' + id + ' len=' + clean.length);
      if (id && id !== 'empty' && id !== 'unavailable' && id !== 'notready') {
        voice.currentId = id;
        voice.nativeSpeaking = true;
        return;
      }
      if (id === 'notready') {
        // wait for onTtsReady; fallback after 2.5s
        voice.pendingSpeak = { clean, locale, rate, pitch };
        setTimeout(() => { if (voice.pendingSpeak) { const p = voice.pendingSpeak; voice.pendingSpeak = null; voice.ttsOk = false; webSpeak(p.clean, p.locale, p.rate, p.pitch); } }, 2500);
        return;
      }
      if (id === 'unavailable') {
        voice.ttsOk = false;
        webSpeak(clean, locale, rate, pitch);
        return;
      }
    }
    if (!hasNative()) { webSpeak(clean, locale, rate, pitch); return; }
  }
  // TTS unavailable in both engines: finish quickly so UI does not hang
  vlog('tts unavailable');
  voice.speakTimer = setTimeout(() => finishSpeak(), Math.min(estimateSpeechMs(clean), 3500));
}
function webSpeak(clean, locale, rate, pitch) {
  try {
    if (!('speechSynthesis' in window)) { voice.speakTimer = setTimeout(() => finishSpeak(), 1200); return; }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(clean);
    u.lang = locale; u.rate = rate; u.pitch = pitch;
    u.onend = () => finishSpeak();
    u.onerror = () => finishSpeak();
    window.speechSynthesis.speak(u);
  } catch (e) { finishSpeak(); }
}

/* ------------------------------ listening --------------------------------- */
const LISTEN_ERRORS = {
  1: 'Network timeout. Check your internet connection.',
  2: 'Network error. Speech recognition needs a connection on many phones.',
  3: 'Audio recording error. Please try again.',
  4: 'Speech server error. Please try again.',
  5: 'Recognizer client error. Please tap the mic again.',
  6: 'No speech detected. Tap the mic and speak a little louder.',
  7: 'I could not understand that. Please try again and speak clearly.',
  8: 'Speech recognizer is busy. Wait a second and try again.',
  9: 'Microphone permission is required. Please allow it in Settings.',
  12: 'This language is not supported by your speech recognizer. Try American English.',
  13: 'Speech recognizer language unavailable. Try American English.',
  '-1': 'Speech recognition is not available right now.',
  '-2': 'Voice input was cancelled.'
};
function listenErrorMessage(code) {
  return LISTEN_ERRORS[code] || ('Speech recognition error (' + code + '). Please try again.');
}
function nativeLocale(tag) { return tag || state().settings.accent || 'en-US'; }

/**
 * Start listening. handlers: { onResult(text, confidence), onError(msg), onPartial(text), onState(state) }
 * Returns true if started, false if failed (onError called).
 */
function startListen(handlers) {
  if (voice.speaking) stopButtonSpeech();
  voice.listenHandlers = handlers || {};
  const locale = nativeLocale();

  if (hasNative()) {
    const res = Native.call('startListening', locale);
    vlog('startListening -> ' + res);
    if (res === 'ok') { setListenUI('ready'); return true; }
    if (res === 'busy') { setListenUI('ready'); return true; }
    if (res === 'needpermission') {
      voice.pendingListen = locale;
      if (handlers && handlers.onState) handlers.onState('permission');
      Native.call('requestMicPermission');
      return true;
    }
    const msg = 'Voice input is not available on this phone. Enable Google speech services in phone Settings, or type your answer below.';
    if (handlers && handlers.onError) handlers.onError(msg, 'unavailable');
    return false;
  }

  // Browser fallback (desktop testing)
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    const msg = 'Speech recognition is not available in this environment. Please type your answer.';
    if (handlers && handlers.onError) handlers.onError(msg, 'unavailable');
    return false;
  }
  try {
    const rec = new SR();
    voice.recognition = rec;
    rec.lang = locale;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let finalText = '';
    rec.onstart = () => setListenUI('ready');
    rec.onspeechstart = () => setListenUI('speaking');
    rec.onresult = (ev) => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const t = ev.results[i][0].transcript;
        if (ev.results[i].isFinal) finalText += t; else interim += t;
      }
      if (interim && handlers && handlers.onPartial) handlers.onPartial(interim);
    };
    rec.onerror = (ev) => {
      setListenUI('idle');
      voice.recognition = null;
      const map = { 'network': 2, 'no-speech': 6, 'not-allowed': 9, 'service-not-allowed': 9, 'audio-capture': 3, 'aborted': 6 };
      const msg = listenErrorMessage(map[ev.error] || -1);
      if (handlers && handlers.onError) handlers.onError(msg, ev.error);
    };
    rec.onend = () => {
      voice.recognition = null;
      setListenUI('idle');
      if (finalText.trim() && handlers && handlers.onResult) handlers.onResult(finalText.trim(), 0.8);
    };
    rec.start();
    setListenUI('ready');
    return true;
  } catch (e) {
    const msg = 'Could not start the microphone. Please try again.';
    if (handlers && handlers.onError) handlers.onError(msg, 'exception');
    return false;
  }
}
function stopListenUI() { setListenUI('idle'); }
function cancelListen() {
  voice.listenHandlers = null;
  voice.pendingListen = null;
  if (hasNative()) Native.call('cancelListening'); else if (voice.recognition) { try { voice.recognition.abort(); } catch (e) {} voice.recognition = null; }
  setListenUI('idle');
}

/* --------------------------- native callbacks ------------------------------ */
window.LingoraNative = {
  onSpeakStart(id) {
    vlog('onSpeakStart ' + id);
    if (!voice.speaking) { voice.speaking = true; markSpeaking(true); }
  },
  onSpeakDone(id) {
    vlog('onSpeakDone ' + id);
    if (!id || id === voice.currentId || voice.nativeSpeaking) finishSpeak();
  },
  onTtsReady() {
    vlog('onTtsReady');
    voice.ttsOk = true;
    if (voice.pendingSpeak) {
      const p = voice.pendingSpeak; voice.pendingSpeak = null;
      const id = Native.call('speak', p.clean, p.locale, p.rate, p.pitch);
      if (id && id !== 'notready' && id !== 'unavailable') { voice.currentId = id; voice.nativeSpeaking = true; }
      else finishSpeak();
    }
  },
  onTtsUnavailable() {
    vlog('onTtsUnavailable');
    voice.ttsOk = false;
    if (voice.pendingSpeak) {
      const p = voice.pendingSpeak; voice.pendingSpeak = null;
      webSpeak(p.clean, p.locale, p.rate, p.pitch);
    } else if (voice.speaking) {
      // nothing to speak with; end quietly after a moment
      clearTimeout(voice.speakTimer);
      voice.speakTimer = setTimeout(() => finishSpeak(), 900);
    }
  },
  onListenState(s) {
    vlog('listenState ' + s);
    if (s === 'ready' || s === 'speaking' || s === 'processing') setListenUI(s);
    const h = voice.listenHandlers;
    if (h && h.onState) { try { h.onState(s); } catch (e) {} }
  },
  onRms(rms) {
    const wrap = $('#micWrap');
    if (wrap) {
      const level = clamp((rms + 2) / 12, 0, 1);
      wrap.style.setProperty('--rms', level.toFixed(2));
    }
  },
  onPartialResult(text) {
    const h = voice.listenHandlers;
    if (h && h.onPartial) { try { h.onPartial(text); } catch (e) {} }
  },
  onSpeechResult(text, confidence) {
    vlog('speechResult len=' + (text || '').length);
    const h = voice.listenHandlers;
    voice.listenHandlers = null;
    voice.pendingListen = null;
    setListenUI('idle');
    if (h && h.onResult) { try { h.onResult(String(text || '').trim(), Number(confidence) || 0); } catch (e) { console.warn(e); } }
  },
  onListenError(code) {
    vlog('listenError ' + code);
    const h = voice.listenHandlers;
    voice.listenHandlers = null;
    voice.pendingListen = null;
    setListenUI('idle');
    if (h && h.onError) { try { h.onError(listenErrorMessage(code), code); } catch (e) {} }
  },
  onPermission(name, granted) {
    vlog('permission ' + name + '=' + granted);
    if (name === 'RECORD_AUDIO') {
      if (granted && voice.pendingListen) {
        const locale = voice.pendingListen; voice.pendingListen = null;
        const res = Native.call('startListening', locale);
        if (res === 'ok' || res === 'busy') { setListenUI('ready'); return; }
      }
      if (!granted && voice.listenHandlers && voice.listenHandlers.onError) {
        const h = voice.listenHandlers; voice.listenHandlers = null; voice.pendingListen = null;
        setListenUI('idle');
        h.onError('Microphone permission was denied. Enable it in phone Settings to use voice input, or type instead.', 'permission');
      }
    }
  },
  onBack() {
    try { return handleHardwareBack() === true; } catch (e) { return false; }
  }
};

/* Minimal listen UI hook — talk screen overrides via voice._listenUI */
voice._listenUI = null;
function setListenUI(stateName) {
  if (typeof voice._listenUI === 'function') {
    try { voice._listenUI(stateName); } catch (e) {}
  }
}

/* --------------------------- voice init ----------------------------------- */
function initVoice() {
  if (hasNative()) {
    const tts = Native.get('hasTts', '0');
    const sp = Native.get('hasSpeech', '0');
    voice.ttsOk = tts === '1';
    voice.speechOk = sp === '1';
    vlog('native tts=' + tts + ' speech=' + sp + ' info=' + Native.get('getPlatformInfo', ''));
  } else {
    voice.ttsOk = ('speechSynthesis' in window);
    voice.speechOk = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    vlog('web tts=' + voice.ttsOk + ' speech=' + voice.speechOk);
  }
}

/* ============================================================================
   NAVIGATION
   ============================================================================ */
let currentScreen = 'home';
const SCREEN_IDS = ['scr-auth', 'scr-assess', 'scr-home', 'scr-teacher', 'scr-talk', 'scr-live', 'scr-correction', 'scr-vocab', 'scr-progress', 'scr-settings', 'scr-module'];
const NAV_TABS = { 'scr-home': 'home', 'scr-talk': 'talk', 'scr-live': 'home', 'scr-progress': 'progress', 'scr-vocab': 'vocab', 'scr-settings': 'settings', 'scr-teacher': 'home' };

function showScreen(id, opts = {}) {
  const prev = currentScreen;
  if (prev === 'scr-talk' && id !== 'scr-talk' && !opts.keepTalk) {
    leaveTalk();
  }
  if (prev === 'scr-live' && id !== 'scr-live' && !opts.keepLive) {
    leaveLiveClass();
  }
  if (prev !== id && id !== 'scr-talk' && id !== 'scr-live') {
    stopButtonSpeech();
  }
  currentScreen = id;
  SCREEN_IDS.forEach(sid => {
    const el = document.getElementById(sid);
    if (el) el.classList.toggle('hidden', sid !== id);
  });
  const nav = $('#bottomnav');
  if (nav) {
    const showNav = ['scr-home', 'scr-vocab', 'scr-progress', 'scr-settings', 'scr-teacher', 'scr-module'].includes(id);
    nav.style.display = showNav ? 'flex' : 'none';
    const tab = NAV_TABS[id];
    $$('#bottomnav button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  }
  const app = $('#app');
  if (app) app.classList.toggle('in-talk', id === 'scr-talk');
  const screens = $('#screens');
  if (screens) screens.scrollTop = 0;
  updateTopBar();
}
function updateTopBar() {
  const st = state();
  const lv = LEVELS[clamp(st.settings.level, 1, 5) - 1];
  const tl = $('#topLevel'); if (tl) tl.textContent = 'Level ' + lv.n + ' · ' + lv.name;
  const ts = $('#topStreak'); if (ts) ts.textContent = '🔥 ' + computeStreak();
}
function goHome() { renderHome(); showScreen('scr-home'); }

/* Hardware back handling. Return true if handled. */
function handleHardwareBack() {
  if (currentScreen === 'scr-live') { liveBack(); return true; }
  if (currentScreen === 'scr-talk') { endConversationFlow(); return true; }
  if (currentScreen === 'scr-teacher' || currentScreen === 'scr-correction' || currentScreen === 'scr-module') { goHome(); return true; }
  if (currentScreen === 'scr-vocab' || currentScreen === 'scr-progress' || currentScreen === 'scr-settings') { goHome(); return true; }
  if (currentScreen === 'scr-assess') { return true; }
  if (currentScreen === 'scr-auth') { return true; }
  return false;
}

/* ============================================================================
   GRAMMAR CORRECTION ENGINE (rule-based, on-device)
   Each rule: { id, re, fix(match, groups, offset, full) -> replacement|null,
                why, hindi, practice }
   ============================================================================ */
const IRREGULAR_BASE = {
  went: 'go', saw: 'see', ate: 'eat', took: 'take', gave: 'give', came: 'come', did: 'do',
  made: 'make', wrote: 'write', spoke: 'speak', got: 'get', had: 'have', told: 'tell',
  thought: 'think', bought: 'buy', brought: 'bring', knew: 'know', felt: 'feel', found: 'find',
  left: 'leave', met: 'meet', ran: 'run', said: 'say', sat: 'sit', slept: 'sleep', stood: 'stand',
  won: 'win', drank: 'drink', began: 'begin', broke: 'break', chose: 'choose', drove: 'drive',
  fell: 'fall', flew: 'fly', forgot: 'forget', grew: 'grow', hid: 'hide', rode: 'ride',
  rose: 'rise', sang: 'sing', swam: 'swim', threw: 'throw', wore: 'wear', drew: 'draw',
  paid: 'pay', sent: 'send', spent: 'spend', built: 'build', caught: 'catch', taught: 'teach',
  understood: 'understand', lost: 'lose', put: 'put', cut: 'cut', read: 'read', heard: 'hear',
  held: 'hold', kept: 'keep', meant: 'mean', sold: 'sell', shook: 'shake', shot: 'shoot',
  shut: 'shut', struck: 'strike', swept: 'sweep', swore: 'swear', tore: 'tear', woke: 'wake'
};
const PAST_PART = {
  went: 'gone', saw: 'seen', ate: 'eaten', took: 'taken', gave: 'given', came: 'come',
  did: 'done', wrote: 'written', spoke: 'spoken', got: 'got', knew: 'known', ran: 'run',
  drank: 'drunk', began: 'begun', broke: 'broken', chose: 'chosen', drove: 'driven',
  fell: 'fallen', flew: 'flown', forgot: 'forgotten', grew: 'grown', hid: 'hidden',
  rode: 'ridden', rose: 'risen', sang: 'sung', swam: 'swum', threw: 'thrown', wore: 'worn',
  drew: 'drawn', shook: 'shaken', swore: 'sworn', tore: 'torn', woke: 'woken'
};
const THIRD_PERSON = {
  go: 'goes', do: 'does', have: 'has', be: 'is', say: 'says', try: 'tries', study: 'studies',
  carry: 'carries', fly: 'flies', watch: 'watches', wash: 'washes', catch: 'catches',
  teach: 'teaches', finish: 'finishes', fix: 'fixes', miss: 'misses', play: 'plays'
};
const THIRD_TO_BASE = {
  goes: 'go', does: 'do', has: 'have', is: 'be', says: 'say', tries: 'try', studies: 'study',
  carries: 'carry', flies: 'fly', watches: 'watch', washes: 'wash', catches: 'catch',
  teaches: 'teach', finishes: 'finish', fixes: 'fix', misses: 'miss', plays: 'play'
};
const ING_FORM = {
  come: 'coming', make: 'making', take: 'taking', write: 'writing', run: 'running',
  sit: 'sitting', swim: 'swimming', get: 'getting', begin: 'beginning', stop: 'stopping',
  put: 'putting', lie: 'lying', die: 'dying', live: 'living', use: 'using', drive: 'driving',
  have: 'having', practice: 'practicing', see: 'seeing', agree: 'agreeing', study: 'studying',
  play: 'playing', drink: 'drinking', eat: 'eating', wait: 'waiting', help: 'helping',
  open: 'opening', close: 'closing', start: 'starting', finish: 'finishing', call: 'calling',
  visit: 'visiting', meet: 'meeting', pay: 'paying', buy: 'buying', send: 'sending',
  work: 'working', speak: 'speaking', read: 'reading', learn: 'learning', watch: 'watching',
  listen: 'listening', talk: 'talking', walk: 'walking', go: 'going', do: 'doing',
  cook: 'cooking', sleep: 'sleeping', stay: 'staying', travel: 'traveling'
};
const STATIVE_CONTINUOUS = {
  knowing: 'know', understanding: 'understand', believing: 'believe', wanting: 'want',
  needing: 'need', liking: 'like', preferring: 'prefer', remembering: 'remember',
  forgetting: 'forget', meaning: 'mean', seeming: 'seem', realizing: 'realize',
  realising: 'realise', hating: 'hate', loving: 'love'
};
function thirdPerson(w) {
  const lw = w.toLowerCase();
  if (THIRD_PERSON[lw]) return THIRD_PERSON[lw];
  if (/(s|x|z|ch|sh|o)$/.test(lw)) return lw + 'es';
  if (/[^aeiou]y$/.test(lw)) return lw.slice(0, -1) + 'ies';
  return lw + 's';
}
function ingForm(w) {
  const lw = w.toLowerCase();
  if (ING_FORM[lw]) return ING_FORM[lw];
  if (/e$/.test(lw) && !/ee$/.test(lw)) return lw.slice(0, -1) + 'ing';
  return lw + 'ing';
}
function capLike(src, repl) {
  if (!repl) return repl;
  if (src && /^[A-Z]/.test(src)) return repl.charAt(0).toUpperCase() + repl.slice(1);
  return repl;
}
function titleWords(s) {
  return String(s).split(/\s+/).map(w => w ? w.charAt(0).toUpperCase() + w.slice(1) : w).join(' ');
}
function articleFor(word) {
  const w = String(word).toLowerCase();
  if (/^(uni|use|usu|eu|one|once)/.test(w)) return 'a';
  if (/^(hour|honest|honour|honor|heir)/.test(w)) return 'an';
  return /^[aeiou]/.test(w) ? 'an' : 'a';
}
function pluralizeNoun(n) {
  const w = n.toLowerCase();
  if (/[^aeiou]y$/.test(w)) return n.slice(0, -1) + 'ies';
  if (/(s|x|z|ch|sh)$/.test(w)) return n + 'es';
  return n + 's';
}
const MYSELF_STOP = new Set(['included', 'too', 'also', 'alone', 'and', 'or', 'to', 'for', 'with', 'because', 'since', 'as', 'if', 'when', 'at', 'on', 'in', 'is', 'was', 'am', 'are', 'have', 'has', 'had', 'will', 'can', 'could', 'should', 'would', "don't", "didn't", 'do', 'does', 'did', 'not', 'never', 'always', 'sometimes', 'really', 'very', 'so', 'but', 'yet', 'just', 'only', 'even', 'more', 'most', 'all', 'both', 'each', 'every', 'either', 'neither', 'no', 'none', 'myself', 'yourself', 'himself', 'herself', 'ourselves', 'themselves']);
const PLACES_WITH_THE = ['office', 'market', 'school', 'college', 'temple', 'hospital', 'gym', 'bank', 'station', 'airport', 'hotel'];
const PLACES_NO_THE = ['home', 'work', 'city', 'village'];

const GRAMMAR_RULES = [
  {
    id: 'contractions',
    re: /\b(dont|doesnt|didnt|cant|wont|isnt|arent|wasnt|werent|havent|hasnt|couldnt|shouldnt|wouldnt|mustnt|im|ive|youre|theyre|weve|thats|whats|hes|shes)\b/gi,
    fix: (m, g) => ({ dont: "don't", doesnt: "doesn't", didnt: "didn't", cant: "can't", wont: "won't", isnt: "isn't", arent: "aren't", wasnt: "wasn't", werent: "weren't", havent: "haven't", hasnt: "hasn't", couldnt: "couldn't", shouldnt: "shouldn't", wouldnt: "wouldn't", mustnt: "mustn't", im: "I'm", ive: "I've", youre: "you're", theyre: "they're", weve: "we've", thats: "that's", whats: "what's", hes: "he's", shes: "she's" })[g[0].toLowerCase()],
    why: "Use an apostrophe in short forms (contractions): don't, doesn't, didn't, can't, I'm, that's.",
    hindi: "Short forms mein apostrophe lagta hai — 'don't', 'didn't', 'can't', 'I'm'.",
    practice: "I don't know the answer, but I'm ready to learn."
  },
  {
    id: 'having_doubt_3rd',
    re: /\b(he|she|it)\s+is\s+having\s+(?:a\s+|one\s+|some\s+|any\s+)?doubt(s?)\b/gi,
    fix: (m, g) => g[0] + (g[1] ? ' has questions' : ' has a question'),
    why: "Say 'He/She has a question' (not 'is having a doubt') — use 'has' for possession and 'question' for asking something.",
    hindi: "He/She ke liye 'He has a question' bolein — 'is having a doubt' nahi.",
    practice: 'She has a question about the new process.'
  },
  {
    id: 'agree_verb',
    re: /\b(i|we|they|you|he|she)\s+(?:am|is|are)\s+agree\b/gi,
    fix: (m, g) => g[0] + ' agree',
    why: "'Agree' is a verb by itself. Do not put 'am/is/are' before it — say 'I agree', not 'I am agree'.",
    hindi: "'Agree' khud ek verb hai, isliye iske pehle 'am/is/are' nahi lagta — 'I agree' sahi hai.",
    practice: 'I agree with your point.'
  },
  {
    id: 'agree_negative',
    re: /\b(i|we|they|you|he|she)\s+(?:am|is|are)\s+not\s+agree\b/gi,
    fix: (m, g) => /^(he|she)$/i.test(g[0]) ? g[0] + ' does not agree' : g[0] + ' do not agree',
    why: "'Agree' is a verb: make the negative with 'do/does not agree' — 'I do not agree'.",
    hindi: "Negative banane ke liye 'do/does not agree' use karein — 'I do not agree'.",
    practice: 'I do not agree with that decision.'
  },
  {
    id: 'having_doubt',
    re: /\b(i|we|they|you)\s+(?:am|are)\s+having\s+(?:a\s+|one\s+|some\s+|any\s+)?doubt(s?)\b/gi,
    fix: (m, g) => g[0] + (g[1] ? ' have questions' : ' have a question'),
    why: "In everyday English, say 'I have a question' (not 'I am having a doubt'). Use 'have' for possession and 'question' for asking something.",
    hindi: "'I am having a doubt' ki jagah 'I have a question' bolein — 'doubt' sunne mein ajeeb lagta hai aur 'have' simple present mein aata hai.",
    practice: 'Excuse me, I have a question.'
  },
  {
    id: 'have_doubt',
    re: /\b(have|has)\s+(?:a\s+|one\s+|some\s+|any\s+)?doubt(s?)\b/gi,
    fix: (m, g) => g[0] + (g[1] ? ' questions' : ' a question'),
    why: "Say 'have a question' instead of 'have a doubt' — it sounds more natural in standard English.",
    hindi: "'Doubt' ki jagah 'question' zyada natural hai — 'I have a question'.",
    practice: 'I have a question about the report.'
  },
  {
    id: 'having_possession',
    re: /\b(i|we|they|you)\s+(?:am|are)\s+having\s+(a|an|the|my|your|our|their|this|that|some|many|two|three|four|five|\d+)\b/gi,
    fix: (m, g) => g[0] + ' have ' + g[1],
    why: "For possession or states, use 'have/has', not 'am/is/are having': 'I have a car', 'I have a question'.",
    hindi: "Kisi cheez ke maalik hone ke liye 'have/has' use karein, 'am/is/are having' nahi — 'I have a car'.",
    practice: 'I have a meeting at ten o’clock.'
  },
  {
    id: 'having_possession_3rd',
    re: /\b(he|she|it)\s+is\s+having\s+(a|an|the|his|her|its|this|that|some|many|two|three|four|five|\d+)\b/gi,
    fix: (m, g) => g[0] + ' has ' + g[1],
    why: "For possession, use 'has' with he/she/it: 'He has a car', not 'He is having a car'.",
    hindi: "He/She/It ke liye possession mein 'has' use hota hai — 'He has a car'.",
    practice: 'She has a lot of experience in sales.'
  },
  {
    id: 'myself_intro',
    re: /\bmyself\s+([a-z][a-zA-Z]+(?:\s+[a-z][a-zA-Z]+)?)\b/gi,
    fix: (m, g) => {
      const name = g[0];
      const first = name.split(/\s+/)[0].toLowerCase();
      if (MYSELF_STOP.has(first) || MYSELF_STOP.has(name.toLowerCase())) return null;
      return 'My name is ' + titleWords(name);
    },
    why: "'Myself Pawan' is not standard English. Introduce yourself with 'My name is …' or 'I am …'.",
    hindi: "Apna parichay dene ke liye 'Myself Pawan' nahi, 'My name is Pawan' ya 'I am Pawan' bolein.",
    practice: 'Hello, my name is Pawan. Nice to meet you.'
  },
  {
    id: 'reached_to',
    re: /\b(reach(?:ed|es|ing)?)\s+to\s+(home|office|work|school|college|station|airport|hotel|market|hospital|temple|bank|gym|city|village)\b/gi,
    fix: (m, g) => {
      const verb = g[0], place = g[1].toLowerCase();
      return PLACES_WITH_THE.includes(place) ? verb + ' the ' + place : verb + ' ' + place;
    },
    why: "'Reach' is a transitive verb — do not add 'to' after it: 'reach the office', 'reach home'.",
    hindi: "'Reach' ke baad 'to' nahi lagta — 'reached the office' ya 'reached home' sahi hai.",
    practice: 'I reached the office at nine o’clock.'
  },
  {
    id: 'reached_place_article',
    re: /\b(reach(?:ed|es|ing)?)\s+(office|market|school|college|temple|hospital|gym|bank|station|airport|hotel)\b/gi,
    fix: (m, g) => g[0] + ' the ' + g[1].toLowerCase(),
    why: "Use 'the' before a specific place: 'reached the office', 'reached the station'.",
    hindi: "Kisi khaas jagah se pehle 'the' lagta hai — 'reached the office'.",
    practice: 'We reached the station before the train arrived.'
  },
  {
    id: 'to_home',
    re: /\b(go|going|goes|went|come|coming|comes|came|get|getting|got|back|return|returned|walk|walking|walked)\s+to\s+home\b/gi,
    fix: (m, g) => g[0] + ' home',
    why: "'Home' does not take 'to' after verbs of movement: 'go home', 'come home', 'get home'.",
    hindi: "'Home' ke pehle 'to' nahi lagta — 'go home', 'come home' sahi hai.",
    practice: 'I usually go home at six o’clock.'
  },
  {
    id: 'he_dont',
    re: /\b(he|she|it|this|that|everyone|everybody|someone|somebody|nobody)\s+don'?t\b/gi,
    fix: (m, g) => g[0] + " doesn't",
    why: "With he/she/it (and singular subjects), use 'doesn't', not 'don't': 'He doesn't know'.",
    hindi: "He/She/It ke saath 'doesn't' lagta hai, 'don't' nahi — 'He doesn't know'.",
    practice: "He doesn't know the answer yet."
  },
  {
    id: 'he_do_not',
    re: /\b(he|she|it)\s+do\s+not\b/gi,
    fix: (m, g) => g[0] + ' does not',
    why: "With he/she/it, use 'does not' (doesn't), not 'do not'.",
    hindi: "He/She/It ke saath 'does not' aata hai, 'do not' nahi.",
    practice: "She does not work on Saturdays."
  },
  {
    id: 'aux_past_base',
    re: /\b(didn'?t|did\s+not|did|doesn'?t|does\s+not|does|don'?t|do\s+not|do)\s+((?:you|he|she|it|we|they|i|pawan|[a-z]+)\s+)?(went|saw|ate|took|gave|came|made|wrote|spoke|got|had|told|thought|bought|brought|knew|felt|found|left|met|ran|said|sat|slept|stood|won|did|drank|began|broke|chose|drove|fell|flew|forgot|grew|hid|rode|rose|sang|swam|threw|wore|drew|paid|sent|spent|built|caught|taught|understood|lost|put|cut|read|heard|held|kept|meant|sold|shook|shot|shut|struck|swept|swore|tore|woke)\b/gi,
    fix: (m, g) => {
      const base = IRREGULAR_BASE[g[2].toLowerCase()] || g[2].toLowerCase();
      return g[0] + ' ' + (g[1] || '') + base;
    },
    why: "After 'did / didn't / do / does', always use the base form of the verb: 'didn't go', 'did you go' — not 'didn't went'.",
    hindi: "'Did/didn't' ke baad verb ka base form aata hai — 'didn't go' sahi hai, 'didn't went' nahi.",
    practice: "I didn't go to the office yesterday."
  },
  {
    id: 'does_third_base',
    re: /\b(doesn'?t|does\s+not|does)\s+((?:he|she|it|we|they|you|i|[a-z]+)\s+)?(goes|does|has|knows|wants|needs|likes|works|comes|takes|makes|gets|gives|plays|studies|watches|speaks|writes|reads|eats|drinks|walks|talks|looks|feels|thinks|says|tells|helps|tries|buys|pays|sends|meets|drives|uses|opens|closes|starts|finishes|calls|visits|lives|sleeps|runs|sits|stands)\b/gi,
    fix: (m, g) => {
      const w = g[2].toLowerCase();
      const base = THIRD_TO_BASE[w] || (w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.endsWith('es') && /(s|x|z|ch|sh|o)es$/.test(w) ? w.slice(0, -2) : w.replace(/s$/, ''));
      return g[0] + ' ' + (g[1] || '') + base;
    },
    why: "After 'does / doesn't', use the base verb without -s: 'doesn't know', 'does she go' — not 'doesn't knows'.",
    hindi: "'Does/doesn't' ke baad verb se '-s' hat jata hai — 'doesn't know' sahi hai.",
    practice: "She doesn't like cold coffee."
  },
  {
    id: 'perfect_participle',
    re: /\b(have|has|had|haven'?t|hasn'?t|hadn'?t)\s+(went|saw|ate|took|gave|came|did|wrote|spoke|got|knew|ran|drank|began|broke|chose|drove|fell|flew|forgot|grew|hid|rode|rose|sang|swam|threw|wore|drew|shook|swore|tore|woke)\b/gi,
    fix: (m, g) => g[0] + ' ' + (PAST_PART[g[1].toLowerCase()] || g[1]),
    why: "With have/has/had (present perfect), use the past participle: 'have gone', 'has written' — not 'have went'.",
    hindi: "Have/has/had ke baad verb ka past participle (third form) aata hai — 'have gone', 'have eaten'.",
    practice: 'I have gone to the office already.'
  },
  {
    id: 'stative_continuous',
    re: /\b(i|we|they|you|he|she)\s+(?:am|is|are)\s+(knowing|understanding|believing|wanting|needing|liking|preferring|remembering|forgetting|meaning|seeming|realizing|realising|hating|loving)\b/gi,
    fix: (m, g) => g[0] + ' ' + (STATIVE_CONTINUOUS[g[1].toLowerCase()] || g[1]),
    why: "State verbs (know, understand, want, like…) are not used in the continuous form. Say 'I know', not 'I am knowing'.",
    hindi: "'Know, understand, want' jaise state verbs ka -ing form nahi hota — 'I know' sahi hai, 'I am knowing' nahi.",
    practice: 'I understand your point completely.'
  },
  {
    id: 'missing_ing',
    re: /\b(am|is|are|was|were|i'?m|he'?s|she'?s|it'?s|we'?re|they'?re)\s+(go|come|do|make|take|eat|work|study|play|watch|speak|write|read|learn|practice|practise|wait|talk|walk|run|sit|stand|sleep|drink|buy|pay|send|meet|drive|use|open|close|start|finish|call|visit|live|help|try|enjoy|listen|travel|stay|cook|swim)\b/gi,
    fix: (m, g) => g[0] + ' ' + ingForm(g[1]),
    why: "After am/is/are, use the -ing form for actions happening now: 'I am going', not 'I am go'.",
    hindi: "Am/is/are ke baad verb mein '-ing' lagta hai — 'I am going', 'She is working'.",
    practice: 'I am going to the office now.'
  },
  {
    id: 'return_back',
    re: /\b(return(?:ed|s|ing)?)\s+back\b/gi,
    fix: (m, g) => g[0],
    why: "'Return' already means 'go back' — 'return back' is redundant. Say 'return to the office' or 'come back'.",
    hindi: "'Return' mein hi 'wapas' ka matlab hai — 'return to the office' ya 'come back' bolein.",
    practice: 'I will return to the office after lunch.'
  },
  {
    id: 'going_to_place',
    re: /\b(going|go|goes|went|come|coming|came|walk|walking|walked|rush|rushing|rushed|head|heading|headed|travel|traveling|travelling|drive|driving|drove|return|returns|returning|returned|get|getting|got)\s+(?:(to)\s+)?(office|market|school|college|temple|hospital|gym|bank|station|airport|hotel)\b/gi,
    fix: (m, g) => g[0] + ' to the ' + g[2].toLowerCase(),
    why: "Movement towards a place needs 'to', and a specific place usually takes 'the': 'going to the office', 'went to the station'.",
    hindi: "Kisi jagah ki taraf jaane ke liye 'to' lagta hai aur jagah se pehle 'the' — 'going to the office'.",
    practice: 'Today I am going to the office.'
  },
  {
    id: 'can_able',
    re: /\b(can|could|cannot|can'?t|couldn'?t)\s+(?:be\s+)?able\s+to\b/gi,
    fix: (m, g) => g[0],
    why: "'Can' already means 'be able to'. Use one, not both: 'I can swim', not 'I can able to swim'.",
    hindi: "'Can' ka matlab hi 'able to' hota hai — dono ek saath nahi: 'I can speak English'.",
    practice: 'I can speak English confidently.'
  },
  {
    id: 'i_with_s_verb',
    re: /\b(i|we|they|you)\s+(belongs|works|goes|comes|likes|wants|needs|knows|thinks|lives|speaks|writes|reads|plays|studies|watches|talks|walks|runs|sits|stands|takes|makes|gets|gives|does|has|feels|looks|tries|helps|manages|handles|leads|uses|sends|meets)\b/gi,
    fix: (m, g) => {
      const w = g[1].toLowerCase();
      const base = THIRD_TO_BASE[w] || (w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.endsWith('oes') ? w.slice(0, -2) : w.replace(/s$/, ''));
      return g[0] + ' ' + base;
    },
    why: "With I/we/they/you, use the base verb without -s: 'I belong', 'they work' — not 'I belongs'.",
    hindi: "I/we/they/you ke saath verb mein -s nahi lagta — 'I work', 'They go'.",
    practice: 'I work in an IT company in Bengaluru.'
  },
  {
    id: 'he_base_verb',
    re: /\b(he|she|it)\s+(go|come|work|like|want|need|know|think|play|study|live|speak|write|read|watch|teach|help|make|take|get|give|say|tell|eat|drink|walk|talk|look|feel|love|open|close|start|finish|call|visit|buy|pay|send|meet|drive|use|try|ask|answer|enjoy|carry|fly|stay|wake|wash|catch|bring|build|sleep|run|sit|stand|manage|handle|lead|present|support|explain|suggest|recommend|prepare|report|do)\b/gi,
    fix: (m, g, offset, full) => {
      const prefix = full.slice(0, offset);
      if (/(?:\b(?:do|does|did|will|would|can|could|should|may|might|must|shall|let|to|not|don't|doesn't|didn't|won't|can't|couldn't|shouldn't|wouldn't|mustn't|if|when|till|until|unless|wish)\s*)$/i.test(prefix)) return null;
      return g[0] + ' ' + thirdPerson(g[1]);
    },
    why: "With he/she/it in the present simple, add -s/-es to the verb: 'he goes', 'she works'.",
    hindi: "He/She/It ke saath present simple mein verb mein -s/-es lagta hai — 'He goes', 'She works'.",
    practice: 'He works hard and never gives up.'
  },
  {
    id: 'subject_is_are',
    re: /\b(i)\s+(?:is|are)\b/gi,
    fix: (m, g) => g[0] + ' am',
    why: "Use 'am' with I: 'I am ready', 'I am a student'.",
    hindi: "I ke saath hamesha 'am' aata hai — 'I am ready'.",
    practice: 'I am ready for the interview.'
  },
  {
    id: 'plural_is',
    re: /\b(we|they|you)\s+is\b/gi,
    fix: (m, g) => g[0] + ' are',
    why: "Match the verb with the subject: we/they/you → are, he/she/it → is, I → am.",
    hindi: "Subject ke hisaab se verb lagayein: we/they/you → are; he/she/it → is; I → am.",
    practice: 'They are working on the new project.'
  },
  {
    id: 'singular_are',
    re: /\b(he|she|it)\s+are\b/gi,
    fix: (m, g) => g[0] + ' is',
    why: "Match the verb with the subject: he/she/it → is; we/they/you → are.",
    hindi: "He/She/It ke saath 'is' lagta hai, 'are' nahi.",
    practice: 'She is our new team lead.'
  },
  {
    id: 'profession_article',
    re: /\b(am|is|are|was|were)\s+(student|engineer|doctor|teacher|manager|developer|designer|accountant|nurse|lawyer|scientist|driver|farmer|businessman|businesswoman|entrepreneur|chef|artist|writer|singer|actor|employee|worker|consultant|analyst|architect|professor|officer|clerk|salesman|saleswoman)\b/gi,
    fix: (m, g) => g[0] + ' ' + articleFor(g[1]) + ' ' + g[1].toLowerCase(),
    why: "Singular jobs and roles need 'a/an': 'I am a student', 'She is an engineer'.",
    hindi: "Singular profession ke pehle 'a/an' lagta hai — 'I am a software engineer', 'She is an engineer'.",
    practice: 'I am a software engineer in a product company.'
  },
  {
    id: 'discuss_about',
    re: /\b(discuss(?:ed|es|ing)?)\s+about\b/gi,
    fix: (m, g) => g[0],
    why: "'Discuss' already means 'talk about' — do not add 'about': 'discuss the plan', not 'discuss about the plan'.",
    hindi: "'Discuss' ke baad 'about' nahi lagta — 'Let's discuss the project' sahi hai.",
    practice: "Let's discuss the project timeline."
  },
  {
    id: 'repeat_again',
    re: /\b(repeat(?:ed|s|ing)?)\s+(?:it\s+)?again\b/gi,
    fix: (m, g) => g[0],
    why: "'Repeat' already means 'do or say again', so 'again' is unnecessary: 'Could you repeat that?'",
    hindi: "'Repeat' ka matlab hi 'again' hota hai — 'Could you please repeat that?' bolein.",
    practice: 'Could you please repeat that a little slower?'
  },
  {
    id: 'double_comparative',
    re: /\b(?:more\s+(better|worse|bigger|smaller|faster|slower|higher|lower|easier|harder)|most\s+(best|worst|biggest|smallest|fastest|slowest|highest|lowest|easiest|hardest))\b/gi,
    fix: (m, g) => g[0],
    why: "Don't use 'more/most' with a comparative or superlative form: say 'better' or 'the best'.",
    hindi: "'More better' ya 'most best' galat hai — sirf 'better' ya 'the best' bolein.",
    practice: 'This plan is better than the old one.'
  },
  {
    id: 'one_of_plural',
    re: /\b(one|none|each|every)\s+of\s+(my|our|your|his|her|their)\s+(friend|colleague|brother|sister|teacher|student|manager|team\s+member|customer|client|relative|cousin|neighbour|neighbor|employee|boss)\b/gi,
    fix: (m, g) => g[0] + ' of ' + g[1] + ' ' + pluralizeNoun(g[2]),
    why: "'One of' is followed by a plural noun: 'one of my friends', 'one of our clients'.",
    hindi: "'One of' ke baad noun plural hota hai — 'one of my friends'.",
    practice: 'One of my friends works at that company.'
  },
  {
    id: 'uncountable_plural',
    re: /\b(informations|advices|equipments|furnitures|knowledges|softwares|luggages|homeworks|trainings|feedbacks|staffs|traffics|weathers)\b/gi,
    fix: (m, g) => ({ informations: 'information', advices: 'advice', equipments: 'equipment', furnitures: 'furniture', knowledges: 'knowledge', softwares: 'software', luggages: 'luggage', homeworks: 'homework', trainings: 'training', feedbacks: 'feedback', staffs: 'staff', traffics: 'traffic', weathers: 'weather' })[g[0].toLowerCase()],
    why: "This noun is uncountable in English and has no plural -s: 'information', 'advice', 'equipment', 'homework'.",
    hindi: "Ye uncountable nouns hain — inme '-s' nahi lagta: 'information', 'advice', 'equipment'.",
    practice: 'Thank you for sharing this useful information.'
  },
  {
    id: 'each_every_plural',
    re: /\b(each|every)\s+(students|employees|customers|people|members|friends|workers|children|managers|clients)\b/gi,
    fix: (m, g) => g[0] + ' ' + ({ students: 'student', employees: 'employee', customers: 'customer', people: 'person', members: 'member', friends: 'friend', workers: 'worker', children: 'child', managers: 'manager', clients: 'client' })[g[1].toLowerCase()],
    why: "'Each / every' is followed by a singular noun: 'every student', 'each employee'.",
    hindi: "'Each/every' ke baad noun singular aata hai — 'every employee'.",
    practice: 'Every employee must attend the meeting.'
  },
  {
    id: 'these_kind_of',
    re: /\b(these|those)\s+kind\s+of\b/gi,
    fix: (m, g) => (/^these$/i.test(g[0]) ? 'this' : 'that') + ' kind of',
    why: "Use 'this/that kind of' (singular) or 'these/those kinds of' (plural), not 'these kind of'.",
    hindi: "'These kind of' ki jagah 'this kind of' ya 'these kinds of' bolein.",
    practice: 'I enjoy this kind of challenging work.'
  },
  {
    id: 'listen_to',
    re: /\b(listen(?:ed|s|ing)?)\s+(music|songs|radio|me|him|her|them|us|the\s+(?:teacher|speaker|audio|recording|news|podcast))\b/gi,
    fix: (m, g) => g[0] + ' to ' + g[1],
    why: "'Listen' needs 'to' before the object: 'listen to music', 'listen to me'.",
    hindi: "'Listen' ke baad 'to' lagta hai — 'listen to music', 'listen to me'.",
    practice: 'I listen to English podcasts every morning.'
  },
  {
    id: 'good_in',
    re: /\b(good|better|best|bad|weak|excellent|brilliant)\s+in\s+(english|maths?|mathematics|science|speaking|writing|communication|coding|programming|sports|teamwork|time\s+management|grammar|vocabulary|presentations?)\b/gi,
    fix: (m, g) => g[0] + ' at ' + g[1],
    why: "Use 'good at' for skills and subjects: 'good at English', 'good at speaking'.",
    hindi: "Skills ke liye 'good at' bolte hain — 'good at English', 'good at coding'.",
    practice: 'She is good at explaining complex ideas.'
  },
  {
    id: 'married_with',
    re: /\b(married|marry)\s+with\b/gi,
    fix: (m, g) => g[0] + ' to',
    why: "'Marry' and 'married' take 'to': 'She is married to an engineer'.",
    hindi: "'Married' ke baad 'to' lagta hai — 'married to'.",
    practice: 'She is married to an engineer.'
  },
  {
    id: 'is_depends',
    re: /\b(is|are)\s+(depends|means|includes|requires|needs|matters)\b/gi,
    fix: (m, g) => g[1].toLowerCase(),
    why: "Do not use 'is/are' before a main verb: 'It depends on the client', not 'It is depends on the client'.",
    hindi: "Main verb se pehle 'is/are' nahi lagta — 'It depends on the situation' sahi hai.",
    practice: 'It depends on the client’s feedback.'
  },
  {
    id: 'good_name',
    re: /\b(what\s+is\s+your|may\s+i\s+know\s+your)\s+good\s+name\b/gi,
    fix: (m, g) => g[0] + ' name',
    why: "'Good name' is Indian-English usage. Standard English is simply 'What is your name?' or 'May I ask your name?'",
    hindi: "'Good name' ki jagah simple 'What is your name?' ya 'May I ask your name?' bolein.",
    practice: 'What is your name, please?'
  }
];

/** Polish capitalization, 'I', spacing and end punctuation without logging issues. */
function polishSentence(text) {
  let s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s) return s;
  s = s.replace(/\bi\b/g, 'I');
  s = s.replace(/\bi('m|'ve|'ll|'d|’m|’ve|’ll|’d)\b/gi, m => 'I' + m.slice(1));
  s = s.replace(/\s+([,.!?;:])/g, '$1');
  s = s.replace(/([,.!?;:])(?=[^\s\d"”’)\]])/g, '$1 ');
  s = s.replace(/\s+/g, ' ').trim();
  // capitalize sentence starts
  s = s.replace(/(^|[.!?]\s+)([a-z])/g, (m, p, c) => p + c.toUpperCase());
  // standalone lowercase 'i' again after capitals
  s = s.replace(/\bi\b/g, 'I');
  if (!/[.!?…"'”’)]$/.test(s)) {
    const qStart = /^(what|where|when|why|who|whom|whose|which|how|do|does|did|can|could|would|will|shall|should|may|might|must|is|are|was|were)\b/i.test(s)
      || /^(have|has|had)\s+(you|we|they|he|she|it|i)\b/i.test(s);
    s += qStart ? '?' : '.';
  }
  return s;
}

function applyRule(rule, text, issues) {
  return text.replace(rule.re, function (match) {
    const args = Array.prototype.slice.call(arguments, 1);
    const offset = args[args.length - 2];
    const full = args[args.length - 1];
    const groups = args.slice(0, args.length - 2);
    let replacement;
    try { replacement = rule.fix(match, groups, offset, full); } catch (e) { console.warn('rule failed', rule.id, e); return match; }
    if (replacement == null) return match;
    replacement = capLike(match, replacement);
    if (replacement === match) return match;
    issues.push({ rule: rule.id, wrong: match, right: replacement, why: rule.why, hindi: rule.hindi, practice: rule.practice });
    return replacement;
  });
}

/** Analyze one sentence/utterance. Returns { original, corrected, issues, changed }. */
function analyzeSentence(raw) {
  const original = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!original) return { original: '', corrected: '', issues: [], changed: false };
  let working = original;
  const issues = [];
  for (let i = 0; i < GRAMMAR_RULES.length; i++) {
    working = applyRule(GRAMMAR_RULES[i], working, issues);
  }
  working = polishSentence(working);
  return { original, corrected: working, issues, changed: issues.length > 0 };
}

/** Corrected text without logging (used for polishing teacher/prompt text). */
function safeCorrect(text) {
  try {
    let w = String(text || '');
    for (let i = 0; i < GRAMMAR_RULES.length; i++) w = w.replace(GRAMMAR_RULES[i].re, function (match) {
      const args = Array.prototype.slice.call(arguments, 1);
      const groups = args.slice(0, args.length - 2);
      const offset = args[args.length - 2], full = args[args.length - 1];
      let r; try { r = GRAMMAR_RULES[i].fix(match, groups, offset, full); } catch (e) { return match; }
      if (r == null || r === match) return match;
      return capLike(match, r);
    });
    return polishSentence(w);
  } catch (e) { return text; }
}

function logCorrection(record) {
  const st = state();
  if (record && record.issues && record.issues.length) st.stats.corrections++;
  st.history.corrections.unshift(record);
  if (st.history.corrections.length > 250) st.history.corrections.length = 250;
  saveState();
}

/** HTML for a full correction card (Original / Correct / What Was Wrong / Explanation / Practice). */
function correctionCardHTML(rec, opts = {}) {
  const issues = rec.issues || [];
  const wrongText = issues.map(i => `“${esc(i.wrong)}” → “${esc(i.right)}”`).join('<br>') || '—';
  const explain = issues.map(i => esc(i.why)).filter((v, idx, a) => a.indexOf(v) === idx).join(' ');
  const hindi = state().settings.hindi && issues.length ? issues.map(i => i.hindi).filter((v, idx, a) => a.indexOf(v) === idx).join(' ') : '';
  const practice = (issues[0] && issues[0].practice) || rec.corrected;
  const idAttr = rec.id ? ` data-cid="${esc(String(rec.id))}"` : '';
  const actions = opts.actions === false ? '' : `<div class="cc-actions">
      <button type="button" data-cc="hear" data-text="${esc(rec.corrected)}">🔊 Hear Correct</button>
      <button type="button" class="fill" data-cc="repeat" data-text="${esc(practice)}">🗣️ Repeat After Me</button>
      ${opts.dismiss !== false ? '<button type="button" data-cc="dismiss">✓ Got it</button>' : ''}
    </div>`;
  return `<div class="correction-card"${idAttr}>
    <div class="cc-title">📝 Correction${rec.feedback ? ' · ' + esc(rec.feedback) : ''}</div>
    <div class="cc-row"><div class="lbl">Original Sentence</div><div class="orig">${esc(rec.original)}</div></div>
    <div class="cc-row"><div class="lbl">Correct Sentence</div><div class="fix">${esc(rec.corrected)}</div></div>
    <div class="cc-row"><div class="lbl">What Was Wrong</div><div>${wrongText}</div></div>
    <div class="cc-row"><div class="lbl">Simple Explanation</div><div>${explain || '—'}</div></div>
    ${hindi ? `<div class="cc-row"><div class="lbl">Hindi Explanation</div><div class="hindi">${esc(hindi)}</div></div>` : ''}
    <div class="cc-row"><div class="lbl">Practice Sentence</div><div class="practice">${esc(practice)}</div></div>
    ${actions}
  </div>`;
}

/** Build a "positive feedback" note for clean sentences. */
function cleanNoteHTML(rec) {
  return `<div class="correction-card clean"><div class="cc-title">✅ Well said!</div>
    <div class="cc-row"><div class="lbl">Your Sentence</div><div class="fix">${esc(rec.corrected)}</div></div>
    <div class="cc-row"><div class="lbl">Grammar</div><div>No corrections needed. Keep going!</div></div>
  </div>`;
}

/* ============================================================================
   LEARNING CONTENT — modules, vocabulary, pronunciation practice
   ============================================================================ */
const MODULES = [
  {
    id: 'interview', name: 'Job Interview', emoji: '🎯', short: 'Introduce yourself & answer common questions',
    desc: 'Practice self-introduction, strengths, experience and salary questions for real interviews.',
    phrases: ['I would like to introduce myself.', 'I have three years of experience in…', 'My greatest strength is…', 'I am looking for a role where I can grow.'],
    prompts: [
      'Let’s start with a classic interview question. Tell me a little about yourself.',
      'What made you apply for this role?',
      'What is your biggest professional strength?',
      'Tell me about a challenge you faced at work and how you handled it.',
      'Where do you see yourself in three years?',
      'Why should we hire you? What makes you different?',
      'Do you have any questions for the interviewer?'
    ]
  },
  {
    id: 'office', name: 'Office Communication', emoji: '🏢', short: 'Speak clearly with colleagues every day',
    desc: 'Routine workplace English: asking for help, clarifying tasks, updating teammates and small talk.',
    phrases: ['Could you please clarify this point?', 'I am working on the report right now.', 'Let me get back to you shortly.', 'Just to confirm, the deadline is Friday.'],
    prompts: [
      'Good morning! How is your work going today?',
      'A colleague asks you for an update on a task. What would you say?',
      'You did not understand an instruction in a meeting. How do you ask for clarification politely?',
      'You need help from a teammate who is busy. How do you ask?',
      'Your manager asks why a task is delayed. Explain politely.',
      'You want to leave early today. How do you tell your manager?'
    ]
  },
  {
    id: 'managers', name: 'Talking to Managers', emoji: '📈', short: 'Update, persuade and ask your boss',
    desc: 'Give status updates, raise concerns and talk about your goals with confidence.',
    phrases: ['I would like to give you a quick update.', 'May I share a concern about the timeline?', 'I would appreciate your guidance on this.', 'I would like to discuss my growth plan.'],
    prompts: [
      'Your manager asks for a quick status update on your project. Go ahead.',
      'You disagree with a decision your manager made. How do you express it respectfully?',
      'You want to ask for additional resources or extra time. What do you say?',
      'You have too many tasks and need help prioritizing. Talk to your manager.',
      'You want to discuss a salary revision or promotion. How do you start the conversation?',
      'How would you say no to an unrealistic deadline professionally?'
    ]
  },
  {
    id: 'customers', name: 'Customer Conversations', emoji: '🤝', short: 'Serve, explain and satisfy customers',
    desc: 'Greet customers, understand their needs, handle confusion and end on a positive note.',
    phrases: ['How may I help you today?', 'Let me check that for you right away.', 'I completely understand your concern.', 'Is there anything else I can help you with?'],
    prompts: [
      'A customer walks in. Greet them and ask how you can help.',
      'The customer asks about a product you do not know much about. What do you say?',
      'A customer is confused about pricing. Explain it clearly and politely.',
      'The customer says the product is too expensive. How do you respond?',
      'A customer wants a service that is currently unavailable. Suggest an alternative.',
      'End the conversation and ask for feedback or another visit.'
    ]
  },
  {
    id: 'meetings', name: 'Business Meetings', emoji: '📋', short: 'Share ideas, agree & disagree politely',
    desc: 'Speak up in meetings: give opinions, interrupt politely, agree, disagree and summarize.',
    phrases: ['Could I add something here?', 'I see your point, however…', 'Let’s park this and come back to it later.', 'To summarize, we have agreed on three points.'],
    prompts: [
      'The meeting has started. How do you introduce your idea to the team?',
      'You want to politely interrupt a colleague who has been speaking for a long time. What do you say?',
      'Someone proposes a plan you disagree with. Disagree politely and give a reason.',
      'You need to ask a question about the budget in the meeting. Ask it now.',
      'The team cannot agree on a deadline. Suggest a compromise.',
      'The meeting is ending. Summarize the key decisions and next steps.'
    ]
  },
  {
    id: 'telephone', name: 'Telephone English', emoji: '📞', short: 'Make & receive calls confidently',
    desc: 'Phone greetings, transferring calls, taking messages and spelling names clearly.',
    phrases: ['Hello, this is Pawan from LINGORA.', 'May I speak to Mr. Sharma, please?', 'Could I take a message?', 'Sorry, could you repeat that? The line is not very clear.'],
    prompts: [
      'The phone rings. Answer it professionally and say who you are.',
      'You want to speak to the accounts manager. Make the call.',
      'The person you want is not available. Ask when they will be back.',
      'Take a message for a colleague who is not at their desk.',
      'The caller is speaking too fast and you cannot hear clearly. What do you say?',
      'You are putting a caller on hold. Explain it politely and then end the call.'
    ]
  },
  {
    id: 'sales', name: 'Sales & Persuasion', emoji: '💼', short: 'Pitch, persuade & close a deal',
    desc: 'Present value, handle objections and ask for the sale with confident English.',
    phrases: ['Our solution helps you save both time and money.', 'What matters most to you in this decision?', 'Many of our clients faced the same issue.', 'Shall I send you a detailed proposal?'],
    prompts: [
      'Introduce your product or service to a new customer in one or two sentences.',
      'Ask the customer what problem they want to solve.',
      'Explain one clear benefit of your product.',
      'The customer says they need to think about it. How do you respond?',
      'The customer compares you with a cheaper competitor. What do you say?',
      'Close the conversation by asking for the sale or the next step.'
    ]
  },
  {
    id: 'support', name: 'Customer Support', emoji: '🛠️', short: 'Handle issues, complaints & tickets',
    desc: 'Empathize, troubleshoot, set expectations and follow up like a professional.',
    phrases: ['I understand how frustrating this must be.', 'Let me look into this and get back to you within 24 hours.', 'Could you please share your order number?', 'Thank you for your patience while we resolve this.'],
    prompts: [
      'A customer reports that the product stopped working. Greet them and ask for details.',
      'The customer is angry and wants an immediate refund. Respond calmly.',
      'You need more information from the customer. Ask for the details you require.',
      'The issue will take three days to fix. Explain the timeline and set expectations.',
      'The customer is not satisfied with your answer. What do you say next?',
      'Follow up with the customer after the issue is resolved.'
    ]
  },
  {
    id: 'presentation', name: 'Presentations', emoji: '🎤', short: 'Open, explain & close with impact',
    desc: 'Structure a talk: introduce your topic, explain visuals, answer questions and close strongly.',
    phrases: ['Today I would like to talk about…', 'As you can see from this slide…', 'To put it simply…', 'Thank you for listening. I am happy to take questions.'],
    prompts: [
      'Open your presentation with a strong introduction of the topic.',
      'Explain the first key point of your presentation clearly.',
      'Describe a chart or a slide to your audience.',
      'The audience looks confused. Simplify your explanation now.',
      'Someone asks a difficult question you do not know the answer to. How do you respond?',
      'Close the presentation and invite questions.'
    ]
  },
  {
    id: 'email', name: 'Email & Business Writing', emoji: '✉️', short: 'Say it clearly, politely & briefly',
    desc: 'Turn your thoughts into clear, professional email sentences you can write and say.',
    phrases: ['I am writing to follow up on…', 'Please find the details below.', 'Could you please confirm by Friday?', 'Thank you for your quick response.'],
    prompts: [
      'Say in full sentences: what do you want to write in an email to a client?',
      'Turn this into a polite request: send me the report by Friday.',
      'Write a short reply accepting a meeting invitation.',
      'Write an email apologizing for a late delivery, politely.',
      'You want to follow up on an email you sent two days ago. What do you say?',
      'Write a short closing line for a business email.'
    ]
  },
  {
    id: 'leadership', name: 'Leadership English', emoji: '🌟', short: 'Inspire, guide & give feedback',
    desc: 'Communicate like a leader: set vision, give feedback, motivate and handle tough talks.',
    phrases: ['I appreciate the effort the team has put in.', 'Let’s look at the bigger picture.', 'How can I support you to achieve this?', 'I trust you to take ownership of this task.'],
    prompts: [
      'Your team completed a tough project successfully. Praise them in two or three sentences.',
      'A team member made a mistake. Give constructive feedback kindly.',
      'Set a clear and motivating goal for your team this month.',
      'The team is demotivated after a failure. Motivational words, please.',
      'You need to delegate an important task. Ask a team member to own it.',
      'Share your leadership philosophy in simple, confident English.'
    ]
  }
];
function getModule(id) { return MODULES.find(m => m.id === id) || null; }

/* -------------------------------- vocabulary ------------------------------- */
const VOCAB = [
  { id: 'v01', w: 'resume', pos: 'noun', m: 'A short written summary of your education, skills and work experience.', hi: 'apni padhai aur kaam ka vivaran', ex: 'Please send me your updated resume before the interview.' },
  { id: 'v02', w: 'qualification', pos: 'noun', m: 'An exam you have passed or a skill that makes you suitable for a job.', hi: 'yogyata / degree', ex: 'Her qualifications match the job description perfectly.' },
  { id: 'v03', w: 'achievement', pos: 'noun', m: 'Something good and impressive that you have succeeded in doing.', hi: 'uplabdhi / safalta', ex: 'My biggest achievement was increasing sales by twenty percent.' },
  { id: 'v04', w: 'candidate', pos: 'noun', m: 'A person who is applying for a job or being considered for a position.', hi: 'umeedwar', ex: 'We interviewed five candidates for the manager position.' },
  { id: 'v05', w: 'recruit', pos: 'verb', m: 'To find and hire new people for a company.', hi: 'nayi bharti karna', ex: 'The company plans to recruit ten engineers this year.' },
  { id: 'v06', w: 'promotion', pos: 'noun', m: 'A move to a higher position or rank at work.', hi: 'padonnati', ex: 'She received a promotion after leading the project successfully.' },
  { id: 'v07', w: 'expertise', pos: 'noun', m: 'A high level of knowledge or skill in a particular area.', hi: 'vishesh gyan', ex: 'He has strong expertise in digital marketing.' },
  { id: 'v08', w: 'confident', pos: 'adjective', m: 'Sure about your own abilities and not afraid to speak or act.', hi: 'atmavishwasi', ex: 'A confident handshake creates a good first impression.' },

  { id: 'v09', w: 'agenda', pos: 'noun', m: 'A list of topics to be discussed in a meeting.', hi: 'baithak ka vishay-suchi', ex: 'The first item on the agenda is the quarterly budget.' },
  { id: 'v10', w: 'deadline', pos: 'noun', m: 'The latest time or date by which something must be finished.', hi: 'kaam poorne ki aakhri tareekh', ex: 'We must submit the proposal before the deadline.' },
  { id: 'v11', w: 'milestone', pos: 'noun', m: 'An important stage or event in the progress of a project.', hi: 'mahatvapoorn padav', ex: 'Completing the prototype was a major milestone for the team.' },
  { id: 'v12', w: 'minutes', pos: 'noun', m: 'Official written notes of what was said at a meeting.', hi: 'baithak ke karyavritt', ex: 'Could you take the minutes of today’s meeting?' },
  { id: 'v13', w: 'consensus', pos: 'noun', m: 'A general agreement reached by all members of a group.', hi: 'sabki sehmati', ex: 'After a long discussion, we reached a consensus on the plan.' },
  { id: 'v14', w: 'postpone', pos: 'verb', m: 'To change an event or meeting to a later time or date.', hi: 'taal dena', ex: 'We have to postpone the meeting until Monday.' },
  { id: 'v15', w: 'prioritize', pos: 'verb', m: 'To decide which tasks are the most important to do first.', hi: 'pehle kya karna hai, yeh tay karna', ex: 'Let’s prioritize the urgent client issues first.' },
  { id: 'v16', w: 'delegate', pos: 'verb', m: 'To give part of your work or authority to someone else.', hi: 'kaam kisi aur ko saunpna', ex: 'A good manager knows how to delegate tasks effectively.' },

  { id: 'v17', w: 'concise', pos: 'adjective', m: 'Short, clear and without unnecessary words.', hi: 'sankshipt aur saaf', ex: 'Please keep your email concise and easy to read.' },
  { id: 'v18', w: 'clarify', pos: 'verb', m: 'To make something easier to understand by explaining it.', hi: 'spasht karna', ex: 'Could you clarify the payment terms in the contract?' },
  { id: 'v19', w: 'attachment', pos: 'noun', m: 'A file such as a document or image sent with an email.', hi: 'email ke saath judi file', ex: 'Please find the invoice in the attachment.' },
  { id: 'v20', w: 'follow-up', pos: 'noun', m: 'An extra message or action to check on something or continue it.', hi: 'aage ki yaad-dilana / baatcheet', ex: 'I sent a follow-up email to the client after two days.' },
  { id: 'v21', w: 'summarize', pos: 'verb', m: 'To give the main points of something in a short and clear way.', hi: 'saaransh dena', ex: 'Let me summarize the key decisions from our call.' },
  { id: 'v22', w: 'formal', pos: 'adjective', m: 'Following official rules of polite and professional behaviour.', hi: 'aupcharik', ex: 'Use a formal tone when you write to senior management.' },
  { id: 'v23', w: 'acknowledge', pos: 'verb', m: 'To confirm that you have received or noticed something.', hi: 'swikar karna / suchna dena', ex: 'Please acknowledge receipt of this email.' },
  { id: 'v24', w: 'request', pos: 'noun', m: 'A polite way of asking for something.', hi: 'vinamra nivedan', ex: 'We received a request for a product demo.' },

  { id: 'v25', w: 'client', pos: 'noun', m: 'A person or company that pays for professional services.', hi: 'grahak / client', ex: 'Our team is working closely with a new client in Dubai.' },
  { id: 'v26', w: 'negotiate', pos: 'verb', m: 'To discuss something in order to reach an agreement.', hi: 'mole-tol karna', ex: 'We need to negotiate the price before signing the contract.' },
  { id: 'v27', w: 'persuade', pos: 'verb', m: 'To make someone agree with you by giving good reasons.', hi: 'manana / razi karna', ex: 'She persuaded the customer to try the premium plan.' },
  { id: 'v28', w: 'retention', pos: 'noun', m: 'The ability of a company to keep its customers or employees.', hi: 'grahak bane rehne ki dar', ex: 'Better service improved customer retention last quarter.' },
  { id: 'v29', w: 'inquiry', pos: 'noun', m: 'A question asking for information.', hi: 'poochh-tachh / jankari', ex: 'We received an inquiry about bulk discounts.' },
  { id: 'v30', w: 'complaint', pos: 'noun', m: 'A statement saying that you are unhappy with a product or service.', hi: 'shikayat', ex: 'The support team resolved the customer’s complaint quickly.' },
  { id: 'v31', w: 'proposal', pos: 'noun', m: 'A written plan or offer suggested to a customer or company.', hi: 'prastav', ex: 'I have prepared a detailed proposal for the new project.' },
  { id: 'v32', w: 'satisfaction', pos: 'noun', m: 'The good feeling you have when something meets your needs.', hi: 'santushti', ex: 'Customer satisfaction is our highest priority.' },

  { id: 'v33', w: 'mentor', pos: 'noun', m: 'An experienced person who helps and guides someone less experienced.', hi: 'margdarshak', ex: 'My first manager was a wonderful mentor to me.' },
  { id: 'v34', w: 'motivate', pos: 'verb', m: 'To make someone want to work hard or achieve something.', hi: 'utsahit karna', ex: 'She knows how to motivate her team during tough times.' },
  { id: 'v35', w: 'feedback', pos: 'noun', m: 'Helpful comments about how well or badly someone is doing.', hi: 'pratikriya / sujhav', ex: 'Thank you for your honest feedback on my presentation.' },
  { id: 'v36', w: 'accountable', pos: 'adjective', m: 'Responsible for your decisions and ready to explain them.', hi: 'zimmedar / jawabdeh', ex: 'Every team member is accountable for their part of the project.' },
  { id: 'v37', w: 'initiative', pos: 'noun', m: 'The ability to act on your own without being told what to do; also a new plan.', hi: 'pehal / khud aage badhna', ex: 'He took the initiative to fix the issue before anyone asked.' },
  { id: 'v38', w: 'strategy', pos: 'noun', m: 'A clear plan of action for achieving a long-term goal.', hi: 'ranneeti / yojana', ex: 'Our strategy focuses on customer service and quality.' },
  { id: 'v39', w: 'collaboration', pos: 'noun', m: 'Working together with others to achieve a shared goal.', hi: 'milkar kaam karna', ex: 'The project succeeded because of strong collaboration across teams.' },
  { id: 'v40', w: 'transparency', pos: 'noun', m: 'The quality of being open, honest and easy to understand.', hi: 'paardarshita / spashtata', ex: 'Transparency builds trust between managers and employees.' },

  { id: 'v41', w: 'schedule', pos: 'noun', m: 'A plan that shows the times when things will happen.', hi: 'samay-suchi / karyakram', ex: 'Let me check my schedule before confirming the meeting.' },
  { id: 'v42', w: 'colleague', pos: 'noun', m: 'A person you work with, especially in the same organization.', hi: 'sahyogi / saathi', ex: 'I discussed the problem with a colleague from the design team.' },
  { id: 'v43', w: 'urgent', pos: 'adjective', m: 'Needing to be dealt with immediately.', hi: 'atyaavashyak / turant', ex: 'This is an urgent request from our biggest customer.' },
  { id: 'v44', w: 'available', pos: 'adjective', m: 'Free to see or talk to someone; able to be used.', hi: 'uplabdh / khaali', ex: 'Are you available for a quick call at four o’clock?' },
  { id: 'v45', w: 'coordinate', pos: 'verb', m: 'To organize people or activities so that they work well together.', hi: 'taalmel banana', ex: 'I will coordinate with the logistics team for the delivery.' },
  { id: 'v46', w: 'confirm', pos: 'verb', m: 'To say or show that something is definitely true or will definitely happen.', hi: 'pushti karna', ex: 'Could you confirm the booking by tomorrow evening?' },
  { id: 'v47', w: 'efficient', pos: 'adjective', m: 'Working in a well-organized way without wasting time or energy.', hi: 'kushal / kam samay mein accha kaam', ex: 'The new process is faster and more efficient than before.' },
  { id: 'v48', w: 'responsible', pos: 'adjective', m: 'Having the duty of taking care of something or someone.', hi: 'zimmedar', ex: 'I am responsible for preparing the monthly sales report.' }
];
const VOCAB_BY_ID = {};
VOCAB.forEach(v => { VOCAB_BY_ID[v.id] = v; });

/* -------------------------- pronunciation sentences ------------------------ */
const PRON_SENTENCES = {
  1: [
    'Good morning, my name is Pawan.',
    'I am learning English every day.',
    'Thank you for your help.'
  ],
  2: [
    'I work in an office near the station.',
    'Could you please repeat that sentence?',
    'I have a question about the schedule.'
  ],
  3: [
    'I would like to discuss the project timeline with my manager.',
    'Effective communication helps teams work better together.',
    'I reached the office early to prepare for the meeting.'
  ],
  4: [
    'Clear communication is essential for building trust within a team.',
    'I appreciate your feedback and I will act on it immediately.',
    'Our team exceeded the quarterly target despite a tight deadline.'
  ],
  5: [
    'Leadership requires both strategic vision and genuine empathy.',
    'Our quarterly results exceeded expectations despite challenging market conditions.',
    'I would like to walk you through the key highlights of our proposal.'
  ]
};
const FILLER_WORDS = ['um', 'uh', 'umm', 'uhh', 'hmm', 'like', 'basically', 'actually', 'literally', 'means', 'matlab', 'aa', 'aaaa'];

/* Conversation scaffolding lines by level */
const LEVEL_TIPS = {
  1: ['Short and simple sentences are perfectly fine.', 'Take your time — one or two sentences are enough.', 'Try to use complete sentences like "I am…" or "I have…".'],
  2: ['Try to answer in two or three sentences.', 'Add one reason using "because".', 'Use words you already know and keep it clear.'],
  3: ['Give your answer and add one example or reason.', 'Try to use a linking word like "because", "so" or "however".', 'Aim for three or four clear sentences.'],
  4: ['Support your answer with a specific example or number.', 'Use professional vocabulary where it fits naturally.', 'Try to give a balanced view — both a benefit and a risk.'],
  5: ['Structure your answer: situation, action, result.', 'Use persuasive and precise business language.', 'Finish with a clear recommendation or next step.']
};

/* ============================================================================
   SHARED UI HELPERS
   ============================================================================ */
function setSeg(sel, value) {
  const el = $(sel);
  if (!el) return;
  $$('button', el).forEach(b => b.classList.toggle('on', b.dataset.v === String(value)));
}
function bindSeg(sel, onChange) {
  const el = $(sel);
  if (!el) return;
  el.addEventListener('click', e => {
    const b = e.target.closest('button[data-v]');
    if (!b) return;
    $$('button', el).forEach(x => x.classList.toggle('on', x === b));
    haptic(8);
    onChange(b.dataset.v);
  });
}
function applyTheme(theme) {
  const t = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'dark' ? '#0B1226' : '#14213D');
  const st = state(); st.settings.theme = t; saveState();
  setSeg('#segTheme', t);
}
function greetingByHour() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}
const TEACHER_LINES = {
  alex: {
    1: 'Let’s build simple, strong English step by step.',
    2: 'Let’s practice everyday workplace sentences today.',
    3: 'Let’s make your answers clearer and more confident.',
    4: 'Let’s sharpen your fluency for high-stakes conversations.',
    5: 'Let’s refine your executive communication and influence.'
  },
  sophia: {
    1: 'Let’s chat and get you comfortable speaking English.',
    2: 'Let’s practice friendly everyday conversation today.',
    3: 'Let’s build fluency, flow and natural expressions.',
    4: 'Let’s make your conversations smooth and persuasive.',
    5: 'Let’s polish your presence in any professional room.'
  }
};

/* ============================================================================
   AUTH / ONBOARDING
   ============================================================================ */
function renderAuth() {
  const box = $('#authLogo');
  if (box) box.innerHTML = `<svg viewBox="0 0 60 60" style="width:100%;height:100%"><defs><linearGradient id="authG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3A86FF"/><stop offset="1" stop-color="#8B5CF6"/></linearGradient></defs><rect x="3" y="3" width="54" height="54" rx="15" fill="url(#authG)"/><rect x="12" y="15" width="32" height="23" rx="7" fill="#fff"/><polygon points="19,36 16,46 27,38" fill="#fff"/><rect x="21" y="23" width="3" height="8" rx="1.5" fill="#3A86FF"/><rect x="26.5" y="20" width="3" height="14" rx="1.5" fill="#8B5CF6"/><rect x="32" y="23" width="3" height="8" rx="1.5" fill="#3A86FF"/></svg>`;
}
function finishAuth(name, email) {
  const st = state();
  st.user = { name: name || 'Guest', email: email || '', joined: Date.now() };
  saveState();
  if (!st.assessmentDone) {
    startAssessment();
  } else {
    st.onboarded = true; saveState();
    goHome();
  }
}

/* ============================================================================
   LEVEL ASSESSMENT
   ============================================================================ */
const ASSESS_QUESTIONS = [
  { q: 'Choose the correct sentence.', opts: ['I am agree with you.', 'I agree with you.', 'I am agreeing with you.', 'I agree to you.'], a: 1, exp: '“Agree” is a verb — “I agree with you.”' },
  { q: 'She ___ to the office every day.', opts: ['go', 'going', 'goes', 'gone'], a: 2, exp: 'With she/he/it in the present simple we add -es: “she goes”.' },
  { q: 'I didn’t ___ to the meeting yesterday.', opts: ['went', 'go', 'gone', 'going'], a: 1, exp: 'After “didn’t” use the base verb: “didn’t go”.' },
  { q: 'He ___ from Bengaluru, but he works in Mumbai.', opts: ['belong', 'belongs', 'is belong', 'belonging'], a: 1, exp: 'Third-person singular: “He belongs”.' },
  { q: 'If I ___ more time, I would learn another language.', opts: ['have', 'has', 'had', 'having'], a: 2, exp: 'Second conditional uses past simple after “If I”: “If I had…”.' },
  { q: 'The report ___ by the team yesterday.', opts: ['completed', 'has completed', 'was completed', 'was completing'], a: 2, exp: 'Passive voice in past simple: “was completed”.' },
  { q: 'Which sentence is the most professional way to ask for something in an email?', opts: ['Send me the file fast.', 'You must tell me deadline.', 'Could you please share the file by Friday?', 'Give me file na.'], a: 2, exp: 'Polite requests with “Could you please…” sound professional.' },
  { q: 'Someone asks: “Would you mind sharing the file?” Choose the best reply.', opts: ['Yes, I would mind.', 'Not at all, I’ll send it right away.', 'No, I don’t minding.', 'Okay, you can take.'], a: 1, exp: '“Not at all” politely agrees to the request.' },
  { q: 'The meeting was ___ until Monday because the manager was ill.', opts: ['postponed', 'promoted', 'persuaded', 'prevented'], a: 0, exp: '“Postpone” means to move something to a later time.' },
  { q: 'Which is the most polite way to disagree in a meeting?', opts: ['You are wrong.', 'This idea is not good.', 'No, no, no.', 'I see your point; however, I have a different view.'], a: 3, exp: 'Acknowledge the other view, then disagree with “however”.' }
];
let assess = { idx: 0, correct: 0, locked: false };

function startAssessment() {
  assess = { idx: 0, correct: 0, locked: false };
  renderAssessQuestion();
  showScreen('scr-assess');
}
function renderAssessQuestion() {
  const q = ASSESS_QUESTIONS[assess.idx];
  const bar = $('#assessBar');
  if (bar) bar.style.width = Math.round((assess.idx / ASSESS_QUESTIONS.length) * 100) + '%';
  const title = $('#assessTitle');
  if (title) title.textContent = assess.idx === 0 ? 'Let’s find your level' : 'Level Assessment';
  assess.locked = false;
  $('#assessBody').innerHTML = `
    <div class="pill">Question ${assess.idx + 1} of ${ASSESS_QUESTIONS.length}</div>
    <div class="quiz-q" style="margin-top:12px">${esc(q.q)}</div>
    <div id="assessOpts">${q.opts.map((o, i) => `<button type="button" class="quiz-opt" data-i="${i}">${esc(o)}</button>`).join('')}</div>
    <div id="assessExp" style="margin-top:4px"></div>
    <button type="button" class="btn block" id="btnAssessNext" style="margin-top:12px" disabled>Next →</button>`;
}
function answerAssessment(i) {
  if (assess.locked) return;
  const q = ASSESS_QUESTIONS[assess.idx];
  if (assess.idx >= ASSESS_QUESTIONS.length) return;
  assess.locked = true;
  const chosen = Number(i);
  if (chosen === q.a) assess.correct++;
  $$('#assessOpts .quiz-opt').forEach((b, idx) => {
    b.classList.remove('selected');
    if (idx === q.a) b.classList.add('correct');
    else if (idx === chosen) b.classList.add('wrong');
    b.disabled = true;
  });
  const exp = $('#assessExp');
  if (exp) exp.innerHTML = `<div class="card" style="margin:10px 0 0;padding:12px 14px;background:var(--bg-soft);box-shadow:none"><b style="font-size:13px">${chosen === q.a ? '✅ Correct!' : '❌ Not quite.'}</b><p style="font-size:12.5px;color:var(--muted);margin:4px 0 0">${esc(q.exp)}</p></div>`;
  const pill = $('#assessTitle');
  const nextBtn = $('#btnAssessNext');
  if (nextBtn) { nextBtn.disabled = false; nextBtn.textContent = assess.idx === ASSESS_QUESTIONS.length - 1 ? 'See my result →' : 'Next →'; }
  haptic(chosen === q.a ? 10 : 25);
}
function finishAssessment() {
  const total = ASSESS_QUESTIONS.length;
  const c = assess.correct;
  let level = 1;
  if (c >= 9) level = 5;
  else if (c >= 7) level = 4;
  else if (c >= 4) level = 3;
  else if (c >= 2) level = 2;
  const st = state();
  st.settings.level = level;
  st.assessmentDone = true;
  st.assessmentScore = c;
  st.onboarded = true;
  const bar = $('#assessBar'); if (bar) bar.style.width = '100%';
  const lv = LEVELS[level - 1];
  saveState();
  $('#assessTitle').textContent = 'Your Level Is Ready';
  $('#assessBody').innerHTML = `
    <div style="text-align:center;padding:6px 0 4px">
      <div style="font-size:44px">🎉</div>
      <span class="pill purple" style="margin-top:6px">Level ${lv.n} · ${esc(lv.name)}</span>
      <h2 style="margin:12px 0 4px">You scored ${c} / ${total}</h2>
      <p style="color:var(--muted);font-size:14px;line-height:1.5;margin:0 0 14px">${esc(lv.desc)}. Your conversations, corrections and daily plan are now adapted to this level. You can change it anytime in Profile & Settings.</p>
    </div>
    <div class="card" style="background:var(--bg-soft);box-shadow:none">
      <h3>Your daily plan</h3>
      <p>${planSplit(st.settings.target).vocab} min vocabulary · ${planSplit(st.settings.target).conversation} min conversation · ${planSplit(st.settings.target).grammar} min grammar · ${planSplit(st.settings.target).pronunciation} min pronunciation · ${planSplit(st.settings.target).professional} min professional English.</p>
    </div>
    <button type="button" class="btn block" id="btnAssessDone">Start learning →</button>`;
}

/* ============================================================================
   HOME DASHBOARD
   ============================================================================ */
function renderHome() {
  const st = state();
  const lv = LEVELS[clamp(st.settings.level, 1, 5) - 1];
  const teacher = TEACHERS[st.settings.teacher] || TEACHERS.alex;
  renderAvatar($('#homeAvatar'), teacher.id);
  const name = (st.user && st.user.name) || 'Guest';
  const greetName = name === 'Guest' ? '' : ', ' + name.split(' ')[0];
  $('#homeGreeting').textContent = greetingByHour() + greetName + '!';
  $('#homeTeacherLine').textContent = teacher.name + ': ' + (TEACHER_LINES[teacher.id][lv.n] || TEACHER_LINES[teacher.id][3]);

  const todayMin = Math.round(minutesToday() * 10) / 10;
  const plan = ensurePlan();
  const split = planSplit(st.settings.target);
  const doneTotal = Math.round(minutesToday());
  $('#stMinutes').textContent = fmt1(todayMin);
  $('#stStreak').textContent = computeStreak();
  $('#stLevel').textContent = lv.n;
  $('#stSessions').textContent = st.stats.sessions;
  const planProgress = $('#planProgress');
  if (planProgress) planProgress.textContent = `${fmt1(todayMin)} / ${st.settings.target} min`;

  // Daily plan card
  let planHTML = '';
  if (st.settings.reminder && minutesToday() < st.settings.target) {
    const left = Math.max(0, Math.round((st.settings.target - minutesToday()) * 10) / 10);
    planHTML += `<div style="margin-bottom:10px"><span class="pill amber">⏰ Daily reminder: ${left} min left of your ${st.settings.target}-minute goal</span></div>`;
  } else if (minutesToday() >= st.settings.target) {
    planHTML += `<div style="margin-bottom:10px"><span class="pill green">🏆 Daily goal completed! Keep the streak alive.</span></div>`;
  }
  planHTML += PLAN_BUCKETS.map(b => {
    const done = plan.done[b] || 0;
    const share = split[b];
    const pct = clamp(Math.round(done / Math.max(share, 1) * 100), 0, 100);
    const finished = done >= share - 0.01;
    return `<div class="list-item" style="padding:10px 0;align-items:flex-start">
      <div class="ic" style="width:36px;height:36px;font-size:16px">${PLAN_ICONS[b]}</div>
      <div class="tx">
        <b>${PLAN_LABELS[b]} ${finished ? '<span class="pill green" style="margin-left:4px">Done</span>' : ''}</b>
        <span>${fmt1(Math.min(done, share))} / ${share} min</span>
        <div class="progress-line" style="margin-top:6px"><i style="width:${pct}%"></i></div>
      </div>
      <button type="button" class="btn small ${finished ? 'ghost' : ''}" data-plan="${b}" style="margin-left:6px">${finished ? 'More' : 'Start'}</button>
    </div>`;
  }).join('');
  $('#dailyPlanCard').innerHTML = planHTML;

  // Modules grid
  $('#moduleCount').textContent = MODULES.length + ' modules';
  $('#moduleGrid').innerHTML = MODULES.map(m =>
    `<div class="module-card" role="button" tabindex="0" data-mod="${m.id}">
      <span class="mic-ic">${m.emoji}</span><b>${esc(m.name)}</b><span>${esc(m.short)}</span>
    </div>`).join('');

  // Quick actions subtitles
  const cs = $('#qaCorrectionsSub');
  if (cs) cs.textContent = st.history.corrections.length ? `${st.history.corrections.length} correction${st.history.corrections.length > 1 ? 's' : ''} saved · review anytime` : 'Analyze a sentence and review corrections';
  const vs = $('#qaVocabSub');
  if (vs) vs.textContent = `${vocabMasteredCount()} of ${VOCAB.length} words mastered`;
  renderLiveCard();
  updateTopBar();
}

/* ============================================================================
   TEACHER SELECTION + VOICE PREFERENCES
   ============================================================================ */
function renderTeacherScreen() {
  const st = state();
  const cur = st.settings.teacher;
  $('#teacherGrid').innerHTML = Object.values(TEACHERS).map(t => `
    <div class="teacher-card ${t.id === cur ? 'selected' : ''}" role="button" tabindex="0" data-teacher="${t.id}">
      <div class="avatar">${avatarSVG(t.id)}</div>
      <b>${esc(t.name)}</b>
      <span>${esc(t.tag)}</span>
      <span style="margin-top:6px;color:var(--text);font-size:12px">${esc(t.focus)}</span>
    </div>`).join('');
  setSeg('#segAccent', st.settings.accent);
  const sp = $('#speedRange'); if (sp) sp.value = st.settings.speed;
  const sl = $('#speedLabel'); if (sl) sl.textContent = Number(st.settings.speed).toFixed(2).replace(/0$/, '') + 'x';
  const ch = $('#chkHindi'); if (ch) ch.checked = !!st.settings.hindi;
}
function selectTeacher(id) {
  if (!TEACHERS[id]) return;
  const st = state();
  st.settings.teacher = id;
  saveState();
  $$('#teacherGrid .teacher-card').forEach(c => c.classList.toggle('selected', c.dataset.teacher === id));
  renderAvatar($('#homeAvatar'), id);
  updateTopBar();
  haptic(10);
  toast(TEACHERS[id].name + ' is now your AI teacher');
}

/* ============================================================================
   PROFILE & SETTINGS
   ============================================================================ */
let resetArmed = false, resetTimer = null;
function renderSettings() {
  const st = state();
  const s = st.settings;
  const lv = LEVELS[clamp(s.level, 1, 5) - 1];
  renderAvatar($('#setAvatar'), s.teacher);
  $('#setName').textContent = (st.user && st.user.name) || 'Guest';
  $('#setEmail').textContent = (st.user && st.user.email) || 'Local profile · no account';
  $('#setLevelPill').textContent = 'Level ' + lv.n + ' · ' + lv.name;
  setSeg('#segTeacherSet', s.teacher);
  setSeg('#segAccentSet', s.accent);
  setSeg('#segTheme', s.theme);
  const sp = $('#setSpeed'); if (sp) sp.value = s.speed;
  const sl = $('#setSpeedLabel'); if (sl) sl.textContent = Number(s.speed).toFixed(2).replace(/0$/, '') + 'x';
  const ls = $('#setLevelSel'); if (ls) ls.value = String(lv.n);
  const hi = $('#setHindi'); if (hi) hi.checked = !!s.hindi;
  const tg = $('#setTarget'); if (tg) tg.value = s.target;
  const tl = $('#setTargetLabel'); if (tl) tl.textContent = s.target + ' minutes';
  const rm = $('#setReminder'); if (rm) rm.checked = !!s.reminder;
  const be = $('#setBackend'); if (be) be.value = s.backend || '';
  // Retake assessment link (injected once)
  if (ls && !$('#btnRetakeAssess')) {
    const row = ls.closest('.setting-row');
    if (row) row.insertAdjacentHTML('afterend', `<div class="setting-row" style="border-bottom:none"><div class="sr-label"><b>Re-take assessment</b><span>Find your level again</span></div><button type="button" class="btn small ghost" id="btnRetakeAssess">Retake</button></div>`);
  }
  // reset button restore
  const rb = $('#btnReset');
  if (rb) { rb.textContent = '🗑 Reset all data'; resetArmed = false; }
}
function exportData() {
  const data = JSON.stringify(state(), null, 2);
  let copied = false;
  try {
    const ta = document.createElement('textarea');
    ta.value = data; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    copied = document.execCommand('copy');
    document.body.removeChild(ta);
  } catch (e) {}
  try {
    const blob = new Blob([data], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'lingora-backup-' + today() + '.json';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => { try { URL.revokeObjectURL(a.href); } catch (e) {} }, 1500);
  } catch (e) {}
  toast(copied ? 'Backup JSON copied to clipboard' : 'Backup file created (if downloads are supported)', 3000);
}
function resetAllData() {
  try { localStorage.removeItem(STORE_KEY); } catch (e) {}
  _stateCache = null;
  try { applyTheme('light'); } catch (e) {}
  loadState();
  ensurePlan();
  if (talk.active) talk.active = false;
  toast('All local data deleted');
  $('#authName').value = '';
  $('#authEmail').value = '';
  renderAuth();
  showScreen('scr-auth');
}

/* ============================================================================
   MODULE SCREENS (module info, module picker, pronunciation practice)
   ============================================================================ */
let modBackTarget = 'home';
function setModuleTitle(title) {
  const el = $('#modTitle');
  if (el) el.innerHTML = `<span>${esc(title)}</span><button type="button" class="btn small ghost" id="btnModBack">← Back</button>`;
}
const MODULE_VOCAB = {
  interview: ['v01', 'v02', 'v03', 'v04', 'v05', 'v06', 'v07', 'v08'],
  meetings: ['v09', 'v10', 'v11', 'v12', 'v13', 'v14', 'v15', 'v16'],
  email: ['v17', 'v18', 'v19', 'v20', 'v21', 'v22', 'v23', 'v24'],
  customers: ['v25', 'v26', 'v27', 'v28', 'v29', 'v30', 'v31', 'v32'],
  sales: ['v25', 'v26', 'v27', 'v28', 'v31', 'v32', 'v39', 'v08'],
  support: ['v25', 'v28', 'v29', 'v30', 'v31', 'v32', 'v43', 'v42'],
  leadership: ['v33', 'v34', 'v35', 'v36', 'v37', 'v38', 'v39', 'v40'],
  managers: ['v35', 'v36', 'v37', 'v38', 'v40', 'v14', 'v15', 'v10'],
  presentation: ['v08', 'v17', 'v21', 'v38', 'v39', 'v40', 'v13', 'v37'],
  telephone: ['v41', 'v42', 'v43', 'v44', 'v45', 'v46', 'v23', 'v20'],
  office: ['v41', 'v42', 'v43', 'v44', 'v45', 'v46', 'v47', 'v48']
};
function openModuleInfo(id) {
  const m = getModule(id);
  if (!m) return;
  modBackTarget = 'home';
  const words = (MODULE_VOCAB[id] || []).map(vid => VOCAB_BY_ID[vid]).filter(Boolean);
  setModuleTitle(m.name);
  $('#modBody').innerHTML = `
    <div class="card">
      <div style="font-size:34px">${m.emoji}</div>
      <h3 style="margin-top:4px">${esc(m.name)}</h3>
      <p>${esc(m.desc)}</p>
      <button type="button" class="btn" id="btnStartModule" data-mod="${m.id}" style="margin-top:8px">🎤 Start conversation</button>
    </div>
    <div class="section-title">Useful Phrases <small>tap 🔊 to hear</small></div>
    <div class="card" style="padding:6px 14px">
      ${m.phrases.map(p => `<div class="list-item" style="padding:10px 0"><div class="tx"><b style="font-weight:600;font-size:13.5px">${esc(p)}</b></div><button type="button" class="btn small ghost" data-say="${esc(p)}">🔊</button></div>`).join('')}
    </div>
    <div class="section-title">Key Vocabulary <small>${words.length} words</small></div>
    <div>${words.map(v => miniVocabCardHTML(v)).join('')}</div>
    <div class="footer-note">Module practice adds minutes to your Professional English goal.</div>`;
  showScreen('scr-module');
}
function miniVocabCardHTML(v) {
  return `<div class="card vocab-card" style="padding:12px 14px">
    <div class="vc-top"><div><span class="word" style="font-size:15px">${esc(v.w)}</span> <span class="pos">${esc(v.pos)}</span></div>
    <button type="button" class="btn small ghost" data-say="${esc(v.w)}">🔊</button></div>
    <div class="meaning" style="font-size:12.5px">${esc(v.m)}</div>
    <div class="example" style="font-size:12px">“${esc(v.ex)}”</div>
  </div>`;
}
function openModulePicker() {
  modBackTarget = 'home';
  setModuleTitle('Professional Modules');
  $('#modBody').innerHTML = `
    <p style="font-size:13px;color:var(--muted);margin:0 2px 12px;line-height:1.5">Choose a real-world situation to practice with your AI teacher. Each module adds minutes to your Professional English goal.</p>
    <div class="module-grid">${MODULES.map(m => `
      <div class="module-card" role="button" tabindex="0" data-mod="${m.id}">
        <span class="mic-ic">${m.emoji}</span><b>${esc(m.name)}</b><span>${esc(m.short)}</span>
      </div>`).join('')}
    </div>`;
  showScreen('scr-module');
}

/* ----------------------- pronunciation practice ---------------------------- */
let pron = { sentence: '', results: [], rec: false };
function openPronPractice(newOnly) {
  const st = state();
  const lv = clamp(st.settings.level, 1, 5);
  const list = PRON_SENTENCES[lv] || PRON_SENTENCES[3];
  const pool = newOnly ? list.filter(s => s !== pron.sentence) : list;
  pron.sentence = pick(pool.length ? pool : list);
  pron.rec = false;
  modBackTarget = 'progress';
  setModuleTitle('Pronunciation Practice');
  $('#modBody').innerHTML = `
    <div class="card">
      <span class="pill purple">Level ${lv} · ${esc(LEVELS[lv - 1].name)}</span>
      <h3 style="margin-top:10px">Read this sentence aloud</h3>
      <p style="font-size:18px;line-height:1.55;color:var(--text);font-weight:600;margin:8px 0 14px" id="pronTarget">${esc(pron.sentence)}</p>
      <div class="cc-actions">
        <button type="button" class="btn small" id="btnPronHear">🔊 Hear it</button>
        <button type="button" class="btn small ghost" id="btnPronNew">🔄 New sentence</button>
      </div>
      <div style="text-align:center;margin-top:16px">
        <div class="mic-pulse" id="pronMicWrap">
          <button type="button" class="mic-btn" id="btnPronSpeak" aria-label="Speak the sentence">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3" fill="currentColor" stroke="none"/><path d="M5 10a7 7 0 0 0 14 0"/><path d="M12 17v4"/><path d="M8 21h8"/></svg>
          </button>
        </div>
        <div class="hint-line" id="pronHint" style="margin-top:8px">Tap the mic, then read the sentence clearly.</div>
      </div>
    </div>
    <div id="pronResult"></div>
    <p class="footer-note">Pronunciation scores are honest estimates from your phone’s speech recognizer (word match, speaking speed and fluency). They are not a certified phonetic assessment.</p>`;
  $('#pronResult').innerHTML = '';
  showScreen('scr-module');
}
function startPronRecording() {
  if (pron.rec) return;
  if (!pron.sentence) return;
  stopButtonSpeech();
  pron.rec = true;
  const started = nowMs();
  const wrap = $('#pronMicWrap'), btn = $('#btnPronSpeak'), hint = $('#pronHint');
  if (wrap) wrap.classList.add('listening');
  if (btn) btn.classList.add('listening');
  if (hint) hint.textContent = 'Listening… read the sentence aloud.';
  const ok = startListen({
    onState(s) {
      if (!hint) return;
      if (s === 'ready') hint.textContent = 'Listening… read the sentence aloud.';
      else if (s === 'speaking') hint.textContent = 'Hearing you… keep going.';
      else if (s === 'processing') hint.textContent = 'Checking what you said…';
      else if (s === 'permission') hint.textContent = 'Please allow microphone permission…';
    },
    onPartial(t) { if (hint) hint.textContent = '“' + t + '”'; },
    onResult(text) {
      pron.rec = false;
      if (wrap) wrap.classList.remove('listening');
      if (btn) btn.classList.remove('listening');
      if (hint) hint.textContent = 'Tap the mic to try again.';
      if (text) evaluatePronunciation(pron.sentence, text, (nowMs() - started) / 1000);
      else if (hint) hint.textContent = 'I did not catch anything. Tap the mic and try again.';
    },
    onError(msg) {
      pron.rec = false;
      if (wrap) wrap.classList.remove('listening');
      if (btn) btn.classList.remove('listening');
      if (hint) hint.textContent = msg;
      toast(msg, 3200);
      haptic(30);
    }
  });
  if (!ok) {
    pron.rec = false;
    if (wrap) wrap.classList.remove('listening');
    if (btn) btn.classList.remove('listening');
  }
}
/** Evaluate pronunciation from recognized text using word-match + WPM + fluency estimates. */
function evaluatePronunciation(target, spoken, seconds) {
  const st = state();
  const sim = wordSimilarity(target, spoken);
  const tWords = tokenize(target);
  const sWords = tokenize(spoken);
  const accuracy = Math.round(clamp(sim.ratio, 0, 1) * 100);
  const secs = clamp(Number(seconds) || 0, 1, 120);
  const wpm = Math.round((sWords.length / secs) * 60);
  const targetWpm = 115 + (clamp(st.settings.level, 1, 5) - 1) * 8; // comfortable range grows with level
  const paceScore = wpm <= 0 ? 0 : Math.round(clamp(100 - Math.abs(wpm - targetWpm) / targetWpm * 110, 25, 100));
  const fillers = sWords.filter(w => FILLER_WORDS.includes(w)).length;
  const completeness = Math.round(clamp(sWords.length / Math.max(1, tWords.length), 0, 1) * 100);
  const fluency = Math.round(clamp(0.5 * paceScore + 0.35 * completeness + 0.15 * 100 - fillers * 8, 0, 100));
  const score = Math.round(0.65 * accuracy + 0.35 * fluency);
  const result = {
    id: 'p' + nowMs(), ts: Date.now(), target, spoken, accuracy, pronunciationScore: accuracy,
    wpm, fluency, score, seconds: Math.round(secs), level: st.settings.level,
    words: tWords.map((w, i) => ({ w, hit: sim.matched.has(i) }))
  };
  st.history.pron.unshift(result);
  if (st.history.pron.length > 100) st.history.pron.length = 100;
  st.stats.pronAttempts = (st.stats.pronAttempts || 0) + 1;
  st.stats.pronScoreSum = (st.stats.pronScoreSum || 0) + accuracy;
  saveState();
  addMinutes('pronunciation', Math.max(0.5, Math.min(2, result.seconds / 60 + 0.5)));
  renderPronResult(result);
  const band = accuracy >= 85 ? 'Excellent!' : accuracy >= 65 ? 'Good job!' : accuracy >= 40 ? 'Keep practicing.' : 'Try again slowly.';
  const msg = `${band} ${result.accuracy}% word match.`;
  speak(band + ' Let’s try it once more to build fluency.', { onEnd: () => {} });
  toast(msg, 3000);
  updateTopBar();
}
function renderPronResult(r) {
  const box = $('#pronResult');
  if (!box) return;
  const wordsHTML = r.words.map(x => `<span style="padding:2px 6px;border-radius:6px;margin:2px 1px;display:inline-block;background:${x.hit ? 'rgba(22,163,74,.14)' : 'rgba(239,68,68,.14)'};color:${x.hit ? 'var(--good)' : 'var(--bad)'};font-weight:700">${esc(x.w)}</span>`).join('');
  box.innerHTML = `
    <div class="card">
      <h3>Your Pronunciation Estimate</h3>
      <div class="grid4" style="margin-top:8px">
        <div class="stat"><b>${r.accuracy}%</b><span>pronunciation</span></div>
        <div class="stat"><b>${r.accuracy}%</b><span>word accuracy</span></div>
        <div class="stat"><b>${r.wpm}</b><span>words / min</span></div>
        <div class="stat"><b>${r.fluency}%</b><span>fluency</span></div>
      </div>
      <div style="margin-top:12px"><div class="lbl" style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.6px;color:var(--muted);margin-bottom:6px">Word match estimate</div>${wordsHTML}</div>
      <div class="cc-row" style="margin-top:10px"><div class="lbl" style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.6px;color:var(--muted)">Speech recognizer heard</div><div style="font-size:13.5px;margin-top:3px">“${esc(r.spoken)}”</div></div>
      <p style="font-size:11.5px;margin-top:10px;color:var(--muted)">Estimated from speech-recognition word matching and pace — not a certified phonetic analysis.</p>
    </div>`;
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

/* ============================================================================
   LIVE CONVERSATION ENGINE
   ============================================================================ */
const FREE_PROMPTS = [
  'Tell me about your day so far — what have you been doing?',
  'What do you do for work or study? Tell me a little about it.',
  'What is one thing you would like to improve in your English?',
  'Tell me about your favourite place in your city and why you like it.',
  'What did you do last weekend?',
  'Describe a person who has influenced you and explain why.',
  'What are your goals for the next two years?',
  'If you could learn any new skill, what would it be and why?'
];
const CLOSING_WORDS = ['bye', 'goodbye', 'see you', 'exit', 'quit', 'end session', 'end the session', 'end conversation', 'end the conversation'];
const ACKS_CLEAN = ['Well said!', 'Great sentence — clear and natural.', 'Nicely put!', 'That was clear and confident.', 'Very good — keep that flow going!', 'Exactly right!'];
const ACKS_ISSUE = ['Good effort! Let’s polish one small point, then continue.', 'Nice try — small correction noted above.', 'You’re getting there! Notice the correction above.'];
const ACKS_AFTER_REPEAT = ['Thanks for repeating it!', 'Great — now let’s keep the conversation going.', 'Perfect practice!'];
const ACKS_AFTER_REPEAT_BAD = ['No problem — we’ll practice that sentence again later.', 'Good try — keep that sentence in mind, and let’s continue.', 'Almost! Keep an eye on that correction and let’s move on.'];

const talk = {
  active: false, moduleId: null, moduleName: 'Free Conversation', teacher: 'Alex', teacherId: 'alex',
  queue: [], startTs: 0, lastPrompt: '', turns: 0, corrections: 0, awarded: 0,
  busy: false, listening: false, repeat: null, ended: null, botTimer: null
};
function restoreTalkControls() {
  const c = $('.chat-controls'); if (c) c.style.display = '';
  talk.listening = false;
  updateListenUI('idle');
}
function leaveTalk() {
  cancelListen();
  stopButtonSpeech();
  talk.listening = false;
  if (talk.botTimer) { clearTimeout(talk.botTimer); talk.botTimer = null; }
  updateListenUI('idle');
}
function setTalkState(kind) {
  const el = $('#talkState');
  if (!el) return;
  const map = { connecting: 'Connecting…', ready: 'Your turn', listening: 'Listening…', speaking: 'Speaking…', thinking: 'Thinking…', ended: 'Finished' };
  el.textContent = map[kind] || 'Ready';
  el.classList.toggle('on', kind === 'ready' || kind === 'speaking' || kind === 'listening');
}
function setHint(text) { const el = $('#talkHint'); if (el) el.textContent = text; }
function scrollTranscript() {
  const box = $('#transcript'); const sc = $('#screens');
  if (sc) sc.scrollTop = sc.scrollHeight;
  if (box) box.scrollTop = box.scrollHeight;
}
function addBubble(who, html) {
  const box = $('#transcript');
  if (!box) return null;
  const div = document.createElement('div');
  div.className = 'bubble ' + who;
  div.innerHTML = html;
  box.appendChild(div);
  scrollTranscript();
  return div;
}
function addRawHTML(html) {
  const box = $('#transcript');
  if (!box) return null;
  const div = document.createElement('div');
  div.style.alignSelf = 'stretch';
  div.innerHTML = html;
  box.appendChild(div);
  scrollTranscript();
  return div;
}

function renderTalkHeader() {
  const t = TEACHERS[talk.teacherId] || TEACHERS.alex;
  renderAvatar($('#talkAvatar'), t.id);
  talk.teacher = t.name;
  $('#talkName').textContent = t.name;
  const mod = talk.moduleId ? getModule(talk.moduleId) : null;
  $('#talkMeta').textContent = `${mod ? mod.emoji + ' ' + mod.name : '💬 Free Conversation'} · Level ${state().settings.level} · ${state().settings.accent}`;
  setTalkState('connecting');
}

function startTalk(moduleId) {
  if (talk.active) { showScreen('scr-talk'); return; }
  const st = state();
  const mod = moduleId ? getModule(moduleId) : null;
  stopButtonSpeech();
  cancelListen();
  restoreTalkControls();
  const box = $('#transcript'); if (box) box.innerHTML = '';
  const input = $('#typeInput'); if (input) input.value = '';
  talk.active = true;
  talk.moduleId = mod ? mod.id : null;
  talk.moduleName = mod ? mod.name : 'Free Conversation';
  talk.teacherId = st.settings.teacher;
  talk.startTs = nowMs();
  talk.lastPrompt = '';
  talk.turns = 0;
  talk.corrections = 0;
  talk.awarded = 0;
  talk.busy = false;
  talk.listening = false;
  talk.repeat = null;
  talk.ended = null;
  talk.queue = shuffle(mod ? mod.prompts : FREE_PROMPTS);
  // avoid repeating the very first prompt right after opener
  st.stats.sessions = (st.stats.sessions || 0) + 1;
  if (mod) st.stats.moduleSessions = (st.stats.moduleSessions || 0) + 1;
  saveState();
  const mb = $('#btnMute');
  if (mb) { mb.textContent = voice.muted ? '🔇' : '🔊'; mb.classList.toggle('off', voice.muted); }
  renderTalkHeader();
  setHint('Tap the mic to answer, or type below.');
  showScreen('scr-talk', { keepTalk: true });
  // opening
  const t = TEACHERS[talk.teacherId];
  const lv = clamp(st.settings.level, 1, 5);
  const intro = lv <= 1
    ? `Hi! I am ${t.name}, your English teacher. Today we will practice ${talk.moduleName}. I will ask simple questions. Answer in short sentences. I will help you after you finish. Ready?`
    : lv <= 2
      ? `Hello! I am ${t.name}. Today we are going to practice ${talk.moduleName}. Answer naturally, and I will gently correct your English after each answer. Ready?`
      : `Hi, I am ${t.name}. Today we are going to practice ${talk.moduleName}. Speak naturally and take your time — I will give you feedback and corrections after every answer. Let’s begin.`;
  const first = nextPromptFor();
  talk.lastPrompt = first;
  const lines = [intro, first];
  if (lv >= 4) lines.splice(1, 0, 'Aim for clear, structured answers with an example or a reason.');
  setTimeout(() => {
    if (!talk.active) return;
    teacherSayLines(lines);
  }, 350);
}

function nextPromptFor() {
  if (!talk.queue.length) {
    const mod = getModule(talk.moduleId);
    const base = mod ? mod.prompts : FREE_PROMPTS;
    let pool = base.filter(p => p !== talk.lastPrompt);
    talk.queue = shuffle(pool.length ? pool : base);
  }
  return talk.queue.shift();
}

function teacherSayLines(lines, opts = {}) {
  talk.busy = true;
  setTalkState('thinking');
  const box = $('#transcript');
  const holder = addBubble('teacher', `<b class="tname">${esc(talk.teacher)}</b><div class="thinking-dots"><i></i><i></i><i></i></div>`);
  const delay = opts.instant ? 80 : 450;
  talk.botTimer = setTimeout(() => {
    talk.botTimer = null;
    if (!holder) return;
    holder.innerHTML = `<b class="tname">${esc(talk.teacher)}</b>` + lines.map(l => `<div style="margin-bottom:3px">${esc(l)}</div>`).join('');
    scrollTranscript();
    if (!talk.active && !opts.forceSummary) { talk.busy = false; return; }
    setTalkState('speaking');
    speak(lines.join(' '), {
      onEnd: () => {
        talk.busy = false;
        if (!talk.active) return;
        setTalkState('ready');
        if (opts.afterSpeak) { opts.afterSpeak(); return; }
        if (talk.repeat) {
          setHint('Now repeat after me — tap the mic, or tap Skip.');
          startRepeatListen();
        } else {
          setHint('Tap the mic to answer, or type below.');
        }
      }
    });
  }, delay);
}

function awardTalkMinutes(mins) {
  if (!mins || mins <= 0) return;
  addMinutes('conversation', mins);
  if (talk.moduleId) addMinutes('professional', mins);
  talk.awarded += mins;
}

function topicReplyFor(lower) {
  if (/\bthank(s| you)\b/.test(lower)) return 'You are welcome!';
  if (/\b(team|teamwork|colleague|colleagues)\b/.test(lower)) return 'Teamwork examples are powerful in professional conversations.';
  if (/\b(challenge|challenging|problem|difficult)\b/.test(lower)) return 'I like how you framed the challenge — focus on the action you took.';
  if (/\b(experience|experienced|years)\b/.test(lower)) return 'Concrete experience examples make your answers much stronger.';
  if (/\b(because|so that|therefore|however|although)\b/.test(lower)) return 'Good use of linking words to support your point.';
  if (/\b(learn|learning|improve|practice|practise)\b/.test(lower)) return 'That growth mindset will speed up your fluency.';
  if (/\b(interview|job|role|position)\b/.test(lower)) return 'You are thinking like a strong candidate — keep going.';
  if (/\b(salary|package|compensation)\b/.test(lower)) return 'A realistic range backed by market research works best in salary talks.';
  if (/\b(meeting|deadline|project|client|customer)\b/.test(lower)) return 'That is a very practical workplace situation.';
  if (/\b(boss|manager|management)\b/.test(lower)) return 'Speaking clearly and respectfully to managers is a great skill to practice.';
  if (/\b(stress|pressure|nervous|afraid|fear)\b/.test(lower)) return 'It is normal to feel that way — naming it clearly already shows confidence.';
  return '';
}

/** Decide what the teacher says next. */
function composeReply(userText, rec, opts = {}) {
  const st = state();
  const level = clamp(st.settings.level, 1, 5);
  const text = String(userText || '').trim();
  const lower = text.toLowerCase();
  const issues = rec && rec.issues ? rec.issues : [];
  const lines = [];

  if (opts.afterCorrection) {
    lines.push(issues.length ? pick(ACKS_AFTER_REPEAT) : pick(ACKS_CLEAN));
    const tc = topicReplyFor(lower);
    if (tc && !/^You are welcome/.test(tc)) lines.push(tc);
    if (talk.turns > 0 && talk.turns % 4 === 0) lines.push('Tip: ' + pick(LEVEL_TIPS[level]));
    return { lines, advance: true };
  }
  if (opts.afterRepeat) {
    lines.push(opts.goodRepeat ? 'Excellent repetition!' : 'No problem — keep that correction in mind.');
    const tc = topicReplyFor(lower);
    if (tc && !/^You are welcome/.test(tc)) lines.push(tc);
    if (talk.turns > 0 && talk.turns % 4 === 0) lines.push('Tip: ' + pick(LEVEL_TIPS[level]));
    return { lines, advance: true };
  }

  if (CLOSING_WORDS.some(w => lower === w || lower.startsWith(w + ' ') || lower === w + '!') || /\b(i have to go|i should go|nice talking to you|talk to you later)\b/.test(lower)) {
    return {
      lines: ['It was great talking with you today! You are building real confidence with every conversation.', 'Keep practicing a little every day. See you next time!'],
      wrapUp: true
    };
  }
  if (/^(?:(?:please|kindly|can you|could you|would you|sorry)\s+)*(repeat|say (?:that|it)(?: again)?|come again|pardon|what did you say)\b/i.test(lower) || /\b(didn'?t (?:get|catch)(?: that)?|say that again|repeat (?:that|it|the question))\b/.test(lower)) {
    return { lines: ['Of course — here is the question again:', talk.lastPrompt || 'Tell me a little more about that.'], advance: false };
  }
  const meaning = lower.match(/^(?:what (?:does|is|do you mean by) |meaning of |define )["']?([a-z][a-z'-]*)["']?/);
  if (meaning) {
    const w = meaning[1];
    const v = VOCAB.find(x => x.w.toLowerCase() === w) || VOCAB.find(x => x.w.toLowerCase() === w.replace(/s$/, '')) || VOCAB.find(x => x.w.toLowerCase().includes(w) && w.length > 3);
    if (v) {
      return {
        lines: [`Good question! “${v.w}” is a ${v.pos}. It means: ${v.m}`, `For example: ${v.ex}`, 'Now, can you make your own sentence with that word?'],
        advance: false
      };
    }
    return {
      lines: [`Nice question! I do not have a ready definition for “${w}” yet.`, `Let me use it in a clean sentence: “${safeCorrect(text)}”`, 'Try using it in your own sentence — I will check it for you.'],
      advance: false
    };
  }

  const wc = tokenize(text).length;
  if (wc > 0 && wc < 4 && level >= 2) {
    lines.push(issues.length ? pick(ACKS_ISSUE) : pick(ACKS_CLEAN));
    lines.push(level <= 2 ? 'Can you make that a longer sentence? Try starting with “I…” or “Because…”.' : 'Good start — can you expand that with a reason or an example?');
    lines.push('Please answer the same question again in a full sentence' + (talk.lastPrompt ? ': ' + talk.lastPrompt : '.'));
    return { lines, advance: false };
  }

  lines.push(issues.length ? pick(ACKS_ISSUE) : pick(ACKS_CLEAN));
  const tc = topicReplyFor(lower);
  if (tc) lines.push(tc);
  if (talk.turns > 0 && talk.turns % 4 === 0) lines.push('Tip: ' + pick(LEVEL_TIPS[level]));
  return { lines, advance: true };
}

function fetchBackendTutor(backend, userText, rec, opts) {
  return new Promise((resolve, reject) => {
    let done = false;
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = setTimeout(() => {
      if (done) return; done = true;
      try { if (ctrl) ctrl.abort(); } catch (e) {}
      reject(new Error('timeout'));
    }, 4500);
    const st = state();
    const body = JSON.stringify({
      text: userText,
      level: st.settings.level,
      teacher: st.settings.teacher,
      module: talk.moduleId || null,
      last_prompt: talk.lastPrompt || '',
      corrected: (rec && rec.corrected) || '',
      after_correction: !!opts.afterCorrection,
      after_repeat: !!opts.afterRepeat,
      repeated_well: opts.goodRepeat !== false
    });
    fetch(backend.replace(/\/+$/, '') + '/ai/tutor', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
      signal: ctrl ? ctrl.signal : undefined
    }).then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)))
      .then(j => { if (done) return; done = true; clearTimeout(timer); resolve(j); })
      .catch(e => { if (done) return; done = true; clearTimeout(timer); reject(e); });
  });
}

function nextTeacherTurn(userText, rec, opts = {}) {
  const res = composeReply(userText, rec, opts);
  const lines = res.lines.slice();
  if (res.wrapUp) {
    teacherSayLines(lines, { afterSpeak: () => { setTimeout(() => { if (talk.active) finishConversation('completed'); }, 450); } });
    return;
  }
  let localNextPrompt = null;
  if (res.advance !== false) {
    localNextPrompt = nextPromptFor();
    talk.lastPrompt = localNextPrompt;
  }
  const backend = String((state().settings.backend || '')).trim();
  if (!backend || typeof fetch !== 'function') {
    if (localNextPrompt) lines.push(localNextPrompt);
    teacherSayLines(lines);
    return;
  }
  // Backend configured: ask the AI tutor for the reaction/feedback lines; fall back to local lines on any error.
  setHint('Teacher is replying…');
  fetchBackendTutor(backend, userText, rec, opts).then(resp => {
    if (!talk.active) { talk.busy = false; return; }
    if (resp && Object.prototype.toString.call(resp.lines) === '[object Array]' && resp.lines.length) {
      const out = resp.lines.slice(0, 4).map(x => String(x)).filter(x => x);
      if (localNextPrompt && resp.advance !== false) out.push(localNextPrompt);
      teacherSayLines(out);
      toast('AI tutor reply via your backend', 1800);
    } else {
      const fallback = res.lines.slice();
      if (localNextPrompt) fallback.push(localNextPrompt);
      teacherSayLines(fallback);
    }
  }).catch(() => {
    if (!talk.active) { talk.busy = false; return; }
    const fallback = res.lines.slice();
    if (localNextPrompt) fallback.push(localNextPrompt);
    teacherSayLines(fallback);
  });
}

/* ----------------------------- user handling ------------------------------ */
function handleUserMessage(text, meta = {}) {
  stopButtonSpeech();
  talk.busy = true;
  setTalkState('thinking');
  setHint('Checking your sentence…');
  const tag = meta.source === 'voice' ? '<b class="tname" style="color:rgba(255,255,255,.85)">🎤 You said</b><br>' : '';
  addBubble('user', `${tag}${esc(text)}`);
  const rec = analyzeSentence(text);
  rec.id = 'c' + nowMs();
  rec.ts = Date.now();
  rec.module = talk.moduleName;
  rec.teacher = talk.teacherId;
  const st = state();
  st.stats.turns++;
  st.stats.analyzedTurns++;
  st.stats.wordsSpoken = (st.stats.wordsSpoken || 0) + tokenize(text).length;
  st.stats.fillerWords = (st.stats.fillerWords || 0) + tokenize(text).filter(w => FILLER_WORDS.includes(w)).length;
  if (meta.source === 'voice' && meta.seconds) st.stats.speechSeconds = (st.stats.speechSeconds || 0) + Math.min(meta.seconds, 60);
  talk.turns++;
  if (rec.issues.length) {
    talk.corrections++;
    logCorrection(rec);
  } else {
    st.stats.cleanTurns++;
    st.history.corrections.unshift(Object.assign({ clean: true }, rec));
    if (st.history.corrections.length > 250) st.history.corrections.length = 250;
  }
  saveState();
  awardTalkMinutes(0.5);
  updateTopBar();

  if (rec.issues.length) {
    addRawHTML(correctionCardHTML(rec));
    const practice = (rec.issues[0] && rec.issues[0].practice) || rec.corrected;
    talk.repeat = { practice, rec, userText: text };
    addRawHTML(`<div class="correction-card" style="border-left-color:var(--sky)">
      <div class="cc-title" style="color:var(--sky)">🗣️ Your turn to repeat</div>
      <div class="cc-row"><div class="lbl">Say or type this sentence</div><div class="fix">${esc(practice)}</div></div>
      <div class="cc-actions">
        <button type="button" class="fill" data-cc="hear" data-text="${esc(practice)}">🔊 Hear it</button>
        <button type="button" data-cc="skip-repeat">⏭ Skip repeat</button>
      </div>
    </div>`);
    setHint('Teacher is giving you a sentence to repeat…');
    const lead = state().settings.level <= 2
      ? 'Good try! Let’s fix one small thing. Listen and repeat after me:'
      : 'Good effort. Let’s correct one point — listen and repeat after me:';
    talk.busy = false;
    setTimeout(() => {
      if (!talk.active || !talk.repeat) return;
      teacherSayLines([lead, talk.repeat.practice]);
    }, 380);
  } else {
    addRawHTML(cleanNoteHTML(rec));
    talk.busy = false;
    setTimeout(() => {
      if (!talk.active) return;
      nextTeacherTurn(text, rec);
    }, 380);
  }
}

function handleRepeatAttempt(text, fromVoice) {
  const rep = talk.repeat;
  if (!rep) return;
  talk.repeat = null;
  addBubble('user', `<b class="tname" style="color:rgba(255,255,255,.85)">${fromVoice ? '🎤 Your repeat' : 'Your repeat'}</b><br>${esc(text)}`);
  const sim = wordSimilarity(rep.practice, text);
  const pct = Math.round(clamp(sim.ratio, 0, 1) * 100);
  const good = pct >= 65;
  const issue = rep.rec.issues[0] || {};
  if (fromVoice) awardTalkMinutes(0.25);
  haptic(good ? 12 : 18);
  if (good) {
    addRawHTML(`<div class="correction-card clean"><div class="cc-title">✅ Great repetition — ${pct}% word match</div>
      <div class="cc-row"><div class="lbl">Practice Sentence</div><div class="fix">${esc(rep.practice)}</div></div></div>`);
  } else {
    addRawHTML(`<div class="correction-card"><div class="cc-title">🗣️ Good attempt — ${pct}% word match</div>
      <div class="cc-row"><div class="lbl">Target Sentence</div><div class="fix">${esc(rep.practice)}</div></div>
      <div class="cc-row"><div class="lbl">Keep In Mind</div><div>${esc(issue.why || 'Speak slowly and match the words of the sentence.')}</div></div></div>`);
  }
  updateTopBar();
  talk.busy = false;
  nextTeacherTurn(rep.userText, rep.rec, { afterRepeat: true, goodRepeat: good });
}

function submitUserText(text, meta = {}) {
  text = String(text || '').trim();
  if (!text || !talk.active) return;
  if (talk.busy) { toast('One moment — ' + talk.teacher + ' is still speaking'); return; }
  if (talk.repeat) { handleRepeatAttempt(text, meta.source === 'voice'); return; }
  handleUserMessage(text, meta);
}

function skipRepeat() {
  if (!talk.repeat) return;
  const rep = talk.repeat;
  talk.repeat = null;
  stopButtonSpeech();
  cancelListen();
  talk.busy = false;
  addRawHTML('<div class="pill" style="align-self:center;margin:4px 0">⏭ Repeat skipped — moving on</div>');
  nextTeacherTurn(rep.userText, rep.rec, { afterCorrection: true });
}

/* ------------------------------ listening UI ------------------------------- */
function updateListenUI(s) {
  const wrap = $('#micWrap'), mic = $('#btnMic');
  const active = s === 'ready' || s === 'speaking' || s === 'processing';
  if (wrap) wrap.classList.toggle('listening', active);
  if (mic) mic.classList.toggle('listening', active);
  if (currentScreen === 'scr-talk' && talk.active) {
    if (s === 'ready') { talk.listening = true; setTalkState('listening'); setHint('Listening… speak now.'); }
    else if (s === 'speaking') { talk.listening = true; setHint('Hearing you…'); }
    else if (s === 'processing') { setHint('Processing your words…'); }
    else if (s === 'permission') { setHint('Allow microphone permission to speak…'); }
    else {
      talk.listening = false;
      if (!talk.busy) { setTalkState('ready'); if (!talk.repeat) setHint('Tap the mic to answer, or type below.'); }
    }
  } else {
    talk.listening = active ? true : false;
  }
}
voice._listenUI = updateListenUI;

function startTalkListen() {
  if (!talk.active) return;
  stopButtonSpeech();
  const started = nowMs();
  const ok = startListen({
    onState(s) {
      if (s === 'ready') { talk.listening = true; setTalkState('listening'); setHint('Listening… speak now.'); }
      else if (s === 'speaking') setHint('Hearing you…');
      else if (s === 'processing') setHint('Processing your words…');
      else if (s === 'permission') setHint('Allow microphone permission to speak…');
    },
    onPartial(t) { if (currentScreen === 'scr-talk' && talk.active) setHint('“' + String(t).slice(-90) + '”'); },
    onResult(text, conf) {
      talk.listening = false;
      const secs = (nowMs() - started) / 1000;
      if (!talk.active) return;
      if (!text) { setHint('I did not catch that. Tap the mic and try again.'); setTalkState('ready'); return; }
      submitUserText(text, { source: 'voice', seconds: secs, confidence: conf });
    },
    onError(msg) {
      talk.listening = false;
      if (currentScreen !== 'scr-talk' || !talk.active) return;
      setTalkState('ready');
      setHint(msg + ' You can also type below.');
      toast(msg, 3200);
      haptic(25);
    }
  });
  if (!ok) { talk.listening = false; setTalkState('ready'); }
}

function startRepeatListen() {
  if (!talk.active || !talk.repeat) return;
  const canAuto = hasNative() ? Native.get('hasMicPermission', false) === true : !!voice.speechOk;
  if (!canAuto) { setHint('Repeat the sentence above, or tap Skip.'); return; }
  startListen({
    onState(s) {
      if (s === 'ready') setHint('Listening for your repetition…');
      else if (s === 'speaking') setHint('Hearing you…');
      else if (s === 'processing') setHint('Checking your repetition…');
    },
    onPartial(t) { if (currentScreen === 'scr-talk') setHint('“' + String(t).slice(-90) + '”'); },
    onResult(text) {
      if (!talk.active) return;
      if (talk.repeat) {
        if (text) handleRepeatAttempt(text, true);
        else { setHint('Tap the mic and repeat, or tap Skip.'); }
      }
    },
    onError(msg) {
      if (!talk.active) return;
      setHint('Tap the mic to repeat, or tap Skip.');
    }
  });
}

function toggleMic() {
  if (!talk.active) return;
  if (talk.listening) {
    if (hasNative()) Native.call('stopListening');
    else if (voice.recognition) { try { voice.recognition.stop(); } catch (e) {} }
    return;
  }
  if (voice.speaking) {
    stopButtonSpeech();
    if (talk.repeat) startRepeatListen();
    return;
  }
  if (talk.busy) { toast('One moment — ' + talk.teacher + ' is still speaking'); return; }
  if (!hasNative() && !voice.speechOk && !(window.SpeechRecognition || window.webkitSpeechRecognition)) {
    toast('Speech recognition is not available on this device. Please type your answer below.', 3200);
    setHint('Type your answer below and tap Send.');
    return;
  }
  startTalkListen();
}

/* --------------------------- finish the session ---------------------------- */
function finishConversation(reason) {
  if (!talk.active) return;
  talk.active = false;
  talk.repeat = null;
  talk.busy = false;
  leaveTalk();
  const elapsedMin = (nowMs() - talk.startTs) / 60000;
  const remaining = Math.max(0, Math.min(elapsedMin, 90) - talk.awarded);
  if (remaining > 0.05) awardTalkMinutes(Math.round(remaining * 10) / 10);
  const summary = {
    id: 'conv' + nowMs(), ts: Date.now(), module: talk.moduleName, moduleId: talk.moduleId,
    teacher: talk.teacherId, turns: talk.turns, corrections: talk.corrections,
    seconds: Math.round(clamp(elapsedMin * 60, 0, 7200)), reason: reason || 'ended'
  };
  const st = state();
  st.history.conversations.unshift(summary);
  if (st.history.conversations.length > 60) st.history.conversations.length = 60;
  saveState();
  talk.ended = summary;
  setTalkState('ended');
  const controls = $('.chat-controls');
  if (controls) controls.style.display = 'none';
  setHint('Session finished.');
  const mins = Math.max(1, Math.round(summary.seconds / 60));
  addRawHTML(`<div class="card" style="border:1.5px solid var(--sky)">
    <h3>🎉 Session Complete — ${esc(summary.module)}</h3>
    <div class="grid4" style="margin-top:8px">
      <div class="stat"><b>${summary.turns}</b><span>answers</span></div>
      <div class="stat"><b>${summary.corrections}</b><span>corrections</span></div>
      <div class="stat"><b>${mins}</b><span>minutes</span></div>
      <div class="stat"><b>🔥 ${computeStreak()}</b><span>day streak</span></div>
    </div>
    <p style="margin-top:10px">${summary.corrections ? 'Great effort! Review your corrections above or anytime in Grammar Correction Review.' : 'No corrections needed in this session — excellent English!'}</p>
    <div class="cc-actions">
      <button type="button" class="fill" data-cc="go-home">🏠 Back to Home</button>
      <button type="button" data-cc="talk-again" data-mod="${esc(summary.moduleId || '')}">🔄 Practice again</button>
    </div>
  </div>`);
  updateTopBar();
}

function endConversationFlow() {
  if (talk.active) { finishConversation('user-ended'); return; }
  if (currentScreen === 'scr-talk') { restoreTalkControls(); goHome(); }
}
/* ============================================================================
   LIVE CLASS — AI TEACHER ON CAMERA
   A video-call style guided class: the teacher appears on camera, teaches a
   short lesson with live captions, listens to spoken or typed answers, gives
   instant corrections and awards practice minutes. Runs fully on-device
   (UI + TTS + speech recognition); no video is uploaded or streamed.
   ============================================================================ */
const LIVE_LESSONS = [
  {
    id: 'intro', title: 'Introduce Yourself Confidently', tag: '5 min · Speaking confidence',
    goal: 'Introduce yourself in three clear sentences.',
    phrases: [
      { text: 'My name is …, and I’m from …', note: 'Say your name and your city.' },
      { text: 'I work as a … at …  /  I study at …', note: 'Add your job or what you study.' },
      { text: 'In my free time, I enjoy …', note: 'Finish with a personal detail.' }
    ],
    steps: [
      { type: 'teach', focus: 0, say: 'Hello, and welcome to today’s live class! I am so glad you joined me on camera. Today we will learn to introduce ourselves with confidence in three simple sentences. Look at the first pattern on the board.' },
      { type: 'teach', focus: 0, say: 'Start with your name and where you are from. For example: My name is Pawan, and I am from Delhi. Notice how calm and clear that sounds.' },
      { type: 'ask', focus: 0, prompt: 'Tell me your name and where you are from.', say: 'Now it is your turn. Tell me your name and where you are from. Use the first pattern on the board.', minWords: 4, retryHint: 'Try a full sentence, like: My name is Pawan, and I am from Delhi.', hint: 'Use the first pattern — tap the mic or type below.', good: 'Excellent! That was clear and confident.' },
      { type: 'teach', focus: 1, say: 'Great job. Next, add what you do. You can say: I work as a teacher at a school, or I study at a college. Look at the second pattern.' },
      { type: 'ask', focus: 1, prompt: 'Tell me what you do, or what you study.', say: 'Let us practice. Tell me what you do for work, or what you study. Use the second pattern.', minWords: 4, retryHint: 'Try a full sentence, like: I work as a teacher at a school.', hint: 'Use the second pattern — tap the mic or type below.', good: 'Very good! That sentence was complete and natural.' },
      { type: 'teach', focus: 2, say: 'One last sentence makes your introduction memorable. Add something you enjoy: In my free time, I enjoy reading books. Now let us put all three sentences together.' },
      { type: 'ask', focus: 2, prompt: 'Give me your full introduction: name, city, work or study, and one thing you enjoy.', say: 'Full introduction time! Tell me your name, where you are from, what you do, and one thing you enjoy. Take your time. I am listening.', minWords: 8, retryHint: 'Try three sentences: name and city, work or study, and what you enjoy.', hint: 'Use all three patterns — speak naturally or type below.', good: 'Beautiful! That was a complete and confident introduction.' },
      { type: 'wrap', say: 'Fantastic work today! You learned a simple three sentence introduction: your name and city, your work or study, and something you enjoy. Practice it once more after class, and it will feel automatic. See you in the next live class!' }
    ]
  },
  {
    id: 'office', title: 'Speak Clearly at Work', tag: '5 min · Workplace English',
    goal: 'Ask for a project update and give a polite status update.',
    phrases: [
      { text: 'Could you please share an update on …?', note: 'A polite way to ask a colleague.' },
      { text: 'I’m currently working on …, and I expect to finish by …', note: 'Give the task and the deadline.' },
      { text: 'Thank you for your patience. I’ll keep you posted.', note: 'Close the update professionally.' }
    ],
    steps: [
      { type: 'teach', focus: 0, say: 'Welcome to today’s live workplace class! Today you will learn to ask for an update and give one politely at work. This is perfect for meetings, emails and chat messages. Let us look at the first pattern.' },
      { type: 'teach', focus: 0, say: 'To ask a colleague for an update politely, say: Could you please share an update on the client report? That sounds respectful and clear. You can use it for any project.' },
      { type: 'ask', focus: 0, prompt: 'Ask me for an update on the client report.', say: 'Now it is your turn. Imagine I am your teammate. Ask me for an update on the client report, using the first pattern.', minWords: 5, retryHint: 'Try asking: Could you please share an update on the client report?', hint: 'Use the first pattern — tap the mic or type below.', good: 'Perfect! That was polite and professional.' },
      { type: 'teach', focus: 1, say: 'Now for the reply. Give the task and the deadline: I am currently working on the client report, and I expect to finish by Friday. This tells your manager exactly where things stand.' },
      { type: 'ask', focus: 1, prompt: 'Tell me about a task you are working on and when you will finish it.', say: 'Let us practice the reply. Tell me about a task you are working on this week, and when you expect to finish it. Use the second pattern.', minWords: 7, retryHint: 'Include the task and a time, like: I am currently working on the budget, and I expect to finish by Thursday.', hint: 'Use the second pattern — tap the mic or type below.', good: 'Great update! You gave both the task and the timeline.' },
      { type: 'teach', focus: 2, say: 'Sometimes a project takes a little longer. Then a polite closing line helps: Thank you for your patience. I will keep you posted. It shows respect and keeps trust strong.' },
      { type: 'ask', focus: 2, prompt: 'A client asks about a delay. Apologise politely and promise to keep them posted.', say: 'One last practice. Imagine a client asks about a small delay. Apologise politely, and promise to keep them posted. Use the third pattern.', minWords: 6, retryHint: 'Try saying: Thank you for your patience. I will keep you posted.', hint: 'Use the third pattern — tap the mic or type below.', good: 'Well done! That was calm, polite and professional.' },
      { type: 'wrap', say: 'Excellent work today! You practiced three workplace patterns: asking for an update, giving a status with a deadline, and promising to keep someone posted. Use one of them in a real conversation today. See you in the next live class!' }
    ]
  },
  {
    id: 'smalltalk', title: 'Keep a Conversation Going', tag: '5 min · Everyday fluency',
    goal: 'Start small talk and ask a friendly follow-up question.',
    phrases: [
      { text: 'How has your week been so far?', note: 'A warm way to open small talk.' },
      { text: 'That sounds interesting — tell me more about it.', note: 'Show interest with a follow-up.' },
      { text: 'I know what you mean. I also enjoy …', note: 'Share something about yourself.' }
    ],
    steps: [
      { type: 'teach', focus: 0, say: 'Hi, and welcome to today’s live class! Today we will practice the art of small talk: starting a friendly conversation and keeping it going. Let us begin with a simple opening question.' },
      { type: 'ask', focus: 0, prompt: 'Hi! Ask me how my week has been so far.', say: 'Let us make small talk. Imagine we just met at a coffee counter. Ask me how my week has been so far, using the first pattern.', minWords: 4, retryHint: 'Try asking: How has your week been so far?', hint: 'Use the first pattern — tap the mic or type below.', good: 'Lovely! That is a warm and natural opener.' },
      { type: 'teach', focus: 1, say: 'When the other person answers, keep the conversation alive with a follow-up. Say: That sounds interesting, tell me more about it. People love it when you show genuine interest.' },
      { type: 'ask', focus: 1, prompt: 'I had a busy but good week — I finished a big project. Ask me a friendly follow-up question.', say: 'I had a busy but good week. I finally finished a big project at work. Now ask me a friendly follow-up question, using the second pattern.', minWords: 4, retryHint: 'Try asking: That sounds interesting, tell me more about it.', hint: 'Use the second pattern — tap the mic or type below.', good: 'Great follow-up! That keeps the conversation flowing.' },
      { type: 'teach', focus: 2, say: 'Finally, share a little about yourself to keep the balance. You can say: I know what you mean. I also enjoy cooking on weekends. This makes the other person feel connected to you.' },
      { type: 'ask', focus: 2, prompt: 'Tell me about something you enjoyed recently, and add a follow-up question for me.', say: 'Let us put it together. Tell me about something you enjoyed recently, and then ask me a follow-up question. Use the patterns on the board.', minWords: 8, retryHint: 'Share one thing you enjoyed, then ask me: That sounds interesting, tell me more about it.', hint: 'Use the patterns — speak naturally or type below.', good: 'Wonderful! You shared and you asked a question. That is real conversation.' },
      { type: 'wrap', say: 'Great job today! You opened with a friendly question, used a follow-up to show interest, and shared something about yourself. Try one of these lines with someone today. See you in the next live class!' }
    ]
  },
  {
    id: 'interview', title: 'Answer “Tell Me About Yourself”', tag: '5 min · Interview English',
    goal: 'Give a clear, confident three-part interview answer.',
    phrases: [
      { text: 'I have … years of experience in …', note: 'Open with your experience.' },
      { text: 'My key strength is … because …', note: 'Name one strength and prove it.' },
      { text: 'I’m excited about this role because …', note: 'Connect to the job you want.' }
    ],
    steps: [
      { type: 'teach', focus: 0, say: 'Welcome to today’s live interview class! Today we will master one of the most common interview questions: Tell me about yourself. The secret is a clear three part answer. Let us look at the first part.' },
      { type: 'ask', focus: 0, prompt: 'Tell me about your work experience, or what you are studying.', say: 'First, experience. Start with: I have three years of experience in sales. Now it is your turn. Tell me about your experience, or what you are studying, using the first pattern.', minWords: 5, retryHint: 'Try saying: I have two years of experience in customer support.', hint: 'Use the first pattern — tap the mic or type below.', good: 'Good! That gives the interviewer a clear starting point.' },
      { type: 'teach', focus: 1, say: 'Next, choose one key strength and prove it with a reason. For example: My key strength is communication, because I explain complex ideas in simple words. The word because makes your answer credible.' },
      { type: 'ask', focus: 1, prompt: 'What is your greatest strength? Use the second pattern and add a reason.', say: 'Now tell me about your greatest strength. Use the second pattern, and always add a reason after the word because.', minWords: 6, retryHint: 'Try saying: My key strength is teamwork, because I listen carefully and support my colleagues.', hint: 'Use the second pattern — tap the mic or type below.', good: 'Excellent! A strength with a reason is very convincing.' },
      { type: 'teach', focus: 2, say: 'Finally, explain why you want this role. Say: I am excited about this role because it lets me learn and contribute from day one. This shows motivation and confidence.' },
      { type: 'ask', focus: 2, prompt: 'Why do you want this role? Use the third pattern.', say: 'Last practice question. Why do you want this role? Use the third pattern on the board and link it to your growth or your skills.', minWords: 6, retryHint: 'Try saying: I am excited about this role because it matches my skills and my goals.', hint: 'Use the third pattern — tap the mic or type below.', good: 'Strong answer! That shows real motivation.' },
      { type: 'wrap', say: 'Fantastic work today! You built a complete interview answer: your experience, your key strength with a reason, and why you want the role. Practice it aloud once more and walk in with confidence. See you in the next live class!' }
    ]
  }
];

const live = {
  active: false, lesson: null, stepIndex: 0, teacherId: 'alex', teacher: 'Alex',
  startTs: 0, turns: 0, corrections: 0, awarded: 0, busy: false, accepting: false,
  listening: false, ended: null, canAdvance: false, retryIndex: -1, saySeq: 0,
  timer: null, capTimer: null, autoTimer: null,
  capFull: '', capWords: [], capShown: 0
};

const LIVE_STATUS_LABELS = {
  connecting: 'Connecting…', teaching: 'Teaching…', speaking: 'Speaking…',
  yourturn: 'Your turn', listening: 'Listening…', checking: 'Checking…',
  ready: 'Ready', ended: 'Class ended'
};

/* ------------------------------ helpers ---------------------------------- */
function liveLessonForToday() {
  const idx = Math.floor(Date.now() / 86400000) % LIVE_LESSONS.length;
  return LIVE_LESSONS[idx];
}
function nextLiveLesson(afterId) {
  const i = LIVE_LESSONS.findIndex(l => l.id === afterId);
  return LIVE_LESSONS[(i + 1 + LIVE_LESSONS.length) % LIVE_LESSONS.length];
}
function liveStateToday() {
  const entries = (state().history.conversations || []).filter(c => c && c.live && dayKey(new Date(c.ts)) === today());
  if (!entries.length) return null;
  return entries.some(c => c.reason === 'completed') ? 'completed' : 'started';
}
function renderLiveCard() {
  const card = $('#liveCard');
  if (!card) return;
  const lesson = liveLessonForToday();
  const teacher = TEACHERS[state().settings.teacher] || TEACHERS.alex;
  const th = $('#liveCardAvatar');
  if (th) th.innerHTML = avatarSVG(teacher.id);
  const ti = $('#liveCardTitle');
  if (ti) ti.textContent = lesson.title;
  const st = liveStateToday();
  const sub = $('#liveCardSub');
  if (sub) {
    sub.textContent = st === 'completed'
      ? '✓ Completed today · Join again or try the next topic'
      : teacher.name + ' on camera · ' + lesson.tag;
  }
  const go = card.querySelector('.live-card-go');
  if (go) go.textContent = st === 'started' ? 'Rejoin ›' : 'Join ›';
  const qa = $('#qaLiveSub');
  if (qa) {
    qa.textContent = st === 'completed'
      ? '✓ Completed today · ' + teacher.name + ' on camera'
      : teacher.name + ' on camera · “' + lesson.title + '”';
  }
}

function setLiveStatus(kind) {
  const el = $('#liveStatus');
  if (!el) return;
  el.textContent = LIVE_STATUS_LABELS[kind] || 'Live';
  el.className = 'live-status-pill' + (['yourturn', 'listening', 'ready'].includes(kind) ? ' ' + kind : '');
}
function setLiveHint(text) { const el = $('#liveHint'); if (el) el.textContent = text; }
function syncLiveMuteBtn() {
  const b = $('#liveMute');
  if (b) { b.textContent = voice.muted ? '🔇' : '🔊'; b.classList.toggle('off', !!voice.muted); }
}
function showLiveNext(label) {
  const b = $('#liveNextBtn');
  if (!b) return;
  b.textContent = label || 'Continue lesson ▸';
  b.classList.remove('hidden');
}
function clearLiveNext() {
  const b = $('#liveNextBtn');
  if (b) b.classList.add('hidden');
}
function setLiveInput(on) {
  live.accepting = !!on;
  const inp = $('#liveInput'), btn = $('#liveSend');
  if (inp) {
    inp.disabled = !on;
    inp.placeholder = on ? 'Type your answer…' : 'Listen to the teacher…';
  }
  if (btn) btn.disabled = !on;
}
function liveShowYou(text, partial) {
  const el = $('#liveYou');
  if (!el) return;
  if (!text) { el.classList.add('hidden'); el.textContent = ''; return; }
  el.classList.remove('hidden');
  el.innerHTML = `<b>${partial ? '🎤 Hearing…' : '🎤 You said'}</b> ${esc(text)}`;
}
function clearLiveListenUI() {
  live.listening = false;
  const wrap = $('#liveMicWrap'), mic = $('#liveMic'), self = $('#liveSelf'), stage = $('#liveStage');
  if (wrap) wrap.classList.remove('listening');
  if (mic) mic.classList.remove('listening');
  if (self) self.classList.remove('listening');
  if (stage) stage.classList.remove('live-listening');
}
function liveSetTimer(sec) {
  const el = $('#liveTimer');
  if (el) el.textContent = String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
}
function liveStartTimer() {
  clearInterval(live.timer);
  live.timer = setInterval(() => {
    if (!live.active) { clearInterval(live.timer); live.timer = null; return; }
    liveSetTimer(Math.floor((nowMs() - live.startTs) / 1000));
  }, 1000);
}
function stopLiveTimers() {
  clearInterval(live.timer); live.timer = null;
  clearInterval(live.capTimer); live.capTimer = null;
  clearTimeout(live.autoTimer); live.autoTimer = null;
}

/* --------------------------- live captions ------------------------------- */
function liveCaptionText(text, who) {
  live.capFull = String(text || '');
  live.capWords = live.capFull.split(/\s+/).filter(Boolean);
  live.capShown = 0;
  const whoEl = $('#liveCapWho'), txEl = $('#liveCapText');
  if (whoEl) whoEl.textContent = who || live.teacher || 'Alex';
  if (txEl) txEl.textContent = '';
  clearInterval(live.capTimer); live.capTimer = null;
  if (!live.capWords.length) return;
  live.capTimer = setInterval(() => {
    live.capShown = Math.min(live.capWords.length, live.capShown + 1);
    if (txEl) txEl.textContent = live.capWords.slice(0, live.capShown).join(' ');
    if (live.capShown >= live.capWords.length) { clearInterval(live.capTimer); live.capTimer = null; }
  }, 150);
}
function liveRevealCaption() {
  clearInterval(live.capTimer); live.capTimer = null;
  const txEl = $('#liveCapText');
  if (txEl && live.capFull) txEl.textContent = live.capFull;
}

/* ------------------------------ board ------------------------------------ */
function updateLiveBoard() {
  if (!live.lesson) return;
  const lesson = live.lesson;
  const total = lesson.steps.length;
  const idx = Math.min(live.stepIndex, total - 1);
  const step = lesson.steps[idx] || {};
  const title = $('#liveLessonTitle'); if (title) title.textContent = lesson.title;
  const goal = $('#liveLessonGoal'); if (goal) goal.textContent = lesson.goal;
  const cnt = $('#liveStepCount'); if (cnt) cnt.textContent = (Math.min(live.stepIndex + 1, total)) + ' / ' + total;
  const bar = $('#liveProgress'); if (bar) bar.style.width = Math.round((live.stepIndex / total) * 100) + '%';
  const ph = $('#livePhrases');
  if (ph) {
    ph.innerHTML = lesson.phrases.map((p, i) => `
      <div class="live-phrase ${step.focus === i ? 'active' : ''}">
        <span class="lp-num">${i + 1}</span>
        <div class="lp-body"><b>${esc(p.text)}</b><span>${esc(p.note || '')}</span></div>
      </div>`).join('');
  }
}

/* ---------------------------- teacher speech ----------------------------- */
function liveSay(lines, opts = {}) {
  const text = (Array.isArray(lines) ? lines : [lines]).map(x => String(x || '').trim()).filter(Boolean).join(' ');
  if (!text) { if (opts.onEnd) opts.onEnd(); return; }
  live.busy = true;
  const seq = ++live.saySeq;
  liveCaptionText(text, live.teacher || 'Alex');
  setLiveStatus(opts.status || 'teaching');
  speak(text, {
    teacher: live.teacherId,
    onEnd: () => {
      if (!live.active || seq !== live.saySeq) return;
      liveRevealCaption();
      if (opts.onEnd) opts.onEnd();
    }
  });
}

/* --------------------------- lesson delivery ----------------------------- */
function liveDeliverStep() {
  if (!live.active || !live.lesson) return;
  const lesson = live.lesson;
  const step = lesson.steps[live.stepIndex];
  if (!step) { finishLiveClass('completed'); return; }
  clearTimeout(live.autoTimer);
  clearLiveNext();
  clearLiveListenUI();
  setLiveInput(false);
  const feed = $('#liveFeed'); if (feed) feed.innerHTML = '';
  if (step.type === 'ask') liveShowYou('');
  updateLiveBoard();
  const stage = $('#liveStage');
  if (stage) stage.classList.remove('live-ended', 'teacher-speaking');

  liveSay(step.say || '', {
    status: 'teaching',
    onEnd: () => {
      if (!live.active) return;
      if (step.type === 'ask') {
        live.busy = false;
        setLiveStatus('yourturn');
        setLiveHint(step.hint || 'Tap the mic to speak, or type your answer below.');
        setLiveInput(true);
        liveAutoListen();
      } else if (step.type === 'wrap') {
        live.busy = false;
        live.canAdvance = false;
        setTimeout(() => { if (live.active) finishLiveClass('completed'); }, 650);
      } else {
        live.busy = false;
        live.canAdvance = true;
        setLiveStatus('ready');
        setLiveHint('Tap Continue when you are ready.');
        showLiveNext('Continue lesson ▸');
      }
    }
  });
}

function liveAutoListen() {
  clearTimeout(live.autoTimer);
  if (!live.active || live.busy || !live.accepting) return;
  const canAuto = hasNative() ? Native.get('hasMicPermission', false) === true : false;
  if (!canAuto) return;
  live.autoTimer = setTimeout(() => {
    if (live.active && !live.busy && live.accepting && !live.listening) startLiveListen();
  }, 550);
}

function liveContinue() {
  if (!live.active) return;
  if (live.busy) { toast('One moment — ' + live.teacher + ' is still speaking'); return; }
  if (!live.canAdvance) return;
  live.canAdvance = false;
  clearLiveNext();
  live.stepIndex++;
  liveDeliverStep();
  haptic(6);
}

/* ------------------------------- listening ------------------------------- */
function startLiveListen() {
  if (!live.active || live.busy || !live.accepting || live.listening) return;
  const step = live.lesson && live.lesson.steps[live.stepIndex];
  if (!step || step.type !== 'ask') return;
  clearTimeout(live.autoTimer);
  const started = nowMs();
  const wrap = $('#liveMicWrap'), mic = $('#liveMic'), self = $('#liveSelf'), stage = $('#liveStage');
  function setLis(on) {
    live.listening = !!on;
    if (wrap) wrap.classList.toggle('listening', !!on);
    if (mic) mic.classList.toggle('listening', !!on);
    if (self) self.classList.toggle('listening', !!on);
    if (stage) stage.classList.toggle('live-listening', !!on);
    if (on) setLiveStatus('listening');
  }
  const ok = startListen({
    onState(s) {
      if (!live.active) return;
      if (s === 'ready') { setLis(true); setLiveHint('Listening… speak now.'); }
      else if (s === 'speaking') { setLis(true); setLiveHint('Hearing you…'); }
      else if (s === 'processing') { setLiveHint('Checking your words…'); }
      else if (s === 'permission') { setLiveHint('Allow microphone permission to speak…'); }
      else if (s === 'idle') { /* finished: handled by onResult / onError */ }
    },
    onPartial(t) {
      if (live.active && live.listening) liveShowYou(String(t || '').slice(-90), true);
    },
    onResult(text, conf) {
      setLis(false);
      if (!live.active) return;
      const secs = (nowMs() - started) / 1000;
      if (!text) {
        setLiveStatus('yourturn');
        setLiveHint('I did not catch that. Tap the mic and try again, or type below.');
        return;
      }
      submitLiveAnswer(text, { source: 'voice', seconds: secs, confidence: conf });
    },
    onError(msg) {
      setLis(false);
      if (!live.active) return;
      liveShowYou('');
      setLiveStatus('yourturn');
      setLiveHint(msg + ' You can also type your answer below.');
      toast(msg, 3200);
      haptic(25);
    }
  });
  if (!ok) {
    setLis(false);
    setLiveStatus('yourturn');
  } else {
    setLis(true);
    setLiveHint('Listening… speak now.');
  }
}

function toggleLiveMic() {
  if (!live.active) return;
  if (live.listening) {
    if (hasNative()) Native.call('stopListening');
    else if (voice.recognition) { try { voice.recognition.stop(); } catch (e) {} }
    return;
  }
  if (live.busy) { toast('One moment — ' + live.teacher + ' is still speaking'); return; }
  const step = live.lesson && live.lesson.steps[live.stepIndex];
  if (!step || step.type !== 'ask' || !live.accepting) { toast('Wait for the teacher’s question'); return; }
  if (!hasNative() && !voice.speechOk && !(window.SpeechRecognition || window.webkitSpeechRecognition)) {
    toast('Speech recognition is not available on this device. Please type your answer below.', 3200);
    setLiveHint('Type your answer below and tap Send.');
    return;
  }
  startLiveListen();
  haptic(8);
}

/* ------------------------------ answers ---------------------------------- */
function sendLiveTyped() {
  const input = $('#liveInput');
  if (!input) return;
  const text = input.value.trim();
  if (!text) { toast('Type your answer first'); return; }
  if (!live.active) return;
  if (live.busy) { toast('One moment — ' + live.teacher + ' is still speaking'); return; }
  const step = live.lesson && live.lesson.steps[live.stepIndex];
  if (!step || step.type !== 'ask' || !live.accepting) { toast('Wait for the teacher’s question 🙂'); return; }
  input.value = '';
  submitLiveAnswer(text, { source: 'text' });
  haptic(6);
}

function awardLiveMinutes(mins) {
  if (!mins || mins <= 0) return;
  addMinutes('conversation', mins);
  if (live.lesson && (live.lesson.id === 'office' || live.lesson.id === 'interview')) addMinutes('professional', mins);
  live.awarded += mins;
}

function submitLiveAnswer(text, meta = {}) {
  text = String(text || '').trim();
  if (!text || !live.active) return;
  const step = live.lesson && live.lesson.steps[live.stepIndex];
  if (!step || step.type !== 'ask') return;
  if (live.busy || !live.accepting) { toast('One moment — ' + live.teacher + ' is still speaking'); return; }

  clearTimeout(live.autoTimer);
  live.saySeq++;
  live.busy = true;
  setLiveInput(false);
  cancelListen();
  clearLiveListenUI();
  stopButtonSpeech();
  liveShowYou(text);
  live.teacher = (TEACHERS[live.teacherId] || TEACHERS.alex).name;

  const rec = analyzeSentence(text);
  rec.id = 'c' + nowMs();
  rec.ts = Date.now();
  rec.module = 'Live Class · ' + live.lesson.title;
  rec.teacher = live.teacherId;
  const st = state();
  st.stats.turns++;
  st.stats.analyzedTurns++;
  st.stats.wordsSpoken = (st.stats.wordsSpoken || 0) + tokenize(text).length;
  st.stats.fillerWords = (st.stats.fillerWords || 0) + tokenize(text).filter(w => FILLER_WORDS.includes(w)).length;
  if (meta.source === 'voice' && meta.seconds) st.stats.speechSeconds = (st.stats.speechSeconds || 0) + Math.min(meta.seconds, 60);
  live.turns++;

  const wc = tokenize(text).length;
  if (step.minWords && wc < step.minWords && live.retryIndex !== live.stepIndex) {
    live.retryIndex = live.stepIndex;
    saveState();
    updateTopBar();
    liveSay(['Good start! Let us make it a full sentence so you get the practice.', step.retryHint || step.prompt || 'Try again using the pattern on the board.'], {
      status: 'teaching',
      onEnd: () => {
        if (!live.active) return;
        live.busy = false;
        setLiveStatus('yourturn');
        setLiveHint(step.hint || 'Try again — tap the mic or type below.');
        setLiveInput(true);
        liveAutoListen();
      }
    });
    return;
  }

  if (rec.issues.length) {
    live.corrections++;
    logCorrection(rec);
    const feed = $('#liveFeed');
    if (feed) feed.innerHTML = correctionCardHTML(rec, { actions: false });
    const first = rec.issues[0] || {};
    const lead = st.settings.level <= 2 ? 'Good try! Let us fix one small point.' : 'Good effort. Let us polish one point.';
    const feedback = [lead, 'You can say: ' + rec.corrected, first.why || ''];
    liveSay(feedback, {
      status: 'checking',
      onEnd: () => {
        if (!live.active) return;
        live.busy = false;
        live.canAdvance = true;
        setLiveStatus('ready');
        setLiveHint('Read the correction above, then tap Continue.');
        showLiveNext('Continue lesson ▸');
      }
    });
  } else {
    st.stats.cleanTurns++;
    st.history.corrections.unshift(Object.assign({ clean: true }, rec));
    if (st.history.corrections.length > 250) st.history.corrections.length = 250;
    saveState();
    const feed = $('#liveFeed');
    if (feed) feed.innerHTML = cleanNoteHTML(rec);
    const praise = step.good || pick(ACKS_CLEAN);
    liveSay([praise, step.followUp || ''], {
      status: 'checking',
      onEnd: () => {
        if (!live.active) return;
        live.busy = false;
        live.stepIndex++;
        liveDeliverStep();
      }
    });
  }
  awardLiveMinutes(0.5);
  saveState();
  updateTopBar();
}

/* --------------------------- start / finish ------------------------------ */
function startLiveClass(lessonId) {
  if (live.active) { showScreen('scr-live', { keepLive: true }); return; }
  const lesson = lessonId
    ? (LIVE_LESSONS.find(l => l.id === lessonId) || liveLessonForToday())
    : liveLessonForToday();
  leaveLiveClass();
  const st = state();
  const teacher = TEACHERS[st.settings.teacher] || TEACHERS.alex;
  live.active = true;
  live.lesson = lesson;
  live.stepIndex = 0;
  live.teacherId = teacher.id;
  live.teacher = teacher.name;
  live.startTs = nowMs();
  live.turns = 0;
  live.corrections = 0;
  live.awarded = 0;
  live.busy = false;
  live.canAdvance = false;
  live.ended = null;
  live.retryIndex = -1;
  live.saySeq++;
  live.capFull = '';
  st.stats.sessions = (st.stats.sessions || 0) + 1;
  saveState();

  renderAvatar($('#liveAvatar'), live.teacherId);
  const tn = $('#liveTeacherName'); if (tn) tn.textContent = live.teacher;
  const tr = $('#liveTeacherRole'); if (tr) tr.textContent = teacher.role + ' · Live Class';
  const endTitle = $('#liveEndedTitle'); if (endTitle) endTitle.textContent = 'Class Complete';
  const endSub = $('#liveEndedSub'); if (endSub) endSub.textContent = 'Great work today!';
  const overlay = $('#liveEndedOverlay'); if (overlay) overlay.classList.add('hidden');
  const stage = $('#liveStage');
  if (stage) stage.classList.remove('live-ended', 'teacher-speaking', 'live-listening');
  const feed = $('#liveFeed'); if (feed) feed.innerHTML = '';
  const summary = $('#liveSummary'); if (summary) summary.innerHTML = '';
  const controls = $('#liveControls'); if (controls) controls.style.display = '';
  const inp = $('#liveInput'); if (inp) inp.value = '';
  clearLiveNext();
  clearLiveListenUI();
  setLiveInput(false);
  liveShowYou('');
  syncLiveMuteBtn();
  liveSetTimer(0);
  liveStartTimer();
  updateLiveBoard();
  liveCaptionText('Joining live class with ' + live.teacher + '…', live.teacher);
  setLiveStatus('connecting');
  setLiveHint('Connecting to your live teacher…');

  showScreen('scr-live', { keepLive: true });
  haptic(12);
  setTimeout(() => { if (live.active) liveDeliverStep(); }, 420);
}

function finishLiveClass(reason) {
  if (!live.active) return;
  const lesson = live.lesson;
  const elapsedMs = Math.max(0, nowMs() - live.startTs);
  const elapsedMin = elapsedMs / 60000;
  const remaining = Math.max(0, Math.min(elapsedMin, 90) - live.awarded);
  const addMin = remaining > 0.05 ? Math.round(remaining * 10) / 10 : 0;
  const secs = Math.round(clamp(elapsedMs / 1000, 0, 7200));

  live.active = false;
  live.busy = false;
  live.accepting = false;
  live.canAdvance = false;
  live.saySeq++;
  stopLiveTimers();
  cancelListen();
  clearLiveListenUI();
  stopButtonSpeech();

  if (addMin > 0) awardLiveMinutes(addMin);
  const summary = {
    id: 'live' + nowMs(), ts: Date.now(), module: 'Live Class · ' + (lesson ? lesson.title : 'Guided Lesson'),
    moduleId: 'live-' + (lesson ? lesson.id : 'class'), teacher: live.teacherId,
    turns: live.turns, corrections: live.corrections, seconds: secs, reason: reason || 'ended',
    live: true, lessonId: lesson ? lesson.id : null, lessonTitle: lesson ? lesson.title : ''
  };
  const st = state();
  st.history.conversations.unshift(summary);
  if (st.history.conversations.length > 60) st.history.conversations.length = 60;
  saveState();
  live.ended = summary;

  const completed = summary.reason === 'completed';
  const overlay = $('#liveEndedOverlay');
  const endTitle = $('#liveEndedTitle');
  if (endTitle) endTitle.textContent = completed ? 'Class Complete' : 'Class Ended';
  const endSub = $('#liveEndedSub');
  if (endSub) endSub.textContent = completed ? 'Great work today!' : (live.turns ? 'Good effort — see you next class!' : 'Join again whenever you are ready.');
  if (overlay) overlay.classList.remove('hidden');
  const stage = $('#liveStage'); if (stage) { stage.classList.remove('live-listening', 'teacher-speaking'); stage.classList.add('live-ended'); }
  setLiveStatus('ended');
  liveCaptionText(completed ? 'Class complete! Great work today. See you in the next live class.' : 'Class ended. Join the next live class whenever you are ready.', live.teacher || 'Alex');
  liveRevealCaption();
  const feed = $('#liveFeed'); if (feed) feed.innerHTML = '';
  const cnt = $('#liveStepCount'); if (cnt) cnt.textContent = 'Complete';
  const bar = $('#liveProgress'); if (bar) bar.style.width = '100%';

  const mins = Math.max(1, Math.round(summary.seconds / 60));
  const box = $('#liveSummary');
  if (box) {
    box.innerHTML = `<div class="card">
      <h3>${completed ? '🎉 Live Class Complete' : '👋 Live Class Ended'} — ${esc(lesson ? lesson.title : 'Live Class')}</h3>
      <div class="grid4" style="margin-top:8px">
        <div class="stat"><b>${summary.turns}</b><span>answers</span></div>
        <div class="stat"><b>${summary.corrections}</b><span>corrections</span></div>
        <div class="stat"><b>${mins}</b><span>minutes</span></div>
        <div class="stat"><b>🔥 ${computeStreak()}</b><span>day streak</span></div>
      </div>
      <p style="margin-top:10px">${summary.corrections ? 'Great effort! Your corrections are saved in Grammar Correction Review for extra practice.' : (completed ? 'Excellent focus! You completed the live lesson with no corrections.' : 'Join the next live class to keep your speaking practice going.')}</p>
      <div class="cc-actions">
        <button type="button" class="fill" data-live="go-home">🏠 Back to Home</button>
        <button type="button" data-live="next">▶ Next live topic</button>
        ${summary.corrections ? '<button type="button" data-live="corrections">📝 Review corrections</button>' : ''}
      </div>
    </div>`;
  }
  const controls = $('#liveControls'); if (controls) controls.style.display = 'none';
  liveShowYou('');
  updateTopBar();
}

function leaveLiveClass() {
  live.active = false;
  live.busy = false;
  live.accepting = false;
  live.canAdvance = false;
  live.saySeq++;
  stopLiveTimers();
  cancelListen();
  clearLiveListenUI();
  stopButtonSpeech();
  liveShowYou('');
  setLiveInput(false);
  const stage = $('#liveStage'); if (stage) stage.classList.remove('teacher-speaking', 'live-listening');
}

/* --------------------------- actions / routing --------------------------- */
function handleLiveAction(act, el) {
  if (act === 'join') {
    if (live.active) showScreen('scr-live', { keepLive: true });
    else startLiveClass();
    return;
  }
  if (act === 'mic') { toggleLiveMic(); return; }
  if (act === 'mute') { toggleMute(); syncLiveMuteBtn(); return; }
  if (act === 'send') { sendLiveTyped(); return; }
  if (act === 'continue') { liveContinue(); return; }
  if (act === 'next') {
    const next = nextLiveLesson(live.lesson ? live.lesson.id : null);
    startLiveClass(next.id);
    return;
  }
  if (act === 'end') {
    if (live.active) finishLiveClass('user-ended');
    else if (currentScreen === 'scr-live') { leaveLiveClass(); goHome(); }
    return;
  }
  if (act === 'go-home') { leaveLiveClass(); goHome(); return; }
  if (act === 'corrections') { leaveLiveClass(); openCorrectionsScreen(); return; }
}

function liveBack() {
  if (live.active) { finishLiveClass('user-ended'); return; }
  leaveLiveClass();
  goHome();
}

/* ============================================================================
   VOCABULARY SCREEN
   ============================================================================ */
let vocabFilter = 'all';
function vocabMasteredCount() {
  const v = state().vocab || {};
  return Object.values(v).filter(x => x === 'mastered').length;
}
function touchVocab(id, markLearning) {
  const st = state();
  const v = VOCAB_BY_ID[id];
  if (!v) return;
  st.stats.vocabDay = st.stats.vocabDay || {};
  let changed = false;
  if (markLearning && !st.vocab[id]) { st.vocab[id] = 'learning'; changed = true; }
  if (st.stats.vocabDay[id] !== today()) {
    st.stats.vocabDay[id] = today();
    addMinutes('vocab', 0.5);
  }
  if (changed) { saveState(); if (currentScreen === 'scr-vocab') renderVocab(); }
}
function renderVocab() {
  const st = state();
  const box = $('#vocabList');
  if (!box) return;
  const prog = $('#vocabProgress');
  if (prog) prog.textContent = `${vocabMasteredCount()} / ${VOCAB.length} mastered`;
  setSeg('#vocabFilter', vocabFilter);
  const list = VOCAB.filter(v => {
    const s = st.vocab[v.id] || 'new';
    if (vocabFilter === 'learn') return s === 'learning';
    if (vocabFilter === 'mastered') return s === 'mastered';
    return true;
  });
  if (!list.length) {
    box.innerHTML = `<div class="empty-state"><div class="big">📚</div>${vocabFilter === 'mastered' ? 'No mastered words yet. Tap “Mark mastered” on words you know well.' : 'No words are marked as learning yet. Tap any word card to start.'}</div>`;
    return;
  }
  box.innerHTML = list.map(v => {
    const s = st.vocab[v.id] || 'new';
    const border = s === 'mastered' ? 'border-color:var(--good)' : s === 'learning' ? 'border-color:var(--sky)' : '';
    return `<div class="card vocab-card" data-vocab="${v.id}" style="${border}">
      <div class="vc-top">
        <div><span class="word">${esc(v.w)}</span> <span class="pos">${esc(v.pos)}</span></div>
        <span class="pill ${s === 'mastered' ? 'green' : s === 'learning' ? 'amber' : 'purple'}">${s === 'mastered' ? '✅ Mastered' : s === 'learning' ? '📖 Learning' : 'New'}</span>
      </div>
      <div class="meaning">${esc(v.m)}</div>
      ${st.settings.hindi && v.hi ? `<div class="meaning" style="font-size:12px;color:var(--muted)">हिंदी संकेत: ${esc(v.hi)}</div>` : ''}
      <div class="example">“${esc(v.ex)}”</div>
      <div class="vc-bottom">
        <button type="button" class="btn small ghost" data-vocab-act="say" data-id="${v.id}">🔊 Hear word</button>
        <button type="button" class="btn small ghost" data-vocab-act="say-ex" data-id="${v.id}">🔊 Example</button>
        <button type="button" class="btn small ${s === 'mastered' ? 'ghost' : ''}" data-vocab-act="master" data-id="${v.id}">${s === 'mastered' ? '↩ Move to learning' : s === 'learning' ? '✓ Mark mastered' : '＋ Start learning'}</button>
      </div>
    </div>`;
  }).join('');
}
function openVocabScreen() {
  vocabFilter = 'all';
  renderVocab();
  showScreen('scr-vocab');
}
function handleVocabAct(act, id) {
  const v = VOCAB_BY_ID[id];
  if (!v) return;
  if (act === 'say') { touchVocab(id, false); speak(v.w, { force: true }); return; }
  if (act === 'say-ex') { touchVocab(id, false); speak(v.ex, { force: true }); return; }
  if (act === 'master') {
    const st = state();
    const cur = st.vocab[id] || (st.vocabDay && st.vocabDay[id] === today() ? 'learning' : 'new');
    const next = cur === 'mastered' ? 'learning' : 'mastered';
    st.vocab[id] = next;
    st.stats.vocabDay = st.stats.vocabDay || {};
    if (st.stats.vocabDay[id] !== today()) { st.stats.vocabDay[id] = today(); addMinutes('vocab', 0.5); }
    saveState();
    renderVocab();
    updateTopBar();
    haptic(10);
    toast(next === 'mastered' ? `“${v.w}” marked as mastered ✅` : `“${v.w}” moved back to learning`);
    if (next === 'mastered') speak(v.w + '. ' + v.ex, { force: true });
  }
}

/* ============================================================================
   GRAMMAR CORRECTION REVIEW SCREEN + QUICK ANALYZER
   ============================================================================ */
function analyzerCardHTML() {
  return `<div class="card">
    <h3>✍️ Check any English sentence</h3>
    <p>Type or paste a sentence. After you finish, I’ll show Original Sentence, Correct Sentence, What Was Wrong, Simple Explanation and a Practice Sentence.</p>
    <div class="field" style="margin-top:10px"><input class="input" id="corrInput" type="text" placeholder="e.g. I am having a doubt" autocomplete="off"></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button type="button" class="btn small" id="btnCorrAnalyze">Analyze sentence</button>
      <button type="button" class="btn small ghost" id="btnCorrMic">🎤 Speak sentence</button>
    </div>
    <div id="corrLive" style="margin-top:12px"></div>
    <div style="margin-top:8px;font-size:11.5px;color:var(--muted);line-height:1.5">Try: “He don’t know”, “I didn’t went”, “Myself Pawan”, “I am having a doubt”, “I reached to office”, “Today I am going office”.</div>
  </div>`;
}
function openCorrectionsScreen() {
  const box = $('#corrList');
  if (box) {
    box.innerHTML = analyzerCardHTML() + `<div class="section-title">Saved Corrections <small id="corrCount"></small></div><div id="corrHistory"></div>`;
  }
  renderCorrectionHistory();
  showScreen('scr-correction');
}
function renderCorrectionHistory() {
  const box = $('#corrHistory');
  if (!box) return;
  const items = state().history.corrections || [];
  const cnt = $('#corrCount');
  if (cnt) cnt.textContent = items.length + ' saved';
  if (!items.length) {
    box.innerHTML = `<div class="empty-state"><div class="big">📝</div>No corrections yet. Speak in Live Conversation or analyze a sentence above.</div>`;
    return;
  }
  let html = '', lastDay = '';
  items.slice(0, 80).forEach(rec => {
    const ts = rec.ts || Date.now();
    const k = dayKey(new Date(ts));
    if (k !== lastDay) {
      lastDay = k;
      const lbl = k === today() ? 'Today' : k === shortDay(1) ? 'Yesterday' : dayLabel(k);
      html += `<div style="font-size:11.5px;font-weight:800;color:var(--muted);margin:14px 2px 6px;text-transform:uppercase;letter-spacing:.7px">${esc(lbl)}</div>`;
    }
    if (rec.issues && rec.issues.length) {
      html += correctionCardHTML(rec, { dismiss: false });
    } else {
      html += `<div class="correction-card clean">
        <div class="cc-title">✅ Clean sentence · ${esc(timeAgo(ts))}</div>
        <div class="cc-row"><div class="lbl">Your Sentence</div><div class="fix">${esc(rec.original)}</div></div>
        ${rec.corrected && rec.corrected !== rec.original ? `<div class="cc-row"><div class="lbl">Polished</div><div>${esc(rec.corrected)}</div></div>` : ''}
      </div>`;
    }
  });
  box.innerHTML = html;
}
function runQuickAnalyze(text) {
  text = String(text || '').replace(/\s+/g, ' ').trim();
  if (!text) { toast('Type a sentence first'); return; }
  const rec = analyzeSentence(text);
  rec.id = 'c' + nowMs();
  rec.ts = Date.now();
  rec.module = 'Grammar Check';
  rec.teacher = state().settings.teacher;
  const st = state();
  st.stats.analyzedTurns++;
  if (rec.issues.length) {
    logCorrection(rec);
  } else {
    st.stats.cleanTurns++;
    st.history.corrections.unshift(Object.assign({ clean: true }, rec));
    if (st.history.corrections.length > 250) st.history.corrections.length = 250;
    saveState();
  }
  addMinutes('grammar', 0.5);
  const live = $('#corrLive');
  if (live) {
    live.innerHTML = rec.issues.length ? correctionCardHTML(rec, { dismiss: false }) : cleanNoteHTML(rec);
    if (state().settings.hindi && rec.issues && rec.issues.length) live.insertAdjacentHTML('beforeend', `<div class="pill purple" style="margin-top:6px">हिंदी व्याख्या ऊपर दी गई है</div>`);
  }
  if (rec.issues.length) {
    const first = rec.issues[0];
    speak('Here is the correction: ' + (first.practice || rec.corrected), { force: false });
  }
  renderCorrectionHistory();
  updateTopBar();
  haptic(rec.issues.length ? 18 : 10);
}
function startQuickListen() {
  const btn = $('#btnCorrMic');
  const input = $('#corrInput');
  if (!btn) return;
  const old = btn.textContent;
  btn.textContent = '🎤 Listening…';
  btn.disabled = true;
  const reset = () => { btn.textContent = old; btn.disabled = false; };
  startListen({
    onState(s) { if (s === 'ready') btn.textContent = '🎤 Speak now…'; else if (s === 'processing') btn.textContent = '⏳ Checking…'; },
    onResult(text) { reset(); if (text) { if (input) input.value = text; runQuickAnalyze(text); } },
    onError(msg) { reset(); toast(msg, 3200); }
  });
}

/* ============================================================================
   PROGRESS REPORT SCREEN
   ============================================================================ */
function computeScores() {
  const st = state();
  const s = st.stats;
  const analyzed = s.analyzedTurns || 0;
  const clean = Math.min(s.cleanTurns || 0, analyzed);
  const grammar = analyzed > 0 ? Math.round(clamp(35 + 60 * (clean / analyzed), 0, 100)) : null;

  const mastered = vocabMasteredCount();
  const learning = Object.values(st.vocab || {}).filter(v => v === 'learning').length;
  const touched = mastered + learning;
  const vocab = touched > 0 ? Math.round(clamp(100 * (mastered + 0.4 * learning) / Math.max(5, touched), 0, 100)) : null;

  const pron = (s.pronAttempts || 0) > 0 ? Math.round((s.pronScoreSum || 0) / s.pronAttempts) : null;

  let fluency = null, avgWords = 0, avgWpm = 0;
  const turns = s.turns || 0;
  if (turns > 0 && (s.wordsSpoken || 0) > 0) {
    avgWords = Math.round((s.wordsSpoken / turns) * 10) / 10;
    const fillerRatio = (s.fillerWords || 0) / Math.max(1, s.wordsSpoken);
    if ((s.speechSeconds || 0) >= 8) avgWpm = Math.round(s.wordsSpoken / (s.speechSeconds / 60));
    let f = 45 + clamp(avgWords, 0, 18) * 2.4 - clamp(fillerRatio * 100, 0, 15) * 0.8;
    if (avgWpm) f += clamp(10 - Math.abs(avgWpm - 120) / 12, -6, 10);
    fluency = Math.round(clamp(f, 20, 98));
  }

  const parts = [];
  if (grammar != null) parts.push([grammar, 0.35]);
  if (vocab != null) parts.push([vocab, 0.15]);
  if (pron != null) parts.push([pron, 0.25]);
  if (fluency != null) parts.push([fluency, 0.25]);
  let overall = null;
  if (parts.length) {
    const wsum = parts.reduce((a, p) => a + p[1], 0);
    overall = Math.round(parts.reduce((a, p) => a + p[0] * p[1], 0) / wsum);
  }
  return { grammar, vocab, pron, fluency, overall, avgWords, avgWpm, mastered, learning, analyzed, clean };
}
function setBar(barSel, valSel, value) {
  const bar = $(barSel), val = $(valSel);
  if (bar) bar.style.width = (value == null ? 0 : clamp(value, 0, 100)) + '%';
  if (val) val.textContent = value == null ? '–' : String(value);
}
function renderProgress() {
  const st = state();
  const s = st.stats;
  const sc = computeScores();
  const ring = $('#overallRing');
  const C = 314.16;
  if (ring) {
    if (sc.overall == null) { ring.style.strokeDashoffset = String(C); }
    else {
      ring.style.transition = 'stroke-dashoffset 0.8s ease';
      ring.style.strokeDashoffset = String(C * (1 - sc.overall / 100));
    }
  }
  const os = $('#overallScore'); if (os) os.textContent = sc.overall == null ? '–' : String(sc.overall);
  const head = $('#progHeadline'), sub = $('#progSub');
  if (head) {
    head.textContent = sc.overall == null ? 'Start speaking to build your score'
      : sc.overall >= 85 ? 'Outstanding — you sound professional!'
        : sc.overall >= 70 ? 'Strong progress — keep going!'
          : sc.overall >= 50 ? 'Good foundation — keep practicing!'
            : 'Every practice session makes you stronger!';
  }
  if (sub) {
    sub.textContent = sc.overall == null
      ? 'Scores are learning estimates based on your conversations, corrections, vocabulary and pronunciation practice. Complete a session to unlock them.'
      : `Estimated from ${s.turns || 0} analyzed answer${(s.turns || 0) === 1 ? '' : 's'}, ${vocabMasteredCount()} mastered word${vocabMasteredCount() === 1 ? '' : 's'} and ${s.pronAttempts || 0} pronunciation attempt${(s.pronAttempts || 0) === 1 ? '' : 's'}. These are coaching estimates, not exam certificates.`;
  }
  setBar('#barGrammar', '#valGrammar', sc.grammar);
  setBar('#barVocab', '#valVocab', sc.vocab);
  setBar('#barPron', '#valPron', sc.pron);
  setBar('#barFluency', '#valFluency', sc.fluency);

  // week chart (last 7 days, oldest first)
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const k = shortDay(i);
    days.push({ key: k, label: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(Date.now() - i * 86400000).getDay()], min: Math.round((s.minutesByDay[k] || 0) * 10) / 10, isToday: i === 0 });
  }
  const maxMin = Math.max(10, ...days.map(d => d.min));
  const total = Math.round(days.reduce((a, d) => a + d.min, 0) * 10) / 10;
  const wc = $('#weekChart');
  if (wc) {
    wc.innerHTML = days.map(d => {
      const h = d.min > 0 ? Math.max(6, Math.round(d.min / maxMin * 100)) : 3;
      return `<div class="wc" title="${esc(dayLabel(d.key))}: ${d.min} min">
        <div style="flex:1;display:flex;align-items:flex-end;width:100%;justify-content:center"><i style="height:${h}%;${d.isToday ? '' : 'opacity:.72'};${d.min > 0 ? '' : 'background:var(--line)'}"></i></div>
        <span style="${d.isToday ? 'color:var(--sky)' : ''}">${d.label}</span>
        <span style="font-weight:800;color:var(--text);font-size:10px">${d.min > 0 ? d.min : ''}</span>
      </div>`;
    }).join('');
  }
  const wt = $('#weekTotal'); if (wt) wt.textContent = total + ' min this week';

  const totalMin = Math.round(Object.values(s.minutesByDay || {}).reduce((a, b) => a + b, 0));
  const setTxt = (id, v) => { const el = $(id); if (el) el.textContent = v; };
  setTxt('#stTotalMin', totalMin);
  setTxt('#stTotalTurns', s.turns || 0);
  setTxt('#stMistakes', s.corrections || 0);
  setTxt('#stStreak2', computeStreak());
  updateTopBar();
}
function openProgressScreen() {
  renderProgress();
  showScreen('scr-progress');
}

/* ============================================================================
   EVENT WIRING
   ============================================================================ */
function handlePlanAction(bucket) {
  haptic(8);
  if (bucket === 'vocab') openVocabScreen();
  else if (bucket === 'conversation') startTalk(null);
  else if (bucket === 'grammar') openCorrectionsScreen();
  else if (bucket === 'pronunciation') openPronPractice();
  else if (bucket === 'professional') openModulePicker();
}
function handleCC(el) {
  const act = el.dataset.cc;
  if (act === 'hear') { speak(el.dataset.text, { force: true }); return; }
  if (act === 'repeat') { speak(el.dataset.text, { force: true }); toast('Listen, then repeat it aloud 🎤', 2600); return; }
  if (act === 'dismiss') { const card = el.closest('.correction-card'); if (card) card.remove(); return; }
  if (act === 'skip-repeat') { skipRepeat(); return; }
  if (act === 'go-home') { restoreTalkControls(); goHome(); return; }
  if (act === 'talk-again') { const mod = el.dataset.mod || null; restoreTalkControls(); startTalk(mod); return; }
}
function handleNav(tab) {
  stopButtonSpeech();
  cancelListen();
  if (tab === 'home') goHome();
  else if (tab === 'talk') startTalk(null);
  else if (tab === 'progress') openProgressScreen();
  else if (tab === 'vocab') openVocabScreen();
  else if (tab === 'settings') { renderSettings(); showScreen('scr-settings'); }
}
function toggleMute() {
  voice.muted = !voice.muted;
  const mb = $('#btnMute');
  if (mb) { mb.textContent = voice.muted ? '🔇' : '🔊'; mb.classList.toggle('off', voice.muted); }
  const lm = $('#liveMute');
  if (lm) { lm.textContent = voice.muted ? '🔇' : '🔊'; lm.classList.toggle('off', voice.muted); }
  if (voice.muted) stopButtonSpeech();
  toast(voice.muted ? 'Teacher voice muted — text only' : 'Teacher voice on');
  haptic(8);
}
function sendTyped() {
  const input = $('#typeInput');
  if (!input) return;
  const text = input.value.trim();
  if (!text) { toast('Type a sentence first'); return; }
  if (!talk.active) return;
  if (talk.busy) { toast('One moment — ' + talk.teacher + ' is still speaking'); return; }
  input.value = '';
  submitUserText(text, { source: 'text' });
  haptic(6);
}
function saveBackendUrl() {
  const inp = $('#setBackend');
  let url = inp ? inp.value.trim() : '';
  if (url) {
    if (!/^https?:\/\/[^\s]+$/i.test(url)) { toast('Enter a valid URL starting with http:// or https://'); return; }
    url = url.replace(/\/+$/, '');
  }
  const st = state();
  st.settings.backend = url;
  saveState();
  if (inp) inp.value = url;
  toast(url ? 'Backend URL saved. AI replies will use it when available.' : 'Backend URL cleared — using offline engine.');
}

function onDocumentClick(e) {
  // Segmented controls & small action buttons
  const actionEl = e.target.closest('[data-cc],[data-say],[data-plan],[data-vocab-act],[data-teacher],[data-mod],[data-live],#btnStartModule');
  if (actionEl) {
    if (actionEl.id === 'btnStartModule') { startTalk(actionEl.dataset.mod); return; }
    if (actionEl.dataset.live) { handleLiveAction(actionEl.dataset.live, actionEl); return; }
    if (actionEl.dataset.cc) { handleCC(actionEl); return; }
    if (actionEl.dataset.say !== undefined) { speak(actionEl.dataset.say, { force: true }); return; }
    if (actionEl.dataset.plan) { handlePlanAction(actionEl.dataset.plan); return; }
    if (actionEl.dataset.vocabAct) { handleVocabAct(actionEl.dataset.vocabAct, actionEl.dataset.id); return; }
    if (actionEl.dataset.teacher) { selectTeacher(actionEl.dataset.teacher); return; }
    if (actionEl.dataset.mod) { openModuleInfo(actionEl.dataset.mod); return; }
    return;
  }
  const navBtn = e.target.closest('#bottomnav button[data-tab]');
  if (navBtn) { handleNav(navBtn.dataset.tab); return; }
  const opt = e.target.closest('#assessOpts .quiz-opt');
  if (opt) { answerAssessment(Number(opt.dataset.i)); return; }
  const vc = e.target.closest('.vocab-card[data-vocab]');
  if (vc) { touchVocab(vc.dataset.vocab, true); speak(VOCAB_BY_ID[vc.dataset.vocab] ? VOCAB_BY_ID[vc.dataset.vocab].w : '', { force: true }); return; }
  const idEl = e.target.closest('[id]');
  if (!idEl) return;
  switch (idEl.id) {
    case 'btnAuthContinue': {
      const name = ($('#authName').value || '').trim();
      const email = ($('#authEmail').value || '').trim();
      if (!name) { toast('Please enter your name'); $('#authName').focus(); return; }
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('Please enter a valid email or leave it blank'); return; }
      finishAuth(name, email);
      break;
    }
    case 'btnAuthSkip': finishAuth('Guest', ''); break;
    case 'btnAssessNext':
      if (assess.idx < ASSESS_QUESTIONS.length - 1) { assess.idx++; renderAssessQuestion(); }
      else finishAssessment();
      break;
    case 'btnAssessDone': goHome(); break;
    case 'btnStartSpeaking': startTalk(null); break;
    case 'btnChangeTeacher': renderTeacherScreen(); showScreen('scr-teacher'); break;
    case 'btnTeacherBack': goHome(); break;
    case 'btnTeacherSave': {
      const st = state();
      const sp = $('#speedRange'); if (sp) st.settings.speed = parseFloat(sp.value) || 1;
      const hc = $('#chkHindi'); if (hc) st.settings.hindi = !!hc.checked;
      saveState();
      renderAvatar($('#homeAvatar'), st.settings.teacher);
      toast('Preferences saved');
      goHome();
      break;
    }
    case 'qaCorrections': openCorrectionsScreen(); break;
    case 'qaVocab': openVocabScreen(); break;
    case 'qaProgress': openProgressScreen(); break;
    case 'btnCorrBack': goHome(); break;
    case 'btnCorrAnalyze': { const inp = $('#corrInput'); runQuickAnalyze(inp ? inp.value : ''); break; }
    case 'btnCorrMic': startQuickListen(); break;
    case 'btnSendText': sendTyped(); break;
    case 'btnMic': toggleMic(); break;
    case 'btnEnd': endConversationFlow(); break;
    case 'btnMute': toggleMute(); break;
    case 'btnModBack':
      if (modBackTarget === 'progress') openProgressScreen(); else goHome();
      break;
    case 'btnPronHear': if (pron.sentence) speak(pron.sentence, { force: true }); break;
    case 'btnPronNew': openPronPractice(true); break;
    case 'btnPronSpeak': startPronRecording(); break;
    case 'btnPronPractice': openPronPractice(); break;
    case 'btnSaveBackend': saveBackendUrl(); break;
    case 'btnExport': exportData(); break;
    case 'btnReset': {
      const rb = idEl;
      if (!resetArmed) {
        resetArmed = true;
        rb.textContent = '⚠️ Tap again to delete everything';
        rb.classList.add('danger');
        clearTimeout(resetTimer);
        resetTimer = setTimeout(() => { resetArmed = false; rb.classList.remove('danger'); rb.textContent = '🗑 Reset all data'; }, 4000);
      } else {
        resetArmed = false;
        clearTimeout(resetTimer);
        rb.classList.remove('danger');
        rb.textContent = '🗑 Reset all data';
        resetAllData();
      }
      break;
    }
    default: break;
  }
}

function bindInputs() {
  // teacher screen
  const sp = $('#speedRange');
  if (sp) {
    sp.addEventListener('input', () => { const l = $('#speedLabel'); if (l) l.textContent = Number(sp.value).toFixed(2).replace(/0$/, '') + 'x'; });
    sp.addEventListener('change', () => { const st = state(); st.settings.speed = parseFloat(sp.value) || 1; saveState(); });
  }
  const hc = $('#chkHindi');
  if (hc) hc.addEventListener('change', () => { const st = state(); st.settings.hindi = !!hc.checked; saveState(); });
  bindSeg('#segAccent', v => { const st = state(); st.settings.accent = v; saveState(); toast('Accent set to ' + (v === 'en-GB' ? 'British English' : v === 'en-IN' ? 'Indian English' : 'American English')); });
  // settings
  bindSeg('#segTeacherSet', v => {
    if (!TEACHERS[v]) return;
    const st = state(); st.settings.teacher = v; saveState();
    renderAvatar($('#homeAvatar'), v); $('#setAvatar').innerHTML = avatarSVG(v);
    toast(TEACHERS[v].name + ' is now your AI teacher');
  });
  bindSeg('#segAccentSet', v => { const st = state(); st.settings.accent = v; saveState(); });
  bindSeg('#segTheme', v => applyTheme(v));
  bindSeg('#vocabFilter', v => { vocabFilter = v; renderVocab(); });
  const ss = $('#setSpeed');
  if (ss) {
    const upd = () => { const l = $('#setSpeedLabel'); if (l) l.textContent = Number(ss.value).toFixed(2).replace(/0$/, '') + 'x'; };
    ss.addEventListener('input', () => { const st = state(); st.settings.speed = parseFloat(ss.value) || 1; saveState(); upd(); });
    ss.addEventListener('change', upd);
  }
  const ls = $('#setLevelSel');
  if (ls) ls.addEventListener('change', () => {
    const st = state(); st.settings.level = clamp(parseInt(ls.value, 10) || 1, 1, 5); saveState();
    updateTopBar(); renderSettings();
    const lv = LEVELS[st.settings.level - 1];
    toast('Level set to ' + lv.n + ' · ' + lv.name);
  });
  const sh = $('#setHindi');
  if (sh) sh.addEventListener('change', () => { const st = state(); st.settings.hindi = !!sh.checked; saveState(); });
  const tg = $('#setTarget');
  if (tg) {
    const upd = () => { const l = $('#setTargetLabel'); if (l) l.textContent = tg.value + ' minutes'; };
    tg.addEventListener('input', () => { const st = state(); st.settings.target = clamp(parseInt(tg.value, 10) || 30, 10, 60); saveState(); upd(); });
    tg.addEventListener('change', upd);
  }
  const rm = $('#setReminder');
  if (rm) rm.addEventListener('change', () => { const st = state(); st.settings.reminder = !!rm.checked; saveState(); });
  const ti = $('#typeInput');
  if (ti) ti.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); sendTyped(); } });
  const li = $('#liveInput');
  if (li) li.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); sendLiveTyped(); } });
  const ci = $('#corrInput');
  if (ci) ci.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); runQuickAnalyze(ci.value); } });
}

function boot() {
  loadState();
  ensurePlan();
  initVoice();
  renderAuth();
  document.addEventListener('click', onDocumentClick);
  bindInputs();
  applyTheme(state().settings.theme);
  const st = state();
  if (!st.user) {
    showScreen('scr-auth');
  } else if (!st.assessmentDone) {
    startAssessment();
  } else {
    st.onboarded = true;
    saveState();
    renderHome();
    showScreen('scr-home');
  }
  // hide splash
  setTimeout(() => {
    const sp = $('#splash');
    if (sp) { sp.style.opacity = '0'; sp.style.pointerEvents = 'none'; setTimeout(() => { if (sp.parentNode) sp.parentNode.removeChild(sp); }, 520); }
  }, 1600);
  // welcome voice on home
  setTimeout(() => {
    if (currentScreen === 'scr-home' && !voice.muted) {
      const t = TEACHERS[state().settings.teacher] || TEACHERS.alex;
      speak(`Welcome back to Lingora AI. I am ${t.name}, your English teacher. Tap start speaking whenever you are ready.`);
    }
  }, 2000);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
