global.window = {};
const fs = require('fs');
const src = fs.readFileSync('build/js_parts/p1.js','utf8') + '\n' + fs.readFileSync('build/js_parts/p2.js','utf8');
const vm = require('vm');
const ctx = { window: {}, console, localStorage: { getItem(){return null;}, setItem(){} }, document: {} };
vm.createContext(ctx);
vm.runInContext(src + '\n;globalThis.__analyze = analyzeSentence; globalThis.__polish = polishSentence;', ctx);
const cases = [
 ['I am agree', 'I agree.'],
 ['I am agree with you', 'I agree with you.'],
 ['He don\'t know', "He doesn't know."],
 ["I didn't went to office yesterday", "I didn't go to the office yesterday."],
 ['myself Pawan', 'My name is Pawan.'],
 ['Myself Pawan', 'My name is Pawan.'],
 ['I am having a doubt', 'I have a question.'],
 ['I am having one doubt', 'I have a question.'],
 ['I reached to office', 'I reached the office.'],
 ['Today I am going office', 'Today I am going to the office.'],
 ['today i am going to office', 'Today I am going to the office.'],
 ['He go to office everyday', 'He goes to the office everyday.'],
 ['She don\'t likes coffee', "She doesn't like coffee."],
 ['I am knowing the answer', 'I know the answer.'],
 ['I can able to speak English', 'I can speak English.'],
 ['Let\'s discuss about the project', "Let's discuss the project."],
 ['Can you repeat again', 'Can you repeat?'],
 ['I have went there', 'I have gone there.'],
 ['They is working', 'They are working.'],
 ['I am go now', 'I am going now.'],
 ['He is engineer', 'He is an engineer.'],
 ['I am student', 'I am a student.'],
 ['One of my friend is here', 'One of my friends is here.'],
 ['Please give me informations', 'Please give me information.'],
 ['Every employees must attend', 'Every employee must attend.'],
 ['I reached to home late', 'I reached home late.'],
 ['I am having a car', 'I have a car.'],
 ['She is good in english', 'She is good at english.'],
 ['i dont know', "I don't know."],
 ['He didn\'t went there', "He didn't go there."],
 ['Did you went to the market', 'Did you go to the market?'],
 ['I belongs to Delhi', 'I belong to Delhi.'],
 ['He is having a doubt', 'He has a question.'],
 ['I didn\'t knew about it', "I didn't know about it."],
 ['She is married with a doctor', 'She is married to a doctor.'],
 ['I returned back yesterday', 'I returned yesterday.'],
 ['Those kind of people', 'That kind of people.'],
 ['I am listening music', 'I am listening to music.'],
 ['He returned back to office', 'He returned to the office.'],
 ['He don\'t went', "He doesn't go."],
];
let fail = 0;
for (const [inp, exp] of cases) {
  const r = ctx.__analyze(inp);
  const ok = r.corrected === exp;
  if (!ok) { fail++; console.log('FAIL', JSON.stringify(inp), '=>', JSON.stringify(r.corrected), 'expected', JSON.stringify(exp), '| issues:', r.issues.map(i=>i.rule)); }
  else if (r.issues.length === 0 && inp !== exp) { console.log('NO-ISSUE', inp, '=>', r.corrected); }
}
// verify every issue has all 5 fields
const r = ctx.__analyze("I didn't went. Today I am going office. Myself Pawan");
for (const i of r.issues) { if (!i.wrong || !i.right || !i.why || !i.hindi || !i.practice) { console.log('INCOMPLETE ISSUE', JSON.stringify(i)); fail++; } }
console.log('issues sample:', JSON.stringify(r.issues.map(i => ({w:i.wrong, r:i.right, why:i.why})), null, 1).slice(0, 900));
console.log(fail === 0 ? 'ALL RULE TESTS PASSED (' + cases.length + ')' : fail + ' FAILURES');
