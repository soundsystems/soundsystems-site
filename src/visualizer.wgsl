// sndsys.co vgpu visualizer: a dithered liquid-chrome platter.
//
// Deck A owns the left half of the disc, Deck B the right half; the crossfader
// (0 = all A, 1 = all B) dims the deck it cuts, on an equal-power curve.
// Each deck drives 7 groove bands, the same Hairline Phosphor bands used by
// src/phosphor-levels.ts (sub 30-60 Hz ... air 4-14 kHz). Each band is a
// chrome groove ring: sub sits at the label edge, air at the rim. The ring
// lights from the side axis (9 o'clock for A, 3 o'clock for B) and spreads
// toward the top and bottom as the band gets louder, mirrored like a
// hardware spectrum. Sub + bass push a liquid ripple through the chrome,
// highs sparkle the outer grooves, and the beat phase sweeps a specular
// streak around the platter once per beat. prefers-reduced-motion freezes
// every time-based motion and keeps only the audio levels.

struct Params {
  resolution: vec2f, // render target size in px
  time: f32,         // seconds
  reduced: f32,      // 1 = prefers-reduced-motion
  deckA: vec4f,      // sub, bass, low-mid, mid   (0..1)
  deckA2: vec4f,     // high-mid, presence, air, level
  deckB: vec4f,
  deckB2: vec4f,
  mix: vec4f,        // crossfader (0 = A, 1 = B), beat phase 0..1, bpm, dpr
  tintA: vec4f,      // deck A album tint rgb, w = amount
  tintB: vec4f,      // deck B album tint rgb, w = amount
}

@group(0) @binding(0) var<uniform> params: Params;

const PI: f32 = 3.14159265;
const TAU: f32 = 6.28318530;
const BANDS: i32 = 7;

fn bandA(i: i32) -> f32 {
  switch i {
    case 0: { return params.deckA.x; }
    case 1: { return params.deckA.y; }
    case 2: { return params.deckA.z; }
    case 3: { return params.deckA.w; }
    case 4: { return params.deckA2.x; }
    case 5: { return params.deckA2.y; }
    default: { return params.deckA2.z; }
  }
}

fn bandB(i: i32) -> f32 {
  switch i {
    case 0: { return params.deckB.x; }
    case 1: { return params.deckB.y; }
    case 2: { return params.deckB.z; }
    case 3: { return params.deckB.w; }
    case 4: { return params.deckB2.x; }
    case 5: { return params.deckB2.y; }
    default: { return params.deckB2.z; }
  }
}

fn hash21(p: vec2f) -> f32 {
  var p3 = fract(vec3f(p.x, p.y, p.x) * 0.1031);
  p3 = p3 + dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x),
    mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x),
    u.y);
}

// 8x8 ordered Bayer matrix, recursive construction, returns 0..1.
fn bayer2(p: vec2f) -> f32 { return fract(p.x * 0.5 + p.y * p.y * 0.75); }
fn bayer4(p: vec2f) -> f32 { return bayer2(p * 0.5) * 0.25 + bayer2(p); }
fn bayer8(p: vec2f) -> f32 { return bayer4(p * 0.5) * 0.25 + bayer2(p); }

// sndsys platter hologram: the conic ring palette from styles.css.
fn holo(t: f32) -> vec3f {
  let stops = array<vec3f, 8>(
    vec3f(0.851, 0.851, 0.851), // #d9d9d9
    vec3f(0.624, 0.910, 1.000), // #9fe8ff
    vec3f(0.788, 0.839, 1.000), // #c9d6ff
    vec3f(0.878, 0.659, 1.000), // #e0a8ff
    vec3f(1.000, 0.788, 0.890), // #ffc9e3
    vec3f(1.000, 0.890, 0.604), // #ffe39a
    vec3f(0.784, 1.000, 0.847), // #c8ffd8
    vec3f(0.659, 0.941, 1.000), // #a8f0ff
  );
  let x = fract(t) * 8.0;
  let i = i32(floor(x));
  let f = smoothstep(0.0, 1.0, fract(x));
  return mix(stops[i], stops[(i + 1) % 8], f);
}

// Liquid-chrome studio environment: dark floor, bright horizon, soft sky.
fn chromeEnv(h: f32) -> f32 {
  let sky = mix(0.42, 1.0, smoothstep(0.0, 0.9, h));
  let floor_ = mix(0.02, 0.20, smoothstep(-0.9, -0.05, h));
  var c = mix(floor_, sky, smoothstep(-0.05, 0.05, h));
  c = c + exp(-pow((h - 0.02) * 11.0, 2.0)) * 0.7;
  c = c + exp(-pow((h + 0.34) * 24.0, 2.0)) * 0.30;
  return c;
}

fn liquid(p: vec2f, rad: f32, low: f32, motion: f32) -> f32 {
  let t = params.time * motion;
  let ang = atan2(p.y, p.x);
  let ripple = sin(rad * 24.0 - t * 2.2 + sin(ang * 3.0 + t * 0.6) * 1.6);
  let wobble = (noise(vec2f(cos(ang) * 2.0 + sin(ang) * 1.3, rad * 5.0 - t * 0.35)) - 0.5) * 2.0;
  return (ripple * 0.6 + wobble * 0.4) * low;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let res = params.resolution;
  let px = uv * res;
  let aspect = res.x / res.y;
  let p = (uv - 0.5) * vec2f(aspect, 1.0) * 2.0; // -1..1 vertically
  let motion = 1.0 - step(0.5, params.reduced);
  let t = params.time * motion;
  let dpr = max(params.mix.w, 1.0);
  let pxScale = res.y * 0.5 / dpr; // css px per unit

  let xf = clamp(params.mix.x, 0.0, 1.0);
  let phase = fract(params.mix.y);
  let beat = pow(1.0 - phase, 4.0);

  let lowA = params.deckA.x * 0.6 + params.deckA.y * 0.4;
  let lowB = params.deckB.x * 0.6 + params.deckB.y * 0.4;
  let gainA = cos(xf * PI * 0.5);
  let gainB = sin(xf * PI * 0.5);
  let energy = clamp(params.deckA2.w * gainA + params.deckB2.w * gainB, 0.0, 1.0);

  let R = 0.82;
  let rad = length(p);
  let ang = atan2(p.y, p.x);

  // deck split: A left, B right
  // each half belongs to its own deck; the crossfader only moves the levels
  let isB = p.x > 0.0;
  let deckGain = select(gainA, gainB, isB);
  let low = select(lowA, lowB, isB);
  let sideTint = select(mix(vec3f(0.8), params.tintA.rgb, params.tintA.w), mix(vec3f(0.8), params.tintB.rgb, params.tintB.w), isB);

  let aa = 1.5 / pxScale;
  let inside = 1.0 - smoothstep(R - aa, R + aa, rad);
  let labelR = R * 0.36;
  let holeR = R * 0.040;
  let inLabel = 1.0 - smoothstep(labelR - aa, labelR + aa, rad);
  let inHole = 1.0 - smoothstep(holeR - aa, holeR + aa, rad);

  var col = vec3f(0.0);

  // ---- background halo ----
  let halo = exp(-pow((rad - R) * 7.0, 2.0)) * step(R, rad);
  let haloGain = mix(gainA, gainB, smoothstep(-0.25, 0.25, p.x));
  col = col + sideTint * halo * (0.025 + 0.16 * energy * haloGain);

  // ---- vinyl base: dark, with fine grooves and an anisotropic sheen ----
  let groovePhase = rad * pxScale * 1.9;
  let groove = 0.5 + 0.5 * cos(groovePhase * TAU / 3.0);
  let spin = t * (33.333 / 60.0) * 0.25; // platter turns, slowed for calm
  let sa = ang - spin * TAU + 0.6;
  let sheen = pow(abs(cos(sa)), 10.0);
  let holoT = ang / TAU + 0.5556 + rad * 0.40 + t * 0.011;
  let holoCol = holo(holoT);
  var disc = vec3f(0.040, 0.040, 0.044) + vec3f(0.050) * groove;
  disc = disc + mix(vec3f(0.18), holoCol * 0.30, 0.70) * sheen * (0.55 + 0.45 * groove);

  // ---- spectrum rings ----
  let g0 = labelR + (R - labelR) * 0.07;
  let g1 = R - (R - labelR) * 0.06;
  let pitch = (g1 - g0) / f32(BANDS);
  let bandF = (rad - g0) / pitch;
  let bi = clamp(i32(floor(bandF)), 0, BANDS - 1);
  let inGrooves = step(g0, rad) * step(rad, g1);
  let vRaw = select(bandA(bi), bandB(bi), isB);
  let v = vRaw * (0.20 + 0.80 * deckGain);

  // ring profile: a chrome ridge per band, lifted by liquid bass ripple
  let lq = liquid(p, rad, low, motion);
  let ringU = fract(bandF + lq * 0.10) - 0.5; // -0.5..0.5 across the lane
  let ridge = 1.0 - smoothstep(0.20, 0.33, abs(ringU));
  // fake normal across the ridge for chrome shading
  let slope = -ringU * 2.0;
  let chrome = chromeEnv(clamp(slope * 0.9 + lq * 0.5, -1.0, 1.0));

  // angular spread from the side axis
  let sAng = abs(atan2(p.y, abs(p.x))) / (PI * 0.5); // 0 at 3/9 o'clock, 1 at 6/00
  let reach = 0.05 + 0.80 * pow(clamp(v, 0.0, 1.0), 0.9);
  let arc = 1.0 - smoothstep(reach - 0.09, reach + 0.02, sAng);
  let tail = exp(-max(sAng - reach, 0.0) * 6.0);

  let bandCol = holo(0.04 + (f32(bi) + 0.5) / f32(BANDS) * 0.86 + select(0.0, 0.46, isB) + lq * 0.05 + t * 0.008);
  let lit = ridge * arc * pow(clamp(v, 0.0, 1.0), 0.6) * inGrooves;

  // unlit ring: faint machined groove so the platter reads when quiet
  let idleRing = ridge * inGrooves * (0.045 + 0.05 * sheen);
  disc = disc + vec3f(idleRing);

  // lit ring: chrome body tinted by the band's hologram stop
  let body = mix(vec3f(chrome), bandCol * (0.45 + 0.75 * chrome), 0.62);
  disc = disc + body * lit * 1.15;
  disc = disc + bandCol * ridge * tail * pow(v, 1.5) * 0.22 * inGrooves * (1.0 - arc);
  // hot core on loud bands
  let core = 1.0 - smoothstep(0.0, 0.16, abs(ringU));
  disc = disc + mix(bandCol, vec3f(1.0), 0.55) * core * arc * smoothstep(0.55, 1.0, v) * 0.45 * inGrooves;

  // peak hairline at the arc tip
  let tip = exp(-pow((sAng - reach) * 34.0, 2.0)) * ridge * smoothstep(0.04, 0.25, v) * inGrooves;
  disc = disc + mix(bandCol, vec3f(1.0), 0.4) * tip * 0.5;

  // ---- beat streak ----
  let sweepAng = phase * TAU - PI * 0.5;
  let da = atan2(sin(ang - sweepAng), cos(ang - sweepAng));
  let streak = exp(-da * da * 11.0) * smoothstep(labelR, labelR + 0.04, rad) * (1.0 - smoothstep(R - 0.02, R, rad));
  disc = disc + mix(vec3f(1.0), holoCol, 0.4) * streak * (0.03 + 0.22 * beat) * (0.30 + 0.70 * energy) * motion;

  // ---- high sparkle ----
  let hi = select(params.deckA2.y * 0.5 + params.deckA2.z * 0.5, params.deckB2.y * 0.5 + params.deckB2.z * 0.5, isB) * deckGain;
  let sparkleCell = floor(px / (dpr * 2.0));
  let sparkle = step(0.988 - hi * 0.035, hash21(sparkleCell + floor(t * 11.0)));
  let outer = smoothstep(g0 + pitch * 4.5, g1, rad) * (1.0 - smoothstep(R - 0.01, R, rad));
  disc = disc + holo(holoT + 0.3) * sparkle * hi * outer * 0.75;

  // album tint wash per side
  let tint = select(params.tintA.rgb, params.tintB.rgb, isB);
  let tintAmt = select(params.tintA.w, params.tintB.w, isB);
  disc = mix(disc, disc * (0.6 + tint * 0.8), tintAmt * 0.5);

  // ---- label ----
  let labelRing = 1.0 - smoothstep(0.6 * dpr, 1.6 * dpr, abs(rad - labelR) * pxScale);
  let labelRing2 = 1.0 - smoothstep(0.4 * dpr, 1.2 * dpr, abs(rad - labelR * 0.88) * pxScale);
  var label = vec3f(0.028, 0.028, 0.031);
  label = label + vec3f(0.62) * labelRing * (0.40 + 0.45 * energy);
  label = label + holoCol * labelRing2 * (0.08 + 0.22 * energy);
  label = mix(label, vec3f(0.0), inHole);
  let holeRim = 1.0 - smoothstep(0.5 * dpr, 1.4 * dpr, abs(rad - holeR) * pxScale);
  label = label + vec3f(0.48) * holeRim;
  disc = mix(disc, label, inLabel);

  // ---- outer rim ----
  let rim = 1.0 - smoothstep(0.6 * dpr, 1.8 * dpr, abs(rad - R) * pxScale);
  disc = disc + mix(vec3f(0.80), holoCol, 0.6) * rim * (0.42 + 0.40 * energy);

  col = mix(col, disc, inside);

  // ---- ordered dither locked to the device pixel grid ----
  let dp = floor(px / dpr);
  let bayer = bayer8(dp);
  let lum = dot(col, vec3f(0.299, 0.587, 0.114));
  let dAmt = smoothstep(0.004, 0.05, lum) * (1.0 - smoothstep(0.92, 1.0, lum));
  col = col + (bayer - 0.5) * (1.0 / 20.0) * dAmt;

  col = col / (1.0 + max(col - 0.82, vec3f(0.0)) * 1.6);
  col = clamp(col, vec3f(0.0), vec3f(1.0));
  let alpha = clamp(inside + halo * (0.35 + 0.65 * energy), 0.0, 1.0);
  return vec4f(col * alpha, alpha);
}
