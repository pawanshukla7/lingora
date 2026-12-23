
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
