#!/usr/bin/env python3
# Sections of one track on its beat grid, for make-keys.mjs. Prints one JSON line.
#   python3 sections.py track.wav --bpm 120 --offset 0.5 [--vocals v.wav --drums d.wav]
#
# Every 2 bars (8 beats from the first downbeat) get their loudness and, from
# the stems, how much of the drums and vocals is there. A 2-bar block is
# "quiet" when it is far under the track's loud level, "drumless" when the
# drums drop out while the music plays on, else "full". Runs of the same kind
# are sections; a one-block blip joins its neighbour.
#
# Labels: intro (the start, until the drums and the main level are in), break
# (quiet, or drumless), drop (back to full after a break), hook (a full section
# clearly louder than the rest), main (the other full sections), outro (the
# tail once it drops away for good).
import argparse
import json
import subprocess

import numpy as np

SR = 11025


def decode(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.int16).astype(np.float64) / 32768


def db(y):
    return float(20 * np.log10(np.sqrt(np.mean(y**2)) + 1e-6)) if len(y) else -100.0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("track")
    ap.add_argument("--bpm", type=float, required=True)
    ap.add_argument("--offset", type=float, required=True)
    ap.add_argument("--vocals")
    ap.add_argument("--drums")
    a = ap.parse_args()
    beat = 60 / a.bpm
    bar = 4 * beat
    full = decode(a.track)
    dur = len(full) / SR
    # Bar lines from the first downbeat. Sound before it joins bar 0.
    lines = [a.offset + k * bar for k in range(int((dur - a.offset) / bar) + 2)]
    lines = [x for x in lines if x < dur]
    nbars = len(lines) + (1 if a.offset > 0.5 * bar else 0)
    base = 1 if a.offset > 0.5 * bar else 0

    def span(b0, b1):
        # time span of bars [b0, b1) in bar numbers
        s = 0.0 if b0 == 0 else lines[b0 - base] if b0 - base < len(lines) else dur
        e = lines[b1 - base] if b1 - base < len(lines) else dur
        return max(0.0, s), min(dur, max(s, e))

    blocks = [(b, min(nbars, b + 2)) for b in range(0, nbars, 2)]
    F, D, V = [], [], []
    drums = decode(a.drums) if a.drums else None
    vocals = decode(a.vocals) if a.vocals else None
    for b0, b1 in blocks:
        s, e = span(b0, b1)
        F.append(db(full[int(s * SR) : int(e * SR)]))
        if drums is not None:
            D.append(db(drums[int(s * SR) : int(e * SR)]))
        if vocals is not None:
            V.append(db(vocals[int(s * SR) : int(e * SR)]))
    F = np.array(F)
    ref = float(np.percentile(F, 90))
    quiet = F < ref - 16
    if drums is not None:
        D = np.array(D)
        dref = float(np.percentile(D, 90))
        nodrums = D < max(dref - 13, -45)
    else:
        nodrums = quiet
    if vocals is not None:
        V = np.array(V)
        vref = float(np.percentile(V, 90))
        voc = V > max(vref - 14, -42)
    else:
        voc = None
    kind = ["q" if quiet[i] else "b" if nodrums[i] else "f" for i in range(len(blocks))]

    # runs, then fold one-block blips (not at the ends) into the neighbour before them
    def runs(kind):
        out = []
        for i, k in enumerate(kind):
            if out and out[-1][2] == k:
                out[-1][1] = i + 1
            else:
                out.append([i, i + 1, k])
        return out

    changed = True
    while changed:
        changed = False
        rs = runs(kind)
        for j, (s, e, k) in enumerate(rs):
            # a lone drumless or quiet block between full ones is a real short break: keep it
            if e - s == 1 and 0 < j < len(rs) - 1 and k == "f":
                kind[s] = kind[s - 1]
                changed = True
                break
            if e - s == 1 and j == len(rs) - 1 and j > 0 and k != "q":
                kind[s] = kind[s - 1]
                changed = True
                break
    rs = runs(kind)
    # merge neighbours that became the same kind
    merged = []
    for s, e, k in rs:
        if merged and merged[-1][2] == k:
            merged[-1][1] = e
        else:
            merged.append([s, e, k])
    rs = merged

    n = len(rs)
    labels = ["main"] * n
    i = 0
    while i < n and (rs[i][2] != "f" or F[rs[i][0] : rs[i][1]].mean() < ref - 5):
        labels[i] = "intro"
        i += 1
    if i == n:
        labels = ["main"] * n
    j = n - 1
    while j > 0 and labels[j] == "main" and (rs[j][2] == "q" or F[rs[j][0] : rs[j][1]].mean() < ref - 8):
        labels[j] = "outro"
        j -= 1
    for k in range(n):
        if labels[k] != "main":
            continue
        if rs[k][2] in ("q", "b"):
            labels[k] = "break"
        elif k > 0 and labels[k - 1] == "break":
            labels[k] = "drop"
    fulls = [F[s:e].mean() for k, (s, e, _) in enumerate(rs) if labels[k] in ("main", "drop")]
    if fulls and max(fulls) - min(fulls) > 3:
        med = float(np.median(fulls))
        for k, (s, e, _) in enumerate(rs):
            if labels[k] == "main" and F[s:e].mean() >= med + 1.5:
                labels[k] = "hook"

    out = []
    for k, (s, e, kd) in enumerate(rs):
        m = float(F[s:e].mean())
        item = {
            "start": int(blocks[s][0]),
            "end": int(blocks[e - 1][1]),
            "label": labels[k],
            "db": round(m - ref, 1),
            "energy": round(float(np.clip((m - (ref - 24)) / 24, 0, 1)), 2),
        }
        if drums is not None:
            item["drums"] = bool(np.mean(~nodrums[s:e]) >= 0.5)
        if voc is not None:
            item["vocals"] = bool(np.mean(voc[s:e]) >= 0.5)
        out.append(item)
    print(json.dumps({"sections": out, "bars": nbars}))


if __name__ == "__main__":
    main()
