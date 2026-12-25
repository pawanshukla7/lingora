import { spawn } from 'node:child_process';
import { rmSync, mkdirSync, writeFileSync } from 'node:fs';

const PAGE = process.argv[2];
const OUT = process.argv[3];
const PORT = 9336;
const PROFILE = '/data/user/0/ai.antigem/files/home/projects/lingora/build/chrome_live_shot_prof';
try { rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
mkdirSync(OUT, { recursive: true });

const chrome = spawn('chromium-browser', [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--allow-file-access-from-files',
  '--autoplay-policy=no-user-gesture-required', `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${PROFILE}`, '--window-size=412,915', 'about:blank'
], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getTarget() {
  for (let i = 0; i < 80; i++) {
    try { const j = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); const p = j.find(t => t.type === 'page'); if (p) return p; } catch (e) {}
    await sleep(200);
  }
  throw new Error('no devtools');
}
let ws, seq = 0; const pending = new Map();
function send(method, params = {}) { return new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); }); }
async function ev(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error('EVAL: ' + JSON.stringify(r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
  return r.result ? r.result.value : undefined;
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.data, 'base64'));
  console.log('shot', name);
}
try {
  const target = await getTarget();
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = m => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result); } };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: PAGE });
  await sleep(2300);
  await ev(`(() => {
    const st = defaultState();
    st.user = { name: 'Pawan Kumar', email: 'pawan@example.com', joined: Date.now() - 6 * 86400000 };
    st.onboarded = true; st.assessmentDone = true; st.assessmentScore = 7;
    st.settings.level = 4; st.settings.teacher = 'alex'; st.settings.hindi = true; st.settings.target = 30;
    const days = { 0: 22.5, 1: 31, 2: 18, 3: 35, 4: 12, 5: 27, 6: 9 };
    for (let i = 0; i < 7; i++) st.stats.minutesByDay[shortDay(i)] = days[i];
    st.stats.sessions = 6; st.stats.turns = 23; st.stats.analyzedTurns = 23; st.stats.cleanTurns = 17;
    st.stats.corrections = 9; st.stats.minutesByDay[today()] = 22.5;
    st.plan = { day: today(), done: { vocab: 3.5, conversation: 10, grammar: 3, pronunciation: 4, professional: 2 } };
    localStorage.setItem('lingora_v1', JSON.stringify(st));
    location.reload(); return true;
  })()`);
  await sleep(900);
  await ev(`(() => {
    window.speak = function(text, opts){
      voice.speaking = true; markSpeaking(true);
      voice._onSpeakEnd = (opts && opts.onEnd) || null;
      setTimeout(function(){ finishSpeak(); }, 35);
    };
    window.startListen = function(h){ setTimeout(function(){ if (h && h.onError) h.onError('No speech in screenshot mode','none'); }, 60); return true; };
    return true;
  })()`);
  await sleep(2400);
  await ev(`renderHome(); true`); await sleep(200);
  await shot('live-01-home');
  await ev(`document.getElementById('liveCard').scrollIntoView({ block: 'center' }); true`); await sleep(150);
  await shot('live-02-home-card');

  // Start live class -> step 1 teaching state
  await ev(`startLiveClass(); true`);
  await sleep(140);
  await shot('live-03-class-teach');
  await ev(`(() => { const sc = document.getElementById('screens'); sc.scrollTop = sc.scrollHeight; return true; })()`); await sleep(180);
  await shot('live-04-class-controls');
  await ev(`(() => { const sc = document.getElementById('screens'); sc.scrollTop = 0; return true; })()`);

  // Jump to an ask step with correction card
  await waitFor(`!live.busy`);
  await ev(`live.stepIndex = 2; clearTimeout(live.autoTimer); liveDeliverStep(); true`);
  await waitFor(`live.accepting && !live.busy`);
  await ev(`document.getElementById('liveInput').value = "I didn't went to office"; document.getElementById('liveSend').click(); true`);
  await waitFor(`live.corrections === 1 && !live.busy`);
  await sleep(80);
  await shot('live-05-class-correction');
  await ev(`(() => { const sc = document.getElementById('screens'); sc.scrollTop = 210; return true; })()`); await sleep(180);
  await shot('live-06-class-correction-board');

  // Dark mode live class
  await ev(`applyTheme('dark'); true`); await sleep(200);
  await ev(`(() => { const sc = document.getElementById('screens'); sc.scrollTop = 0; return true; })()`); await sleep(180);
  await shot('live-07-class-dark');
  await ev(`(() => { const sc = document.getElementById('screens'); sc.scrollTop = 230; return true; })()`); await sleep(180);
  await shot('live-08-class-dark-board');

  // Complete class for summary
  await ev(`live.stepIndex = live.lesson.steps.length - 1; liveDeliverStep(); true`);
  await waitFor(`!live.active && live.ended`, 4000);
  await sleep(180);
  await ev(`(() => { const sc = document.getElementById('screens'); sc.scrollTop = 0; return true; })()`); await sleep(150);
  await shot('live-09-class-ended');
  await ev(`(() => { const sc = document.getElementById('screens'); sc.scrollTop = sc.scrollHeight; return true; })()`); await sleep(150);
  await shot('live-10-class-summary-dark');

  // Home in dark with completed state
  await ev(`goHome(); true`); await sleep(250);
  await shot('live-11-home-dark');
  await ev(`applyTheme('light'); renderHome(); true`); await sleep(200);
  console.log('done');
} catch (e) { console.error('SHOT ERROR', e); process.exitCode = 1; }
finally { try { ws && ws.close(); } catch (e) {} try { chrome.kill('SIGKILL'); } catch (e) {} await sleep(150); process.exit(process.exitCode || 0); }

async function waitFor(expr, timeout = 3000, step = 40) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await ev(`(() => { try { return !!(${expr}); } catch (e) { return false; } })()`)) return true;
    await sleep(step);
  }
  throw new Error('waitFor timeout: ' + expr);
}
