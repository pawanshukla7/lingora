"""Tutor reply generation: OpenAI-compatible LLM when configured, deterministic
rule engine otherwise. Every AI error falls back silently to the rule engine.
"""
import re

import httpx

from . import config
from .content import VOCAB, LEVEL_TIPS

ACKS_CLEAN = [
    "Well said!", "Great sentence — clear and natural.", "Nicely put!",
    "That was clear and confident.", "Very good — keep that flow going!", "Exactly right!",
]
ACKS_ISSUE = [
    "Good effort! Let's polish one small point, then continue.",
    "Nice try — small correction noted.",
    "You're getting there! Notice the correction.",
]
ACKS_AFTER_REPEAT = ["Thanks for repeating it!", "Great — now let's keep the conversation going.", "Perfect practice!"]
ACKS_AFTER_REPEAT_BAD = ["No problem — we'll practice that sentence again later.",
                         "Good try — keep that sentence in mind, and let's continue."]

TEACHER_STYLE = {
    "alex": "Alex, a calm, professional male coach who focuses on business and career English",
    "sophia": "Sophia, a warm, encouraging female conversation coach",
}
LEVEL_NAMES = {1: "Beginner", 2: "Elementary", 3: "Intermediate", 4: "Advanced", 5: "Professional"}

TOPIC_NOTES = [
    (r"\b(team|teamwork|colleague|colleagues)\b", "Teamwork examples are powerful in professional conversations."),
    (r"\b(challenge|challenging|problem|difficult)\b", "I like how you framed the challenge — focus on the action you took."),
    (r"\b(experience|experienced|years)\b", "Concrete experience examples make your answers much stronger."),
    (r"\b(because|so that|therefore|however|although)\b", "Good use of linking words to support your point."),
    (r"\b(learn|learning|improve|practice|practise)\b", "That growth mindset will speed up your fluency."),
    (r"\b(interview|job|role|position)\b", "You are thinking like a strong candidate — keep going."),
    (r"\b(salary|package|compensation)\b", "A realistic range backed by market research works best in salary talks."),
    (r"\b(meeting|deadline|project|client|customer)\b", "That is a very practical workplace situation."),
    (r"\b(boss|manager|management)\b", "Speaking clearly and respectfully to managers is a great skill to practice."),
    (r"\b(stress|pressure|nervous|afraid|fear)\b", "It is normal to feel that way — naming it clearly already shows confidence."),
]

CLOSING_RE = re.compile(
    r"^(bye|goodbye|see you|exit|quit|end session|end the session|end conversation|end the conversation)[\s!.]*$"
    r"|\b(i have to go|i should go|nice talking to you|talk to you later)\b",
    re.IGNORECASE,
)
REPEAT_RE = re.compile(
    r"^(?:(?:please|kindly|can you|could you|would you|sorry)\s+)*(repeat|say (?:that|it)(?: again)?|come again|pardon|what did you say)\b"
    r"|\b(didn'?t (?:get|catch)(?: that)?|say that again|repeat (?:that|it|the question))\b",
    re.IGNORECASE,
)
MEANING_RE = re.compile(r"^(?:what (?:does|is|do you mean by) |meaning of |define )[\"']?([a-z][a-z'-]*)[\"']?", re.IGNORECASE)

GENERIC_FOLLOW_UP = "Tell me a little more about that."


def _pick_rng(seed, items):
    return items[seed % len(items)]


def topic_note(lower):
    for pattern, note in TOPIC_NOTES:
        if re.search(pattern, lower):
            return note
    return ""


def analyze_meaning(text):
    """If the user asked 'what does X mean / meaning of X', return (word, reply_lines, advance)."""
    m = MEANING_RE.match(text.strip())
    if not m:
        return None
    w = m.group(1)
    found = None
    for v in VOCAB:
        if v["w"].lower() == w:
            found = v
            break
    if not found:
        for v in VOCAB:
            if v["w"].lower() == w.rstrip("s"):
                found = v
                break
    if found:
        return {
            "word": w,
            "lines": [
                f"Good question! \u201c{found['w']}\u201d is a {found['pos']}. It means: {found['m']}",
                f"For example: {found['ex']}",
                "Now, can you make your own sentence with that word?",
            ],
        }
    return {
        "word": w,
        "lines": [
            f"Nice question! I don't have a ready dictionary entry for \u201c{w}\u201d yet.",
            "Try using it in your own sentence and I will check the grammar for you.",
        ],
    }


def compose_local(text, level, rec, opts, last_prompt="", seed=0):
    """Deterministic tutor reaction. Returns {lines (reaction only), advance, wrap_up}."""
    level = int(max(1, min(5, int(level or 1))))
    text = str(text or "").strip()
    lower = text.lower()
    issues = rec.get("issues", []) if rec else []

    if opts.get("after_correction"):
        lines = [_pick_rng(seed, ACKS_AFTER_REPEAT if issues else ACKS_CLEAN)]
        note = topic_note(lower)
        if note:
            lines.append(note)
        if seed % 4 == 0:
            lines.append("Tip: " + _pick_rng(seed, LEVEL_TIPS[str(level)]))
        return {"lines": lines, "advance": True, "wrap_up": False}
    if opts.get("after_repeat"):
        good = opts.get("repeated_well", True)
        lines = [_pick_rng(seed, ACKS_AFTER_REPEAT if good else ACKS_AFTER_REPEAT_BAD)]
        note = topic_note(lower)
        if note:
            lines.append(note)
        return {"lines": lines, "advance": True, "wrap_up": False}

    if CLOSING_RE.search(lower):
        return {
            "lines": [
                "It was great talking with you today! You are building real confidence with every conversation.",
                "Keep practicing a little every day. See you next time!",
            ],
            "advance": False, "wrap_up": True, "rule_only": True,
        }
    if REPEAT_RE.search(lower):
        return {
            "lines": ["Of course — here is the question again:", last_prompt or GENERIC_FOLLOW_UP],
            "advance": False, "wrap_up": False, "asks_again": True, "rule_only": True,
        }
    meaning = analyze_meaning(text)
    if meaning:
        return {"lines": meaning["lines"], "advance": False, "wrap_up": False, "rule_only": True}

    words = re.findall(r"[A-Za-z0-9']+", text)
    if 0 < len(words) < 4 and level >= 2:
        lines = [_pick_rng(seed, ACKS_ISSUE if issues else ACKS_CLEAN)]
        lines.append("Good start — can you expand that with a reason or an example?" if level > 2
                     else "Can you make that a longer sentence? Try starting with \u201cI\u2026\u201d or \u201cBecause\u2026\u201d.")
        lines.append("Please answer the same question again in a full sentence" + ((": " + last_prompt) if last_prompt else "."))
        return {"lines": lines, "advance": False, "wrap_up": False, "rule_only": True}

    lines = [_pick_rng(seed, ACKS_ISSUE if issues else ACKS_CLEAN)]
    note = topic_note(lower)
    if note:
        lines.append(note)
    if seed % 4 == 0:
        lines.append("Tip: " + _pick_rng(seed, LEVEL_TIPS[str(level)]))
    return {"lines": lines, "advance": True, "wrap_up": False}


def _clean_ai_lines(content):
    if not content:
        return None
    text = str(content).strip()
    text = re.sub(r"```[a-zA-Z]*", "", text).replace("```", "")
    text = re.sub(r"\*\*(.+?)\*\*", r"\1", text, flags=re.S)
    text = re.sub(r"__(.+?)__", r"\1", text, flags=re.S)
    text = re.sub(r"(?<!\w)[*_]([^*_\n]+)[*_](?!\w)", r"\1", text)
    parts = []
    for raw in text.splitlines():
        line = re.sub(r"^\s*(?:#{1,6}\s*|[-*\u2022]\s+|\d+[.)]\s+)", "", raw).strip()
        line = line.strip("\"\u201c\u201d'").strip()
        if not line:
            continue
        sents = [x.strip() for x in re.split(r"(?<=[.!?])\s+", line) if x.strip()]
        parts.extend(sents)
    parts = [re.sub(r"\s+", " ", x).strip() for x in parts if x.strip()]
    # drop anything that looks like a labelled markdown section (the app shows its own labels)
    parts = [x for x in parts if not re.match(r"^(correction|feedback|explanation|hindi|note|teacher)\s*:", x, re.IGNORECASE)]
    if not parts:
        return None
    if sum(len(x.split()) for x in parts) > 75:
        parts = parts[:2]
    return parts[:4]


def _openai_lines(system, user, max_tokens=150):
    if not config.OPENAI_API_KEY:
        return None
    url = config.OPENAI_BASE_URL.rstrip("/") + "/chat/completions"
    payload = {
        "model": config.OPENAI_MODEL,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        "temperature": 0.6,
        "max_tokens": max_tokens,
    }
    try:
        with httpx.Client(timeout=config.AI_TIMEOUT_SECONDS) as client:
            resp = client.post(url, headers={"Authorization": "Bearer " + config.OPENAI_API_KEY}, json=payload)
            if resp.status_code >= 400:
                return None
            data = resp.json()
            content = data["choices"][0]["message"]["content"]
            return _clean_ai_lines(content)
    except Exception:
        return None


def _system_prompt(level, teacher, module_name):
    style = TEACHER_STYLE.get(str(teacher or "alex").lower(), TEACHER_STYLE["alex"])
    lv = LEVEL_NAMES.get(int(level or 1), "Intermediate")
    module_txt = (" The current practice topic is: " + module_name + ".") if module_name else ""
    return (
        f"You are {style} inside the LINGORA AI English speaking app. "
        f"Student level: {lv}.{module_txt} "
        "Reply as natural spoken teacher feedback: 1 to 2 short, warm sentences (max 30 words total), plain text only, "
        "no markdown, no emojis, no lists, and do NOT ask a follow-up question (the app asks the next question itself). "
        "If the student's sentence was corrected, gently point out the key fix in simple words; never invent errors. "
        "Keep the student encouraged."
    )


def _user_prompt(text, rec, opts):
    bits = []
    if rec and rec.get("issues"):
        wrong = [f"'{i['wrong']}' -> '{i['right']}'" for i in rec["issues"][:3]]
        bits.append("The student said: " + json_dumps_text(text))
        bits.append("Correction applied: " + rec.get("corrected", "") + " (fixes: " + "; ".join(wrong) + ")")
        if opts.get("after_correction"):
            bits.append("The student has finished reviewing this correction and is continuing the conversation.")
        elif opts.get("after_repeat"):
            bits.append("The student practiced repeating the corrected sentence.")
    else:
        bits.append("The student answered: " + json_dumps_text(text))
        bits.append("No grammar issues were detected.")
        if opts.get("after_repeat"):
            bits.append("The student just practiced repeating a sentence.")
    return "\n".join(bits)


def json_dumps_text(text):
    import json
    return json.dumps(str(text or "")[:600], ensure_ascii=False)


def ai_or_rule_lines(text, level, rec, opts, teacher="alex", module_name="", last_prompt="", seed=0):
    """Returns (lines, source, advance, wrap_up)."""
    local = compose_local(text, level, rec, opts, last_prompt=last_prompt, seed=seed)
    if local.get("rule_only") or local.get("wrap_up") or local.get("asks_again") or opts.get("no_ai"):
        return local["lines"], "rule", local["advance"], local.get("wrap_up", False)
    if config.OPENAI_API_KEY:
        # Short-answer and meaning-intent turns keep their deterministic scaffolding.
        lines = _openai_lines(_system_prompt(level, teacher, module_name), _user_prompt(text, rec, opts))
        if lines:
            return lines, "ai", True, False
    return local["lines"], "rule", local["advance"], local.get("wrap_up", False)
