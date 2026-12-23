import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';

const PAGE = process.argv[2];
const PORT = 9333;
const PROFILE = '/data/user/0/ai.antigem/files/home/projects/lingora/build/chrome_test_prof';
try { rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}

const chrome = spawn('chromium-browser', [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--allow-file-access-from-files',
  '--autoplay-policy=no-user-gesture-required', `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${PROFILE}`, '--window-size=412,915', 'about:blank'
], { stdio: 'ignore' });

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getTarget() {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json`);
      const j = await r.json();
      const page = j.find(t => t.type === 'page');
      if (page) return page;
    } catch (e) {}
    await sleep(200);
  }
  throw new Error('DevTools not ready');
}

let ws, seq = 0;
const pending = new Map();
const events = [];
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function ev(expression, awaitPromise = true) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) {
    const d = r.exceptionDetails;
    throw new Error('EVAL ERROR: ' + (d.exception && (d.exception.description || d.exception.value) || d.text) + '\nExpr: ' + expression.slice(0, 300));
  }
  return r.result ? r.result.value : undefined;
}

const results = [];
function check(name, cond, extra = '') {
  results.push({ name, ok: !!cond, extra });
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ' :: ' + extra));
}

try {
  const target = await getTarget();
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = m => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id); pending.delete(msg.id);
      if (msg.error) p.reject(new Error(JSON.stringify(msg.error))); else p.resolve(msg.result);
    } else {
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        events.push('EXCEPTION: ' + (d.exception && (d.exception.description || d.exception.value) || d.text));
      } else if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
        events.push('CONSOLE.' + msg.params.type + ': ' + msg.params.args.map(a => a.value || a.description || '').join(' '));
      } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        events.push('LOG: ' + msg.params.entry.text + ' ' + (msg.params.entry.url || ''));
      }
    }
  };
  await send('Runtime.enable'); await send('Page.enable'); await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: PAGE });
  await sleep(900);

  // Fast, deterministic voice doubles
  await ev(`(() => {
    window.__speakLog = []; window.__nextSpeech = null; window.__listenCalls = 0;
    window.speak = function(text, opts){ window.__speakLog.push(String(text)); voice.speaking = true; voice._onSpeakEnd = (opts && opts.onEnd) || null; setTimeout(function(){ finishSpeak(); }, 30); };
    window.startListen = function(h){ window.__listenCalls++; setTimeout(function(){ if (window.__nextSpeech != null && h && h.onResult) { var t = window.__nextSpeech; window.__nextSpeech = null; h.onResult(t, 0.9); } else if (h && h.onError) { h.onError('No speech (test)', 'test'); } }, 20); return true; };
    return true;
  })()`);
  // wait for the splash to finish hiding (1600 ms delay + 520 ms fade-out)
  for (let i = 0; i < 50 && await ev(`!!document.getElementById('splash')`); i++) await sleep(100);
  await sleep(120);

  // ---------- 1. AUTH ----------
  check('auth screen visible on first launch', await ev(`currentScreen === 'scr-auth' && !document.getElementById('scr-auth').classList.contains('hidden')`));
  check('splash removed after boot', await ev(`!document.getElementById('splash')`), await ev(`!!document.getElementById('splash')`));
  await ev(`document.getElementById('authName').value = 'Pawan Kumar'; document.getElementById('authEmail').value = 'pawan@example.com'; document.getElementById('btnAuthContinue').click(); true`);
  await sleep(150);
  check('auth continues to assessment', await ev(`currentScreen === 'scr-assess'`), await ev(`currentScreen`));
  check('assessment shows 4 options for Q1', await ev(`document.querySelectorAll('#assessOpts .quiz-opt').length === 4`));

  // ---------- 2. ASSESSMENT (7 correct -> Level 4) ----------
  const correctIdx = [1, 2, 1, 1, 2, 2, 2, 1, 0, 3];
  const answerIdx = [0, 2, 3, 1, 2, 2, 2, 1, 0, 1]; // q0 wrong, q2 wrong, q9 wrong => 7 correct
  for (let i = 0; i < 10; i++) {
    await ev(`document.querySelectorAll('#assessOpts .quiz-opt')[${answerIdx[i]}].click(); true`);
    await ev(`document.getElementById('btnAssessNext').click(); true`);
    await sleep(40);
  }
  await sleep(100);
  const lvl = await ev(`state().settings.level`);
  check('assessment result level 4 for 7/10 correct', lvl === 4, 'level=' + lvl);
  check('assessment screen shows result', await ev(`document.getElementById('assessBody').textContent.includes('You scored 7 / 10')`), await ev(`document.getElementById('assessBody').textContent.slice(0,120)`));
  await ev(`document.getElementById('btnAssessDone').click(); true`);
  await sleep(120);

  // ---------- 3. HOME ----------
  check('home visible after assessment', await ev(`currentScreen === 'scr-home'`));
  check('greeting uses first name', await ev(`document.getElementById('homeGreeting').textContent.includes('Pawan')`), await ev(`document.getElementById('homeGreeting').textContent`));
  check('home has 5 daily plan rows', await ev(`document.querySelectorAll('#dailyPlanCard [data-plan]').length === 5`), await ev(`document.querySelectorAll('#dailyPlanCard [data-plan]').length`));
  check('home has 11 module cards', await ev(`document.querySelectorAll('#moduleGrid .module-card').length === 11`));
  check('top level chip shows Level 4', await ev(`document.getElementById('topLevel').textContent.includes('Level 4')`), await ev(`document.getElementById('topLevel').textContent`));
  check('home avatar rendered', await ev(`document.querySelector('#homeAvatar svg') !== null`));
  check('plan split sums to target 30', await ev(`(() => { const s = planSplit(30); return s.vocab+s.conversation+s.grammar+s.pronunciation+s.professional; })() === 30`));

  // ---------- 4. TALK: start + correction + repeat ----------
  await ev(`document.querySelector('[data-plan="conversation"]').click(); true`);
  await sleep(1100);
  check('talk screen active after Start', await ev(`currentScreen === 'scr-talk' && talk.active === true`), await ev(`currentScreen + '/' + talk.active`));
  check('teacher opening bubble rendered', await ev(`document.querySelectorAll('#transcript .bubble.teacher').length >= 1`), await ev(`document.querySelectorAll('#transcript .bubble.teacher').length`));
  check('TTS was asked to speak opening', await ev(`window.__speakLog.length >= 1`));
  check('teacher avatar in header', await ev(`document.querySelector('#talkAvatar svg') !== null`));

  await ev(`document.getElementById('typeInput').value = "I didn't went to office yesterday"; document.getElementById('btnSendText').click(); true`);
  await sleep(1300);
  const card1 = await ev(`(() => { const c = document.querySelector('#transcript .correction-card'); return c ? c.textContent : ''; })()`);
  check('correction card has all 5 required sections', ['ORIGINAL SENTENCE', 'CORRECT SENTENCE', 'WHAT WAS WRONG', 'SIMPLE EXPLANATION', 'PRACTICE SENTENCE'].every(k => card1.toUpperCase().includes(k)), card1.slice(0, 200));
  check('correction shows fixed sentence (2 fixes)', await ev(`(() => { const c = document.querySelector('#transcript .correction-card'); return c && c.textContent.includes("I didn't go to the office yesterday"); })()`), await ev(`(() => { const c = document.querySelector('#transcript .correction-card'); return c ? c.textContent : 'none'; })()`).then(s => s.slice(0, 400)));
  check('repeat mode active with practice sentence', await ev(`!!(talk.repeat && talk.repeat.practice === "I didn't go to the office yesterday.")`), await ev(`JSON.stringify(talk.repeat && talk.repeat.practice)`));
  check('correction logged in history', await ev(`state().history.corrections[0].issues.length >= 1 && state().history.corrections[0].corrected === "I didn't go to the office yesterday."`));

  // repeat the practice sentence correctly
  await ev(`document.getElementById('typeInput').value = talk.repeat.practice; document.getElementById('btnSendText').click(); true`);
  await sleep(1500);
  check('repeat attempt evaluated as good match', await ev(`document.getElementById('transcript').textContent.includes('Great repetition')`), await ev(`document.getElementById('transcript').textContent.slice(-300)`));
  check('teacher continues with next prompt after repeat', await ev(`talk.turns === 1 && talk.corrections === 1 && talk.repeat === null`), await ev(`JSON.stringify({turns:talk.turns,corr:talk.corrections,rep:!!talk.repeat})`));
  check('subsequent teacher bubble exists', await ev(`document.querySelectorAll('#transcript .bubble.teacher').length >= 3`), await ev(`document.querySelectorAll('#transcript .bubble.teacher').length`));

  // clean sentence
  await ev(`document.getElementById('typeInput').value = "I am working on a new project with my team."; document.getElementById('btnSendText').click(); true`);
  await sleep(1300);
  check('clean sentence shows positive note', await ev(`document.getElementById('transcript').textContent.includes('Well said!') || document.querySelector('#transcript .correction-card.clean') !== null`));
  check('turns incremented to 2', await ev(`talk.turns === 2`), await ev(`talk.turns`));

  // voice answer via mic + skip repeat
  await ev(`window.__nextSpeech = "I am having a doubt"; document.getElementById('btnMic').click(); true`);
  await sleep(1400);
  check('voice answer triggers correction card (I have a question)', await ev(`document.getElementById('transcript').textContent.includes('I have a question.')`), await ev(`document.getElementById('transcript').textContent.slice(-400)`));
  check('voice answer tagged as spoken', await ev(`document.getElementById('transcript').textContent.includes('You said')`));
  check('repeat mode offers skip button', await ev(`document.querySelector('[data-cc="skip-repeat"]') !== null && talk.repeat !== null`));
  const beforeSkip = await ev(`document.querySelectorAll('#transcript .bubble.teacher').length`);
  await ev(`document.querySelector('[data-cc="skip-repeat"]').click(); true`);
  await sleep(1400);
  check('skip repeat clears repeat and teacher continues', await ev(`talk.repeat === null && talk.turns === 3 && talk.corrections === 2`), await ev(`JSON.stringify({rep:!!talk.repeat,turns:talk.turns,corr:talk.corrections})`));
  check('teacher bubble added after skip', await ev(`document.querySelectorAll('#transcript .bubble.teacher').length > ${beforeSkip}`));

  // repeat-intent handling
  await ev(`document.getElementById('typeInput').value = "Please repeat that"; document.getElementById('btnSendText').click(); true`);
  await sleep(1300);
  check('repeat request re-asks last prompt', await ev(`document.getElementById('transcript').textContent.includes('here is the question again')`), await ev(`document.getElementById('transcript').textContent.slice(-260)`));
  check('repeat request does not advance prompt queue', await ev(`talk.turns === 4`));

  // meaning question
  await ev(`document.getElementById('typeInput').value = "What does deadline mean?"; document.getElementById('btnSendText').click(); true`);
  await sleep(1300);
  check('meaning question answered from vocabulary', await ev(`document.getElementById('transcript').textContent.includes('“deadline” is a noun')`), await ev(`document.getElementById('transcript').textContent.slice(-300)`));

  // short answer nudge (level 4)
  await ev(`document.getElementById('typeInput').value = "Yes"; document.getElementById('btnSendText').click(); true`);
  await sleep(1300);
  check('short answer gets expansion nudge', await ev(`document.getElementById('transcript').textContent.includes('expand that with a reason or an example')`), await ev(`document.getElementById('transcript').textContent.slice(-300)`));

  // end session
  await ev(`document.getElementById('btnEnd').click(); true`);
  await sleep(250);
  check('session ends with summary card', await ev(`talk.active === false && document.getElementById('transcript').textContent.includes('Session Complete')`), await ev(`talk.active + '|' + document.getElementById('transcript').textContent.slice(-200)`));
  check('conversation saved to history', await ev(`state().history.conversations.length === 1 && state().history.conversations[0].turns >= 5`), await ev(`JSON.stringify(state().history.conversations[0] || null)`));
  check('conversation minutes awarded to plan', await ev(`ensurePlan().done.conversation > 0 && minutesToday() > 0`), await ev(`JSON.stringify({p:ensurePlan().done, m:minutesToday()})`));
  await ev(`document.querySelector('[data-cc="go-home"]').click(); true`);
  await sleep(150);
  check('back on home after session', await ev(`currentScreen === 'scr-home'`));
  check('home stats updated', await ev(`document.getElementById('stSessions').textContent === '1' && document.getElementById('stMinutes').textContent !== '0'`), await ev(`document.getElementById('stSessions').textContent + '|' + document.getElementById('stMinutes').textContent`));

  // ---------- 5. TEACHER SELECT ----------
  await ev(`document.getElementById('btnChangeTeacher').click(); true`);
  await sleep(80);
  check('teacher screen lists Alex and Sophia', await ev(`document.querySelectorAll('#teacherGrid .teacher-card').length === 2`));
  await ev(`document.querySelector('[data-teacher="sophia"]').click(); true`);
  await sleep(60);
  check('teacher switched to Sophia', await ev(`state().settings.teacher === 'sophia'`));
  await ev(`document.getElementById('speedRange').value = '0.85'; document.getElementById('speedRange').dispatchEvent(new Event('input')); document.getElementById('speedRange').dispatchEvent(new Event('change')); document.getElementById('chkHindi').click(); true`);
  await sleep(40);
  await ev(`document.getElementById('btnTeacherSave').click(); true`);
  await sleep(100);
  check('teacher prefs saved (sophia, speed 0.85, hindi on)', await ev(`state().settings.teacher === 'sophia' && Math.abs(state().settings.speed - 0.85) < 0.001 && state().settings.hindi === true`), await ev(`JSON.stringify(state().settings)`));
  check('saved and returned home with Sophia avatar', await ev(`currentScreen === 'scr-home' && document.querySelector('#homeAvatar svg').getAttribute('aria-label') === 'Sophia'`));

  // ---------- 6. VOCABULARY ----------
  await ev(`document.querySelector('#bottomnav button[data-tab="vocab"]').click(); true`);
  await sleep(100);
  check('vocab screen shows 48 words', await ev(`document.querySelectorAll('#vocabList .vocab-card').length === 48`), await ev(`document.querySelectorAll('#vocabList .vocab-card').length`));
  await ev(`document.querySelector('#vocabList .vocab-card[data-vocab="v01"]').click(); true`);
  await sleep(80);
  check('tapping word marks it learning + adds vocab minutes', await ev(`state().vocab.v01 === 'learning' && ensurePlan().done.vocab >= 0.5`), await ev(`JSON.stringify({v:state().vocab.v01, done:ensurePlan().done.vocab})`));
  await ev(`document.querySelector('[data-vocab-act="master"][data-id="v01"]').click(); true`);
  await sleep(80);
  check('mark mastered works + progress text', await ev(`state().vocab.v01 === 'mastered' && document.getElementById('vocabProgress').textContent.includes('1 / 48')`), await ev(`document.getElementById('vocabProgress').textContent`));
  await ev(`document.querySelector('#vocabFilter button[data-v="mastered"]').click(); true`);
  await sleep(60);
  check('vocab filter mastered shows 1 word', await ev(`document.querySelectorAll('#vocabList .vocab-card').length === 1`));

  // ---------- 7. PRONUNCIATION PRACTICE ----------
  await ev(`openPronPractice(); true`);
  await sleep(100);
  check('pronunciation practice opens with target sentence', await ev(`currentScreen === 'scr-module' && document.getElementById('pronTarget').textContent.length > 10`));
  await ev(`window.__nextSpeech = pron.sentence; document.getElementById('btnPronSpeak').click(); true`);
  await sleep(300);
  const pronTxt = await ev(`document.getElementById('pronResult').textContent`);
  check('pronunciation result shows 100% estimate + WPM', pronTxt.includes('100%') && pronTxt.includes('words / min'), pronTxt.slice(0, 200));
  check('pronunciation result labels estimate honestly', pronTxt.includes('not a certified phonetic analysis'));
  check('pronunciation recorded & minutes added', await ev(`state().history.pron.length === 1 && ensurePlan().done.pronunciation > 0 && state().stats.pronAttempts === 1`), await ev(`JSON.stringify({n:state().history.pron.length, d:ensurePlan().done.pronunciation})`));
  // partial match
  await ev(`window.__nextSpeech = pron.sentence.split(' ').slice(0, 3).join(' '); document.getElementById('btnPronSpeak').click(); true`);
  await sleep(300);
  const pronTxt2 = await ev(`document.getElementById('pronResult').textContent`);
  check('partial pronunciation scores below 100', await ev(`state().history.pron[0].accuracy < 100 && state().history.pron[0].accuracy > 0`), pronTxt2.slice(0, 120));

  // ---------- 8. GRAMMAR REVIEW + ANALYZER ----------
  await ev(`handleNav('home'); true`); await sleep(60);
  await ev(`document.getElementById('qaCorrections').click(); true`);
  await sleep(100);
  check('corrections screen opens with saved history', await ev(`currentScreen === 'scr-correction' && document.querySelectorAll('#corrList .correction-card').length >= 3`), await ev(`document.querySelectorAll('#corrList .correction-card').length`));
  const histTxt = await ev(`document.getElementById('corrList').textContent`);
  check('saved correction card kept from earlier session shows required sections', ['ORIGINAL SENTENCE', 'CORRECT SENTENCE', 'WHAT WAS WRONG', 'SIMPLE EXPLANATION', 'PRACTICE SENTENCE'].every(k => histTxt.toUpperCase().includes(k)));
  await ev(`document.getElementById('corrInput').value = 'Myself Pawan'; document.getElementById('btnCorrAnalyze').click(); true`);
  await sleep(120);
  const liveTxt = await ev(`document.getElementById('corrLive').textContent`);
  check('quick analyzer corrects "Myself Pawan" to "My name is Pawan."', liveTxt.includes('My name is Pawan.') && liveTxt.includes('Practice Sentence'), liveTxt.slice(0, 200));
  check('analyzer card includes Hindi explanation when enabled', liveTxt.toUpperCase().includes('HINDI EXPLANATION'), liveTxt.slice(0, 300));
  check('quick analyzer adds grammar minutes', await ev(`ensurePlan().done.grammar >= 0.5`), await ev(`ensurePlan().done.grammar`));
  await ev(`window.__nextSpeech = "Today I am going office"; document.getElementById('btnCorrMic').click(); true`);
  await sleep(200);
  check('mic in analyzer fills input & corrects', await ev(`document.getElementById('corrLive').textContent.includes('Today I am going to the office.')`), await ev(`document.getElementById('corrLive').textContent.slice(0, 200)`));

  // ---------- 9. PROGRESS ----------
  await ev(`document.getElementById('btnCorrBack').click(); true`); await sleep(60);
  await ev(`document.querySelector('#bottomnav button[data-tab="progress"]').click(); true`);
  await sleep(150);
  check('progress screen visible', await ev(`currentScreen === 'scr-progress'`));
  const prog = await ev(`({ score: document.getElementById('overallScore').textContent, bars: ['valGrammar','valVocab','valPron','valFluency'].map(id => document.getElementById(id).textContent), week: document.querySelectorAll('#weekChart .wc').length, total: document.getElementById('stTotalMin').textContent, turns: document.getElementById('stTotalTurns').textContent })`);
  check('progress shows numeric overall score and 7-day chart', Number(prog.score) > 0 && prog.week === 7 && prog.total !== '0', JSON.stringify(prog));
  check('progress bars filled for grammar/pron/fluency/vocab', prog.bars.every(v => v !== '–'), JSON.stringify(prog.bars));

  // ---------- 10. PROFESSIONAL MODULE ----------
  await ev(`handleNav('home'); true`); await sleep(60);
  await ev(`document.querySelector('#moduleGrid .module-card[data-mod="interview"]').click(); true`);
  await sleep(100);
  check('module info screen opens', await ev(`currentScreen === 'scr-module' && document.getElementById('modBody').textContent.includes('Job Interview') && document.getElementById('modBody').textContent.includes('Useful Phrases')`));
  await ev(`document.getElementById('btnStartModule').click(); true`);
  await sleep(900);
  check('module conversation starts', await ev(`currentScreen === 'scr-talk' && talk.active && talk.moduleId === 'interview' && document.getElementById('talkMeta').textContent.includes('Job Interview')`), await ev(`currentScreen + '|' + talk.moduleId`));
  await ev(`document.getElementById('typeInput').value = "I have three years of experience in sales and I enjoy meeting new clients."; document.getElementById('btnSendText').click(); true`);
  await sleep(1300);
  check('clean module answer gets teacher follow-up', await ev(`talk.turns === 1 && talk.corrections === 0 && document.querySelectorAll('#transcript .bubble.teacher').length >= 2 && document.querySelector('#transcript .bubble.teacher:last-of-type') !== null`), await ev(`JSON.stringify({turns:talk.turns, corr:talk.corrections, tb:document.querySelectorAll('#transcript .bubble.teacher').length})`));
  await ev(`document.getElementById('btnEnd').click(); true`);
  await sleep(250);
  check('professional minutes awarded for module practice', await ev(`ensurePlan().done.professional > 0 && ensurePlan().done.conversation > 0`), await ev(`JSON.stringify(ensurePlan().done)`));
  await ev(`document.querySelector('[data-cc="go-home"]').click(); true`);
  await sleep(100);

  // ---------- 11. SETTINGS ----------
  await ev(`handleNav('settings'); true`);
  await sleep(80);
  check('settings shows profile name + level', await ev(`document.getElementById('setName').textContent === 'Pawan Kumar' && document.getElementById('setLevelPill').textContent.includes('Level 4')`), await ev(`document.getElementById('setName').textContent + '|' + document.getElementById('setLevelPill').textContent`));
  await ev(`const ls = document.getElementById('setLevelSel'); ls.value = '3'; ls.dispatchEvent(new Event('change')); true`);
  await sleep(80);
  check('level select updates settings + chip', await ev(`state().settings.level === 3 && document.getElementById('topLevel').textContent.includes('Level 3')`), await ev(`state().settings.level + '|' + document.getElementById('topLevel').textContent`));
  await ev(`const tg = document.getElementById('setTarget'); tg.value = '45'; tg.dispatchEvent(new Event('input')); tg.dispatchEvent(new Event('change')); true`);
  await sleep(60);
  check('daily target 45 saves and splits exactly', await ev(`state().settings.target === 45 && (() => { const s = planSplit(45); return s.vocab+s.conversation+s.grammar+s.pronunciation+s.professional === 45; })()`), await ev(`JSON.stringify(planSplit(state().settings.target))`));
  await ev(`document.querySelector('#segTheme button[data-v="dark"]').click(); true`);
  await sleep(60);
  check('dark theme applies to document + saves', await ev(`document.documentElement.getAttribute('data-theme') === 'dark' && state().settings.theme === 'dark'`));
  await ev(`document.querySelector('#segTheme button[data-v="light"]').click(); true`);
  await ev(`document.getElementById('setBackend').value = 'not a url'; document.getElementById('btnSaveBackend').click(); true`);
  await sleep(60);
  check('invalid backend URL rejected', await ev(`state().settings.backend === ''`), await ev(`state().settings.backend`));
  await ev(`document.getElementById('setBackend').value = 'https://api.example.com/'; document.getElementById('btnSaveBackend').click(); true`);
  await sleep(60);
  check('valid backend URL saved & normalized', await ev(`state().settings.backend === 'https://api.example.com'`), await ev(`state().settings.backend`));
  check('retake assessment button exists', await ev(`document.getElementById('btnRetakeAssess') !== null`));

  // ---------- 12. PERSISTENCE ACROSS RELOAD ----------
  const beforeReload = await ev(`JSON.stringify({ name: state().user.name, teacher: state().settings.teacher, level: state().settings.level, target: state().settings.target, mastered: state().vocab.v01, corr: state().history.corrections.length, conversations: state().history.conversations.length, minutes: minutesToday() })`);
  await ev(`location.reload(); true`);
  await sleep(1400);
  await ev(`(() => {
    window.__speakLog = []; window.__nextSpeech = null;
    window.speak = function(text, opts){ window.__speakLog.push(String(text)); voice.speaking = true; voice._onSpeakEnd = (opts && opts.onEnd) || null; setTimeout(function(){ finishSpeak(); }, 30); };
    window.startListen = function(h){ setTimeout(function(){ if (window.__nextSpeech != null && h && h.onResult) { var t = window.__nextSpeech; window.__nextSpeech = null; h.onResult(t, 0.9); } }, 20); return true; };
    return true;
  })()`);
  const afterReload = await ev(`JSON.stringify({ name: state().user.name, teacher: state().settings.teacher, level: state().settings.level, target: state().settings.target, mastered: state().vocab.v01, corr: state().history.corrections.length, conversations: state().history.conversations.length, minutes: minutesToday(), screen: currentScreen })`);
  const A = JSON.parse(beforeReload), B = JSON.parse(afterReload);
  check('state persists across app reload', ['name', 'teacher', 'level', 'target', 'mastered', 'corr', 'conversations', 'minutes'].every(k => A[k] === B[k]), beforeReload + ' VS ' + afterReload);
  check('returning user lands on home', B.screen === 'scr-home', B.screen);

  // ---------- 13. RESET DATA (two-step, no native dialogs) ----------
  await ev(`handleNav('settings'); true`);
  await sleep(80);
  await ev(`document.getElementById('btnReset').click(); true`);
  await sleep(60);
  check('first reset click arms confirmation only', await ev(`state().user !== null && document.getElementById('btnReset').textContent.includes('Tap again')`), await ev(`document.getElementById('btnReset').textContent`));
  await ev(`document.getElementById('btnReset').click(); true`);
  await sleep(150);
  check('second reset click deletes data & returns to auth', await ev(`currentScreen === 'scr-auth' && state().user === null && state().history.corrections.length === 0`), await ev(`currentScreen + '|' + JSON.stringify(state().user)`));
  check('localStorage store removed', await ev(`localStorage.getItem('lingora_v1') === null || JSON.parse(localStorage.getItem('lingora_v1') || '{}').user == null`));

  console.log('\n--- Browser log/exception events ---');
  const relevant = events.filter(e => !/favicon|net::ERR_FILE_NOT_FOUND/.test(e));
  console.log(relevant.length ? relevant.join('\n') : '(none)');
  const failed = results.filter(r => !r.ok);
  console.log(`\n=== SUMMARY: ${results.length - failed.length}/${results.length} passed ===`);
  if (failed.length) { console.log('FAILED:', failed.map(f => f.name).join(' | ')); }
  process.exitCode = failed.length ? 1 : 0;
} catch (e) {
  console.error('TEST HARNESS ERROR:', e && e.stack || e);
  console.log('EVENTS:', events.join('\n'));
  process.exitCode = 2;
} finally {
  try { ws && ws.close(); } catch (e) {}
  try { chrome.kill('SIGKILL'); } catch (e) {}
  await sleep(200);
  process.exit(process.exitCode || 0);
}
