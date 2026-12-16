#!/usr/bin/env python3
# Musical key of one audio file, as a Camelot code. Used by make-keys.mjs.
# Runs essentia's KeyExtractor with several key profiles and takes the
# strength-weighted vote; relative majors and minors share a Camelot number,
# so they count toward the same code's number. Prints one JSON line.
#   python3 key.py track.wav
import json
import sys

import essentia

essentia.log.infoActive = False
essentia.log.warningActive = False
import essentia.standard as es  # noqa: E402

PROFILES = ["edma", "bgate", "krumhansl", "temperley", "shaath", "edmm"]
# Camelot number of each tonic: minor keys are A, major keys are B.
MINOR = {"G#": 1, "Ab": 1, "D#": 2, "Eb": 2, "A#": 3, "Bb": 3, "F": 4, "C": 5, "G": 6, "D": 7, "A": 8, "E": 9, "B": 10, "F#": 11, "Gb": 11, "C#": 12, "Db": 12}
MAJOR = {"B": 1, "F#": 2, "Gb": 2, "C#": 3, "Db": 3, "G#": 4, "Ab": 4, "D#": 5, "Eb": 5, "A#": 6, "Bb": 6, "F": 7, "C": 8, "G": 9, "D": 10, "A": 11, "E": 12}


def camelot(key, scale):
    return f"{(MINOR if scale == 'minor' else MAJOR)[key]}{'A' if scale == 'minor' else 'B'}"


audio = es.MonoLoader(filename=sys.argv[1], sampleRate=44100)()
votes = []
for p in PROFILES:
    key, scale, strength = es.KeyExtractor(profileType=p, sampleRate=44100)(audio)
    votes.append({"profile": p, "key": f"{key} {scale}", "camelot": camelot(key, scale), "strength": round(float(strength), 3)})

score = {}
for v in votes:
    score[v["camelot"]] = score.get(v["camelot"], 0) + v["strength"]
best = max(score, key=score.get)
total = sum(score.values())
# agree: share of profiles on the winning code; confidence: its share of the
# total strength. Below 0.67 agreement the key is worth a listen.
agree = sum(v["camelot"] == best for v in votes) / len(votes)
name = next(v["key"] for v in votes if v["camelot"] == best)
print(json.dumps({"camelot": best, "key": name, "agree": round(agree, 2), "confidence": round(score[best] / total, 2), "votes": votes}))
