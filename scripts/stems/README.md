# stems

Vocals and drums stems for the deck toggles. Run once per track, offline:

```sh
pip install demucs            # or: uv tool install demucs
ADMIN_PASSWORD=... node scripts/stems/make-stems.mjs --upload
```

Without `--upload` it only writes the files (to `$TMPDIR/sndsys-stems`). With it,
it signs in to `/api/admin`, uploads `stems/<id>/{vocals,drums}.mp3` to Blob and
attaches them to the track; tracks that already have stems are skipped
(`--ids` or `--force` to redo). New uploads in /admin have no stems (their
toggles stay hidden) until this is run.

Keys and beat grids: `node scripts/stems/make-keys.mjs --upload` (same flags)
detects each track's key and beat grid (exact BPM, first downbeat) offline with essentia (`pip install essentia`, or set KEY_PYTHON to
a Python that has it) and saves it as a Camelot code (8A = A minor, 8B = C
major) and the grid for the deck readouts and beat math. Without `--upload` it only prints the keys and
how well the key profiles agree. It also measures each track's loudness (EBU R128, ffmpeg)
for the decks' auto gain; tracks that already have a key and grid only get that.

Format: mono MP3, 64 kbps, at the track's own sample rate. It has to be MP3 at
the same rate as the track: Safari keeps the MP3 encoder delay when decoding and
Chrome trims it, so only a stem with the same delay lines up in both.
