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
