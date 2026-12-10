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

Format: mono MP3, 64 kbps, at the track's own sample rate. It has to be MP3 at
the same rate as the track: Safari keeps the MP3 encoder delay when decoding and
Chrome trims it, so only a stem with the same delay lines up in both.
