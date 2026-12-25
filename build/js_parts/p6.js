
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
