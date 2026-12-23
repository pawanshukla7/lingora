"""Rule-based English coaching engine (server-side mirror of the APK's offline engine).

Every issue carries the five things the learning flow promises:
original sentence, corrected sentence (top level), the wrong fragment,
a simple 'why' explanation, a Hindi explanation and a practice sentence.
"""
import re

IRREGULAR_BASE = {
    "went": "go", "saw": "see", "ate": "eat", "took": "take", "gave": "give", "came": "come",
    "did": "do", "wrote": "write", "spoke": "speak", "got": "get", "knew": "know", "ran": "run",
    "drank": "drink", "began": "begin", "broke": "break", "chose": "choose", "drove": "drive",
    "fell": "fall", "flew": "fly", "forgot": "forget", "grew": "grow", "hid": "hide", "rode": "ride",
    "rose": "rise", "sang": "sing", "swam": "swim", "threw": "throw", "wore": "wear", "drew": "draw",
    "shook": "shake", "swore": "swear", "tore": "tear", "woke": "wake", "made": "make", "had": "have",
    "told": "tell", "thought": "think", "bought": "buy", "brought": "bring", "felt": "feel",
    "found": "find", "left": "leave", "met": "meet", "said": "say", "sat": "sit", "slept": "sleep",
    "stood": "stand", "won": "win", "paid": "pay", "sent": "send", "spent": "spend", "built": "build",
    "caught": "catch", "taught": "teach", "understood": "understand", "lost": "lose", "kept": "keep",
    "meant": "mean", "sold": "sell", "held": "hold", "heard": "hear",
}

PAST_PART = {
    "went": "gone", "saw": "seen", "ate": "eaten", "took": "taken", "gave": "given", "came": "come",
    "did": "done", "wrote": "written", "spoke": "spoken", "got": "gotten", "knew": "known", "ran": "run",
    "drank": "drunk", "began": "begun", "broke": "broken", "chose": "chosen", "drove": "driven",
    "fell": "fallen", "flew": "flown", "forgot": "forgotten", "grew": "grown", "hid": "hidden",
    "rode": "ridden", "rose": "risen", "sang": "sung", "swam": "swum", "threw": "thrown",
    "wore": "worn", "drew": "drawn", "shook": "shaken", "swore": "sworn", "tore": "torn", "woke": "woken",
}

THIRD_TO_BASE = {
    "goes": "go", "does": "do", "has": "have", "knows": "know", "wants": "want", "needs": "need",
    "likes": "like", "works": "work", "comes": "come", "takes": "take", "makes": "make", "gets": "get",
    "gives": "give", "plays": "play", "studies": "study", "watches": "watch", "speaks": "speak",
    "writes": "write", "reads": "read", "eats": "eat", "drinks": "drink", "walks": "walk",
    "talks": "talk", "looks": "look", "feels": "feel", "thinks": "think", "says": "say", "tells": "tell",
    "helps": "help", "tries": "try", "buys": "buy", "pays": "pay", "sends": "send", "meets": "meet",
    "drives": "drive", "uses": "use", "opens": "open", "closes": "close", "starts": "start",
    "finishes": "finish", "calls": "call", "visits": "visit", "lives": "live", "sleeps": "sleep",
    "runs": "run", "sits": "sit", "stands": "stand", "belongs": "belong", "manages": "manage",
    "handles": "handle", "leads": "lead", "presents": "present", "supports": "support",
    "explains": "explain", "suggests": "suggest", "recommends": "recommend", "prepares": "prepare",
    "reports": "report",
}

STATIVE_CONTINUOUS = {
    "knowing": "know", "understanding": "understand", "believing": "believe", "wanting": "want",
    "needing": "need", "liking": "like", "preferring": "prefer", "remembering": "remember",
    "forgetting": "forget", "meaning": "mean", "seeming": "seem", "realizing": "realize",
    "realising": "realise", "hating": "hate", "loving": "love",
}

CONTRACTIONS = {
    "dont": "don't", "doesnt": "doesn't", "didnt": "didn't", "cant": "can't", "wont": "won't",
    "isnt": "isn't", "arent": "aren't", "wasnt": "wasn't", "werent": "weren't", "havent": "haven't",
    "hasnt": "hasn't", "couldnt": "couldn't", "shouldnt": "shouldn't", "wouldnt": "wouldn't",
    "mustnt": "mustn't", "im": "I'm", "ive": "I've", "youre": "you're", "theyre": "they're",
    "weve": "we've", "thats": "that's", "whats": "what's", "hes": "he's", "shes": "she's",
}

VOWELS = set("aeiou")

MYSELF_STOP = {
    "included", "too", "also", "alone", "and", "or", "to", "for", "with", "because", "since", "as",
    "if", "when", "at", "on", "in", "is", "was", "am", "are", "have", "has", "had", "will", "can",
    "could", "should", "would", "don't", "didn't", "do", "does", "did", "not", "never", "always",
    "sometimes", "really", "very", "so", "but", "yet", "just", "only", "even", "more", "most", "all",
    "both", "each", "every", "either", "neither", "no", "none",
}

PLACES_WITH_THE = {"office", "market", "school", "college", "temple", "hospital", "gym", "bank",
                   "station", "airport", "hotel"}

PLURAL_NOUNS = {
    "friend": "friends", "colleague": "colleagues", "brother": "brothers", "sister": "sisters",
    "teacher": "teachers", "student": "students", "manager": "managers", "team member": "team members",
    "customer": "customers", "client": "clients", "relative": "relatives", "cousin": "cousins",
    "neighbour": "neighbours", "neighbor": "neighbors", "employee": "employees", "boss": "bosses",
}
SINGULAR_NOUNS = {
    "students": "student", "employees": "employee", "customers": "customer", "people": "person",
    "members": "member", "friends": "friend", "workers": "worker", "children": "child",
    "managers": "manager", "clients": "client",
}
UNCOUNTABLE = {
    "informations": "information", "advices": "advice", "equipments": "equipment",
    "furnitures": "furniture", "knowledges": "knowledge", "softwares": "software",
    "luggages": "luggage", "homeworks": "homework", "trainings": "training", "feedbacks": "feedback",
    "staffs": "staff", "traffics": "traffic", "weathers": "weather",
}


def third_person(verb):
    v = verb.lower()
    if v in ("go", "do"):
        return v + "es"
    if v.endswith("y") and len(v) > 1 and v[-2] not in VOWELS:
        return v[:-1] + "ies"
    if v.endswith(("s", "x", "z", "ch", "sh", "o")):
        return v + "es"
    return v + "s"


ING_FORM = {
    "be": "being", "lie": "lying", "die": "dying", "tie": "tying", "run": "running", "sit": "sitting",
    "swim": "swimming", "stop": "stopping", "get": "getting", "put": "putting", "begin": "beginning",
    "cut": "cutting", "shop": "shopping", "plan": "planning", "chat": "chatting", "travel": "travelling",
}


def ing_form(verb):
    v = verb.lower()
    if v in ING_FORM:
        return ING_FORM[v]
    if v.endswith("e") and not v.endswith("ee"):
        return v[:-1] + "ing"
    return v + "ing"


def title_words(s):
    out = []
    for w in s.split():
        out.append(w[:1].upper() + w[1:].lower() if w.isalpha() else w[:1].upper() + w[1:])
    return " ".join(out)


def article_for(word):
    w = word.lower()
    if w.startswith(("hour", "honest", "honour", "honor", "heir")):
        return "an"
    if not w or w[0] not in VOWELS:
        return "a"
    if w.startswith(("uni", "use", "user", "usual", "euro", "one", "once")):
        return "a"
    return "an"


def pluralize_noun(n):
    n = n.lower()
    if n in PLURAL_NOUNS:
        return PLURAL_NOUNS[n]
    if n.endswith(("s", "x", "z", "ch", "sh")):
        return n + "es"
    if n.endswith("y") and len(n) > 1 and n[-2] not in VOWELS:
        return n[:-1] + "ies"
    return n + "s"


def _lower_or_same(group):
    return group.lower() if group else group


# Each rule: dict(id, re, fix(match, full) -> replacement str or None, why, hindi, practice)
def _r(id_, pattern, fix, why, hindi, practice):
    return {"id": id_, "re": re.compile(pattern, re.IGNORECASE), "fix": fix, "why": why,
            "hindi": hindi, "practice": practice}


def _contractions_fix(m, full):
    return CONTRACTIONS.get(m.group(0).lower())


def _he_base_verb_fix(m, full):
    prefix = full[:m.start()]
    if re.search(r"(?:\b(?:do|does|did|will|would|can|could|should|may|might|must|shall|let|to|not|don't|doesn't|didn't|won't|can't|couldn't|shouldn't|wouldn't|mustn't|if|when|till|until|unless|wish)\s*)$", prefix, re.IGNORECASE):
        return None
    return m.group(1) + " " + third_person(m.group(2))


def _aux_past_fix(m, full):
    base = IRREGULAR_BASE.get(m.group(3).lower(), m.group(3).lower())
    return m.group(1) + " " + (m.group(2) or "") + base


def _does_third_fix(m, full):
    w = m.group(3).lower()
    base = THIRD_TO_BASE.get(w)
    if not base:
        if w.endswith("ies"):
            base = w[:-3] + "y"
        elif re.search(r"(s|x|z|ch|sh|o)es$", w):
            base = w[:-2]
        else:
            base = w[:-1]
    return m.group(1) + " " + (m.group(2) or "") + base


def _i_with_s_fix(m, full):
    w = m.group(2).lower()
    base = THIRD_TO_BASE.get(w)
    if not base:
        if w.endswith("ies"):
            base = w[:-3] + "y"
        elif w.endswith("oes"):
            base = w[:-2]
        else:
            base = w[:-1]
    return m.group(1) + " " + base


def _myself_fix(m, full):
    name = m.group(1)
    first = name.split()[0].lower()
    if first in MYSELF_STOP or name.lower() in MYSELF_STOP:
        return None
    return "My name is " + title_words(name)


def _reached_to_fix(m, full):
    verb, place = m.group(1), m.group(2).lower()
    return verb + (" the " if place in PLACES_WITH_THE else " ") + place


def _one_of_fix(m, full):
    return m.group(1) + " of " + m.group(2) + " " + pluralize_noun(m.group(3))


def _these_kind_fix(m, full):
    return ("this" if m.group(1).lower() == "these" else "that") + " kind of"


def _agree_negative_fix(m, full):
    subj = m.group(1)
    if subj.lower() in ("he", "she"):
        return subj + " does not agree"
    return subj + " do not agree"


RULES = [
    _r("contractions", r"\b(dont|doesnt|didnt|cant|wont|isnt|arent|wasnt|werent|havent|hasnt|couldnt|shouldnt|wouldnt|mustnt|im|ive|youre|theyre|weve|thats|whats|hes|shes)\b",
       _contractions_fix,
       "Use an apostrophe in short forms (contractions): don't, doesn't, didn't, can't, I'm, that's.",
       "Short forms mein apostrophe lagta hai — 'don't', 'didn't', 'can't', 'I'm'.",
       "I don't know the answer, but I'm ready to learn."),
    _r("having_doubt_3rd", r"\b(he|she|it)\s+is\s+having\s+(?:a\s+|one\s+|some\s+|any\s+)?doubt(s?)\b",
       lambda m, f: m.group(1) + (" has questions" if m.group(2) else " has a question"),
       "Say 'He/She has a question' (not 'is having a doubt') — use 'has' for possession and 'question' for asking something.",
       "He/She ke liye 'He has a question' bolein — 'is having a doubt' nahi.",
       "She has a question about the new process."),
    _r("agree_verb", r"\b(i|we|they|you|he|she)\s+(?:am|is|are)\s+agree\b",
       lambda m, f: m.group(1) + " agree",
       "'Agree' is a verb by itself. Do not put 'am/is/are' before it — say 'I agree', not 'I am agree'.",
       "'Agree' khud ek verb hai, isliye iske pehle 'am/is/are' nahi lagta — 'I agree' sahi hai.",
       "I agree with your point."),
    _r("agree_negative", r"\b(i|we|they|you|he|she)\s+(?:am|is|are)\s+not\s+agree\b", _agree_negative_fix,
       "'Agree' is a verb: make the negative with 'do/does not agree' — 'I do not agree'.",
       "Negative banane ke liye 'do/does not agree' use karein — 'I do not agree'.",
       "I do not agree with that decision."),
    _r("having_doubt", r"\b(i|we|they|you)\s+(?:am|are)\s+having\s+(?:a\s+|one\s+|some\s+|any\s+)?doubt(s?)\b",
       lambda m, f: m.group(1) + (" have questions" if m.group(2) else " have a question"),
       "In everyday English, say 'I have a question' (not 'I am having a doubt'). Use 'have' for possession and 'question' for asking something.",
       "'I am having a doubt' ki jagah 'I have a question' bolein — 'have' simple present mein aata hai aur 'question' zyada natural hai.",
       "Excuse me, I have a question."),
    _r("have_doubt", r"\b(have|has)\s+(?:a\s+|one\s+|some\s+|any\s+)?doubt(s?)\b",
       lambda m, f: m.group(1) + (" questions" if m.group(2) else " a question"),
       "Say 'have a question' instead of 'have a doubt' — it sounds more natural in standard English.",
       "'Doubt' ki jagah 'question' zyada natural hai — 'I have a question'.",
       "I have a question about the report."),
    _r("having_possession", r"\b(i|we|they|you)\s+(?:am|are)\s+having\s+(a|an|the|my|your|our|their|this|that|some|many|two|three|four|five|\d+)\b",
       lambda m, f: m.group(1) + " have " + m.group(2),
       "For possession or states, use 'have/has', not 'am/is/are having': 'I have a car', 'I have a question'.",
       "Kisi cheez ke maalik hone ke liye 'have/has' use karein, 'am/is/are having' nahi — 'I have a car'.",
       "I have a meeting at ten o'clock."),
    _r("having_possession_3rd", r"\b(he|she|it)\s+is\s+having\s+(a|an|the|his|her|its|this|that|some|many|two|three|four|five|\d+)\b",
       lambda m, f: m.group(1) + " has " + m.group(2),
       "For possession, use 'has' with he/she/it: 'He has a car', not 'He is having a car'.",
       "He/She/It ke liye possession mein 'has' use hota hai — 'He has a car'.",
       "She has a lot of experience in sales."),
    _r("myself_intro", r"\bmyself\s+([a-z][a-zA-Z]+(?:\s+[a-z][a-zA-Z]+)?)\b", _myself_fix,
       "'Myself Pawan' is not standard English. Introduce yourself with 'My name is …' or 'I am …'.",
       "Apna parichay dene ke liye 'Myself Pawan' nahi, 'My name is Pawan' ya 'I am Pawan' bolein.",
       "Hello, my name is Pawan. Nice to meet you."),
    _r("reached_to", r"\b(reach(?:ed|es|ing)?)\s+to\s+(home|office|work|school|college|station|airport|hotel|market|hospital|temple|bank|gym|city|village)\b",
       _reached_to_fix,
       "'Reach' is a transitive verb — do not add 'to' after it: 'reach the office', 'reach home'.",
       "'Reach' ke baad 'to' nahi lagta — 'reached the office' ya 'reached home' sahi hai.",
       "I reached the office at nine o'clock."),
    _r("reached_place_article", r"\b(reach(?:ed|es|ing)?)\s+(office|market|school|college|temple|hospital|gym|bank|station|airport|hotel)\b",
       lambda m, f: m.group(1) + " the " + m.group(2).lower(),
       "Use 'the' before a specific place: 'reached the office', 'reached the station'.",
       "Kisi khaas jagah se pehle 'the' lagta hai — 'reached the office'.",
       "We reached the station before the train arrived."),
    _r("to_home", r"\b(go|going|goes|went|come|coming|comes|came|get|getting|got|back|return|returned|walk|walking|walked)\s+to\s+home\b",
       lambda m, f: m.group(1) + " home",
       "'Home' does not take 'to' after verbs of movement: 'go home', 'come home', 'get home'.",
       "'Home' ke pehle 'to' nahi lagta — 'go home', 'come home' sahi hai.",
       "I usually go home at six o'clock."),
    _r("he_dont", r"\b(he|she|it|this|that|everyone|everybody|someone|somebody|nobody)\s+don'?t\b",
       lambda m, f: m.group(1) + " doesn't",
       "With he/she/it (and singular subjects), use 'doesn't', not 'don't': 'He doesn't know'.",
       "He/She/It ke saath 'doesn't' lagta hai, 'don't' nahi — 'He doesn't know'.",
       "He doesn't know the answer yet."),
    _r("he_do_not", r"\b(he|she|it)\s+do\s+not\b", lambda m, f: m.group(1) + " does not",
       "With he/she/it, use 'does not' (doesn't), not 'do not'.",
       "He/She/It ke saath 'does not' aata hai, 'do not' nahi.",
       "She does not work on Saturdays."),
    _r("aux_past_base", r"\b(didn'?t|did\s+not|did|doesn'?t|does\s+not|does|don'?t|do\s+not|do)\s+((?:you|he|she|it|we|they|i|pawan|[a-z]+)\s+)?(went|saw|ate|took|gave|came|made|wrote|spoke|got|had|told|thought|bought|brought|knew|felt|found|left|met|ran|said|sat|slept|stood|won|did|drank|began|broke|chose|drove|fell|flew|forgot|grew|hid|rode|rose|sang|swam|threw|wore|drew|paid|sent|spent|built|caught|taught|understood|lost|put|cut|read|heard|held|kept|meant|sold|shook|shot|shut|struck|swept|swore|tore|woke)\b",
       _aux_past_fix,
       "After 'did / didn't / do / does', always use the base form of the verb: 'didn't go', 'did you go' — not 'didn't went'.",
       "'Did/didn't' ke baad verb ka base form aata hai — 'didn't go' sahi hai, 'didn't went' nahi.",
       "I didn't go to the office yesterday."),
    _r("does_third_base", r"\b(doesn'?t|does\s+not|does)\s+((?:he|she|it|we|they|you|i|[a-z]+)\s+)?(goes|does|has|knows|wants|needs|likes|works|comes|takes|makes|gets|gives|plays|studies|watches|speaks|writes|reads|eats|drinks|walks|talks|looks|feels|thinks|says|tells|helps|tries|buys|pays|sends|meets|drives|uses|opens|closes|starts|finishes|calls|visits|lives|sleeps|runs|sits|stands)\b",
       _does_third_fix,
       "After 'does / doesn't', use the base verb without -s: 'doesn't know', 'does she go' — not 'doesn't knows'.",
       "'Does/doesn't' ke baad verb se '-s' hat jata hai — 'doesn't know' sahi hai.",
       "She doesn't like cold coffee."),
    _r("perfect_participle", r"\b(have|has|had|haven'?t|hasn'?t|hadn'?t)\s+(went|saw|ate|took|gave|came|did|wrote|spoke|got|knew|ran|drank|began|broke|chose|drove|fell|flew|forgot|grew|hid|rode|rose|sang|swam|threw|wore|drew|shook|swore|tore|woke)\b",
       lambda m, f: m.group(1) + " " + PAST_PART.get(m.group(2).lower(), m.group(2)),
       "With have/has/had (present perfect), use the past participle: 'have gone', 'has written' — not 'have went'.",
       "Have/has/had ke baad verb ka past participle (third form) aata hai — 'have gone', 'have eaten'.",
       "I have gone to the office already."),
    _r("stative_continuous", r"\b(i|we|they|you|he|she)\s+(?:am|is|are)\s+(knowing|understanding|believing|wanting|needing|liking|preferring|remembering|forgetting|meaning|seeming|realizing|realising|hating|loving)\b",
       lambda m, f: m.group(1) + " " + STATIVE_CONTINUOUS.get(m.group(2).lower(), m.group(2)),
       "State verbs (know, understand, want, like…) are not used in the continuous form. Say 'I know', not 'I am knowing'.",
       "'Know, understand, want' jaise state verbs ka -ing form nahi hota — 'I know' sahi hai, 'I am knowing' nahi.",
       "I understand your point completely."),
    _r("missing_ing", r"\b(am|is|are|was|were|i'?m|he'?s|she'?s|it'?s|we'?re|they'?re)\s+(go|come|do|make|take|eat|work|study|play|watch|speak|write|read|learn|practice|practise|wait|talk|walk|run|sit|stand|sleep|drink|buy|pay|send|meet|drive|use|open|close|start|finish|call|visit|live|help|try|enjoy|listen|travel|stay|cook|swim)\b",
       lambda m, f: m.group(1) + " " + ing_form(m.group(2)),
       "After am/is/are, use the -ing form for actions happening now: 'I am going', not 'I am go'.",
       "Am/is/are ke baad verb mein '-ing' lagta hai — 'I am going', 'She is working'.",
       "I am going to the office now."),
    _r("return_back", r"\b(return(?:ed|s|ing)?)\s+back\b", lambda m, f: m.group(1),
       "'Return' already means 'go back' — 'return back' is redundant. Say 'return to the office' or 'come back'.",
       "'Return' mein hi 'wapas' ka matlab hai — 'return to the office' ya 'come back' bolein.",
       "I will return to the office after lunch."),
    _r("going_to_place", r"\b(going|go|goes|went|come|coming|came|walk|walking|walked|rush|rushing|rushed|head|heading|headed|travel|traveling|travelling|drive|driving|drove|return|returns|returning|returned|get|getting|got)\s+(?:(to)\s+)?(office|market|school|college|temple|hospital|gym|bank|station|airport|hotel)\b",
       lambda m, f: m.group(1) + " to the " + m.group(3).lower(),
       "Movement towards a place needs 'to', and a specific place usually takes 'the': 'going to the office', 'went to the station'.",
       "Kisi jagah ki taraf jaane ke liye 'to' lagta hai aur jagah se pehle 'the' — 'going to the office'.",
       "Today I am going to the office."),
    _r("can_able", r"\b(can|could|cannot|can'?t|couldn'?t)\s+(?:be\s+)?able\s+to\b", lambda m, f: m.group(1),
       "'Can' already means 'be able to'. Use one, not both: 'I can swim', not 'I can able to swim'.",
       "'Can' ka matlab hi 'able to' hota hai — dono ek saath nahi: 'I can speak English'.",
       "I can speak English confidently."),
    _r("i_with_s_verb", r"\b(i|we|they|you)\s+(belongs|works|goes|comes|likes|wants|needs|knows|thinks|lives|speaks|writes|reads|plays|studies|watches|talks|walks|runs|sits|stands|takes|makes|gets|gives|does|has|feels|looks|tries|helps|manages|handles|leads|uses|sends|meets)\b",
       _i_with_s_fix,
       "With I/we/they/you, use the base verb without -s: 'I belong', 'they work' — not 'I belongs'.",
       "I/we/they/you ke saath verb mein -s nahi lagta — 'I work', 'They go'.",
       "I work in an IT company in Bengaluru."),
    _r("he_base_verb", r"\b(he|she|it)\s+(go|come|work|like|want|need|know|think|play|study|live|speak|write|read|watch|teach|help|make|take|get|give|say|tell|eat|drink|walk|talk|look|feel|love|open|close|start|finish|call|visit|buy|pay|send|meet|drive|use|try|ask|answer|enjoy|carry|fly|stay|wake|wash|catch|bring|build|sleep|run|sit|stand|manage|handle|lead|present|support|explain|suggest|recommend|prepare|report|do)\b",
       _he_base_verb_fix,
       "With he/she/it in the present simple, add -s/-es to the verb: 'he goes', 'she works'.",
       "He/She/It ke saath present simple mein verb mein -s/-es lagta hai — 'He goes', 'She works'.",
       "He works hard and never gives up."),
    _r("subject_is_are", r"\b(i)\s+(?:is|are)\b", lambda m, f: m.group(1) + " am",
       "Use 'am' with I: 'I am ready', 'I am a student'.",
       "I ke saath hamesha 'am' aata hai — 'I am ready'.",
       "I am ready for the interview."),
    _r("plural_is", r"\b(we|they|you)\s+is\b", lambda m, f: m.group(1) + " are",
       "Match the verb with the subject: we/they/you → are, he/she/it → is, I → am.",
       "Subject ke hisaab se verb lagayein: we/they/you → are; he/she/it → is; I → am.",
       "They are working on the new project."),
    _r("singular_are", r"\b(he|she|it)\s+are\b", lambda m, f: m.group(1) + " is",
       "Match the verb with the subject: he/she/it → is; we/they/you → are.",
       "He/She/It ke saath 'is' lagta hai, 'are' nahi.",
       "She is our new team lead."),
    _r("profession_article", r"\b(am|is|are|was|were)\s+(student|engineer|doctor|teacher|manager|developer|designer|accountant|nurse|lawyer|scientist|driver|farmer|businessman|businesswoman|entrepreneur|chef|artist|writer|singer|actor|employee|worker|consultant|analyst|architect|professor|officer|clerk|salesman|saleswoman)\b",
       lambda m, f: m.group(1) + " " + article_for(m.group(2)) + " " + m.group(2).lower(),
       "Singular jobs and roles need 'a/an': 'I am a student', 'She is an engineer'.",
       "Singular profession ke pehle 'a/an' lagta hai — 'I am a software engineer', 'She is an engineer'.",
       "I am a software engineer in a product company."),
    _r("discuss_about", r"\b(discuss(?:ed|es|ing)?)\s+about\b", lambda m, f: m.group(1),
       "'Discuss' already means 'talk about' — do not add 'about': 'discuss the plan', not 'discuss about the plan'.",
       "'Discuss' ke baad 'about' nahi lagta — 'Let's discuss the project' sahi hai.",
       "Let's discuss the project timeline."),
    _r("repeat_again", r"\b(repeat(?:ed|s|ing)?)\s+(?:it\s+)?again\b", lambda m, f: m.group(1),
       "'Repeat' already means 'do or say again', so 'again' is unnecessary: 'Could you repeat that?'",
       "'Repeat' ka matlab hi 'again' hota hai — 'Could you please repeat that?' bolein.",
       "Could you please repeat that a little slower?"),
    _r("double_comparative", r"\b(?:more\s+(better|worse|bigger|smaller|faster|slower|higher|lower|easier|harder)|most\s+(best|worst|biggest|smallest|fastest|slowest|highest|lowest|easiest|hardest))\b",
       lambda m, f: m.group(1) or m.group(2),
       "Don't use 'more/most' with a comparative or superlative form: say 'better' or 'the best'.",
       "'More better' ya 'most best' galat hai — sirf 'better' ya 'the best' bolein.",
       "This plan is better than the old one."),
    _r("one_of_plural", r"\b(one|none|each|every)\s+of\s+(my|our|your|his|her|their)\s+(friend|colleague|brother|sister|teacher|student|manager|team\s+member|customer|client|relative|cousin|neighbour|neighbor|employee|boss)\b",
       _one_of_fix,
       "'One of' is followed by a plural noun: 'one of my friends', 'one of our clients'.",
       "'One of' ke baad noun plural hota hai — 'one of my friends'.",
       "One of my friends works at that company."),
    _r("uncountable_plural", r"\b(informations|advices|equipments|furnitures|knowledges|softwares|luggages|homeworks|trainings|feedbacks|staffs|traffics|weathers)\b",
       lambda m, f: UNCOUNTABLE.get(m.group(0).lower()),
       "This noun is uncountable in English and has no plural -s: 'information', 'advice', 'equipment', 'homework'.",
       "Ye uncountable nouns hain — inme '-s' nahi lagta: 'information', 'advice', 'equipment'.",
       "Thank you for sharing this useful information."),
    _r("each_every_plural", r"\b(each|every)\s+(students|employees|customers|people|members|friends|workers|children|managers|clients)\b",
       lambda m, f: m.group(1) + " " + SINGULAR_NOUNS[m.group(2).lower()],
       "'Each / every' is followed by a singular noun: 'every student', 'each employee'.",
       "'Each/every' ke baad noun singular aata hai — 'every employee'.",
       "Every employee must attend the meeting."),
    _r("these_kind_of", r"\b(these|those)\s+kind\s+of\b", _these_kind_fix,
       "Use 'this/that kind of' (singular) or 'these/those kinds of' (plural), not 'these kind of'.",
       "'These kind of' ki jagah 'this kind of' ya 'these kinds of' bolein.",
       "I enjoy this kind of challenging work."),
    _r("listen_to", r"\b(listen(?:ed|s|ing)?)\s+(music|songs|radio|me|him|her|them|us|the\s+(?:teacher|speaker|audio|recording|news|podcast))\b",
       lambda m, f: m.group(1) + " to " + m.group(2),
       "'Listen' needs 'to' before the object: 'listen to music', 'listen to me'.",
       "'Listen' ke baad 'to' lagta hai — 'listen to music', 'listen to me'.",
       "I listen to English podcasts every morning."),
    _r("good_in", r"\b(good|better|best|bad|weak|excellent|brilliant)\s+in\s+(english|maths?|mathematics|science|speaking|writing|communication|coding|programming|sports|teamwork|time\s+management|grammar|vocabulary|presentations?)\b",
       lambda m, f: m.group(1) + " at " + m.group(2),
       "Use 'good at' for skills and subjects: 'good at English', 'good at speaking'.",
       "Skills ke liye 'good at' bolte hain — 'good at English', 'good at coding'.",
       "She is good at explaining complex ideas."),
    _r("married_with", r"\b(married|marry)\s+with\b", lambda m, f: m.group(1) + " to",
       "'Marry' and 'married' take 'to': 'She is married to an engineer'.",
       "'Married' ke baad 'to' lagta hai — 'married to'.",
       "She is married to an engineer."),
    _r("is_depends", r"\b(is|are)\s+(depends|means|includes|requires|needs|matters)\b", lambda m, f: m.group(2),
       "Do not use 'is/are' before a main verb: 'It depends on the client', not 'It is depends on the client'.",
       "Main verb se pehle 'is/are' nahi lagta — 'It depends on the situation' sahi hai.",
       "It depends on the client's feedback."),
    _r("good_name", r"\b(what\s+is\s+your|may\s+i\s+know\s+your)\s+good\s+name\b", lambda m, f: m.group(1) + " name",
       "'Good name' is Indian-English usage. Standard English is simply 'What is your name?' or 'May I ask your name?'",
       "'Good name' ki jagah simple 'What is your name?' ya 'May I ask your name?' bolein.",
       "What is your name, please?"),
]

_SENTENCE_START_INPUT = re.compile(r"^\s*([a-z])")


def polish_sentence(text):
    s = re.sub(r"\s+", " ", str(text or "")).strip()
    if not s:
        return s
    s = re.sub(r"\bi\b", "I", s)
    s = re.sub(r"\bi('m|'ve|'ll|'d|’m|’ve|’ll|’d)\b", lambda m: "I" + m.group(0)[1:], s, flags=re.IGNORECASE)
    s = re.sub(r"\s+([,.!?;:])", r"\1", s)
    s = re.sub(r"([,.!?;:])(?=[^\s\d\"”’)\]])", r"\1 ", s)
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"\bi\b", "I", s)
    s = s[:1].upper() + s[1:]
    if not re.search(r"[.!?…\"'”’)]$", s):
        q_start = bool(re.match(
            r"^(what|where|when|why|who|whom|whose|which|how|do|does|did|can|could|would|will|shall|should|may|might|must|is|are|was|were)\b",
            s, re.IGNORECASE)) or bool(re.match(r"^(have|has|had)\s+(you|we|they|he|she|it|i)\b", s, re.IGNORECASE))
        s += "?" if q_start else "."
    return s


def analyze_sentence(raw):
    original = re.sub(r"\s+", " ", str(raw or "")).strip()
    if not original:
        return {"original": "", "corrected": "", "issues": [], "changed": False, "clean": True}
    text = original
    issues = []
    for rule in RULES:
        pos = 0
        guard = 0
        while True:
            guard += 1
            if guard > 40:
                break
            m = rule["re"].search(text, pos)
            if not m:
                break
            try:
                fixed = rule["fix"](m, text)
            except Exception:
                fixed = None
            if fixed is None or fixed == m.group(0):
                pos = m.end() if m.end() > m.start() else m.start() + 1
                continue
            start = m.start()
            end = start + len(m.group(0))
            text = text[:start] + fixed + text[end:]
            issues.append({
                "rule": rule["id"], "wrong": m.group(0), "right": fixed,
                "why": rule["why"], "hindi": rule["hindi"], "practice": rule["practice"],
            })
            pos = start + len(fixed)
    corrected = polish_sentence(text)
    changed = False
    if issues and corrected != original:
        changed = True
    elif re.sub(r"[.!?]+$", "", corrected).lower() != re.sub(r"[.!?]+$", "", original).strip().lower():
        changed = corrected != original
    return {
        "original": original, "corrected": corrected, "issues": issues,
        "changed": changed, "clean": len(issues) == 0,
    }
