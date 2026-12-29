// sndsys.co per-deck record shader.
//
// One disc fills the canvas: Deck A or Deck B, chosen by params.deck.x.
// The groove ring sits outside the cover-art label cutout and inside the rim,
// matching the existing platter geometry. Audio bands light chrome grooves,
// album tint washes the ring, and beat phase adds a specular highlight.
// params.deck.y is platter spin in turns so the sheen follows scratch.
// prefers-reduced-motion is handled by the browser fallback; the reduced
// flag still freezes time-based motion for headless checks.

struct Params {
  resolution: vec2f,
  time: f32,
  reduced: f32,
  deckA: vec4f,
  deckA2: vec4f,
  deckB: vec4f,
  deckB2: vec4f,
  mix: vec4f,   // crossfader, beat phase, bpm, dpr
  tintA: vec4f,
  tintB: vec4f,
  deck: vec4f,  // 0 = A / 1 = B, spin turns, label radius, unused
}

@group(0) @binding(0) var<uniform> params: Params;

const PI: f32 = 3.14159265;
const TAU: f32 = 6.28318530;
const BANDS: i32 = 7;

fn bandOf(i: i32, isB: bool) -> f32 {
  if (isB) {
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

fn hash21(p: vec2f) -> f32 {
  var p3 = fract(vec3f(p.x, p.y, p.x) * 0.1031);
  p3 = p3 + dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

fn bayer2(p: vec2f) -> f32 { return fract(p.x * 0.5 + p.y * p.y * 0.75); }
fn bayer4(p: vec2f) -> f32 { return bayer2(p * 0.5) * 0.25 + bayer2(p); }
fn bayer8(p: vec2f) -> f32 { return bayer4(p * 0.5) * 0.25 + bayer2(p); }

fn holo(t: f32) -> vec3f {
  let stops = array<vec3f, 8>(
    vec3f(0.851, 0.851, 0.851),
    vec3f(0.624, 0.910, 1.000),
    vec3f(0.788, 0.839, 1.000),
    vec3f(0.878, 0.659, 1.000),
    vec3f(1.000, 0.788, 0.890),
    vec3f(1.000, 0.890, 0.604),
    vec3f(0.784, 1.000, 0.847),
    vec3f(0.659, 0.941, 1.000),
  );
  let x = fract(t) * 8.0;
  let i = i32(floor(x));
  let f = smoothstep(0.0, 1.0, fract(x));
  return mix(stops[i], stops[(i + 1) % 8], f);
}

fn chromeEnv(h: f32) -> f32 {
  let sky = mix(0.42, 1.0, smoothstep(0.0, 0.9, h));
  let floor_ = mix(0.02, 0.20, smoothstep(-0.9, -0.05, h));
  var c = mix(floor_, sky, smoothstep(-0.05, 0.05, h));
  c = c + exp(-pow((h - 0.02) * 11.0, 2.0)) * 0.7;
  c = c + exp(-pow((h + 0.34) * 24.0, 2.0)) * 0.30;
  return c;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let res = params.resolution;
  let px = uv * res;
  let p = (uv - 0.5) * 2.0;
  let motion = 1.0 - step(0.5, params.reduced);
  let t = params.time * motion;
  let dpr = max(params.mix.w, 1.0);
  let pxScale = res.y * 0.5 / dpr;

  let isB = params.deck.x > 0.5;
  let spin = params.deck.y;
  let labelR = clamp(params.deck.z, 0.18, 0.86);
  let xf = clamp(params.mix.x, 0.0, 1.0);
  let phase = fract(params.mix.y);
  let beat = pow(1.0 - phase, 4.0);
  let gain = select(cos(xf * PI * 0.5), sin(xf * PI * 0.5), isB);
  let level = select(params.deckA2.w, params.deckB2.w, isB) * gain;
  let tint = select(params.tintA, params.tintB, isB);

  let rad = length(p);
  let ang = atan2(p.y, p.x);
  let R = 0.985;
  let aa = 1.5 / max(pxScale, 1.0);
  let inside = 1.0 - smoothstep(R - aa, R + aa, rad);
  let inLabel = 1.0 - smoothstep(labelR - aa, labelR + aa, rad);
  let ring = inside * (1.0 - inLabel);

  let g0 = labelR + 0.015;
  let g1 = R - 0.018;
  let pitch = max((g1 - g0) / f32(BANDS), 0.001);
  let bandF = (rad - g0) / pitch;
  let bi = clamp(i32(floor(bandF)), 0, BANDS - 1);
  let inGrooves = step(g0, rad) * step(rad, g1);
  let v = bandOf(bi, isB) * (0.22 + 0.78 * gain);

  // Canvas rides the spin layer, so UV already follows scratch. Keep the
  // specular light fixed on screen by offsetting it with the platter angle.
  let discAng = ang;
  let lightAng = ang + spin * TAU;
  let groove = 0.5 + 0.5 * cos(rad * pxScale * 1.9 * TAU / 3.0);
  let sheen = pow(abs(cos(lightAng + 0.6)), 10.0);
  let holoT = discAng / TAU + 0.5556 + rad * 0.40 + t * 0.011;
  let holoCol = holo(holoT);

  let low = select(
    params.deckA.x * 0.6 + params.deckA.y * 0.4,
    params.deckB.x * 0.6 + params.deckB.y * 0.4,
    isB
  );
  let ripple = sin(rad * 24.0 - t * 2.2 + sin(discAng * 3.0 + t * 0.6) * 1.6) * low * motion;

  let ringU = fract(bandF + ripple * 0.08) - 0.5;
  let ridge = 1.0 - smoothstep(0.20, 0.33, abs(ringU));
  let chrome = chromeEnv(clamp(-ringU * 1.8 + ripple * 0.45, -1.0, 1.0));
  let bandCol = holo(0.04 + (f32(bi) + 0.5) / f32(BANDS) * 0.86 + select(0.0, 0.46, isB) + t * 0.008);

  var col = vec3f(0.030, 0.030, 0.034) + vec3f(0.040) * groove;
  col = col + mix(vec3f(0.16), holoCol * 0.28, 0.70) * sheen * (0.50 + 0.50 * groove);
  col = col + vec3f(ridge * inGrooves * (0.040 + 0.05 * sheen));

  let lit = ridge * pow(clamp(v, 0.0, 1.0), 0.62) * inGrooves;
  let body = mix(vec3f(chrome), bandCol * (0.45 + 0.75 * chrome), 0.62);
  col = col + body * lit * 1.05;
  let core = 1.0 - smoothstep(0.0, 0.16, abs(ringU));
  col = col + mix(bandCol, vec3f(1.0), 0.55) * core * smoothstep(0.50, 1.0, v) * 0.40 * inGrooves;

  let sweepAng = phase * TAU - PI * 0.5;
  let da = atan2(sin(lightAng - sweepAng), cos(lightAng - sweepAng));
  let streak = exp(-da * da * 11.0) * ring;
  col = col + mix(vec3f(1.0), holoCol, 0.4) * streak * (0.025 + 0.20 * beat) * (0.30 + 0.70 * level) * motion;

  let hi = select(params.deckA2.y * 0.5 + params.deckA2.z * 0.5, params.deckB2.y * 0.5 + params.deckB2.z * 0.5, isB) * gain;
  let sparkleCell = floor(px / (dpr * 2.0));
  let sparkle = step(0.988 - hi * 0.035, hash21(sparkleCell + floor(t * 11.0)));
  col = col + holo(holoT + 0.3) * sparkle * hi * ring * 0.55;

  col = mix(col, col * (0.62 + tint.rgb * 0.78), tint.w * 0.48);

  let rim = 1.0 - smoothstep(0.6 * dpr, 1.8 * dpr, abs(rad - R) * pxScale);
  col = col + mix(vec3f(0.78), holoCol, 0.55) * rim * (0.28 + 0.32 * level);

  let dp = floor(px / dpr);
  let lum = dot(col, vec3f(0.299, 0.587, 0.114));
  let dAmt = smoothstep(0.004, 0.05, lum) * (1.0 - smoothstep(0.92, 1.0, lum));
  col = col + (bayer8(dp) - 0.5) * (1.0 / 20.0) * dAmt;
  col = col / (1.0 + max(col - 0.82, vec3f(0.0)) * 1.6);
  col = clamp(col, vec3f(0.0), vec3f(1.0));

  let alpha = ring * (0.58 + 0.34 * clamp(level + v, 0.0, 1.0));
  return vec4f(col * alpha, alpha);
}
