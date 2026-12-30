# Mixer color models

The master color stage sits after the master XY filter and before the limiter. `lem` stays the default. `urei` and `boz` are fitted to ngspice models of the two real program paths. Switching is a hidden long-press on the mixer lock; the tap still latches the XY effect.

## Sources

UREI 1620:

- Instruction manual with schematics, Internet Archive: https://archive.org/details/studio_UREI-1620_manual
- Same manual PDF used for the drawings: https://archive.org/download/studio_UREI-1620_manual/UREI-1620_manual.pdf
- Specifications, manual pages 2 to 4: house output transformer isolated, +25 dBm into 600 ohm, THD under 0.1% at +4 dBm, response within 1 dB from 20 Hz to 20 kHz.
- Figure 6-3, 1620 Music Mixer schematic, PDF pages 29 and 30. House path: master pot, TL084, complementary 2N2219 / 2N2905 buffer, output transformer into 600 ohm.
- Figure 6-4 block diagram, manual page 23.

Bozak CMA-10-2DL:

- GroupDIY thread with the owner's manual and schematics: https://groupdiy.com/threads/bozak.68700/
- Module schematics and owner's manual scans mirrored from Dale Lee: https://web.archive.org/web/20180425074818/http://djdalelee.tripod.com/bozak.html
- Fabric Astronaut teardown notes: https://fabricastronautblog.wordpress.com/2019/06/27/bozak-cma-10-2dl-pt-2-notes/
- Owner's manual page 5: output capability of twelve volts before clipping. Page 3: main outputs drive loads down to 200 ohm. Page 6: line amp module 1.919.225-11, marked 26 dB / 28 dB.
- Schematic sheets used: the summing amplifier, the tone amplifier, tone network TC-1-3, the 28 dB line amp 1.919.225-11, and the supply board.
- 1975 db Magazine note, high-level gain 27 dB, distortion under 0.2% at 1 kHz: https://www.worldradiohistory.com/Archive-All-Audio/Archive-DB-Magazine/70s/DB-1975-09.pdf

## What was simulated

Level map: +4 dBu RMS at the modeled output is treated as -18 dBFS. The input is then scaled so each circuit reaches that operating point, and the clip point is wherever the circuit itself clips.

Test signals: stepped sines from 20 Hz to 20 kHz, 1 kHz and 100 Hz tones from -30 dBFS up through clip, two-tone IMD at 60 Hz + 7 kHz in a 4:1 ratio, and a drum and bass excerpt from saveher, dreamland, taken from the public playlist.

UREI house path:

- House master at the top of its travel.
- TL084 macromodel with about 3 MHz gain-bandwidth, feedback 56k / 10k, 27 pF.
- Complementary buffer with published-typical 2N2219 and 2N2905 cards, 10 ohm emitters, rails at plus and minus 18 V.
- 1:1 transformer. Magnetizing inductance 8.5 H, winding resistances 18 ohm and 16 ohm, coupling 0.99997, 180 pF secondary capacitance, 600 ohm load.
- Core saturation is a cubic magnetizing-current approximation plus a short lag for mild hysteresis. It is not a full Jiles-Atherton loop. No published transformer drawing was in the manual.

Bozak program path:

- Tone controls at detent. The owner's manual and the published response are flat within 1 dB, so the nonlinear color is taken from the line amp.
- Line amp 1.919.225-11, left channel, parts list values. R7 220 ohm and R8 5.6k set the measured gain at 26.3, about 28 dB.
- Rail 40 V, from the Fabric Astronaut teardown. The supply sheet shows the regulator but not a printed rail number.
- Load 10k. Output coupling 220 uF, series 10 ohm.
- Transistor cards are typical BC107, BC177, 2N6291 and 2N6108 values, not the exact Siemens or RCA date codes.

Substitutions and unknowns:

- No vendor SPICE decks for the original semiconductors.
- UREI transformer inductance, leakage and saturation current are engineering estimates chosen so the small-signal response stays near the published 1 dB window.
- Bozak bias pot is set for a mid-rail output near 20 V, matching the schematic trim note that the pot sets symmetric clip.
- Noise and hiss are not modeled.

## Fitted voices

Same blocks as the LEM stage: low shelf, high shelf, 4x WaveShaper, 10 Hz DC block, makeup. No extra latency beyond the current stage.

| model | low shelf | high shelf | drive | bias | makeup |
| --- | --- | --- | --- | --- | --- |
| lem | 80 Hz +0.7 dB | 15 kHz -0.5 dB | 0.45 | 0.11 | 0.96 |
| urei | 40 Hz +0.11 dB | 15 kHz -1.3 dB | 0.22 | 0.03 | 1.01 |
| boz | 30 Hz +0.02 dB | 18 kHz -0.15 dB | 0.16 | 0.015 | 1.00 |

On the dreamland excerpt, urei is +0.09 dB RMS versus lem and boz is -0.01 dB RMS versus lem.

## Scorecard

Frequency-response error is relative to 1 kHz, 20 Hz to 20 kHz. THD error is the mean absolute difference on the 1 kHz steps at or below 0 dBFS. Harmonic distance is the RMS difference of H2 through H7 at -18 dBFS. Null depth is after level alignment on the 30 s excerpt.

| comparison | FR max dB | FR RMS dB | THD MAE | harmonic distance | IMD model | IMD spice | excerpt null dB |
| --- | --- | --- | --- | --- | --- | --- | --- |
| urei vs UREI spice | 0.735 | 0.373 | 0.00024 | 0.00002 | 0.00010 | 0.000043 | -26.0 |
| boz vs Bozak spice | 0.13 | 0.042 | 0.00081 | 0.00000 | 0.00005 | 0.000043 | -21.9 |
| lem vs UREI spice | 1.51 | 0.704 | 0.00207 | 0.00029 | 0.0015 | 0.000043 | -30.4 |
| lem vs Bozak spice | 0.717 | 0.328 | 0.0013 | 0.00028 | 0.0015 | 0.000043 | -25.0 |

UREI spice, 1 kHz: THD stays under 0.01% through 0 dBFS, then 5.0% at +1 dBFS and 13.7% at +3 dBFS. Output peak stops near 15.1 V. Harmonics at clip are mostly odd.

Bozak spice, 1 kHz: THD stays under 0.02% through -4 dBFS, 0.60% at -1 dBFS, 6.7% at +1 dBFS. Clip begins near the manual's twelve volt figure. Response is within 0.13 dB to 20 kHz.

## Verdict

urei: closer than lem to the UREI house path on frequency response and low-level harmonics. Cleaner than lem. The real path is nearly flat through the mids and a little dark above 10 kHz, and it stays clean until the top of the digital scale.

boz: closer than lem to the Bozak line amp on frequency response. Cleaner and flatter than lem. The real path is the most linear of the three until it reaches clip.

lem: further from both real mixers. Warmer: more low shelf, more second harmonic, more saturation at ordinary program level.

## Playback cost

Each model uses the same chain length and the same 4x oversampling, so latency matches the current LEM stage. Only one chain runs while a model is steady. A switch runs both chains for 40 ms with equal-power gains, then drops the old chain.

## Switch

Long-press the mixer lock for 666 ms to cycle lem, urei, boz. Mouse and touch use that same hold. A shorter press still toggles the XY latch. The chosen model is stored in localStorage. WebMCP `get_master_color` and `set_master_color` include the model field. Bypass of the color stage still works.
