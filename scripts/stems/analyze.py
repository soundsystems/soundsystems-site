#!/usr/bin/env python3
# Key and beat grid of one audio file, for make-keys.mjs. Prints one JSON line.
#   python3 analyze.py track.wav
#   python3 analyze.py track.wav drums.wav
#
# Key: essentia's KeyExtractor with several key profiles and the
# strength-weighted vote on the Camelot code (relative majors and minors share
# a number). "agree" is the share of profiles on the winner. Key always comes
# from the full mix (the first file).
#
# Grid: essentia's beat tracker, then the constant tempo and phase that line up
# best with all of its beats (the peak of |mean(exp(2 pi i t / period))| near
# its estimate), so a few slipped beats don't pull the tempo off. The downbeat
# is the beat whose bar pattern looks most like kick on 1 (and 3), snare or
# clap on 2 and 4. offset = first downbeat in seconds (0 <= offset < one bar).
# When a drums file is given, the grid is taken from whichever of the drums
# stem or the mix has the higher phase coherence; the winning source is
# recorded on the grid as "drums" or "mix".
import json
import sys

import numpy as np
import essentia

essentia.log.infoActive = False
essentia.log.warningActive = False
import essentia.standard as es  # noqa: E402

SR = 44100
PROFILES = ["edma", "bgate", "krumhansl", "temperley", "shaath", "edmm"]
# Camelot number of each tonic: minor keys are A, major keys are B.
MINOR = {"G#": 1, "Ab": 1, "D#": 2, "Eb": 2, "A#": 3, "Bb": 3, "F": 4, "C": 5, "G": 6, "D": 7, "A": 8, "E": 9, "B": 10, "F#": 11, "Gb": 11, "C#": 12, "Db": 12}
MAJOR = {"B": 1, "F#": 2, "Gb": 2, "C#": 3, "Db": 3, "G#": 4, "Ab": 4, "D#": 5, "Eb": 5, "A#": 6, "Bb": 6, "F": 7, "C": 8, "G": 9, "D": 10, "A": 11, "E": 12}


def camelot(key, scale):
    return f"{(MINOR if scale == 'minor' else MAJOR)[key]}{'A' if scale == 'minor' else 'B'}"


def key_of(audio):
    votes = []
    for p in PROFILES:
        key, scale, strength = es.KeyExtractor(profileType=p, sampleRate=SR)(audio)
        votes.append({"profile": p, "key": f"{key} {scale}", "camelot": camelot(key, scale), "strength": round(float(strength), 3)})
    score = {}
    for v in votes:
        score[v["camelot"]] = score.get(v["camelot"], 0) + v["strength"]
    best = max(score, key=score.get)
    return {
        "camelot": best,
        "key": next(v["key"] for v in votes if v["camelot"] == best),
        "agree": round(sum(v["camelot"] == best for v in votes) / len(votes), 2),
        "confidence": round(score[best] / sum(score.values()), 2),
        "votes": votes,
    }


def coherence(beats, bpm):
    z = np.mean(np.exp(2j * np.pi * beats * bpm / 60))
    return abs(z), z


def grid_of(audio):
    bpm0, beats, _, _, _ = es.RhythmExtractor2013(method="multifeature")(audio)
    b = np.asarray(beats, float)
    best = max(np.arange(bpm0 * 0.98, bpm0 * 1.02, 0.001), key=lambda x: coherence(b, x)[0])
    bpm = max(np.arange(best - 0.002, best + 0.002, 0.0001), key=lambda x: coherence(b, x)[0])
    r, z = coherence(b, bpm)
    per = 60 / bpm
    phase = (np.angle(z) / (2 * np.pi)) % 1 * per
    w = 1024
    spec, win = es.Spectrum(size=w), es.Windowing(type="hann", size=w)
    fr = np.fft.rfftfreq(w, 1 / SR)
    lo, hi = (fr > 30) & (fr < 150), (fr > 1500) & (fr < 6000)
    n = int((len(audio) / SR - phase) / per)
    low, high = np.zeros(n), np.zeros(n)
    for k in range(n):
        c = int((phase + k * per) * SR) - w // 4
        if c < 0 or c + w > len(audio):
            continue
        s = np.asarray(spec(win(audio[c : c + w])))
        low[k], high[k] = s[lo].sum(), s[hi].sum()
    low /= max(1e-9, low.mean())
    high /= max(1e-9, high.mean())
    ks = np.arange(n)

    def score(j):
        m = lambda arr, o: arr[(ks - j - o) % 4 == 0].mean()
        return (m(low, 0) - m(high, 0)) + (m(high, 1) - m(low, 1)) + (m(high, 3) - m(low, 3)) + 0.5 * (m(low, 2) - m(high, 2))

    scores = [score(j) for j in range(4)]
    j = int(np.argmax(scores))
    top = sorted(scores)
    return {
        "bpm": round(float(bpm), 3),
        "offset": round(float((phase + j * per) % (4 * per)), 4),
        "conf": round(float(r), 2),
        "downbeat": round(float(top[-1] - top[-2]), 2),
        "tracker": round(float(bpm0), 2),
    }


def load(path):
    return es.MonoLoader(filename=path, sampleRate=SR)()


def grid_from(mix, drums_path=None):
    mix_grid = grid_of(mix)
    if not drums_path:
        return mix_grid
    drums_grid = grid_of(load(drums_path))
    # Higher phase coherence wins. Drums take a tie so a clean stem is kept.
    if drums_grid["conf"] >= mix_grid["conf"]:
        return {**drums_grid, "source": "drums"}
    return {**mix_grid, "source": "mix"}


mix = load(sys.argv[1])
drums_path = sys.argv[2] if len(sys.argv) > 2 else None
print(json.dumps({**key_of(mix), "grid": grid_from(mix, drums_path)}))
