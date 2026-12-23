import { spawn } from 'node:child_process';
import { rmSync, mkdirSync, writeFileSync } from 'node:fs';

const PAGE = process.argv[2];
const OUT = process.argv[3];
const PORT = 9334;
const PROFILE = '/data/user/0/ai.antigem/files/home/projects/lingora/build/chrome_shot_prof';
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
  await shot('01-auth');
  // Seed a realistic state
  await ev(`(() => {
    const st = defaultState();
    st.user = { name: 'Pawan Kumar', email: 'pawan@example.com', joined: Date.now() - 6 * 86400000 };
    st.onboarded = true; st.assessmentDone = true; st.assessmentScore = 7;
    st.settings.level = 4; st.settings.teacher = 'alex'; st.settings.hindi = true; st.settings.target = 30;
    const days = { 0: 22.5, 1: 31, 2: 18, 3: 35, 4: 12, 5: 27, 6: 9 };
    for (let i = 0; i < 7; i++) st.stats.minutesByDay[shortDay(i)] = days[i];
    st.stats.sessions = 6; st.stats.turns = 23; st.stats.analyzedTurns = 23; st.stats.cleanTurns = 17;
    st.stats.corrections = 9; st.stats.pronAttempts = 3; st.stats.pronScoreSum = 246;
    st.stats.wordsSpoken = 318; st.stats.fillerWords = 9; st.stats.speechSeconds = 168;
    st.plan = { day: today(), done: { vocab: 3.5, conversation: 10, grammar: 3, pronunciation: 4, professional: 2 } };
    st.stats.minutesByDay[today()] = 22.5;
    st.vocab = { v01: 'mastered', v02: 'mastered', v03: 'learning', v04: 'mastered', v09: 'learning', v10: 'mastered', v17: 'learning', v25: 'mastered' };
    const mk = (orig, corr, issues, ts, fb) => ({ id: 'c' + ts, ts, module: fb || 'Job Interview', original: orig, corrected: corr, issues, clean: !issues.length });
    const i1 = { rule: 'aux_past_base', wrong: "didn't went", right: "didn't go", why: "After 'did / didn't / do / does', always use the base form of the verb: 'didn't go', 'did you go' — not 'didn't went'.", hindi: "'Did/didn't' ke baad verb ka base form aata hai — 'didn't go' sahi hai, 'didn't went' nahi.", practice: "I didn't go to the office yesterday." };
    const i2 = { rule: 'going_to_place', wrong: 'going office', right: 'going to the office', why: "Movement towards a place needs 'to', and a specific place usually takes 'the': 'going to the office'.", hindi: "Kisi jagah ki taraf jaane ke liye 'to' lagta hai aur jagah se pehle 'the' — 'going to the office'.", practice: 'Today I am going to the office.' };
    const i3 = { rule: 'myself_intro', wrong: 'myself Pawan', right: 'My name is Pawan', why: "'Myself Pawan' is not standard English. Introduce yourself with 'My name is …' or 'I am …'.", hindi: "Apna parichay dene ke liye 'Myself Pawan' nahi, 'My name is Pawan' ya 'I am Pawan' bolein.", practice: 'Hello, my name is Pawan. Nice to meet you.' };
    st.history.corrections = [
      mk("Today I am going office", "Today I am going to the office.", [i2], Date.now() - 20 * 60000, 'Office Communication'),
      mk("myself Pawan", "My name is Pawan.", [i3], Date.now() - 50 * 60000, 'Job Interview'),
      mk("I didn't went to office yesterday", "I didn't go to the office yesterday.", [i1, { rule: 'reached_place_article', wrong: 'to office', right: 'to the office', why: "Use 'the' before a specific place: 'reached the office', 'reached the station'.", hindi: "Kisi khaas jagah se pehle 'the' lagta hai.", practice: "I didn't go to the office yesterday." }], Date.now() - 90 * 60000, 'Job Interview'),
      { id: 'c4', ts: Date.now() - 86400000, module: 'Free Conversation', original: 'I am working on a new project with my team.', corrected: 'I am working on a new project with my team.', issues: [], clean: true }
    ];
    st.history.pron = [{ id: 'p1', ts: Date.now() - 3600000, target: 'Clear communication is essential for building trust within a team.', spoken: 'clear communication is essential for building trust within a team', accuracy: 89, pronunciationScore: 89, wpm: 128, fluency: 84, score: 87, seconds: 4, level: 4, words: [] }];
    st.history.conversations = [{ id: 'conv1', ts: Date.now() - 7200000, module: 'Job Interview', moduleId: 'interview', teacher: 'alex', turns: 6, corrections: 2, seconds: 540 }];
    localStorage.setItem('lingora_v1', JSON.stringify(st));
    location.reload(); return true;
  })()`);
  await sleep(2200);
  await ev(`(() => {
    window.speak = function(text, opts){ voice.speaking = true; voice._onSpeakEnd = (opts && opts.onEnd) || null; setTimeout(function(){ finishSpeak(); }, 40); };
    window.startListen = function(h){ setTimeout(function(){ if (h && h.onError) h.onError('No speech in screenshot mode','none'); }, 60); return true; };
    return true;
  })()`);
  await ev(`renderHome(); updateTopBar(); true`); await sleep(200);
  await shot('02-home');
  // module picker
  await ev(`openModulePicker(); true`); await sleep(200);
  await shot('03-modules');
  await ev(`openModuleInfo('interview'); true`); await sleep(200);
  await shot('04-module-info');
  await ev(`openTeacherScreenSafe(); true`).catch(() => {});
  await ev(`renderTeacherScreen(); showScreen('scr-teacher'); true`); await sleep(200);
  await shot('05-teacher');
  // talk
  await ev(`startTalk('interview'); true`); await sleep(1000);
  await shot('06-talk-start');
  await ev(`document.getElementById('typeInput').value = "I didn't went to office yesterday and I am having a doubt about the deadline"; document.getElementById('btnSendText').click(); true`);
  await sleep(1300);
  await shot('07-talk-correction');
  await ev(`const el = document.getElementById('screens'); el.scrollTop = el.scrollHeight; true`); await sleep(150);
  await shot('08-talk-repeat');
  await ev(`document.getElementById('typeInput').value = talk.repeat.practice; document.getElementById('btnSendText').click(); true`);
  await sleep(1400);
  await shot('09-talk-next');
  await ev(`document.getElementById('btnEnd').click(); true`); await sleep(300);
  await shot('10-talk-summary');
  await ev(`restoreTalkControls(); renderCorrectionsForShot(); true`).catch(() => {});
  await ev(`openCorrectionsScreen(); true`); await sleep(200);
  await ev(`document.getElementById('corrInput').value = 'He don\\'t know the answer'; document.getElementById('btnCorrAnalyze').click(); true`);
  await sleep(500);
  await shot('11-corrections');
  await ev(`openVocabScreen(); true`); await sleep(200);
  await shot('12-vocab');
  await ev(`openProgressScreen(); true`); await sleep(700);
  await shot('13-progress');
  await ev(`openPronPractice(); true`); await sleep(250);
  await ev(`evaluatePronunciation(pron.sentence, pron.sentence.split(' ').slice(0, -3).join(' '), 3.2); true`); await sleep(400);
  await shot('14-pronunciation');
  await ev(`renderSettings(); showScreen('scr-settings'); true`); await sleep(250);
  await shot('15-settings');
  // dark mode home
  await ev(`applyTheme('dark'); renderHome(); showScreen('scr-home'); true`); await sleep(250);
  await shot('16-home-dark');
  // assessment screen
  await ev(`applyTheme('light'); assess = { idx: 2, correct: 2, locked: false }; renderAssessQuestion(); showScreen('scr-assess'); true`); await sleep(200);
  await ev(`document.querySelectorAll('#assessOpts .quiz-opt')[2].click(); true`); await sleep(120);
  await shot('17-assessment');
  console.log('done');
} catch (e) { console.error('SHOT ERROR', e); process.exitCode = 1; }
finally { try { ws && ws.close(); } catch (e) {} try { chrome.kill('SIGKILL'); } catch (e) {} await sleep(150); process.exit(process.exitCode || 0); }
process.on('unhandledRejection', () => {});
