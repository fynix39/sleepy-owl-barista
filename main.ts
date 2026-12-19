// Brewed to Perfection: a sleepy owl barista's first latte art.
//
// One 1024x1024 storybook picture drawn entirely in code with the Node.js
// standard library only (node:fs, node:path, node:zlib) -- no packages, no
// network, no external files or fonts. A tiny drowsy owl in a cafe apron,
// one eye half-shut, feathers ruffled, pours steamed milk from a little
// steel pitcher into a big ceramic mug, revealing a hilariously crooked
// latte heart: one lobe far bigger than the other, tilted well off true.
//
// The scene is rasterized by hand (scanline polygon fill, stroked paths
// with round caps/joins, radial glows) at 2x supersampling, box-downscaled
// for clean anti-aliased edges, and encoded as PNG by a small built-in
// encoder. Output: $MAKEFUN_OUTPUT_DIR/entry.png (default /output).

// CommonJS requires: plain JavaScript that also parses as .ts under
// Node's type stripping, with no module-format assumptions.
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const SS = 2;               // supersampling factor
const W = 1024, H = 1024;   // final size
const CW = W * SS, CH = H * SS;
const canvas = new Uint8ClampedArray(CW * CH * 4);

// ---------------------------------------------------------------- palette
const WALL_TOP = [250, 231, 199], WALL_BOT = [243, 205, 164];
const WOOD = [166, 110, 70], WOOD_D = [138, 86, 52];
const OWL = [146, 94, 58], OWL_D = [110, 66, 38], OWL_DD = [82, 48, 28];
const FACE = [250, 230, 196];
const APRON = [138, 168, 136], APRON_D = [104, 138, 104];
const TERRA = [201, 111, 74], TERRA_D = [168, 84, 54];
const LATTE = [178, 118, 62], LATTE_D = [150, 94, 46];
const FOAM = [255, 246, 226];
const INK = [62, 38, 24];
const STEEL = [176, 188, 198], STEEL_D = [128, 142, 154];
const BLUSH = [242, 160, 140];

const rgba = (c, a = 255) => [c[0], c[1], c[2], a];

// ------------------------------------------------------------ pixel core
// Source-over blend one pixel (device coordinates, color 0-255).
function blendPx(i, sr, sg, sb, sa) {
  if (sa >= 255) {
    canvas[i] = sr; canvas[i + 1] = sg; canvas[i + 2] = sb; canvas[i + 3] = 255;
    return;
  }
  if (sa <= 0) return;
  const a = sa / 255, ia = 1 - a;
  canvas[i] = sr * a + canvas[i] * ia;
  canvas[i + 1] = sg * a + canvas[i + 1] * ia;
  canvas[i + 2] = sb * a + canvas[i + 2] * ia;
  canvas[i + 3] = 255;
}

// Scanline polygon fill. Points are in 1024-space; `fill` is [r,g,b,a] or
// a function (yIn1024Space) => [r,g,b,a] for vertical gradients.
function fillPoly(points, fill) {
  const n = points.length;
  if (n < 3) return;
  let minY = Infinity, maxY = -Infinity;
  const px = new Float64Array(n), py = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    px[i] = points[i][0] * SS; py[i] = points[i][1] * SS;
    if (py[i] < minY) minY = py[i];
    if (py[i] > maxY) maxY = py[i];
  }
  const y0 = Math.max(0, Math.floor(minY)), y1 = Math.min(CH - 1, Math.ceil(maxY));
  const xs = [];
  for (let y = y0; y <= y1; y++) {
    const yc = y + 0.5;
    xs.length = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const yi = py[i], yj = py[j];
      if ((yi <= yc && yj > yc) || (yj <= yc && yi > yc)) {
        xs.push(px[j] + (yc - yj) / (yi - yj) * (px[i] - px[j]));
      }
    }
    if (xs.length < 2) continue;
    xs.sort((a, b) => a - b);
    const c = typeof fill === "function" ? fill(yc / SS) : fill;
    const [sr, sg, sb, sa] = c;
    if (sa <= 0) continue;
    const row = y * CW * 4;
    for (let k = 0; k + 1 < xs.length; k += 2) {
      let xa = Math.ceil(xs[k] - 0.5), xb = Math.ceil(xs[k + 1] - 0.5) - 1;
      if (xa < 0) xa = 0;
      if (xb >= CW) xb = CW - 1;
      for (let x = xa; x <= xb; x++) blendPx(row + x * 4, sr, sg, sb, sa);
    }
  }
}

function fillRect(x0, y0, x1, y1, fill) {
  fillPoly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], fill);
}

// Vertical gradient between two colors over y in [gy0, gy1] (1024-space).
function vgradFill(gy0, gy1, top, bottom, alpha = 255) {
  return (y) => {
    let t = (y - gy0) / Math.max(gy1 - gy0, 1);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return [
      Math.round(top[0] + (bottom[0] - top[0]) * t),
      Math.round(top[1] + (bottom[1] - top[1]) * t),
      Math.round(top[2] + (bottom[2] - top[2]) * t),
      alpha,
    ];
  };
}

// Ellipse fill by analytic row spans (1024-space bbox).
function fillEllipse(x0, y0, x1, y1, fill) {
  const cx = (x0 + x1) / 2 * SS, cy = (y0 + y1) / 2 * SS;
  const rx = (x1 - x0) / 2 * SS, ry = (y1 - y0) / 2 * SS;
  const [sr, sg, sb, sa] = fill;
  const yStart = Math.max(0, Math.floor(cy - ry)), yEnd = Math.min(CH - 1, Math.ceil(cy + ry));
  for (let y = yStart; y <= yEnd; y++) {
    const dy = (y + 0.5 - cy) / ry;
    if (dy <= -1 || dy >= 1) continue;
    const half = rx * Math.sqrt(1 - dy * dy);
    let xa = Math.ceil(cx - half - 0.5), xb = Math.ceil(cx + half - 0.5) - 1;
    if (xa < 0) xa = 0;
    if (xb >= CW) xb = CW - 1;
    const row = y * CW * 4;
    for (let x = xa; x <= xb; x++) blendPx(row + x * 4, sr, sg, sb, sa);
  }
}

// ------------------------------------------------------------ path utils
function bezier(p0, p1, p2, p3, n = 40) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([
      u ** 3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t ** 3 * p3[0],
      u ** 3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t ** 3 * p3[1],
    ]);
  }
  return out;
}

// Catmull-Rom spline through a closed loop of points.
function smoothClosed(points, samples = 14) {
  const out = [], m = points.length;
  for (let i = 0; i < m; i++) {
    const p0 = points[(i - 1 + m) % m], p1 = points[i];
    const p2 = points[(i + 1) % m], p3 = points[(i + 2) % m];
    for (let j = 0; j < samples; j++) {
      const t = j / samples, t2 = t * t, t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t
          + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2
          + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t
          + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2
          + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  return out;
}

function rotate(points, cx, cy, deg) {
  const a = deg * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
  return points.map(([x, y]) => [
    cx + (x - cx) * ca - (y - cy) * sa,
    cy + (x - cx) * sa + (y - cy) * ca,
  ]);
}

// Points along an elliptical arc; angles in degrees, 0 = 3 o'clock,
// increasing clockwise (screen coordinates), matching PIL's arc.
function arcPoints(x0, y0, x1, y1, startDeg, endDeg) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const rx = (x1 - x0) / 2, ry = (y1 - y0) / 2;
  let sweep = endDeg - startDeg;
  while (sweep < 0) sweep += 360;
  const steps = Math.max(8, Math.ceil(sweep / 3));
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const a = (startDeg + sweep * i / steps) * Math.PI / 180;
    out.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return out;
}

function roundedRectPoints(x0, y0, x1, y1, r) {
  r = Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2);
  const corners = [
    [x1 - r, y0 + r, -90, 0], [x1 - r, y1 - r, 0, 90],
    [x0 + r, y1 - r, 90, 180], [x0 + r, y0 + r, 180, 270],
  ];
  const out = [];
  for (const [cx, cy, a0, a1] of corners) {
    for (const p of arcPoints(cx - r, cy - r, cx + r, cy + r, a0, a1)) out.push(p);
  }
  return out;
}

// Stroke a polyline as one filled outline polygon: offset sides joined by
// round arcs at every vertex, semicircular caps at open ends. Building a
// single outline keeps translucent strokes from double-blending at joints.
function strokePath(points, width, fill, closed = false) {
  const r = width / 2;
  // drop consecutive duplicates
  const pts = [];
  for (const p of points) {
    const q = pts[pts.length - 1];
    if (!q || Math.abs(p[0] - q[0]) > 0.01 || Math.abs(p[1] - q[1]) > 0.01) pts.push(p);
  }
  if (pts.length < 2) return;
  const n = pts.length;
  const segN = []; // unit normal (left side) per segment
  const segCount = closed ? n : n - 1;
  for (let i = 0; i < segCount; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    segN.push([-dy / len, dx / len]);
  }
  // arc of offset points around vertex p from normal na to nb (short way)
  const joinArc = (p, na, nb, side) => {
    let a0 = Math.atan2(na[1] * side, na[0] * side);
    let a1 = Math.atan2(nb[1] * side, nb[0] * side);
    let d = a1 - a0;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    const steps = Math.max(1, Math.ceil(Math.abs(d) / 0.35));
    const out = [];
    for (let i = 0; i <= steps; i++) {
      const a = a0 + d * i / steps;
      out.push([p[0] + r * Math.cos(a), p[1] + r * Math.sin(a)]);
    }
    return out;
  };
  const sidePoints = (side) => {
    const out = [];
    if (closed) {
      // Walk the full loop and return to the starting vertex, so the two
      // bridges between the inner and outer rings coincide as one radial
      // slit of zero width instead of cutting a gap in the band.
      for (let i = 0; i <= n; i++) {
        const prev = segN[(i - 1 + segCount) % segCount];
        const next = segN[i % segCount];
        out.push(...joinArc(pts[i % n], prev, next, side));
      }
    } else {
      const first = segN[0], last = segN[segCount - 1];
      out.push([pts[0][0] + side * first[0] * r, pts[0][1] + side * first[1] * r]);
      for (let i = 1; i < n - 1; i++) out.push(...joinArc(pts[i], segN[i - 1], segN[i], side));
      out.push([pts[n - 1][0] + side * last[0] * r, pts[n - 1][1] + side * last[1] * r]);
    }
    return out;
  };
  const left = sidePoints(1), right = sidePoints(-1).reverse();
  if (closed) {
    fillPoly(left.concat(right), fill);
    return;
  }
  // round caps: semicircle at each end from left offset to right offset
  const cap = (p, normal, flip) => {
    const base = Math.atan2(normal[1], normal[0]);
    const out = [];
    for (let i = 1; i < 8; i++) {
      const a = base + flip * Math.PI * i / 8;
      out.push([p[0] + r * Math.cos(a), p[1] + r * Math.sin(a)]);
    }
    return out;
  };
  const outline = left
    .concat(cap(pts[n - 1], segN[segCount - 1], -1))
    .concat(right)
    .concat(cap(pts[0], [-segN[0][0], -segN[0][1]], -1));
  fillPoly(outline, fill);
}

// ------------------------------------------------------- shape shortcuts
function poly(points, fill, outline = null, width = 1) {
  if (fill) fillPoly(points, fill);
  if (outline) strokePath(points, width, outline, true);
}

function blob(points, fill, outline = null, width = 1) {
  poly(smoothClosed(points), fill, outline, width);
}

function line(points, fill, width = 3) {
  strokePath(points, width, fill, false);
}

function arc(x0, y0, x1, y1, start, end, fill, width) {
  strokePath(arcPoints(x0, y0, x1, y1, start, end), width, fill, false);
}

function roundedRect(x0, y0, x1, y1, r, fill, outline = null, width = 1) {
  const pts = roundedRectPoints(x0, y0, x1, y1, r);
  if (fill) fillPoly(pts, fill);
  if (outline) strokePath(pts, width, outline, true);
}

// Soft radial glow (gaussian falloff), approximating a blurred disc.
function glow(cx, cy, r, color, alpha) {
  const sigma = r * 0.34;
  const x0 = Math.max(0, Math.floor((cx - r) * SS)), x1 = Math.min(CW - 1, Math.ceil((cx + r) * SS));
  const y0 = Math.max(0, Math.floor((cy - r) * SS)), y1 = Math.min(CH - 1, Math.ceil((cy + r) * SS));
  for (let y = y0; y <= y1; y++) {
    const dy = (y + 0.5) / SS - cy;
    const row = y * CW * 4;
    for (let x = x0; x <= x1; x++) {
      const dx = (x + 0.5) / SS - cx;
      const d2 = dx * dx + dy * dy;
      if (d2 > r * r) continue;
      const a = alpha * Math.exp(-d2 / (2 * sigma * sigma));
      if (a > 0.6) blendPx(row + x * 4, color[0], color[1], color[2], a);
    }
  }
}

// Soft elliptical shadow with a feathered edge.
function softShadow(cx, cy, rx, ry, alpha, blur) {
  const pad = blur * 2.2;
  const x0 = Math.max(0, Math.floor((cx - rx - pad) * SS));
  const x1 = Math.min(CW - 1, Math.ceil((cx + rx + pad) * SS));
  const y0 = Math.max(0, Math.floor((cy - ry - pad) * SS));
  const y1 = Math.min(CH - 1, Math.ceil((cy + ry + pad) * SS));
  for (let y = y0; y <= y1; y++) {
    const dy = ((y + 0.5) / SS - cy) / ry;
    const row = y * CW * 4;
    for (let x = x0; x <= x1; x++) {
      const dx = ((x + 0.5) / SS - cx) / rx;
      const d = Math.sqrt(dx * dx + dy * dy);
      // full strength inside, feathered across the rim by ~blur
      const feather = blur / Math.max(rx, ry) * 1.6 + 0.12;
      let t = (1 + feather - d) / (2 * feather);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const a = alpha * t * t * (3 - 2 * t);
      if (a > 0.6) blendPx(row + x * 4, 70, 40, 20, a);
    }
  }
}

// Parametric heart; crooked>0 inflates the left lobe and shrinks the
// right one smoothly (tanh blend, no kink at the notch), deepens the
// notch so both lobes read at a glance, and bends the tip toward the
// small side -- a heart that is unmistakably a heart, just lopsided.
function heartPoints(cx, cy, size, crooked = 0, tilt = 0, squash = 1) {
  const raw = [];
  for (let i = 0; i < 200; i++) {
    const t = 2 * Math.PI * i / 200;
    let x = 16 * Math.sin(t) ** 3;
    let y = 13 * Math.cos(t) - 5 * Math.cos(2 * t)
      - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    if (y > 0) y -= 3.2 * Math.exp(-((x / 3.2) ** 2));  // deeper notch
    const th = Math.tanh(x / 6);
    x *= 1 - crooked * 0.62 * th;
    if (y > 0) y *= 1 - crooked * 0.20 * th;
    x += 2.0 * Math.max(0, -y) / 17;                    // tip bends over
    raw.push([cx + x * size / 16, cy - y * size / 16 * squash]);
  }
  return tilt ? rotate(raw, cx, cy, tilt) : raw;
}

// ------------------------------------------------------------- background
function drawBackground() {
  fillRect(0, 0, W, H, vgradFill(0, H, WALL_TOP, WALL_BOT));

  // arched morning window, upper left
  const wx0 = 52, wy0 = 58, wx1 = 330, wy1 = 470, wr = 120;
  const arch = [[wx0, wy1], [wx0, wy0 + wr]]
    .concat(arcPoints(wx0, wy0, wx0 + 2 * wr, wy0 + 2 * wr, 180, 270))
    .concat(arcPoints(wx1 - 2 * wr, wy0, wx1, wy0 + 2 * wr, 270, 360))
    .concat([[wx1, wy1]]);
  fillPoly(arch, vgradFill(wy0, wy1, [255, 214, 160], [255, 240, 205]));
  // rising sun + soft hills inside the window
  glow(150, 330, 95, [255, 196, 110], 150);
  fillEllipse(104, 284, 196, 376, rgba([255, 205, 120]));
  blob([[52, 470], [52, 402], [140, 368], [235, 398], [330, 380], [330, 470]],
    rgba([214, 158, 112]));
  blob([[52, 470], [52, 432], [160, 404], [262, 430], [330, 420], [330, 470]],
    rgba([188, 128, 88]));
  // window frame + mullions
  roundedRect(wx0, wy0, wx1, wy1, wr, null, rgba([146, 96, 60]), 13);
  fillRect(wx0 - 6, 452, wx1 + 6, 486, rgba([146, 96, 60]));
  line([[191, 66], [191, 470]], rgba([146, 96, 60]), 9);
  line([[56, 268], [326, 268]], rgba([146, 96, 60]), 9);
  // little plant on the sill
  blob([[262, 452], [300, 452], [292, 414], [270, 414]], rgba(TERRA));
  for (const [ang, ln] of [[-50, 46], [-22, 58], [4, 62], [30, 52], [55, 40]]) {
    const a = (ang - 90) * Math.PI / 180;
    const tip = [281 + ln * Math.cos(a), 416 + ln * Math.sin(a)];
    line([[281, 416], [(281 + tip[0]) / 2, (416 + tip[1]) / 2 - 6], tip],
      rgba([104, 150, 96]), 7);
  }

  // menu board, upper right (soft chalk smudges, no readable text;
  // low-alpha chalk stands in for the original blur)
  roundedRect(742, 84, 972, 330, 16, rgba([74, 66, 60]), rgba([150, 104, 66]), 10);
  const chalk = [[140, 150], [182, 118], [224, 158], [266, 96], [300, 132]];
  for (const [yy, ln] of chalk) {
    roundedRect(776, yy, 776 + ln, yy + 13, 6, [245, 238, 220, 38]);
    fillEllipse(948, yy - 2, 962, yy + 12, [245, 238, 220, 62]);
  }
  fillEllipse(820, 102, 850, 126, [245, 220, 180, 162]);

  // pendant lamps with warm glow
  for (const [cx, cy] of [[520, 128], [700, 96]]) glow(cx, cy + 26, 120, [255, 205, 130], 95);
  for (const [cx, cy] of [[520, 128], [700, 96]]) {
    line([[cx, 0], [cx, cy - 34]], rgba([110, 78, 52]), 6);
    blob([[cx - 52, cy + 22], [cx - 30, cy - 34], [cx + 30, cy - 34],
      [cx + 52, cy + 22]], rgba([168, 84, 54]));
    fillEllipse(cx - 17, cy + 8, cx + 17, cy + 42, rgba([255, 224, 160]));
  }

  // wooden counter
  fillRect(0, 806, W, H, vgradFill(806, H, WOOD, WOOD_D));
  fillRect(0, 806, W, 824, rgba([188, 132, 86]));
  for (const yy of [872, 938]) line([[0, yy], [1024, yy]], [120, 74, 44, 120], 4);
  for (const xx of [180, 470, 760]) line([[xx, 830], [xx - 26, 1024]], [120, 74, 44, 90], 4);
}

// ---------------------------------------------------------------- the owl
function drawOwl() {
  // tail feathers peeking behind, left
  for (const ang of [-38, -14, 12]) {
    const a = (ang + 90) * Math.PI / 180;
    const base = [238, 716];
    const tip = [base[0] + 88 * Math.cos(a) - 44, base[1] + 88 * Math.sin(a)];
    blob([base, [tip[0] - 20, tip[1] - 26], tip, [tip[0] + 26, tip[1] + 4]], rgba(OWL_D));
  }

  // body: one round sleepy loaf, leaning a touch toward the mug,
  // over a slightly larger dark copy that crisps the silhouette
  const bodyPts = [[452, 196], [590, 232], [664, 360], [668, 540],
    [612, 712], [492, 792], [352, 792], [238, 706], [196, 536],
    [212, 362], [292, 238]];
  blob(bodyPts.map(([x, y]) => [452 + (x - 452) * 1.016,
    500 + (y - 500) * 1.013]), [OWL_DD[0], OWL_DD[1], OWL_DD[2], 150]);
  blob(bodyPts, rgba(OWL));
  // warm rim light on the window side, shaded far side
  blob([[292, 238], [212, 362], [196, 536], [238, 706], [300, 770],
    [262, 560], [268, 380], [330, 262]], [196, 138, 92, 110]);
  blob([[590, 232], [664, 360], [668, 540], [612, 712], [540, 782],
    [586, 540], [580, 340]], [96, 56, 32, 90]);

  // ruffled ear tufts: left one flopped over, right one sticking up wonky
  blob([[306, 258], [252, 206], [222, 224], [258, 246], [234, 268],
    [282, 294]], rgba(OWL_D));
  blob([[306, 258], [268, 222], [246, 236], [276, 256], [258, 274],
    [292, 292]], rgba(OWL));
  blob([[560, 252], [588, 176], [612, 208], [594, 232], [624, 244],
    [588, 284]], rgba(OWL_D));
  blob([[566, 254], [590, 202], [604, 224], [586, 242], [606, 254],
    [584, 278]], rgba(OWL));
  // one stray feather standing straight up, bent at the tip
  line([[440, 204], [436, 156], [454, 130]], rgba(OWL_D), 11);
  blob([[454, 130], [484, 114], [476, 146], [450, 150]], rgba(OWL));

  // cream facial disc (two soft lobes)
  blob([[452, 252], [560, 282], [596, 392], [548, 500], [452, 540],
    [356, 500], [308, 392], [344, 282]], rgba(FACE));
  blob([[452, 252], [540, 292], [566, 392], [524, 482], [452, 514],
    [380, 482], [338, 392], [364, 292]], rgba([255, 240, 210]));
  // faint scalloped feather arcs on the disc edge
  for (const [cx, cy] of [[348, 330], [340, 420], [556, 330], [564, 420]]) {
    arc(cx - 34, cy - 26, cx + 34, cy + 26, 20, 160, [214, 178, 132, 160], 5);
  }

  // droopy brow ridges
  line(bezier([330, 352], [368, 322], [414, 322], [438, 348]), rgba(OWL_D), 15);
  line(bezier([472, 346], [502, 320], [548, 322], [576, 350]), rgba(OWL_D), 15);

  // LEFT eye: half-shut, heavy lid sliding down, lashes, sleepy crescent
  fillEllipse(336, 356, 436, 456, rgba([255, 252, 244]));
  fillEllipse(352, 372, 420, 452, rgba(INK));
  fillEllipse(366, 382, 390, 406, [255, 255, 255, 235]);
  blob([[330, 402], [336, 348], [386, 330], [434, 352], [440, 402],
    [398, 424], [356, 420]], rgba([214, 164, 116]));
  line(bezier([332, 404], [380, 430], [416, 428], [440, 400]), rgba(INK), 9);
  for (const [x0, y0, x1, y1] of [[352, 418, 340, 438], [386, 428, 380, 450],
    [418, 420, 424, 440]]) {
    line([[x0, y0], [x1, y1]], rgba(INK), 7);
  }

  // RIGHT eye: wide open, straining to focus down on the mug
  fillEllipse(478, 348, 584, 462, rgba([255, 252, 244]));
  fillEllipse(492, 362, 570, 458, rgba(INK));
  fillEllipse(512, 392, 544, 424, rgba([88, 52, 30]));   // iris warmth
  fillEllipse(524, 404, 540, 420, rgba(INK));
  fillEllipse(502, 374, 530, 402, [255, 255, 255, 245]);
  fillEllipse(546, 428, 560, 442, [255, 255, 255, 200]);
  // a sliver of lid, even the good eye is tired
  blob([[474, 372], [492, 340], [540, 334], [582, 358], [588, 380],
    [532, 366], [492, 368]], rgba([214, 164, 116]));
  line(bezier([476, 374], [528, 360], [566, 364], [588, 382]), rgba(INK), 8);
  // under-eye tired arcs
  arc(492, 440, 572, 492, 25, 155, [196, 152, 108, 200], 6);
  arc(350, 438, 424, 486, 25, 155, [196, 152, 108, 200], 6);

  // tiny beak, slightly open with effort
  blob([[428, 452], [478, 452], [466, 488], [452, 500], [440, 488]],
    rgba([232, 150, 66]));
  blob([[440, 486], [466, 486], [452, 506]], rgba([196, 104, 52]));

  // blush
  for (const cx of [330, 578]) glow(cx, 478, 38, BLUSH, 88);

  // floating sleepy Zzz, drawn as strokes, shrinking as they drift up
  for (const [cx, cy, s, a] of [[298, 168, 24, 240], [252, 120, 17, 200],
    [218, 86, 12, 155]]) {
    line([[cx - s, cy - s], [cx + s, cy - s], [cx - s, cy + s],
      [cx + s, cy + s]], [110, 84, 120, a], Math.max(5, Math.floor(s / 4)));
  }

  // ---------------------------------------------------------- apron
  // neck straps
  line(bezier([372, 574], [376, 532], [390, 512], [406, 504]), rgba(APRON_D), 13);
  line(bezier([536, 574], [532, 532], [518, 512], [502, 504]), rgba(APRON_D), 13);
  // bib + skirt of the apron
  blob([[366, 566], [452, 596], [542, 566], [588, 668], [600, 806],
    [316, 806], [328, 668]], rgba(APRON));
  blob([[366, 566], [452, 596], [542, 566], [562, 632], [346, 632]],
    rgba([156, 184, 152]));
  // soft vertical folds
  for (const x0 of [360, 552]) {
    line(bezier([x0, 690], [x0 - 6, 744], [x0 + 2, 776], [x0 - 2, 802]),
      [APRON_D[0], APRON_D[1], APRON_D[2], 100], 8);
  }
  // waistband + bow tied at the side
  roundedRect(330, 650, 586, 678, 14, rgba(APRON_D));
  blob([[588, 664], [652, 622], [664, 664], [640, 700], [594, 688]], rgba(APRON_D));
  blob([[588, 664], [646, 706], [618, 738], [586, 700]], rgba([92, 122, 92]));
  fillEllipse(576, 648, 606, 682, rgba([92, 122, 92]));
  // pocket with a tiny crooked heart patch (foreshadowing)
  roundedRect(398, 706, 516, 792, 14, rgba([156, 184, 152]), rgba(APRON_D), 6);
  line([[398, 730], [516, 730]], rgba(APRON_D), 6);
  poly(heartPoints(458, 762, 26, 0.55, 18, 1.0), rgba(TERRA));

  // left wing resting on the counter: a teardrop of layered feathers
  // with fanned tips, not a dark slab
  for (const [tx, ty, ang] of [[216, 790, -18], [258, 802, 2],
    [300, 790, 22]]) {
    const feather = [[tx - 21, ty - 66], [tx + 21, ty - 66],
      [tx + 13, ty - 6], [tx, ty + 10], [tx - 13, ty - 6]];
    poly(rotate(smoothClosed(feather), tx, ty - 30, ang), rgba(OWL_D));
  }
  blob([[282, 572], [222, 646], [204, 740], [248, 792], [316, 772],
    [336, 656]], rgba([140, 90, 54]));
  blob([[282, 572], [238, 634], [224, 716], [248, 772], [272, 700],
    [292, 612]], [176, 120, 76, 120]);               // lit leading edge
  // scalloped feather rows
  for (const [ry, x0, x1] of [[648, 238, 322], [700, 228, 326],
    [750, 238, 318]]) {
    for (let x = x0; x < x1; x += 30) {
      arc(x, ry - 16, x + 34, ry + 20, 15, 165,
        [OWL_DD[0], OWL_DD[1], OWL_DD[2], 78], 5);
    }
  }
  for (let i = 0; i < 3; i++) {
    line(bezier([244 + i * 30, 706], [238 + i * 30, 748],
      [246 + i * 30, 780], [258 + i * 30, 796]),
      [OWL_DD[0], OWL_DD[1], OWL_DD[2], 130], 5);
  }
  // (feet hidden behind the counter)
}

// ------------------------------------------------------------- mug + pour
function drawMugAndPour() {
  // saucer + shadow first
  softShadow(726, 952, 300, 44, 110, 16);
  fillEllipse(452, 916, 1000, 992, rgba([250, 236, 212]));
  fillEllipse(512, 928, 940, 980, rgba([232, 208, 176]));

  // mug body: big terracotta ceramic, foreground right
  blob([[500, 668], [952, 668], [934, 856], [866, 934], [588, 934],
    [518, 856]], rgba(TERRA), [TERRA_D[0], TERRA_D[1], TERRA_D[2], 170], 5);
  blob([[500, 668], [600, 668], [592, 934], [588, 934], [518, 856]],
    [224, 142, 98, 120]);                       // lit side
  blob([[850, 668], [952, 668], [934, 856], [866, 934], [812, 934],
    [838, 800]], [150, 72, 44, 110]);           // shaded side
  // slim cream stripe + a small sleepy crescent-and-star motif
  poly([[518, 852], [934, 852], [924, 894], [528, 894]], rgba([250, 236, 212]));
  fillEllipse(688, 748, 776, 836, rgba([250, 226, 178]));
  fillEllipse(714, 738, 796, 820, rgba(TERRA));
  for (const [sx, sy, sr] of [[794, 774, 13], [822, 810, 9]]) {
    const star = [];
    for (let i = 0; i < 8; i++) {
      const a = Math.PI * i / 4;
      const rr = i % 2 === 0 ? sr : sr * 0.42;
      star.push([sx + rr * Math.cos(a), sy + rr * Math.sin(a)]);
    }
    poly(star, rgba([250, 226, 178]));
  }
  // handle
  arc(884, 706, 1010, 866, -78, 86, rgba(TERRA_D), 34);
  arc(884, 706, 1010, 866, -78, 86, rgba(TERRA), 22);

  // latte surface: a deep ellipse so the whole heart sits inside it
  fillEllipse(496, 584, 956, 752, rgba(LATTE_D));
  fillEllipse(512, 594, 940, 742, rgba(LATTE));
  fillEllipse(556, 606, 896, 730, rgba([196, 138, 80]));
  strokePath(arcPoints(496, 584, 956, 752, 0, 360), 6, rgba(LATTE_D), true);
  // crema swirls
  arc(556, 604, 900, 734, 160, 320, [214, 162, 100, 140], 9);
  arc(612, 618, 852, 724, 20, 170, [214, 162, 100, 140], 9);

  // THE crooked heart -- the gag: one big foam heart, left lobe far
  // bigger than the right, tilted 22 degrees, deep notch, firm caramel
  // outline, entirely inside the latte surface
  poly(heartPoints(688, 676, 88, 0.50, 21, 0.72), rgba(FOAM),
    rgba([140, 84, 40]), 7);
  // thin caramel contour inside echoes the heart shape (latte-art layers)
  strokePath(heartPoints(688, 676, 65, 0.50, 21, 0.72), 4,
    [196, 138, 78, 150], true);
  // soft highlight sweeping the big lobe
  line(bezier([606, 652], [616, 624], [644, 610], [670, 618]),
    [255, 255, 250, 190], 9);
  // a stray foam blob that escaped, plus drips trailing off
  blob([[866, 688], [898, 676], [912, 694], [888, 710], [868, 704]], rgba(FOAM));
  for (const [cx, cy, r] of [[850, 706, 9], [876, 716, 6], [596, 712, 8], [574, 720, 5]]) {
    fillEllipse(cx - r, cy - r * 0.6, cx + r, cy + r * 0.6, [FOAM[0], FOAM[1], FOAM[2], 230]);
  }

  // milk stream: a thick ribbon arcing from the pitcher spout down
  // onto the heart's small lobe, so pour and heart read as one action
  const left = bezier([736, 470], [722, 548], [708, 600], [704, 642]);
  const right = bezier([734, 642], [740, 592], [756, 530], [772, 466]);
  poly(left.concat(right), rgba([255, 252, 244]));
  line(bezier([752, 470], [740, 544], [728, 598], [722, 638]),
    rgba([255, 255, 255]), 11);
  line(bezier([736, 478], [723, 550], [710, 600], [706, 638]),
    [232, 214, 188, 160], 5);
  // splash pool + ripples where the milk lands on the heart
  fillEllipse(692, 634, 748, 654, rgba([255, 252, 244]));
  for (const [rx, ry, a] of [[46, 15, 190], [72, 24, 120]]) {
    arc(720 - rx, 644 - ry, 720 + rx, 644 + ry, 15, 345,
      [255, 248, 230, a], 6);
  }
  for (const [cx, cy, r] of [[678, 622, 7], [762, 618, 6], [724, 602, 5]]) {
    fillEllipse(cx - r, cy - r, cx + r, cy + r, [255, 252, 244, 240]);
  }

  // steam rising off the mug: soft puffs along S-curves, fuller at
  // the latte and wispy at the top, readable against wall and owl
  for (const [cx, top] of [[548, 496], [884, 512]]) {
    const curl = bezier([cx, 600], [cx - 36, 560], [cx + 36, 522],
      [cx - 8, top]);
    for (let i = 0; i < curl.length; i += 3) {
      const t = i / (curl.length - 1);
      glow(curl[i][0], curl[i][1], 30 - 12 * t, [255, 250, 240],
        88 - 40 * t);
    }
    // a faint bright thread through the puffs keeps the curl shape
    line(curl, [255, 252, 246, 105], 6);
  }
}

// -------------------------------------------------------- pitcher + wing
function drawPitcherAndWing() {
  // wing reaching from the body to the pitcher
  blob([[588, 540], [686, 458], [784, 424], [818, 454], [742, 514],
    [634, 592]], rgba([128, 80, 48]));
  for (let i = 0; i < 3; i++) {
    line(bezier([632 + i * 46, 566 - i * 26], [692 + i * 42, 518 - i * 24],
      [744 + i * 36, 488 - i * 20], [786 + i * 24, 468 - i * 14]),
      [OWL_DD[0], OWL_DD[1], OWL_DD[2], 95], 5);
  }

  // Steel pitcher, designed upright then tipped 38 degrees toward the mug
  // by rotating every shape's points around its center (spout side down).
  const cx = 828, cy = 410;
  const tip = (points) => rotate(points, cx, cy, -38);
  const tBlob = (points, fill, outline = null, width = 1) => {
    const pts = tip(smoothClosed(points));
    fillPoly(pts, fill);
    if (outline) strokePath(pts, width, outline, true);
  };
  const tEllipse = (x0, y0, x1, y1, fill) =>
    fillPoly(tip(arcPoints(x0, y0, x1, y1, 0, 360)), fill);

  tBlob([[cx - 74, cy - 66], [cx + 74, cy - 66], [cx + 58, cy + 78],
    [cx - 58, cy + 78]], rgba(STEEL),
    [STEEL_D[0], STEEL_D[1], STEEL_D[2], 180], 5);
  tBlob([[cx - 74, cy - 66], [cx - 30, cy - 66], [cx - 36, cy + 78],
    [cx - 58, cy + 78]], [214, 224, 232, 160]);          // highlight
  tBlob([[cx + 34, cy - 66], [cx + 74, cy - 66], [cx + 58, cy + 78],
    [cx + 26, cy + 78]], [104, 120, 134, 130]);          // shade
  tEllipse(cx - 74, cy - 84, cx + 74, cy - 48, rgba(STEEL_D));       // rim
  tEllipse(cx - 62, cy - 80, cx + 62, cy - 52, rgba([255, 250, 238])); // milk
  // spout lip on the pouring side
  tBlob([[cx - 74, cy - 66], [cx - 104, cy - 40], [cx - 70, cy - 22]], rgba(STEEL));
  // handle behind
  strokePath(tip(arcPoints(cx + 52, cy - 52, cx + 128, cy + 52, -80, 85)),
    17, rgba(STEEL_D), false);

  // wing tip tucked under the pitcher's lower-left edge, joining the
  // reaching wing to the pitcher -- a grip, not a mitten on the front
  blob([[748, 476], [800, 448], [842, 470], [828, 504], [772, 512],
    [748, 500]], rgba([128, 80, 48]));
  for (let i = 0; i < 3; i++) {
    line(bezier([766 + i * 24, 498 - i * 9], [788 + i * 22, 482 - i * 9],
      [810 + i * 18, 474 - i * 7], [828 + i * 8, 474 - i * 5]),
      [OWL_DD[0], OWL_DD[1], OWL_DD[2], 130], 5);
  }
}

// ------------------------------------------------------------- foreground
function drawForeground() {
  // scattered coffee beans on the counter
  for (const [cx, cy, ang] of [[150, 902, 24], [216, 946, -30], [330, 968, 12],
    [96, 962, 48], [420, 922, -18]]) {
    const bean = [[cx - 26, cy], [cx - 12, cy - 17], [cx + 14, cy - 17],
      [cx + 26, cy], [cx + 12, cy + 17], [cx - 14, cy + 17]];
    poly(rotate(bean, cx, cy, ang), rgba([104, 62, 36]));
    line(rotate([[cx - 20, cy], [cx, cy - 5], [cx + 20, cy]], cx, cy, ang),
      rgba([66, 38, 20]), 5);
  }
  // a spoon resting by the saucer
  line([[392, 958], [300, 1000]], rgba(STEEL_D), 13);
  fillEllipse(366, 930, 428, 972, rgba(STEEL));
  fillEllipse(378, 938, 416, 964, rgba([214, 224, 232]));

  // soft vignette to settle the corners: darken outside a big ellipse
  for (let y = 0; y < CH; y++) {
    const dy = ((y + 0.5) / SS - 512) / 712;
    const row = y * CW * 4;
    for (let x = 0; x < CW; x++) {
      const dx = ((x + 0.5) / SS - 512) / 772;
      const d2 = dx * dx + dy * dy;
      if (d2 < 0.55) continue;
      let t = (Math.sqrt(d2) - 0.74) / 0.42;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const a = 66 * t * t * (3 - 2 * t);
      if (a > 0.6) blendPx(row + x * 4, 84, 44, 20, a);
    }
  }
}

// ------------------------------------------------------------- PNG encode
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

// Box-downscale the supersampled canvas to W x H RGB, then encode as PNG
// with per-row filter selection (minimum sum of absolute signed bytes).
function encodePng() {
  const stride = W * 3;
  const raw = Buffer.alloc(H * (stride + 1));
  const prevRow = new Uint8Array(stride);
  const curRow = new Uint8Array(stride);
  const filtered = new Uint8Array(stride);
  const area = SS * SS;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0;
      for (let dy = 0; dy < SS; dy++) {
        let i = ((y * SS + dy) * CW + x * SS) * 4;
        for (let dx = 0; dx < SS; dx++, i += 4) {
          r += canvas[i]; g += canvas[i + 1]; b += canvas[i + 2];
        }
      }
      const o = x * 3;
      curRow[o] = Math.round(r / area);
      curRow[o + 1] = Math.round(g / area);
      curRow[o + 2] = Math.round(b / area);
    }
    // choose the filter with the smallest sum of |signed byte|
    let bestType = 0, bestScore = Infinity;
    const candidates = [];
    for (let type = 0; type <= 4; type++) {
      const buf = new Uint8Array(stride);
      let score = 0;
      for (let i = 0; i < stride; i++) {
        const left = i >= 3 ? curRow[i - 3] : 0;
        const up = prevRow[i];
        const upLeft = i >= 3 ? prevRow[i - 3] : 0;
        let pred = 0;
        if (type === 1) pred = left;
        else if (type === 2) pred = up;
        else if (type === 3) pred = (left + up) >> 1;
        else if (type === 4) {
          const p = left + up - upLeft;
          const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upLeft);
          pred = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
        }
        const v = (curRow[i] - pred) & 0xff;
        buf[i] = v;
        score += v < 128 ? v : 256 - v;
      }
      candidates.push(buf);
      if (score < bestScore) { bestScore = score; bestType = type; }
    }
    const o = y * (stride + 1);
    raw[o] = bestType;
    raw.set(candidates[bestType], o + 1);
    prevRow.set(curRow);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 2;   // color type: truecolor RGB
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ------------------------------------------------------------------- main
function render() {
  drawBackground();
  softShadow(440, 828, 270, 40, 100, 18);   // owl's shadow on the counter
  drawOwl();
  drawMugAndPour();
  drawPitcherAndWing();
  drawForeground();
  return encodePng();
}

const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
fs.mkdirSync(outDir, { recursive: true });
const outPath = path.join(outDir, "entry.png");
fs.writeFileSync(outPath, render());
fs.chmodSync(outPath, 0o644);
