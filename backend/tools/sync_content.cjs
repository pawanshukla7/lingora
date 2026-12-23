// Regenerates backend/app/content.py from the Android app's content source.
// Run from the lingora/ project root:  node backend/tools/sync_content.cjs
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..', '..');
const src = fs.readFileSync(path.join(root, 'build/js_parts/p3.js'), 'utf8');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(src + '; globalThis.__x = {VOCAB, MODULES, PRON_SENTENCES, FILLER_WORDS, LEVEL_TIPS};', ctx);
const { VOCAB, MODULES, PRON_SENTENCES, FILLER_WORDS, LEVEL_TIPS } = ctx.__x;
const tips = {};
for (const k of Object.keys(LEVEL_TIPS)) tips[Number(k)] = LEVEL_TIPS[k];

function lit(v, ind) {
  ind = ind || '';
  if (Array.isArray(v)) {
    if (!v.length) return '[]';
    if (v.every(x => typeof x !== 'object' || x === null)) return '[' + v.map(x => JSON.stringify(x)).join(', ') + ']';
    return '[\n' + v.map(x => ind + '  ' + lit(x, ind + '  ')).join(',\n') + '\n' + ind + ']';
  }
  if (v && typeof v === 'object') {
    const keys = Object.keys(v);
    if (!keys.length) return '{}';
    return '{\n' + keys.map(k => ind + '  ' + JSON.stringify(k) + ': ' + lit(v[k], ind + '  ')).join(',\n') + '\n' + ind + '}';
  }
  return JSON.stringify(v);
}

const out = '"""Static learning content shared with the Android app (auto-generated from\n' +
  'build/js_parts/p3.js by backend/tools/sync_content.cjs; keep in sync when app content changes).\n"""\n\n' +
  'VOCAB = ' + lit(VOCAB) + '\n\n' +
  'MODULES = ' + lit(MODULES) + '\n\n' +
  'PRON_SENTENCES = ' + lit(PRON_SENTENCES) + '\n\n' +
  'FILLER_WORDS = ' + lit(FILLER_WORDS) + '\n\n' +
  'LEVEL_TIPS = ' + lit(tips) + '\n';

fs.writeFileSync(path.join(root, 'backend/app/content.py'), out);
console.log('content.py written:', out.length, 'bytes; vocab', VOCAB.length, 'modules', MODULES.length, 'levels', Object.keys(tips).length);
