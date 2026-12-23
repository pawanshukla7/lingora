"""Honest, estimate-only pronunciation scoring from ASR transcript word matching.

This is NOT phonetic analysis: it compares what the speech recognizer heard
with the target sentence (word-level match estimate), plus speaking pace and
completeness. API responses and UI must label it as an estimate.
"""
import re

from .content import FILLER_WORDS

WORD_RE = re.compile(r"[a-z0-9']+")


def tokenize(text):
    return WORD_RE.findall(str(text or "").lower().replace("\u2019", "'"))


def clamp(v, lo, hi):
    return max(lo, min(hi, v))


def word_match(target, spoken):
    a, b = tokenize(target), tokenize(spoken)
    n, m = len(a), len(b)
    dp = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n - 1, -1, -1):
        for j in range(m - 1, -1, -1):
            if a[i] == b[j]:
                dp[i][j] = dp[i + 1][j + 1] + 1
            else:
                dp[i][j] = dp[i + 1][j] if dp[i + 1][j] >= dp[i][j + 1] else dp[i][j + 1]
    matched = [False] * n
    i = j = 0
    while i < n and j < m:
        if a[i] == b[j]:
            matched[i] = True
            i += 1
            j += 1
        elif dp[i + 1][j] >= dp[i][j + 1]:
            i += 1
        else:
            j += 1
    ratio = (sum(matched) / n) if n else 0.0
    return {"target_words": a, "spoken_words": b, "matched": matched,
            "matched_count": sum(matched), "ratio": ratio}


def evaluate_pronunciation(target, spoken, seconds=None, level=3):
    target = str(target or "").strip()
    spoken = str(spoken or "").strip()
    level = int(clamp(int(level or 3), 1, 5))
    sim = word_match(target, spoken)
    t_words, s_words = sim["target_words"], sim["spoken_words"]
    accuracy = int(round(clamp(sim["ratio"], 0.0, 1.0) * 100))
    if seconds is not None and float(seconds) > 0:
        secs = clamp(float(seconds), 1.0, 120.0)
        wpm = int(round((len(s_words) / secs) * 60))
        target_wpm = 115 + (level - 1) * 8
        pace = int(round(clamp(100 - abs(wpm - target_wpm) / target_wpm * 110, 25, 100))) if wpm > 0 else 0
    else:
        wpm = None
        pace = 0
    fillers = sum(1 for w in s_words if w in FILLER_WORDS)
    completeness = int(round(clamp(len(s_words) / max(1, len(t_words)), 0.0, 1.0) * 100))
    fluency = int(round(clamp(0.5 * pace + 0.35 * completeness + 15 - fillers * 8, 0, 100)))
    score = int(round(0.65 * accuracy + 0.35 * fluency))
    return {
        "target": target,
        "spoken": spoken,
        "accuracy": accuracy,
        "pronunciation_score": accuracy,
        "wpm": wpm,
        "fluency": fluency,
        "score": score,
        "matched_words": sim["matched_count"],
        "target_word_count": len(t_words),
        "filler_count": fillers,
        "words": [{"w": w, "hit": hit} for w, hit in zip(t_words, sim["matched"])],
        "note": "Word-match estimate from the speech recognizer transcript and pace — not a certified phonetic analysis.",
    }
