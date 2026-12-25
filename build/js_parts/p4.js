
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
