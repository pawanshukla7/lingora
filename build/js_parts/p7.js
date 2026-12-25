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
