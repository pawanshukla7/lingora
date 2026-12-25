import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';

/* Targeted headless-Chromium E2E for the Live Class (AI teacher on camera) screen. */
const PAGE = process.argv[2];
const PORT = 9335;
const PROFILE = '/data/user/0/ai.antigem/files/home/projects/lingora/build/chrome_live_prof';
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
async function waitFor(expr, timeout = 3000, step = 40) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await ev(`(() => { try { return !!(${expr}); } catch (e) { return false; } })()`)) return true;
    await sleep(step);
  }
  return false;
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

  // Seed a returning, assessed user
  await ev(`(() => {
    const st = defaultState();
    st.user = { name: 'Pawan Kumar', email: '', joined: Date.now() - 4 * 86400000 };
    st.onboarded = true; st.assessmentDone = true; st.assessmentScore = 7;
    st.settings.level = 4; st.settings.teacher = 'alex'; st.settings.target = 30;
    st.stats.sessions = 4;
    localStorage.setItem('lingora_v1', JSON.stringify(st));
    location.reload(); return true;
  })()`);
  await sleep(700);

  // Deterministic voice doubles (same style as cdp_test.mjs)
  await ev(`(() => {
    window.__speakLog = []; window.__nextSpeech = null; window.__listenCalls = 0;
    window.speak = function(text, opts){
      window.__speakLog.push(String(text));
      voice.speaking = true; markSpeaking(true);
      voice._onSpeakEnd = (opts && opts.onEnd) || null;
      setTimeout(function(){ finishSpeak(); }, 40);
    };
    window.startListen = function(h){
      window.__listenCalls++;
      setTimeout(function(){
        if (window.__nextSpeech != null && h && h.onResult) { var t = window.__nextSpeech; window.__nextSpeech = null; h.onResult(t, 0.9); }
        else if (h && h.onError) { h.onError('No speech (test)', 'test'); }
      }, 30);
      return true;
    };
    return true;
  })()`);
  for (let i = 0; i < 50 && await ev(`!!document.getElementById('splash')`); i++) await sleep(100);
  await sleep(100);
  // Let the welcome voice (fires at 2s) finish before we start the live class
  await sleep(2200);

  // ---------- 1. HOME ENTRY POINTS ----------
  check('home visible after reload', await ev(`currentScreen === 'scr-home'`), await ev(`currentScreen`));
  check('home has Live Class hero button', await ev(`!!document.getElementById('btnLiveClass') && document.getElementById('btnLiveClass').dataset.live === 'join'`));
  check('home has live card with teacher avatar', await ev(`!!document.querySelector('#liveCard') && !!document.querySelector('#liveCardAvatar svg')`));
  check('home live card shows today lesson title', await ev(`document.getElementById('liveCardTitle').textContent.includes(liveLessonForToday().title)`), await ev(`document.getElementById('liveCardTitle').textContent`));
  check('home quick action has Live Class row', await ev(`!!document.querySelector('#qaLive') && document.getElementById('qaLiveSub').textContent.includes('Alex')`), await ev(`document.getElementById('qaLiveSub').textContent`));
  check('home live card says Join before class', await ev(`document.querySelector('#liveCard .live-card-go').textContent.includes('Join')`));

  // ---------- 2. JOIN LIVE CLASS ----------
  await ev(`document.getElementById('btnLiveClass').click(); true`);
  check('live class starts and opens scr-live', await waitFor(`live.active && currentScreen === 'scr-live' && !document.getElementById('scr-live').classList.contains('hidden')`, 2000), await ev(`currentScreen + '/' + live.active`));
  check('bottom nav hidden on live screen', await ev(`document.getElementById('bottomnav').style.display === 'none'`));
  check('camera stage shows teacher avatar SVG and name', await ev(`!!document.querySelector('#liveAvatar svg') && document.getElementById('liveTeacherName').textContent === 'Alex'`), await ev(`document.getElementById('liveTeacherName').textContent`));
  check('stage shows LIVE badge, timer and self tile', await ev(`document.querySelector('#liveStage .live-badge') !== null && /^00:0[0-9]$/.test(document.getElementById('liveTimer').textContent) && document.getElementById('liveSelf').textContent.includes('You')`), await ev(`document.getElementById('liveTimer').textContent`));
  check('lesson board populated with title, 3 patterns and step count', await ev(`document.getElementById('liveLessonTitle').textContent === live.lesson.title && document.querySelectorAll('#livePhrases .live-phrase').length === 3 && document.getElementById('liveStepCount').textContent.startsWith('1 / ')`), await ev(`document.getElementById('liveLessonTitle').textContent + ' | ' + document.getElementById('liveStepCount').textContent`));
  check('first pattern highlighted on board', await waitFor(`document.querySelectorAll('#livePhrases .live-phrase')[0] && document.querySelectorAll('#livePhrases .live-phrase')[0].classList.contains('active')`, 1200));

  // step 1 teach -> Continue button
  check('first teaching step finishes with Continue', await waitFor(`!live.busy && live.canAdvance && !document.getElementById('liveNextBtn').classList.contains('hidden')`, 2000));
  check('live caption contains teacher opening line', await ev(`document.getElementById('liveCapText').textContent.length > 40 && document.getElementById('liveCapWho').textContent === 'Alex'`), await ev(`document.getElementById('liveCapText').textContent`));
  check('teacher speech sent to TTS', await ev(`window.__speakLog.length >= 1`));
  const speakingClassWorks = await ev(`(() => { markSpeaking(true); const on = document.getElementById('liveStage').classList.contains('teacher-speaking'); markSpeaking(false); const off = !document.getElementById('liveStage').classList.contains('teacher-speaking'); return on && off; })()`);
  check('markSpeaking toggles teacher-speaking on live stage', speakingClassWorks);

  // ---------- 3. CONTINUE -> STEP 2 -> STEP 3 ASK ----------
  await ev(`document.getElementById('liveNextBtn').click(); true`);
  check('Continue advances to step 2', await waitFor(`live.stepIndex === 1 && !live.busy && live.canAdvance`, 2000), await ev(`live.stepIndex`));
  await ev(`document.getElementById('liveNextBtn').click(); true`);
  check('step 3 ask waits for the learner', await waitFor(`live.stepIndex === 2 && !live.busy && live.accepting && live.accepting && document.getElementById('liveStatus').textContent === 'Your turn'`, 2500), await ev(`live.stepIndex + '/' + live.busy + '/' + live.accepting + '/' + document.getElementById('liveStatus').textContent`));
  check('answer input and mic become usable on ask', await ev(`!document.getElementById('liveInput').disabled && !document.getElementById('liveSend').disabled && document.getElementById('liveInput').placeholder.includes('Type')`));
  check('board highlights the phrase for the ask', await ev(`document.querySelectorAll('#livePhrases .live-phrase')[0].classList.contains('active')`));

  // ---------- 4. TOO-SHORT ANSWER -> RETRY ----------
  await ev(`document.getElementById('liveInput').value = 'Pawan'; document.getElementById('liveSend').click(); true`);
  check('short answer triggers retry prompt', await waitFor(`live.turns === 1 && window.__speakLog.some(t => t.includes('Good start!'))`, 1500), await ev(`JSON.stringify(window.__speakLog.slice(-1))`));
  check('after retry the learner can answer again', await waitFor(`!live.busy && live.accepting && live.stepIndex === 2`, 2000), await ev(`live.stepIndex + '/' + live.busy + '/' + live.accepting`));
  check('retry says the model sentence hint', await ev(`window.__speakLog.some(t => t.includes('My name is Pawan, and I am from Delhi'))`));
  check('short answer logged a student turn but no correction', await ev(`state().stats.turns >= 1 && live.corrections === 0`));

  // ---------- 5. CLEAN ANSWER -> PRAISE + AUTO ADVANCE ----------
  const minBefore = await ev(`minutesToday()`);
  await ev(`document.getElementById('liveInput').value = 'My name is Pawan and I am from Delhi'; document.getElementById('liveSend').click(); true`);
  check('clean answer gets praise and auto-advances to step 4', await waitFor(`live.stepIndex === 3 && window.__speakLog.some(t => t.includes('Excellent!'))`, 2500), await ev(`live.stepIndex + ' ' + JSON.stringify(window.__speakLog.slice(-2))`));
  check('clean answer adds to cleanTurns and live minutes', await ev(`state().stats.cleanTurns >= 1 && minutesToday() > ${minBefore}`), 'before=' + minBefore + ' after=' + await ev(`minutesToday()`));
  check('live input disabled while teacher speaks/teaches', await waitFor(`!live.busy && live.stepIndex === 3`, 2000) && await ev(`document.getElementById('liveInput').disabled === true`));

  // ---------- 6. WRONG ANSWER -> CORRECTION CARD + CONTINUE ----------
  await ev(`document.getElementById('liveNextBtn').click(); true`);
  check('Continue reaches step 5 ask', await waitFor(`live.stepIndex === 4 && !live.busy && live.accepting`, 2500), await ev(`live.stepIndex + '/' + live.busy + '/' + live.accepting`));
  await ev(`document.getElementById('liveInput').value = "I didn't went to office"; document.getElementById('liveSend').click(); true`);
  check('grammar mistake shows correction card in live class', await waitFor(`live.corrections === 1 && !!document.querySelector('#liveFeed .correction-card')`, 2500));
  check('correction card has the 5 sections', await ev(`(() => { const c = document.querySelector('#liveFeed .correction-card'); if (!c) return false; const t = c.textContent.toUpperCase(); return ['ORIGINAL SENTENCE','CORRECT SENTENCE','WHAT WAS WRONG','SIMPLE EXPLANATION','PRACTICE SENTENCE'].every(k => t.includes(k)); })()`), await ev(`document.querySelector('#liveFeed .correction-card') ? document.querySelector('#liveFeed .correction-card').textContent.slice(0, 200) : 'none'`));
  check('correction card fixes "didn\'t went" and "to office"', await ev(`(() => { const c = document.querySelector('#liveFeed .correction-card'); return c && c.textContent.includes("I didn't go to the office"); })()`), await ev(`document.querySelector('#liveFeed .correction-card') ? document.querySelector('#liveFeed .correction-card').textContent : 'none'`).then(s => String(s).slice(0, 500)));
  check('live correction card hides CC action buttons', await ev(`!document.querySelector('#liveFeed .correction-card .cc-actions')`));
  check('correction spoken by teacher and saved to history', await ev(`window.__speakLog.some(t => t.includes("You can say:")) && state().history.corrections[0].issues.length >= 1 && state().history.corrections[0].module.startsWith('Live Class')`), await ev(`state().history.corrections[0] && state().history.corrections[0].module`));
  check('after correction, Continue is offered', await waitFor(`!live.busy && live.canAdvance && !document.getElementById('liveNextBtn').classList.contains('hidden')`, 2500));
  check('learner bubble shows what was said', await ev(`document.getElementById('liveYou').textContent.includes("I didn't went to office")`));

  // ---------- 7. VOICE ANSWER (mic) ----------
  await ev(`document.getElementById('liveNextBtn').click(); true`);
  check('Continue reaches step 6 teach', await waitFor(`live.stepIndex === 5 && !live.busy && live.canAdvance`, 2000), await ev(`live.stepIndex`));
  await ev(`document.getElementById('liveNextBtn').click(); true`);
  check('step 7 ask is ready for voice answer', await waitFor(`live.stepIndex === 6 && !live.busy && live.accepting`, 2500), await ev(`live.stepIndex + '/' + live.busy + '/' + live.accepting`));
  await ev(`window.__nextSpeech = 'My name is Pawan and I am from Delhi. I work as a teacher at a school. In my free time I enjoy reading books.'; window.__listenCalls = 0; document.getElementById('liveMic').click(); true`);
  check('mic tap calls speech recognition', await waitFor(`window.__listenCalls === 1`, 1000), 'calls=' + await ev(`window.__listenCalls`));
  check('voice answer is accepted and praised', await waitFor(`live.turns === 4 && window.__speakLog.some(t => t.includes('Beautiful!'))`, 2500), await ev(`live.turns + '|' + JSON.stringify(window.__speakLog.slice(-1))`));
  check('voice answer shown in learner bubble', await ev(`document.getElementById('liveYou').textContent.includes('I work as a teacher')`));

  // ---------- 8. WRAP + AUTO COMPLETE ----------
  check('after final answer class delivers wrap and completes', await waitFor(`!live.active && live.ended && live.ended.reason === 'completed'`, 3500), await ev(`live.active + '/' + (live.ended && live.ended.reason)`));
  check('ended overlay shows Class Complete', await ev(`!document.getElementById('liveEndedOverlay').classList.contains('hidden') && document.getElementById('liveEndedTitle').textContent === 'Class Complete'`), await ev(`document.getElementById('liveEndedTitle').textContent`));
  check('live summary card rendered with stats and actions', await ev(`!!document.querySelector('#liveSummary .card') && document.querySelector('#liveSummary').textContent.includes('Live Class Complete') && document.querySelectorAll('#liveSummary [data-live]').length >= 2`), await ev(`document.querySelector('#liveSummary').textContent.slice(0, 160)`));
  check('live controls hidden after completion', await ev(`document.getElementById('liveControls').style.display === 'none'`));
  check('live summary speech log has wrap line', await ev(`window.__speakLog.some(t => t.includes('Fantastic work today!'))`));
  check('completed class saved to conversation history', await ev(`(() => { const c = state().history.conversations[0]; return c && c.live === true && c.reason === 'completed' && c.turns === 4 && c.corrections === 1 && c.lessonTitle === live.ended.lessonTitle; })()`), await ev(`JSON.stringify(state().history.conversations[0])`));
  check('timers stopped and listening cancelled after completion', await ev(`live.timer === null && live.capTimer === null && live.autoTimer === null && live.listening === false`));
  check('progress bar at 100% and step count Complete', await ev(`document.getElementById('liveProgress').style.width === '100%' && document.getElementById('liveStepCount').textContent === 'Complete'`));

  // ---------- 9. BACK TO HOME: CARD SHOWS COMPLETED ----------
  await ev(`document.querySelector('#liveSummary [data-live="go-home"]').click(); true`);
  check('Back to Home returns to scr-home', await waitFor(`currentScreen === 'scr-home' && !document.getElementById('scr-home').classList.contains('hidden')`, 1500), await ev(`currentScreen`));
  check('home live card shows Completed today', await ev(`document.getElementById('liveCardSub').textContent.includes('Completed today')`), await ev(`document.getElementById('liveCardSub').textContent`));
  check('home quick action shows Completed today', await ev(`document.getElementById('qaLiveSub').textContent.includes('Completed today')`));
  check('home card button says Join again', await ev(`document.querySelector('#liveCard .live-card-go').textContent.includes('Join')`));
  check('home conversation minutes include live class', await ev(`minutesToday() >= 1 && state().plan.done.conversation >= 1`), await ev(`JSON.stringify({ min: minutesToday(), conv: state().plan.done.conversation })`));

  // ---------- 10. END BUTTON MID-CLASS + HARDWARE BACK ----------
  await ev(`document.getElementById('liveCard').click(); true`);
  check('rejoining live class starts a fresh session', await waitFor(`live.active && currentScreen === 'scr-live' && live.stepIndex === 0`, 2000));
  await waitFor(`!live.busy && live.canAdvance`, 2000);
  check('mute button toggles teacher voice in live class', await ev(`(() => { const b = document.getElementById('liveMute'); const before = voice.muted; b.click(); const muted = voice.muted === !before && b.textContent === '🔇'; b.click(); return muted && voice.muted === before; })()`));
  await ev(`document.getElementById('liveEnd').click(); true`);
  check('End button ends class and shows summary', await waitFor(`!live.active && live.ended && live.ended.reason === 'user-ended' && document.getElementById('liveEndedTitle').textContent === 'Class Ended'`, 1500), await ev(`live.active + '/' + (live.ended && live.ended.reason) + '/' + document.getElementById('liveEndedTitle').textContent`));
  check('ended class saved with user-ended reason', await ev(`state().history.conversations[0].reason === 'user-ended' && state().history.conversations[0].live === true`));
  check('hardware back on ended live screen goes home', await ev(`handleHardwareBack() === true && currentScreen === 'scr-home'`));

  // ---------- 11. HARDWARE BACK WHILE ACTIVE ENDS CLASS (stays on screen) ----------
  await ev(`startLiveClass(); true`);
  await waitFor(`live.active && currentScreen === 'scr-live'`, 1500);
  const backRes = await ev(`handleHardwareBack()`);
  check('hardware back while live ends class instead of losing progress', backRes === true && await ev(`currentScreen === 'scr-live' && !live.active && live.ended && live.ended.reason === 'user-ended'`), 'res=' + backRes + ' screen=' + await ev(`currentScreen`));
  await ev(`handleHardwareBack(); true`);
  check('second hardware back returns home', await ev(`currentScreen === 'scr-home'`));

  // ---------- 12. SWITCHING AWAY CLEANS UP + TEACHER CHOICE ----------
  await ev(`renderTeacherScreen(); state().settings.teacher = 'sophia'; saveState(); renderHome(); true`);
  check('live card reflects selected teacher Sophia', await ev(`document.getElementById('qaLiveSub').textContent.includes('Sophia')`), await ev(`document.getElementById('qaLiveSub').textContent`));
  await ev(`document.getElementById('liveCard').click(); true`);
  check('live class starts with Sophia as on-camera teacher', await waitFor(`live.active && document.getElementById('liveTeacherName').textContent === 'Sophia' && document.getElementById('liveTeacherRole').textContent.includes('Conversation')`, 2000), await ev(`document.getElementById('liveTeacherName').textContent + ' / ' + document.getElementById('liveTeacherRole').textContent`));
  await sleep(120);
  await ev(`showScreen('scr-home'); true`);
  check('leaving screen mid-class cleans up timers, mic and speech', await ev(`live.active === false && live.timer === null && live.autoTimer === null && live.capTimer === null && live.listening === false && !voice.speaking`), await ev(`JSON.stringify({ active: live.active, timer: live.timer, auto: live.autoTimer, cap: live.capTimer, speaking: voice.speaking })`));
  check('home shown and bottom nav restored after leaving', await ev(`currentScreen === 'scr-home' && document.getElementById('bottomnav').style.display !== 'none'`));

  // ---------- 13. NEXT TOPIC FROM SUMMARY ----------
  await ev(`startLiveClass('interview'); true`);
  await waitFor(`live.active && live.lesson && live.lesson.id === 'interview'`, 1500);
  await waitFor(`!live.busy && live.canAdvance`, 2000);
  await ev(`document.getElementById('liveEnd').click(); true`);
  await waitFor(`!live.active && live.ended`, 1500);
  await ev(`document.querySelector('#liveSummary [data-live="next"]').click(); true`);
  check('Next live topic starts the next lesson (intro after interview)', await waitFor(`live.active && live.lesson && live.lesson.id === 'intro' && live.stepIndex === 0`, 2000), await ev(`live.lesson ? live.lesson.id : 'none'`));
  await ev(`showScreen('scr-home'); true`);

  // ---------- 14. NO EXCEPTIONS ----------
  check('no page exceptions or console errors', events.length === 0, events.join(' || '));
  const passed = results.filter(r => r.ok).length;
  console.log(`\n=== LIVE CLASS E2E: ${passed}/${results.length} passed ===`);
  if (events.length) console.log('--- Browser events ---\n' + events.join('\n'));
  process.exitCode = passed === results.length ? 0 : 1;
} catch (e) {
  console.error('LIVE TEST ERROR', e);
  process.exitCode = 1;
} finally {
  try { ws && ws.close(); } catch (e) {}
  try { chrome.kill('SIGKILL'); } catch (e) {}
  await sleep(150);
  process.exit(process.exitCode || 0);
}
