// Native-bridge simulation test: verifies the Android 11+ speech fix in the real
// app assets. A fake window.Android mimics a phone where
// SpeechRecognizer.isRecognitionAvailable() is false (hasSpeech() -> "0"), and
// checks that:
//   * the app still calls native startListening (not blocked by speechOk=false),
//   * a "ready" + onSpeechResult from the bridge is processed as a voice answer
//     and produces the correction card,
//   * native "unavailable" shows the clearer guidance message and lets the user
//     keep typing,
//   * a fallback result from the system recognizer activity is delivered,
//   * cancelling the system dialog (-2) shows the cancelled message.
// Run:  node build/cdp_native_voice_test.mjs "file://$PWD/app/src/main/assets/index.html"
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';

const PAGE = process.argv[2];
const PORT = 9335;
const PROFILE = '/data/user/0/ai.antigem/files/home/projects/lingora/build/chrome_native_prof';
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
      const j = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const p = j.find(t => t.type === 'page');
      if (p) return p;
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
  results.push({ name, ok: !!cond });
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ' :: ' + extra));
}

const FAKE_BRIDGE = `(() => {
  window.__nd = { starts: [], speakCount: 0, listenResult: 'ok' };
  window.Android = {
    getAppVersion: () => '1.0.1',
    getPlatformInfo: () => 'TestPhone|Android 14|API 34',
    hasTts: () => '1',
    hasSpeech: () => '0',           // simulates missing queries / hidden recognizer
    hasMicPermission: () => true,
    requestMicPermission: () => {},
    speak: (text, locale, rate, pitch) => {
      const id = 'u' + (++window.__nd.speakCount);
      window.__nd.lastSpeak = { text: text, locale: locale, rate: rate, pitch: pitch };
      setTimeout(() => { if (window.LingoraNative && window.LingoraNative.onSpeakDone) window.LingoraNative.onSpeakDone(id); }, 60);
      return id;
    },
    stopSpeaking: () => {},
    startListening: (locale) => {
      window.__nd.starts.push(locale);
      const res = window.__nd.listenResult;
      if (res === 'ok') setTimeout(() => { window.LingoraNative.onListenState('ready'); }, 20);
      return res;
    },
    stopListening: () => {},
    cancelListening: () => {},
    vibrate: () => {}
  };
})()`;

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
    }
  };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE_BRIDGE });
  await send('Page.navigate', { url: PAGE });
  await sleep(900);
  for (let i = 0; i < 60 && await ev(`!!document.getElementById('splash')`); i++) await sleep(100);
  await sleep(150);

  // Onboard: auth + 7/10 assessment -> level 4
  await ev(`document.getElementById('authName').value = 'Voice Tester'; document.getElementById('authEmail').value = 'voice@example.com'; document.getElementById('btnAuthContinue').click(); true`);
  await sleep(150);
  const answerIdx = [0, 2, 3, 1, 2, 2, 2, 1, 0, 1];
  for (let i = 0; i < 10; i++) {
    await ev(`document.querySelectorAll('#assessOpts .quiz-opt')[${answerIdx[i]}].click(); true`);
    await ev(`document.getElementById('btnAssessNext').click(); true`);
    await sleep(35);
  }
  await sleep(120);
  await ev(`document.getElementById('btnAssessDone').click(); true`);
  await sleep(200);
  check('app sees fake native bridge and reports speechOk=false', await ev(`hasNative() === true && voice.speechOk === false`), await ev(`JSON.stringify({native:hasNative(), speechOk:voice.speechOk})`));

  // Start a free conversation (teacher greeting uses the fake TTS bridge)
  await ev(`document.querySelector('[data-plan="conversation"]').click(); true`);
  await sleep(1100);
  check('talk started on simulated phone', await ev(`currentScreen === 'scr-talk' && talk.active === true && talk.busy === false`), await ev(`JSON.stringify({s:currentScreen,a:talk.active,b:talk.busy})`));

  // Tap mic: must reach native startListening even though hasSpeech() returned "0"
  await ev(`document.getElementById('btnMic').click(); true`);
  await sleep(250);
  check('mic tap calls native startListening with hasSpeech=0', await ev(`window.__nd.starts.length === 1 && window.__nd.starts[0] === 'en-US'`), await ev(`JSON.stringify(window.__nd.starts)`));
  check('listening state active after bridge "ready"', await ev(`talk.listening === true`), await ev(`JSON.stringify({l:talk.listening, busy:talk.busy})`));

  // Bridge delivers a final result -> normal voice-answer flow + correction card
  await ev(`window.LingoraNative.onSpeechResult('I am agree', 0.82); true`);
  await sleep(900);
  check('voice result processed as user answer', await ev(`Array.from(document.querySelectorAll('#transcript .bubble.user')).some(b => b.textContent.includes('I am agree'))`));
  check('correction card rendered from voice answer', await ev(`Array.from(document.querySelectorAll('#transcript .correction-card')).some(c => c.textContent.includes('I agree.') && c.textContent.includes('Original Sentence'))`));
  check('repeat mode active from voice answer', await ev(`!!(talk.repeat && talk.repeat.practice)`), await ev(`JSON.stringify(talk.repeat && talk.repeat.practice)`));
  check('talk ready for next turn', await ev(`talk.busy === false && talk.turns === 1 && talk.corrections === 1`), await ev(`JSON.stringify({b:talk.busy,t:talk.turns,c:talk.corrections})`));

  // Finish the repeat step first, wait for the teacher's follow-up
  const skipBtn = await ev(`!!document.querySelector('[data-cc="skip-repeat"]')`);
  check('skip-repeat control available', skipBtn);
  await ev(`document.querySelector('[data-cc="skip-repeat"]').click(); true`);
  await sleep(1000);
  check('teacher follow-up done before unavailable test', await ev(`talk.repeat === null && talk.busy === false`), await ev(`JSON.stringify({r:!!talk.repeat,b:talk.busy})`));

  // Native unavailable: clearer guidance, no crash, typing still possible
  await ev(`window.__nd.listenResult = 'unavailable'; document.getElementById('toast').textContent = ''; true`);
  const startsBefore = await ev(`window.__nd.starts.length`);
  await ev(`document.getElementById('btnMic').click(); true`);
  await sleep(200);
  const toastTxt = await ev(`document.getElementById('toast').textContent`);
  const hintTxt = await ev(`document.querySelector('#scr-talk .hint, #talkHint, #hint') ? document.querySelector('#scr-talk .hint, #talkHint, #hint').textContent : ''`);
  check('unavailable still attempted native call', (await ev(`window.__nd.starts.length`)) === startsBefore + 1, await ev(`JSON.stringify(window.__nd.starts)`));
  check('unavailable shows phone guidance toast', /not available on this phone/i.test(toastTxt) && /type your answer/i.test(toastTxt), toastTxt);
  check('unavailable leaves talk ready and usable', await ev(`talk.listening === false && talk.busy === false && talk.active === true`), await ev(`JSON.stringify({l:talk.listening,b:talk.busy,a:talk.active})`) + ' | ' + hintTxt);

  // Typing still works after unavailable
  await ev(`document.getElementById('typeInput').value = 'I am learning English for my new job.'; document.getElementById('btnSendText').click(); true`);
  await sleep(1500);
  check('typing continues after unavailable mic', await ev(`talk.turns === 2 && talk.busy === false`), await ev(`JSON.stringify({t:talk.turns,b:talk.busy})`));

  // System-recognizer fallback error paths from native codes
  await ev(`document.getElementById('toast').textContent = ''; window.LingoraNative.onListenError(-2); true`);
  await sleep(150);
  check('cancel (-2) gives friendly cancelled message', /cancelled/i.test(await ev(`document.getElementById('toast').textContent`)), await ev(`document.getElementById('toast').textContent`));
  await ev(`window.__nd.listenResult = 'ok'; document.getElementById('toast').textContent = ''; document.getElementById('btnMic').click(); true`);
  await sleep(120);
  await ev(`window.LingoraNative.onListenError(6); true`);
  await sleep(150);
  check('no-speech (6) keeps existing message', /No speech detected/i.test(await ev(`document.getElementById('toast').textContent`)), await ev(`document.getElementById('toast').textContent`));

  check('no page exceptions', events.filter(e => e.startsWith('EXCEPTION')).length === 0, events.join(' || '));
} catch (e) {
  check('test script ran to completion', false, String(e && e.stack || e));
} finally {
  try { ws && ws.close(); } catch (e) {}
  try { chrome.kill('SIGKILL'); } catch (e) {}
}
try { rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}

const passed = results.filter(r => r.ok).length;
console.log(`\n=== NATIVE VOICE BRIDGE: ${passed}/${results.length} passed, ${results.length - passed} failed ===`);
for (const e of events) console.log('EVENT:', e);
process.exit(results.some(r => !r.ok) ? 1 : 0);
