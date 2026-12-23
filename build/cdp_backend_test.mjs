// Backend integration test: drives the real APK web assets in headless Chromium
// against a live LINGORA backend (uvicorn on 127.0.0.1:8765) and verifies the
// optional "AI backend URL" feature end to end.
//   node build/cdp_backend_test.mjs "file://.../index.html" http://127.0.0.1:8765
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';

const PAGE = process.argv[2];
const BACKEND = (process.argv[3] || 'http://127.0.0.1:8765').replace(/\/+$/, '');
const PORT = 9334;
const PROFILE = '/data/user/0/ai.antigem/files/home/projects/lingora/build/chrome_backend_prof';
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
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      events.push('EXCEPTION: ' + (d.exception && (d.exception.description || d.exception.value) || d.text));
    } else if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
      events.push('CONSOLE.' + msg.params.type + ': ' + msg.params.args.map(a => a.value || a.description || '').join(' '));
    } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      events.push('LOG: ' + msg.params.entry.text + ' ' + (msg.params.entry.url || ''));
    }
  };
  await send('Runtime.enable'); await send('Page.enable'); await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: PAGE });
  await sleep(900);

  await ev(`(() => {
    window.__speakLog = [];
    window.speak = function(text, opts){ window.__speakLog.push(String(text)); voice.speaking = true; voice._onSpeakEnd = (opts && opts.onEnd) || null; setTimeout(function(){ finishSpeak(); }, 30); };
    window.startListen = function(h){ setTimeout(function(){ if (h && h.onError) h.onError('No speech (test)', 'test'); }, 20); return true; };
    return true;
  })()`);
  await sleep(1600);

  // ---------- onboarding: auth + assessment (7/10 -> Level 4) ----------
  await ev(`document.getElementById('authName').value = 'Backend Tester'; document.getElementById('authEmail').value = 'backend@example.com'; document.getElementById('btnAuthContinue').click(); true`);
  await sleep(150);
  const answerIdx = [0, 2, 3, 1, 2, 2, 2, 1, 0, 1];
  for (let i = 0; i < 10; i++) {
    await ev(`document.querySelectorAll('#assessOpts .quiz-opt')[${answerIdx[i]}].click(); true`);
    await ev(`document.getElementById('btnAssessNext').click(); true`);
    await sleep(35);
  }
  await sleep(120);
  await ev(`document.getElementById('btnAssessDone').click(); true`);
  await sleep(150);
  check('onboarded to home (level 4)', await ev(`currentScreen === 'scr-home' && state().settings.level === 4`), await ev(`currentScreen + '/' + state().settings.level`));

  // ---------- configure backend URL through the Settings UI ----------
  await ev(`document.querySelector('[data-tab="settings"]').click(); true`);
  await sleep(150);
  await ev(`document.getElementById('setBackend').value = '${BACKEND}/'; document.getElementById('btnSaveBackend').click(); true`);
  await sleep(120);
  check('settings saves backend URL (trailing slash stripped)', await ev(`state().settings.backend === '${BACKEND}'`), await ev(`state().settings.backend`));
  check('backend URL saved toast', await ev(`document.getElementById('toast').textContent.includes('Backend URL saved')`), await ev(`document.getElementById('toast').textContent`));

  // ---------- start a free conversation ----------
  await ev(`document.querySelector('[data-tab="home"]').click(); true`);
  await sleep(200);
  await ev(`document.querySelector('[data-plan="conversation"]').click(); true`);
  await sleep(1200);
  check('talk started', await ev(`currentScreen === 'scr-talk' && talk.active === true`), await ev(`currentScreen + '/' + talk.active`));
  const bubblesBefore = await ev(`document.querySelectorAll('#transcript .bubble.teacher').length`);

  // ---------- clean message -> backend /ai/tutor reply ----------
  await ev(`document.getElementById('toast').textContent = ''; document.getElementById('typeInput').value = 'I am working on a new project with my team and I enjoy it.'; document.getElementById('btnSendText').click(); true`);
  await sleep(1500);
  const toast1 = await ev(`document.getElementById('toast').textContent`);
  const lastTeacher1 = await ev(`(() => { const b = document.querySelectorAll('#transcript .bubble.teacher'); return b.length ? b[b.length - 1].textContent : ''; })()`);
  check('clean answer used backend (toast)', toast1.includes('AI tutor reply via your backend'), toast1);
  check('backend teacher reply rendered', await ev(`document.querySelectorAll('#transcript .bubble.teacher').length`) > bubblesBefore && lastTeacher1.length > 20, lastTeacher1);
  check('backend reply contains teaching feedback / next prompt', /teamwork|well said|great sentence|nicely put|that was clear|very good|exactly right|tip:/i.test(lastTeacher1), lastTeacher1);
  check('turns incremented after backend reply', await ev(`talk.turns === 1 && talk.corrections === 0 && talk.busy === false`), await ev(`JSON.stringify({t:talk.turns,c:talk.corrections,busy:talk.busy})`));

  // ---------- correction flow -> repeat -> backend after_correction reply ----------
  await ev(`document.getElementById('typeInput').value = 'I am agree'; document.getElementById('btnSendText').click(); true`);
  await sleep(1500);
  check('correction card shown for "I am agree"', await ev(`(() => { const cs = Array.from(document.querySelectorAll('#transcript .correction-card')); return cs.some(c => c.textContent.includes('Original Sentence') && c.textContent.includes('I am agree') && c.textContent.includes('I agree.')); })()`));
  check('repeat mode active', await ev(`!!(talk.repeat && talk.repeat.practice === 'I agree with your point.')`), await ev(`JSON.stringify(talk.repeat && talk.repeat.practice)`));
  await ev(`document.getElementById('toast').textContent = ''; document.getElementById('typeInput').value = talk.repeat.practice; document.getElementById('btnSendText').click(); true`);
  await sleep(1500);
  const toast2 = await ev(`document.getElementById('toast').textContent`);
  const lastTeacher2 = await ev(`(() => { const b = document.querySelectorAll('#transcript .bubble.teacher'); return b.length ? b[b.length - 1].textContent : ''; })()`);
  check('repeat success used backend for feedback', toast2.includes('AI tutor reply via your backend'), toast2);
  check('after-correction reply + next prompt rendered', /great repetition|thanks for repeating|keep the conversation going|perfect practice|exactly right|well said|nicely put|great sentence/i.test(lastTeacher2), lastTeacher2);
  check('repeat cleared and correction counted', await ev(`talk.repeat === null && talk.corrections === 1 && talk.turns === 2 && talk.busy === false`), await ev(`JSON.stringify({rep:!!talk.repeat,c:talk.corrections,t:talk.turns,busy:talk.busy})`));

  // ---------- backend unreachable -> silent offline fallback ----------
  await ev(`window.__origFetch = window.fetch; window.fetch = function(){ return Promise.reject(new TypeError('simulated network down')); }; document.getElementById('toast').textContent = ''; document.getElementById('typeInput').value = 'I am learning English every day because I want a better job.'; document.getElementById('btnSendText').click(); true`);
  await sleep(1400);
  const toast3 = await ev(`document.getElementById('toast').textContent`);
  const lastTeacher3 = await ev(`(() => { const b = document.querySelectorAll('#transcript .bubble.teacher'); return b.length ? b[b.length - 1].textContent : ''; })()`);
  check('network failure falls back silently to offline reply', !toast3.includes('AI tutor reply via your backend') && lastTeacher3.length > 20, toast3 + ' | ' + lastTeacher3);
  check('offline fallback keeps session usable', await ev(`talk.turns === 3 && talk.busy === false && talk.active === true`), await ev(`JSON.stringify({t:talk.turns,busy:talk.busy,active:talk.active})`));
  await ev(`window.fetch = window.__origFetch; true`);

  // ---------- end conversation ----------
  await ev(`document.getElementById('btnEnd').click(); true`);
  await sleep(400);
  const endTxt = await ev(`document.getElementById('transcript').textContent`);
  check('conversation ends with Session Complete summary card', await ev(`talk.active === false && document.getElementById('transcript').textContent.includes('Session Complete')`), endTxt.slice(-240));
  check('summary reflects 3 answers / 1 correction and history', await ev(`(() => { const c = state().history.conversations[0]; return !!c && c.turns === 3 && c.corrections === 1 && c.reason === 'user-ended'; })()`), await ev(`JSON.stringify(state().history.conversations[0] || null)`));

  await sleep(250);
  check('no page exceptions', events.filter(e => e.startsWith('EXCEPTION')).length === 0, events.join(' || '));
  // The simulated network-down check intentionally triggers one fetch rejection; browser logs it as a network error only if it reached the network layer (it did not).
  check('no console errors besides intentional backends', events.filter(e => e.startsWith('CONSOLE.error')).length === 0, events.join(' || '));
} catch (e) {
  check('test script ran to completion', false, String(e && e.stack || e));
} finally {
  try { ws && ws.close(); } catch (e) {}
  try { chrome.kill('SIGKILL'); } catch (e) {}
}

const passed = results.filter(r => r.ok).length;
const failed = results.length - passed;
console.log(`\n=== BACKEND INTEGRATION: ${passed}/${results.length} passed, ${failed} failed ===`);
for (const e of events) console.log('EVENT:', e);
process.exit(failed ? 1 : 0);
