// Puts the fine picture on screen. The picture itself is a texture of palette
// indices that never changes; each frame sends a few hundred colors, and the GPU
// looks one up for every pixel. The lights that fall across the sky, and the
// boats, are laid over it in the same pass.

import { boatInParts, KEEL, PARTS, passing, placeBoat, TILE } from "./lake-boats.ts"
import { NEAR, OPEN, type Fine } from "./lake-view.ts"
import {
  auroraLight, beamLight, BLOCK, buildColors, CITY, COLORS, DISSOLVE, HOUSE, HOUSE_N, LAMP, pal, PANES, PIER, STREAK, STREAK_N, WATER, type Frame
} from "./lake-scene.ts"

const TABLE = 512
const TILES = 2 // boats on the water at once

const VERTEX = `#version 300 es
void main() {
  gl_Position = vec4(vec2(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1), 0.0, 1.0);
}`

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
uniform usampler2D uPx, uLight, uVeil;
uniform highp sampler2D uTable;
uniform sampler2D uTile0, uTile1;
uniform ivec4 uBox[${TILES}];
uniform ivec2 uNear; // how close each boat is, in rows under the horizon
uniform ivec2 uSize; // height, rows of sky
uniform ivec3 uStand; // from here to here, what stands in the lake meets it at this row
uniform int uLake; // open water ends at this index
uniform int uKeel; // row of a tile its boat floats at
uniform float uSink;
uniform vec3 uGlow, uSun, uSunLow, uMoon, uMare, uHalo, uLamp;
uniform vec4 uAmount; // glow, sun, moon, halo
uniform vec2 uWest; // how far the sun has gone over to the city's side, and where that starts
uniform vec3 uStar; // strength, curtain, seconds
uniform vec2 uBend; // how much the water bends what it mirrors, fine pixels to a unit
out vec4 color;

vec3 table(int at, int row) { return texelFetch(uTable, ivec2(at, row), 0).rgb; }

bool isLake(int i) { return (i >= ${STREAK} && i < ${STREAK + STREAK_N}) || (i >= ${WATER} && i < uLake); }

bool isLight(int i) { return (i >= ${PANES} && i < ${BLOCK}) || i == ${LAMP}; }

// The same checker the picture is shaded with, so a reflection comes and goes in
// whole pixels and never as a blur.
float bayer(ivec2 p) {
  int v = 0;
  for (int i = 0; i < 3; i++) {
    int x = (p.x >> i) & 1, y = (p.y >> i) & 1;
    v += (((x ^ y) << 1) | y) << (2 * (2 - i));
  }
  return (float(v) + 0.5) / 64.0;
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  p.y = uSize.x - 1 - p.y;
  uint raw = texelFetch(uPx, p, 0).r;
  int index = int(raw & 511u);
  vec3 c = table(index, 0);
  bool open = (raw & ${OPEN}u) != 0u;
  int deep = int(raw >> ${NEAR}) & 31;

  // The lake as a mirror: the waves still come from the cycling colors, this
  // only bends what they carry. Far water moves in thin quick lines, near water
  // in slow wide ones.
  float bend = 0.0, broken = 0.0;
  bool stood = p.x >= uStand.x && p.x < uStand.y;
  int line = stood ? uStand.z : uSize.y;
  bool mirror = uBend.x > 0.0 && p.y >= uSize.y && isLake(index);
  if (mirror) {
    float u = uBend.y, t = uStar.z;
    vec2 q = vec2(p) / u;
    float d = q.y - float(uSize.y) / u, from = float(p.y - line) / u;
    float row = 30.0 * log(1.0 + d * 0.16);
    float swell = sin(q.x * 0.045 + row * 0.35 - t * 0.5) + 0.6 * sin(q.x * 0.13 - row * 0.8 + t * 0.7);
    bend = (sin(row * 1.35 - t * 2.1 + 1.6 * swell) + 0.5 * sin(row * 2.9 + t * 1.3 - swell)) * (0.3 + d * 0.045) * uBend.x;
    broken = 0.5 + 0.5 * sin(row * 1.9 - t * 1.7 + 2.2 * swell);
    int own = int(texelFetch(uPx, ivec2(clamp(p.x + int(round(bend * 0.45 * u)), 0, textureSize(uPx, 0).x - 1), p.y), 0).r & 511u);
    if (isLake(own)) c = table(own, 0);
    ivec2 up = ivec2(clamp(p.x + int(round(bend * u)), 0, textureSize(uPx, 0).x - 1), line - 1 - int(from * (stood ? 1.0 : 1.3) * u));
    if (up.y >= 0 && from >= 0.0) {
      int seen = int(texelFetch(uPx, up, 0).r & 511u);
      // Lights draw out into streaks: each reaches a floor further than it is tall.
      int over = int(texelFetch(uPx, ivec2(up.x, max(0, up.y - int(1.6 * u))), 0).r & 511u);
      if (isLight(over) && !isLight(seen) && seen >= ${CITY} && seen < ${STREAK}) seen = over;
      bool window = isLight(seen), wall = seen >= ${CITY} && seen < ${STREAK}, house = seen >= (stood ? ${PIER} : ${HOUSE}) && seen < ${HOUSE + HOUSE_N};
      int sun = up.y < uSize.y ? int((texelFetch(uLight, up, 0).r >> 2) & 15u) : 0;
      float much = window ? 1.0 : wall ? 0.8 : house ? 0.8 : 0.0;
      vec3 there = table(seen, 0);
      if (!wall && !window && !house && sun > 0 && sun < 7 && float(up.x) >= uWest.y) {
        much = uAmount.y * uWest.x;
        there = mix(uSun, uSunLow, float(sun - 1) / 5.0);
      }
      much *= exp(-from / 34.0) * mix(1.0, broken, clamp(0.4 + d / 14.0, 0.0, 0.9));
      if (bayer(p) < much) c = mix(c, there, window || much > 0.0 && !wall ? 0.75 : 0.5);
    }
  }

  if (p.y < uSize.y) {
    uint light = texelFetch(uLight, p, 0).r;
    int sky = int(light & 3u);
    if (sky != 0) {
      int sun = int((light >> 2) & 15u), moon = int((light >> 6) & 15u), beam = int(light >> 10);
      uint veil = texelFetch(uVeil, p, 0).r;
      bool cloud = sky == 2;
      float thin = cloud ? 0.4 : 1.0; // clouds pass in front
      c += table(int(veil & 255u), 1) * (cloud ? 0.45 : 1.0);
      if (sun > 0) {
        bool east = float(p.x) < uWest.y;
        float side = east ? 1.0 - uWest.x : uWest.x, disc = east ? 0.0 : uAmount.y * side;
        c += uGlow * uAmount.x * side * (sun < 7 ? 1.0 - disc : pow(1.0 - float(sun - 7) / 7.5, 1.6));
        if (sun < 7) c = mix(c, mix(uSun, uSunLow, cloud ? 1.0 : float(sun - 1) / 5.0), disc * thin);
      }
      if (moon >= 7) c += uHalo * uAmount.w * pow(1.0 - float(moon - 7) / 7.5, 1.6);
      else if (moon > 0) c = mix(c, mix(uMoon, uMare, float(moon - 1) / 5.0), uAmount.z * thin);
      if (beam > 0) c += uLamp * texelFetch(uTable, ivec2(beam, 2), 0).r;
      uint star = veil >> 8;
      if (star > 0u && sky == 1) {
        float phase = float(star >> 3);
        float twinkle = 0.62 + 0.38 * sin(uStar.z * (0.7 + mod(phase, 5.0) * 0.31) + phase);
        bool blue = mod(phase, 3.0) > 0.5;
        c = mix(c, blue ? vec3(226, 236, 255) : vec3(255, 236, 220), uStar.x * float(star & 7u) / 7.0 * twinkle * (1.0 - 0.35 * uStar.y));
      }
    }
  }
  c = min(c, 255.0) / 255.0;

  if (open || deep > 0) {
    for (int i = 0; i < ${TILES}; i++) {
      if (!open && uNear[i] <= deep) continue;
      ivec2 q = p - uBox[i].xy;
      if (q.x < 0 || q.y < 0 || q.x >= uBox[i].z || q.y >= uBox[i].w) continue;
      if (mirror && q.y > uKeel) {
        ivec2 m = ivec2(q.x + int(round(bend * 0.8 * uBend.y)), uKeel - (q.y - uKeel) * 5 / 4);
        if (m.x >= 0 && m.y >= 0 && m.x < uBox[i].z) {
          vec4 up = i == 0 ? texelFetch(uTile0, m, 0) : texelFetch(uTile1, m, 0);
          float down = float(q.y - uKeel) / uBend.y;
          if (up.a > 0.5 && bayer(p) < (0.95 - down / 30.0) * mix(1.0, broken, 0.75)) c = mix(c, up.rgb, 0.7);
        }
      }
      vec4 b = i == 0 ? texelFetch(uTile0, q, 0) : texelFetch(uTile1, q, 0);
      c = c * (1.0 - b.a) + b.rgb;
    }
  }
  // The lake sinks into the page's black.
  float down = clamp((float(p.y) + 1.0 - (float(uSize.x) - uSink)) / uSink, 0.0, 1.0);
  color = vec4(c * pow(1.0 - down, 1.5), 1.0);
}`

// Where a fine pixel isn't a whole number of screen pixels, the picture is drawn
// at its own size first and then spread over the screen: a screen pixel that
// straddles two fine ones is a mix of both, so every fine pixel is as wide as
// the next.
const SPREAD = `#version 300 es
precision highp float;
uniform sampler2D uFrom;
uniform vec2 uFine; // the picture's size
uniform float uTimes; // screen pixels to a fine one
out vec4 color;
void main() {
  vec2 at = gl_FragCoord.xy / uTimes, edge = floor(at + 0.5);
  color = vec4(texture(uFrom, (edge + clamp((at - edge) * uTimes, -0.5, 0.5)) / uFine).rgb, 1.0);
}`

export type Lens = {
  load: (picture: Fine, cell: number) => boolean // with how many screen pixels one of the picture's takes
  draw: (f: Frame) => void
  free: () => void
  readonly gpu: boolean
  readonly most: number // finest step it keeps up at
  readonly evens: boolean // can show a step that isn't a whole number of screen pixels
  readonly k: number // of the picture that is loaded, 0 for none
  readonly cols: number
  readonly place: Fine["place"] | null
  readonly cell: number
}

export const makeLens = (canvas: HTMLCanvasElement): Lens | null => {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power" })
  if (!gl) return null
  const build = (fragment: string) => {
    const made = gl.createProgram()!
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const s = gl.createShader(type)!
      gl.shaderSource(s, source)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        console.warn("lake: shader", gl.getShaderInfoLog(s))
        return null
      }
      gl.attachShader(made, s)
    }
    gl.linkProgram(made)
    return gl.getProgramParameter(made, gl.LINK_STATUS) ? made : null
  }
  const program = build(FRAGMENT), spread = build(SPREAD)
  if (!program || !spread) return null
  gl.useProgram(program)
  gl.bindVertexArray(gl.createVertexArray())
  const at = (name: string) => gl.getUniformLocation(program, name)
  const names = ["uPx", "uLight", "uVeil", "uTable", "uTile0", "uTile1"]
  const textures = names.map((name, i) => {
    const t = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0 + i)
    gl.bindTexture(gl.TEXTURE_2D, t)
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST)
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE)
    gl.uniform1i(at(name), i)
    return t
  })
  const u = Object.fromEntries(["uSize", "uSink", "uGlow", "uSun", "uSunLow", "uMoon", "uMare", "uHalo", "uLamp", "uAmount", "uWest", "uStar", "uBend", "uKeel", "uStand", "uLake"].map((n) => [n, at(n)]))
  const boxAt = at("uBox"), nearAt = at("uNear")
  const table = new Float32Array(TABLE * 3 * 4)
  gl.activeTexture(gl.TEXTURE3)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, TABLE, 3, 0, gl.RGBA, gl.FLOAT, table)

  const pens = Array.from({ length: TILES }, () => document.createElement("canvas").getContext("2d", { willReadFrequently: true }))
  const shown = Array.from({ length: TILES }, () => ({ name: "", at: 0, parts: null as Generator<void> | null }))
  let drew = 0
  const boxes = new Int32Array(TILES * 4), nears = new Int32Array(TILES)
  let place: Fine["place"] = "raft", split = 0
  let k = 0, cols = 0, cell = 0, w = 0, h = 0
  let uneven = false
  const page = gl.createTexture(), frame = gl.createFramebuffer()
  textures.push(page)

  const load = (picture: Fine, screen: number) => {
    cell = screen
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number
    if (picture.w > max || picture.h > max || gl.isContextLost()) return false
    w = picture.w
    h = picture.h
    uneven = cell % picture.k !== 0
    const times = uneven ? cell / picture.k : 1
    canvas.width = Math.round(w * times)
    canvas.height = Math.round(h * times)
    gl.activeTexture(gl.TEXTURE6)
    gl.bindTexture(gl.TEXTURE_2D, page)
    if (uneven) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR)
      for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE)
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, page, 0)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.useProgram(spread)
      gl.uniform1i(gl.getUniformLocation(spread, "uFrom"), 6)
      gl.uniform2f(gl.getUniformLocation(spread, "uFine"), w, h)
      gl.uniform1f(gl.getUniformLocation(spread, "uTimes"), times)
    }
    gl.useProgram(program)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    for (const [i, data, rows] of [[0, picture.px, picture.h], [1, picture.light, picture.rows], [2, picture.veil, picture.rows]] as const) {
      gl.activeTexture(gl.TEXTURE0 + i)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16UI, picture.w, rows, 0, gl.RED_INTEGER, gl.UNSIGNED_SHORT, data)
    }
    gl.uniform2i(u.uSize!, picture.h, picture.rows)
    k = picture.k
    cols = picture.w / k
    gl.uniform1f(u.uSink!, DISSOLVE * k)
    gl.uniform1i(u.uKeel!, KEEL * k)
    const { stand, lake } = picture.spot
    gl.uniform3i(u.uStand!, Math.round(stand[0] * k), Math.round(stand[1] * k), Math.round(stand[2] * k))
    gl.uniform1i(u.uLake!, lake)
    split = picture.spot.split * k
    place = picture.place
    pens.forEach((pen, i) => {
      if (!pen) return
      shown[i] = { name: "", at: 0, parts: null }
      pen.canvas.width = TILE.w * k
      pen.canvas.height = TILE.h * k
      gl.activeTexture(gl.TEXTURE4 + i)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, TILE.w * k, TILE.h * k, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    })
    return gl.getError() === gl.NO_ERROR
  }

  const draw = (given: Frame) => {
    if (!k || gl.isContextLost()) return
    const f = { ...given, place }
    buildColors(f)
    const o = f.hour
    const cur = auroraLight(f), shell = beamLight(f)
    for (let i = 0; i < COLORS; i++) for (let c = 0; c < 3; c++) table[i * 4 + c] = pal[i * 3 + c]!
    for (let i = 0; i < 256; i++) for (let c = 0; c < 3; c++) table[(TABLE + i) * 4 + c] = cur[i * 3 + c]!
    for (let i = 0; i < 33; i++) table[(TABLE * 2 + i) * 4] = shell[i]!
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.activeTexture(gl.TEXTURE3)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TABLE, 3, gl.RGBA, gl.FLOAT, table)

    boxes.fill(0)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    // A boat moves every frame. The drawing of it, with its crowd, is the most
    // work in a frame, so that is done about 30 times a second, one boat at a time
    // and a part of it in each frame.
    const at = performance.now()
    let parts = Math.max(1, Math.ceil((PARTS * Math.min(34, at - drew)) / 34))
    drew = at
    const seat = (boat: ReturnType<typeof passing>[number], i: number) => {
      const place = placeBoat(k, boat)
      nears[i] = place.row
      boxes.set([Math.round(place.x * k), Math.round(place.y * k), TILE.w * k, TILE.h * k], i * 4)
    }
    passing(f, cols).slice(0, TILES).forEach((boat, i) => {
      const pen = pens[i], old = shown[i]!
      if (!pen) return
      const name = `${boat.kind}${boat.way}`, age = at - old.at
      const fresh = old.name !== name
      if (fresh) old.parts = null
      if (fresh || ((age > 30 || old.parts) && parts > 0)) {
        if (!old.parts) {
          old.parts = boatInParts(pen, k, boat, f)
          old.at = at
        }
        if (fresh) old.name = ""
        while (fresh || parts > 0) {
          parts--
          if (!old.parts.next().done) {
            // On a slow phone the crowd would rather move in larger steps than hold up the lake.
            if (!fresh && performance.now() - at > 5) parts = 0
            continue
          }
          old.parts = null
          break
        }
        if (old.parts) return seat(boat, i)
        gl.activeTexture(gl.TEXTURE4 + i)
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, pen.canvas)
        shown[i] = { name, at: old.at, parts: null }
      }
      seat(boat, i)
    })
    gl.uniform2iv(nearAt, nears)
    gl.uniform4iv(boxAt, boxes)

    for (const [name, v] of [["uGlow", o.glow], ["uSun", o.sun], ["uSunLow", o.sunLow], ["uMoon", o.moon], ["uMare", o.mare], ["uHalo", o.halo], ["uLamp", o.lamp]] as const) gl.uniform3f(u[name]!, v[0], v[1], v[2])
    gl.uniform4f(u.uAmount!, o.glowA * (1 + 0.5 * f.low * f.aurora), o.sunA, o.moonA, o.haloA)
    gl.uniform2f(u.uWest!, split < 0 ? 1 : o.west, split)
    gl.uniform2f(u.uBend!, f.bend ?? 1, k)
    gl.uniform3f(u.uStar!, o.starA, f.aurora * o.auroraA, f.drift % 3600)
    gl.bindFramebuffer(gl.FRAMEBUFFER, uneven ? frame : null)
    gl.viewport(0, 0, w, h)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    if (!uneven) return
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.useProgram(spread)
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.useProgram(program)
  }

  const free = () => {
    k = 0
    textures.forEach((t) => gl.deleteTexture(t))
    gl.deleteProgram(program)
    gl.deleteProgram(spread)
    gl.deleteFramebuffer(frame)
    gl.getExtension("WEBGL_lose_context")?.loseContext()
  }
  return { load, draw, free, gpu: true, most: 99, evens: true, get k() { return k }, get cols() { return cols }, get cell() { return cell }, get place() { return k ? place : null } }
}
