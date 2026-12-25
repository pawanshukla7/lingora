
/* ============================================================================
   GRAMMAR CORRECTION ENGINE (rule-based, on-device)
   Each rule: { id, re, fix(match, groups, offset, full) -> replacement|null,
                why, hindi, practice }
   ============================================================================ */
const IRREGULAR_BASE = {
  went: 'go', saw: 'see', ate: 'eat', took: 'take', gave: 'give', came: 'come', did: 'do',
  made: 'make', wrote: 'write', spoke: 'speak', got: 'get', had: 'have', told: 'tell',
  thought: 'think', bought: 'buy', brought: 'bring', knew: 'know', felt: 'feel', found: 'find',
  left: 'leave', met: 'meet', ran: 'run', said: 'say', sat: 'sit', slept: 'sleep', stood: 'stand',
  won: 'win', drank: 'drink', began: 'begin', broke: 'break', chose: 'choose', drove: 'drive',
  fell: 'fall', flew: 'fly', forgot: 'forget', grew: 'grow', hid: 'hide', rode: 'ride',
  rose: 'rise', sang: 'sing', swam: 'swim', threw: 'throw', wore: 'wear', drew: 'draw',
  paid: 'pay', sent: 'send', spent: 'spend', built: 'build', caught: 'catch', taught: 'teach',
  understood: 'understand', lost: 'lose', put: 'put', cut: 'cut', read: 'read', heard: 'hear',
  held: 'hold', kept: 'keep', meant: 'mean', sold: 'sell', shook: 'shake', shot: 'shoot',
  shut: 'shut', struck: 'strike', swept: 'sweep', swore: 'swear', tore: 'tear', woke: 'wake'
};
const PAST_PART = {
  went: 'gone', saw: 'seen', ate: 'eaten', took: 'taken', gave: 'given', came: 'come',
  did: 'done', wrote: 'written', spoke: 'spoken', got: 'got', knew: 'known', ran: 'run',
  drank: 'drunk', began: 'begun', broke: 'broken', chose: 'chosen', drove: 'driven',
  fell: 'fallen', flew: 'flown', forgot: 'forgotten', grew: 'grown', hid: 'hidden',
  rode: 'ridden', rose: 'risen', sang: 'sung', swam: 'swum', threw: 'thrown', wore: 'worn',
  drew: 'drawn', shook: 'shaken', swore: 'sworn', tore: 'torn', woke: 'woken'
};
const THIRD_PERSON = {
  go: 'goes', do: 'does', have: 'has', be: 'is', say: 'says', try: 'tries', study: 'studies',
  carry: 'carries', fly: 'flies', watch: 'watches', wash: 'washes', catch: 'catches',
  teach: 'teaches', finish: 'finishes', fix: 'fixes', miss: 'misses', play: 'plays'
};
const THIRD_TO_BASE = {
  goes: 'go', does: 'do', has: 'have', is: 'be', says: 'say', tries: 'try', studies: 'study',
  carries: 'carry', flies: 'fly', watches: 'watch', washes: 'wash', catches: 'catch',
  teaches: 'teach', finishes: 'finish', fixes: 'fix', misses: 'miss', plays: 'play'
};
const ING_FORM = {
  come: 'coming', make: 'making', take: 'taking', write: 'writing', run: 'running',
  sit: 'sitting', swim: 'swimming', get: 'getting', begin: 'beginning', stop: 'stopping',
  put: 'putting', lie: 'lying', die: 'dying', live: 'living', use: 'using', drive: 'driving',
  have: 'having', practice: 'practicing', see: 'seeing', agree: 'agreeing', study: 'studying',
  play: 'playing', drink: 'drinking', eat: 'eating', wait: 'waiting', help: 'helping',
  open: 'opening', close: 'closing', start: 'starting', finish: 'finishing', call: 'calling',
  visit: 'visiting', meet: 'meeting', pay: 'paying', buy: 'buying', send: 'sending',
  work: 'working', speak: 'speaking', read: 'reading', learn: 'learning', watch: 'watching',
  listen: 'listening', talk: 'talking', walk: 'walking', go: 'going', do: 'doing',
  cook: 'cooking', sleep: 'sleeping', stay: 'staying', travel: 'traveling'
};
const STATIVE_CONTINUOUS = {
  knowing: 'know', understanding: 'understand', believing: 'believe', wanting: 'want',
  needing: 'need', liking: 'like', preferring: 'prefer', remembering: 'remember',
  forgetting: 'forget', meaning: 'mean', seeming: 'seem', realizing: 'realize',
  realising: 'realise', hating: 'hate', loving: 'love'
};
function thirdPerson(w) {
  const lw = w.toLowerCase();
  if (THIRD_PERSON[lw]) return THIRD_PERSON[lw];
  if (/(s|x|z|ch|sh|o)$/.test(lw)) return lw + 'es';
  if (/[^aeiou]y$/.test(lw)) return lw.slice(0, -1) + 'ies';
  return lw + 's';
}
function ingForm(w) {
  const lw = w.toLowerCase();
  if (ING_FORM[lw]) return ING_FORM[lw];
  if (/e$/.test(lw) && !/ee$/.test(lw)) return lw.slice(0, -1) + 'ing';
  return lw + 'ing';
}
function capLike(src, repl) {
  if (!repl) return repl;
  if (src && /^[A-Z]/.test(src)) return repl.charAt(0).toUpperCase() + repl.slice(1);
  return repl;
}
function titleWords(s) {
  return String(s).split(/\s+/).map(w => w ? w.charAt(0).toUpperCase() + w.slice(1) : w).join(' ');
}
function articleFor(word) {
  const w = String(word).toLowerCase();
  if (/^(uni|use|usu|eu|one|once)/.test(w)) return 'a';
  if (/^(hour|honest|honour|honor|heir)/.test(w)) return 'an';
  return /^[aeiou]/.test(w) ? 'an' : 'a';
}
function pluralizeNoun(n) {
  const w = n.toLowerCase();
  if (/[^aeiou]y$/.test(w)) return n.slice(0, -1) + 'ies';
  if (/(s|x|z|ch|sh)$/.test(w)) return n + 'es';
  return n + 's';
}
const MYSELF_STOP = new Set(['included', 'too', 'also', 'alone', 'and', 'or', 'to', 'for', 'with', 'because', 'since', 'as', 'if', 'when', 'at', 'on', 'in', 'is', 'was', 'am', 'are', 'have', 'has', 'had', 'will', 'can', 'could', 'should', 'would', "don't", "didn't", 'do', 'does', 'did', 'not', 'never', 'always', 'sometimes', 'really', 'very', 'so', 'but', 'yet', 'just', 'only', 'even', 'more', 'most', 'all', 'both', 'each', 'every', 'either', 'neither', 'no', 'none', 'myself', 'yourself', 'himself', 'herself', 'ourselves', 'themselves']);
const PLACES_WITH_THE = ['office', 'market', 'school', 'college', 'temple', 'hospital', 'gym', 'bank', 'station', 'airport', 'hotel'];
const PLACES_NO_THE = ['home', 'work', 'city', 'village'];

const GRAMMAR_RULES = [
  {
    id: 'contractions',
    re: /\b(dont|doesnt|didnt|cant|wont|isnt|arent|wasnt|werent|havent|hasnt|couldnt|shouldnt|wouldnt|mustnt|im|ive|youre|theyre|weve|thats|whats|hes|shes)\b/gi,
    fix: (m, g) => ({ dont: "don't", doesnt: "doesn't", didnt: "didn't", cant: "can't", wont: "won't", isnt: "isn't", arent: "aren't", wasnt: "wasn't", werent: "weren't", havent: "haven't", hasnt: "hasn't", couldnt: "couldn't", shouldnt: "shouldn't", wouldnt: "wouldn't", mustnt: "mustn't", im: "I'm", ive: "I've", youre: "you're", theyre: "they're", weve: "we've", thats: "that's", whats: "what's", hes: "he's", shes: "she's" })[g[0].toLowerCase()],
    why: "Use an apostrophe in short forms (contractions): don't, doesn't, didn't, can't, I'm, that's.",
    hindi: "Short forms mein apostrophe lagta hai — 'don't', 'didn't', 'can't', 'I'm'.",
    practice: "I don't know the answer, but I'm ready to learn."
  },
  {
    id: 'having_doubt_3rd',
    re: /\b(he|she|it)\s+is\s+having\s+(?:a\s+|one\s+|some\s+|any\s+)?doubt(s?)\b/gi,
    fix: (m, g) => g[0] + (g[1] ? ' has questions' : ' has a question'),
    why: "Say 'He/She has a question' (not 'is having a doubt') — use 'has' for possession and 'question' for asking something.",
    hindi: "He/She ke liye 'He has a question' bolein — 'is having a doubt' nahi.",
    practice: 'She has a question about the new process.'
  },
  {
    id: 'agree_verb',
    re: /\b(i|we|they|you|he|she)\s+(?:am|is|are)\s+agree\b/gi,
    fix: (m, g) => g[0] + ' agree',
    why: "'Agree' is a verb by itself. Do not put 'am/is/are' before it — say 'I agree', not 'I am agree'.",
    hindi: "'Agree' khud ek verb hai, isliye iske pehle 'am/is/are' nahi lagta — 'I agree' sahi hai.",
    practice: 'I agree with your point.'
  },
  {
    id: 'agree_negative',
    re: /\b(i|we|they|you|he|she)\s+(?:am|is|are)\s+not\s+agree\b/gi,
    fix: (m, g) => /^(he|she)$/i.test(g[0]) ? g[0] + ' does not agree' : g[0] + ' do not agree',
    why: "'Agree' is a verb: make the negative with 'do/does not agree' — 'I do not agree'.",
    hindi: "Negative banane ke liye 'do/does not agree' use karein — 'I do not agree'.",
    practice: 'I do not agree with that decision.'
  },
  {
    id: 'having_doubt',
    re: /\b(i|we|they|you)\s+(?:am|are)\s+having\s+(?:a\s+|one\s+|some\s+|any\s+)?doubt(s?)\b/gi,
    fix: (m, g) => g[0] + (g[1] ? ' have questions' : ' have a question'),
    why: "In everyday English, say 'I have a question' (not 'I am having a doubt'). Use 'have' for possession and 'question' for asking something.",
    hindi: "'I am having a doubt' ki jagah 'I have a question' bolein — 'doubt' sunne mein ajeeb lagta hai aur 'have' simple present mein aata hai.",
    practice: 'Excuse me, I have a question.'
  },
  {
    id: 'have_doubt',
    re: /\b(have|has)\s+(?:a\s+|one\s+|some\s+|any\s+)?doubt(s?)\b/gi,
    fix: (m, g) => g[0] + (g[1] ? ' questions' : ' a question'),
    why: "Say 'have a question' instead of 'have a doubt' — it sounds more natural in standard English.",
    hindi: "'Doubt' ki jagah 'question' zyada natural hai — 'I have a question'.",
    practice: 'I have a question about the report.'
  },
  {
    id: 'having_possession',
    re: /\b(i|we|they|you)\s+(?:am|are)\s+having\s+(a|an|the|my|your|our|their|this|that|some|many|two|three|four|five|\d+)\b/gi,
    fix: (m, g) => g[0] + ' have ' + g[1],
    why: "For possession or states, use 'have/has', not 'am/is/are having': 'I have a car', 'I have a question'.",
    hindi: "Kisi cheez ke maalik hone ke liye 'have/has' use karein, 'am/is/are having' nahi — 'I have a car'.",
    practice: 'I have a meeting at ten o’clock.'
  },
  {
    id: 'having_possession_3rd',
    re: /\b(he|she|it)\s+is\s+having\s+(a|an|the|his|her|its|this|that|some|many|two|three|four|five|\d+)\b/gi,
    fix: (m, g) => g[0] + ' has ' + g[1],
    why: "For possession, use 'has' with he/she/it: 'He has a car', not 'He is having a car'.",
    hindi: "He/She/It ke liye possession mein 'has' use hota hai — 'He has a car'.",
    practice: 'She has a lot of experience in sales.'
  },
  {
    id: 'myself_intro',
    re: /\bmyself\s+([a-z][a-zA-Z]+(?:\s+[a-z][a-zA-Z]+)?)\b/gi,
    fix: (m, g) => {
      const name = g[0];
      const first = name.split(/\s+/)[0].toLowerCase();
      if (MYSELF_STOP.has(first) || MYSELF_STOP.has(name.toLowerCase())) return null;
      return 'My name is ' + titleWords(name);
    },
    why: "'Myself Pawan' is not standard English. Introduce yourself with 'My name is …' or 'I am …'.",
    hindi: "Apna parichay dene ke liye 'Myself Pawan' nahi, 'My name is Pawan' ya 'I am Pawan' bolein.",
    practice: 'Hello, my name is Pawan. Nice to meet you.'
  },
  {
    id: 'reached_to',
    re: /\b(reach(?:ed|es|ing)?)\s+to\s+(home|office|work|school|college|station|airport|hotel|market|hospital|temple|bank|gym|city|village)\b/gi,
    fix: (m, g) => {
      const verb = g[0], place = g[1].toLowerCase();
      return PLACES_WITH_THE.includes(place) ? verb + ' the ' + place : verb + ' ' + place;
    },
    why: "'Reach' is a transitive verb — do not add 'to' after it: 'reach the office', 'reach home'.",
    hindi: "'Reach' ke baad 'to' nahi lagta — 'reached the office' ya 'reached home' sahi hai.",
    practice: 'I reached the office at nine o’clock.'
  },
  {
    id: 'reached_place_article',
    re: /\b(reach(?:ed|es|ing)?)\s+(office|market|school|college|temple|hospital|gym|bank|station|airport|hotel)\b/gi,
    fix: (m, g) => g[0] + ' the ' + g[1].toLowerCase(),
    why: "Use 'the' before a specific place: 'reached the office', 'reached the station'.",
    hindi: "Kisi khaas jagah se pehle 'the' lagta hai — 'reached the office'.",
    practice: 'We reached the station before the train arrived.'
  },
  {
    id: 'to_home',
    re: /\b(go|going|goes|went|come|coming|comes|came|get|getting|got|back|return|returned|walk|walking|walked)\s+to\s+home\b/gi,
    fix: (m, g) => g[0] + ' home',
    why: "'Home' does not take 'to' after verbs of movement: 'go home', 'come home', 'get home'.",
    hindi: "'Home' ke pehle 'to' nahi lagta — 'go home', 'come home' sahi hai.",
    practice: 'I usually go home at six o’clock.'
  },
  {
    id: 'he_dont',
    re: /\b(he|she|it|this|that|everyone|everybody|someone|somebody|nobody)\s+don'?t\b/gi,
    fix: (m, g) => g[0] + " doesn't",
    why: "With he/she/it (and singular subjects), use 'doesn't', not 'don't': 'He doesn't know'.",
    hindi: "He/She/It ke saath 'doesn't' lagta hai, 'don't' nahi — 'He doesn't know'.",
    practice: "He doesn't know the answer yet."
  },
  {
    id: 'he_do_not',
    re: /\b(he|she|it)\s+do\s+not\b/gi,
    fix: (m, g) => g[0] + ' does not',
    why: "With he/she/it, use 'does not' (doesn't), not 'do not'.",
    hindi: "He/She/It ke saath 'does not' aata hai, 'do not' nahi.",
    practice: "She does not work on Saturdays."
  },
  {
    id: 'aux_past_base',
    re: /\b(didn'?t|did\s+not|did|doesn'?t|does\s+not|does|don'?t|do\s+not|do)\s+((?:you|he|she|it|we|they|i|pawan|[a-z]+)\s+)?(went|saw|ate|took|gave|came|made|wrote|spoke|got|had|told|thought|bought|brought|knew|felt|found|left|met|ran|said|sat|slept|stood|won|did|drank|began|broke|chose|drove|fell|flew|forgot|grew|hid|rode|rose|sang|swam|threw|wore|drew|paid|sent|spent|built|caught|taught|understood|lost|put|cut|read|heard|held|kept|meant|sold|shook|shot|shut|struck|swept|swore|tore|woke)\b/gi,
    fix: (m, g) => {
      const base = IRREGULAR_BASE[g[2].toLowerCase()] || g[2].toLowerCase();
      return g[0] + ' ' + (g[1] || '') + base;
    },
    why: "After 'did / didn't / do / does', always use the base form of the verb: 'didn't go', 'did you go' — not 'didn't went'.",
    hindi: "'Did/didn't' ke baad verb ka base form aata hai — 'didn't go' sahi hai, 'didn't went' nahi.",
    practice: "I didn't go to the office yesterday."
  },
  {
    id: 'does_third_base',
    re: /\b(doesn'?t|does\s+not|does)\s+((?:he|she|it|we|they|you|i|[a-z]+)\s+)?(goes|does|has|knows|wants|needs|likes|works|comes|takes|makes|gets|gives|plays|studies|watches|speaks|writes|reads|eats|drinks|walks|talks|looks|feels|thinks|says|tells|helps|tries|buys|pays|sends|meets|drives|uses|opens|closes|starts|finishes|calls|visits|lives|sleeps|runs|sits|stands)\b/gi,
    fix: (m, g) => {
      const w = g[2].toLowerCase();
      const base = THIRD_TO_BASE[w] || (w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.endsWith('es') && /(s|x|z|ch|sh|o)es$/.test(w) ? w.slice(0, -2) : w.replace(/s$/, ''));
      return g[0] + ' ' + (g[1] || '') + base;
    },
    why: "After 'does / doesn't', use the base verb without -s: 'doesn't know', 'does she go' — not 'doesn't knows'.",
    hindi: "'Does/doesn't' ke baad verb se '-s' hat jata hai — 'doesn't know' sahi hai.",
    practice: "She doesn't like cold coffee."
  },
  {
    id: 'perfect_participle',
    re: /\b(have|has|had|haven'?t|hasn'?t|hadn'?t)\s+(went|saw|ate|took|gave|came|did|wrote|spoke|got|knew|ran|drank|began|broke|chose|drove|fell|flew|forgot|grew|hid|rode|rose|sang|swam|threw|wore|drew|shook|swore|tore|woke)\b/gi,
    fix: (m, g) => g[0] + ' ' + (PAST_PART[g[1].toLowerCase()] || g[1]),
    why: "With have/has/had (present perfect), use the past participle: 'have gone', 'has written' — not 'have went'.",
    hindi: "Have/has/had ke baad verb ka past participle (third form) aata hai — 'have gone', 'have eaten'.",
    practice: 'I have gone to the office already.'
  },
  {
    id: 'stative_continuous',
    re: /\b(i|we|they|you|he|she)\s+(?:am|is|are)\s+(knowing|understanding|believing|wanting|needing|liking|preferring|remembering|forgetting|meaning|seeming|realizing|realising|hating|loving)\b/gi,
    fix: (m, g) => g[0] + ' ' + (STATIVE_CONTINUOUS[g[1].toLowerCase()] || g[1]),
    why: "State verbs (know, understand, want, like…) are not used in the continuous form. Say 'I know', not 'I am knowing'.",
    hindi: "'Know, understand, want' jaise state verbs ka -ing form nahi hota — 'I know' sahi hai, 'I am knowing' nahi.",
    practice: 'I understand your point completely.'
  },
  {
    id: 'missing_ing',
    re: /\b(am|is|are|was|were|i'?m|he'?s|she'?s|it'?s|we'?re|they'?re)\s+(go|come|do|make|take|eat|work|study|play|watch|speak|write|read|learn|practice|practise|wait|talk|walk|run|sit|stand|sleep|drink|buy|pay|send|meet|drive|use|open|close|start|finish|call|visit|live|help|try|enjoy|listen|travel|stay|cook|swim)\b/gi,
    fix: (m, g) => g[0] + ' ' + ingForm(g[1]),
    why: "After am/is/are, use the -ing form for actions happening now: 'I am going', not 'I am go'.",
    hindi: "Am/is/are ke baad verb mein '-ing' lagta hai — 'I am going', 'She is working'.",
    practice: 'I am going to the office now.'
  },
  {
    id: 'return_back',
    re: /\b(return(?:ed|s|ing)?)\s+back\b/gi,
    fix: (m, g) => g[0],
    why: "'Return' already means 'go back' — 'return back' is redundant. Say 'return to the office' or 'come back'.",
    hindi: "'Return' mein hi 'wapas' ka matlab hai — 'return to the office' ya 'come back' bolein.",
    practice: 'I will return to the office after lunch.'
  },
  {
    id: 'going_to_place',
    re: /\b(going|go|goes|went|come|coming|came|walk|walking|walked|rush|rushing|rushed|head|heading|headed|travel|traveling|travelling|drive|driving|drove|return|returns|returning|returned|get|getting|got)\s+(?:(to)\s+)?(office|market|school|college|temple|hospital|gym|bank|station|airport|hotel)\b/gi,
    fix: (m, g) => g[0] + ' to the ' + g[2].toLowerCase(),
    why: "Movement towards a place needs 'to', and a specific place usually takes 'the': 'going to the office', 'went to the station'.",
    hindi: "Kisi jagah ki taraf jaane ke liye 'to' lagta hai aur jagah se pehle 'the' — 'going to the office'.",
    practice: 'Today I am going to the office.'
  },
  {
    id: 'can_able',
    re: /\b(can|could|cannot|can'?t|couldn'?t)\s+(?:be\s+)?able\s+to\b/gi,
    fix: (m, g) => g[0],
    why: "'Can' already means 'be able to'. Use one, not both: 'I can swim', not 'I can able to swim'.",
    hindi: "'Can' ka matlab hi 'able to' hota hai — dono ek saath nahi: 'I can speak English'.",
    practice: 'I can speak English confidently.'
  },
  {
    id: 'i_with_s_verb',
    re: /\b(i|we|they|you)\s+(belongs|works|goes|comes|likes|wants|needs|knows|thinks|lives|speaks|writes|reads|plays|studies|watches|talks|walks|runs|sits|stands|takes|makes|gets|gives|does|has|feels|looks|tries|helps|manages|handles|leads|uses|sends|meets)\b/gi,
    fix: (m, g) => {
      const w = g[1].toLowerCase();
      const base = THIRD_TO_BASE[w] || (w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.endsWith('oes') ? w.slice(0, -2) : w.replace(/s$/, ''));
      return g[0] + ' ' + base;
    },
    why: "With I/we/they/you, use the base verb without -s: 'I belong', 'they work' — not 'I belongs'.",
    hindi: "I/we/they/you ke saath verb mein -s nahi lagta — 'I work', 'They go'.",
    practice: 'I work in an IT company in Bengaluru.'
  },
  {
    id: 'he_base_verb',
    re: /\b(he|she|it)\s+(go|come|work|like|want|need|know|think|play|study|live|speak|write|read|watch|teach|help|make|take|get|give|say|tell|eat|drink|walk|talk|look|feel|love|open|close|start|finish|call|visit|buy|pay|send|meet|drive|use|try|ask|answer|enjoy|carry|fly|stay|wake|wash|catch|bring|build|sleep|run|sit|stand|manage|handle|lead|present|support|explain|suggest|recommend|prepare|report|do)\b/gi,
    fix: (m, g, offset, full) => {
      const prefix = full.slice(0, offset);
      if (/(?:\b(?:do|does|did|will|would|can|could|should|may|might|must|shall|let|to|not|don't|doesn't|didn't|won't|can't|couldn't|shouldn't|wouldn't|mustn't|if|when|till|until|unless|wish)\s*)$/i.test(prefix)) return null;
      return g[0] + ' ' + thirdPerson(g[1]);
    },
    why: "With he/she/it in the present simple, add -s/-es to the verb: 'he goes', 'she works'.",
    hindi: "He/She/It ke saath present simple mein verb mein -s/-es lagta hai — 'He goes', 'She works'.",
    practice: 'He works hard and never gives up.'
  },
  {
    id: 'subject_is_are',
    re: /\b(i)\s+(?:is|are)\b/gi,
    fix: (m, g) => g[0] + ' am',
    why: "Use 'am' with I: 'I am ready', 'I am a student'.",
    hindi: "I ke saath hamesha 'am' aata hai — 'I am ready'.",
    practice: 'I am ready for the interview.'
  },
  {
    id: 'plural_is',
    re: /\b(we|they|you)\s+is\b/gi,
    fix: (m, g) => g[0] + ' are',
    why: "Match the verb with the subject: we/they/you → are, he/she/it → is, I → am.",
    hindi: "Subject ke hisaab se verb lagayein: we/they/you → are; he/she/it → is; I → am.",
    practice: 'They are working on the new project.'
  },
  {
    id: 'singular_are',
    re: /\b(he|she|it)\s+are\b/gi,
    fix: (m, g) => g[0] + ' is',
    why: "Match the verb with the subject: he/she/it → is; we/they/you → are.",
    hindi: "He/She/It ke saath 'is' lagta hai, 'are' nahi.",
    practice: 'She is our new team lead.'
  },
  {
    id: 'profession_article',
    re: /\b(am|is|are|was|were)\s+(student|engineer|doctor|teacher|manager|developer|designer|accountant|nurse|lawyer|scientist|driver|farmer|businessman|businesswoman|entrepreneur|chef|artist|writer|singer|actor|employee|worker|consultant|analyst|architect|professor|officer|clerk|salesman|saleswoman)\b/gi,
    fix: (m, g) => g[0] + ' ' + articleFor(g[1]) + ' ' + g[1].toLowerCase(),
    why: "Singular jobs and roles need 'a/an': 'I am a student', 'She is an engineer'.",
    hindi: "Singular profession ke pehle 'a/an' lagta hai — 'I am a software engineer', 'She is an engineer'.",
    practice: 'I am a software engineer in a product company.'
  },
  {
    id: 'discuss_about',
    re: /\b(discuss(?:ed|es|ing)?)\s+about\b/gi,
    fix: (m, g) => g[0],
    why: "'Discuss' already means 'talk about' — do not add 'about': 'discuss the plan', not 'discuss about the plan'.",
    hindi: "'Discuss' ke baad 'about' nahi lagta — 'Let's discuss the project' sahi hai.",
    practice: "Let's discuss the project timeline."
  },
  {
    id: 'repeat_again',
    re: /\b(repeat(?:ed|s|ing)?)\s+(?:it\s+)?again\b/gi,
    fix: (m, g) => g[0],
    why: "'Repeat' already means 'do or say again', so 'again' is unnecessary: 'Could you repeat that?'",
    hindi: "'Repeat' ka matlab hi 'again' hota hai — 'Could you please repeat that?' bolein.",
    practice: 'Could you please repeat that a little slower?'
  },
  {
    id: 'double_comparative',
    re: /\b(?:more\s+(better|worse|bigger|smaller|faster|slower|higher|lower|easier|harder)|most\s+(best|worst|biggest|smallest|fastest|slowest|highest|lowest|easiest|hardest))\b/gi,
    fix: (m, g) => g[0],
    why: "Don't use 'more/most' with a comparative or superlative form: say 'better' or 'the best'.",
    hindi: "'More better' ya 'most best' galat hai — sirf 'better' ya 'the best' bolein.",
    practice: 'This plan is better than the old one.'
  },
  {
    id: 'one_of_plural',
    re: /\b(one|none|each|every)\s+of\s+(my|our|your|his|her|their)\s+(friend|colleague|brother|sister|teacher|student|manager|team\s+member|customer|client|relative|cousin|neighbour|neighbor|employee|boss)\b/gi,
    fix: (m, g) => g[0] + ' of ' + g[1] + ' ' + pluralizeNoun(g[2]),
    why: "'One of' is followed by a plural noun: 'one of my friends', 'one of our clients'.",
    hindi: "'One of' ke baad noun plural hota hai — 'one of my friends'.",
    practice: 'One of my friends works at that company.'
  },
  {
    id: 'uncountable_plural',
    re: /\b(informations|advices|equipments|furnitures|knowledges|softwares|luggages|homeworks|trainings|feedbacks|staffs|traffics|weathers)\b/gi,
    fix: (m, g) => ({ informations: 'information', advices: 'advice', equipments: 'equipment', furnitures: 'furniture', knowledges: 'knowledge', softwares: 'software', luggages: 'luggage', homeworks: 'homework', trainings: 'training', feedbacks: 'feedback', staffs: 'staff', traffics: 'traffic', weathers: 'weather' })[g[0].toLowerCase()],
    why: "This noun is uncountable in English and has no plural -s: 'information', 'advice', 'equipment', 'homework'.",
    hindi: "Ye uncountable nouns hain — inme '-s' nahi lagta: 'information', 'advice', 'equipment'.",
    practice: 'Thank you for sharing this useful information.'
  },
  {
    id: 'each_every_plural',
    re: /\b(each|every)\s+(students|employees|customers|people|members|friends|workers|children|managers|clients)\b/gi,
    fix: (m, g) => g[0] + ' ' + ({ students: 'student', employees: 'employee', customers: 'customer', people: 'person', members: 'member', friends: 'friend', workers: 'worker', children: 'child', managers: 'manager', clients: 'client' })[g[1].toLowerCase()],
    why: "'Each / every' is followed by a singular noun: 'every student', 'each employee'.",
    hindi: "'Each/every' ke baad noun singular aata hai — 'every employee'.",
    practice: 'Every employee must attend the meeting.'
  },
  {
    id: 'these_kind_of',
    re: /\b(these|those)\s+kind\s+of\b/gi,
    fix: (m, g) => (/^these$/i.test(g[0]) ? 'this' : 'that') + ' kind of',
    why: "Use 'this/that kind of' (singular) or 'these/those kinds of' (plural), not 'these kind of'.",
    hindi: "'These kind of' ki jagah 'this kind of' ya 'these kinds of' bolein.",
    practice: 'I enjoy this kind of challenging work.'
  },
  {
    id: 'listen_to',
    re: /\b(listen(?:ed|s|ing)?)\s+(music|songs|radio|me|him|her|them|us|the\s+(?:teacher|speaker|audio|recording|news|podcast))\b/gi,
    fix: (m, g) => g[0] + ' to ' + g[1],
    why: "'Listen' needs 'to' before the object: 'listen to music', 'listen to me'.",
    hindi: "'Listen' ke baad 'to' lagta hai — 'listen to music', 'listen to me'.",
    practice: 'I listen to English podcasts every morning.'
  },
  {
    id: 'good_in',
    re: /\b(good|better|best|bad|weak|excellent|brilliant)\s+in\s+(english|maths?|mathematics|science|speaking|writing|communication|coding|programming|sports|teamwork|time\s+management|grammar|vocabulary|presentations?)\b/gi,
    fix: (m, g) => g[0] + ' at ' + g[1],
    why: "Use 'good at' for skills and subjects: 'good at English', 'good at speaking'.",
    hindi: "Skills ke liye 'good at' bolte hain — 'good at English', 'good at coding'.",
    practice: 'She is good at explaining complex ideas.'
  },
  {
    id: 'married_with',
    re: /\b(married|marry)\s+with\b/gi,
    fix: (m, g) => g[0] + ' to',
    why: "'Marry' and 'married' take 'to': 'She is married to an engineer'.",
    hindi: "'Married' ke baad 'to' lagta hai — 'married to'.",
    practice: 'She is married to an engineer.'
  },
  {
    id: 'is_depends',
    re: /\b(is|are)\s+(depends|means|includes|requires|needs|matters)\b/gi,
    fix: (m, g) => g[1].toLowerCase(),
    why: "Do not use 'is/are' before a main verb: 'It depends on the client', not 'It is depends on the client'.",
    hindi: "Main verb se pehle 'is/are' nahi lagta — 'It depends on the situation' sahi hai.",
    practice: 'It depends on the client’s feedback.'
  },
  {
    id: 'good_name',
    re: /\b(what\s+is\s+your|may\s+i\s+know\s+your)\s+good\s+name\b/gi,
    fix: (m, g) => g[0] + ' name',
    why: "'Good name' is Indian-English usage. Standard English is simply 'What is your name?' or 'May I ask your name?'",
    hindi: "'Good name' ki jagah simple 'What is your name?' ya 'May I ask your name?' bolein.",
    practice: 'What is your name, please?'
  }
];

/** Polish capitalization, 'I', spacing and end punctuation without logging issues. */
function polishSentence(text) {
  let s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s) return s;
  s = s.replace(/\bi\b/g, 'I');
  s = s.replace(/\bi('m|'ve|'ll|'d|’m|’ve|’ll|’d)\b/gi, m => 'I' + m.slice(1));
  s = s.replace(/\s+([,.!?;:])/g, '$1');
  s = s.replace(/([,.!?;:])(?=[^\s\d"”’)\]])/g, '$1 ');
  s = s.replace(/\s+/g, ' ').trim();
  // capitalize sentence starts
  s = s.replace(/(^|[.!?]\s+)([a-z])/g, (m, p, c) => p + c.toUpperCase());
  // standalone lowercase 'i' again after capitals
  s = s.replace(/\bi\b/g, 'I');
  if (!/[.!?…"'”’)]$/.test(s)) {
    const qStart = /^(what|where|when|why|who|whom|whose|which|how|do|does|did|can|could|would|will|shall|should|may|might|must|is|are|was|were)\b/i.test(s)
      || /^(have|has|had)\s+(you|we|they|he|she|it|i)\b/i.test(s);
    s += qStart ? '?' : '.';
  }
  return s;
}

function applyRule(rule, text, issues) {
  return text.replace(rule.re, function (match) {
    const args = Array.prototype.slice.call(arguments, 1);
    const offset = args[args.length - 2];
    const full = args[args.length - 1];
    const groups = args.slice(0, args.length - 2);
    let replacement;
    try { replacement = rule.fix(match, groups, offset, full); } catch (e) { console.warn('rule failed', rule.id, e); return match; }
    if (replacement == null) return match;
    replacement = capLike(match, replacement);
    if (replacement === match) return match;
    issues.push({ rule: rule.id, wrong: match, right: replacement, why: rule.why, hindi: rule.hindi, practice: rule.practice });
    return replacement;
  });
}

/** Analyze one sentence/utterance. Returns { original, corrected, issues, changed }. */
function analyzeSentence(raw) {
  const original = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!original) return { original: '', corrected: '', issues: [], changed: false };
  let working = original;
  const issues = [];
  for (let i = 0; i < GRAMMAR_RULES.length; i++) {
    working = applyRule(GRAMMAR_RULES[i], working, issues);
  }
  working = polishSentence(working);
  return { original, corrected: working, issues, changed: issues.length > 0 };
}

/** Corrected text without logging (used for polishing teacher/prompt text). */
function safeCorrect(text) {
  try {
    let w = String(text || '');
    for (let i = 0; i < GRAMMAR_RULES.length; i++) w = w.replace(GRAMMAR_RULES[i].re, function (match) {
      const args = Array.prototype.slice.call(arguments, 1);
      const groups = args.slice(0, args.length - 2);
      const offset = args[args.length - 2], full = args[args.length - 1];
      let r; try { r = GRAMMAR_RULES[i].fix(match, groups, offset, full); } catch (e) { return match; }
      if (r == null || r === match) return match;
      return capLike(match, r);
    });
    return polishSentence(w);
  } catch (e) { return text; }
}

function logCorrection(record) {
  const st = state();
  if (record && record.issues && record.issues.length) st.stats.corrections++;
  st.history.corrections.unshift(record);
  if (st.history.corrections.length > 250) st.history.corrections.length = 250;
  saveState();
}

/** HTML for a full correction card (Original / Correct / What Was Wrong / Explanation / Practice). */
function correctionCardHTML(rec, opts = {}) {
  const issues = rec.issues || [];
  const wrongText = issues.map(i => `“${esc(i.wrong)}” → “${esc(i.right)}”`).join('<br>') || '—';
  const explain = issues.map(i => esc(i.why)).filter((v, idx, a) => a.indexOf(v) === idx).join(' ');
  const hindi = state().settings.hindi && issues.length ? issues.map(i => i.hindi).filter((v, idx, a) => a.indexOf(v) === idx).join(' ') : '';
  const practice = (issues[0] && issues[0].practice) || rec.corrected;
  const idAttr = rec.id ? ` data-cid="${esc(String(rec.id))}"` : '';
  const actions = opts.actions === false ? '' : `<div class="cc-actions">
      <button type="button" data-cc="hear" data-text="${esc(rec.corrected)}">🔊 Hear Correct</button>
      <button type="button" class="fill" data-cc="repeat" data-text="${esc(practice)}">🗣️ Repeat After Me</button>
      ${opts.dismiss !== false ? '<button type="button" data-cc="dismiss">✓ Got it</button>' : ''}
    </div>`;
  return `<div class="correction-card"${idAttr}>
    <div class="cc-title">📝 Correction${rec.feedback ? ' · ' + esc(rec.feedback) : ''}</div>
    <div class="cc-row"><div class="lbl">Original Sentence</div><div class="orig">${esc(rec.original)}</div></div>
    <div class="cc-row"><div class="lbl">Correct Sentence</div><div class="fix">${esc(rec.corrected)}</div></div>
    <div class="cc-row"><div class="lbl">What Was Wrong</div><div>${wrongText}</div></div>
    <div class="cc-row"><div class="lbl">Simple Explanation</div><div>${explain || '—'}</div></div>
    ${hindi ? `<div class="cc-row"><div class="lbl">Hindi Explanation</div><div class="hindi">${esc(hindi)}</div></div>` : ''}
    <div class="cc-row"><div class="lbl">Practice Sentence</div><div class="practice">${esc(practice)}</div></div>
    ${actions}
  </div>`;
}

/** Build a "positive feedback" note for clean sentences. */
function cleanNoteHTML(rec) {
  return `<div class="correction-card clean"><div class="cc-title">✅ Well said!</div>
    <div class="cc-row"><div class="lbl">Your Sentence</div><div class="fix">${esc(rec.corrected)}</div></div>
    <div class="cc-row"><div class="lbl">Grammar</div><div>No corrections needed. Keep going!</div></div>
  </div>`;
}
