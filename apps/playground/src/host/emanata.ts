// Emanata: the comic marks around a head that show a reaction, drawn from the
// performance's timed cues. A simple worked example, not final art: surprise
// lines for `!`, a question mark and a sweat drop for `?`, both for `?!`.
// Drawings are swapped "on twos" (a new drawing every 2 frames at 24 fps) and
// held in between, with a slight jitter so each new drawing boils like ink.
// Like the brows, a reaction eases in and out, but in held drawings: it pops in
// over two drawings, holds for at least MIN_HOLD_SECONDS even when its cue is
// short, and shrinks away over three.

import * as THREE from 'three';
import { type Cue, type CueKind } from 'wahwah/performance';

/** A new drawing every 2 frames at 24 fps. */
export const ON_TWOS_SECONDS = 2 / 24;
/** A reaction stays up at least this long, so a cue on one short word still reads. */
export const MIN_HOLD_SECONDS = 0.7;
/** How big each drawing of the pop-in and the pop-out is; 1 is the held size. */
const POP_IN = [0.45, 0.8];
const POP_OUT = [0.75, 0.45, 0.2];

const INK = '#000';

/** A repeatable random sequence, so a drawing index always draws the same picture. */
function jitter(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 0x100000000 - 0.5;
  };
}

/** How the marks are drawn. Each look covers all three cue kinds. */
export const EMANATA_LOOKS = [
  { id: 'marker', label: 'Shock and spiral' },
  { id: 'lines', label: 'Ink lines' },
  { id: 'brush', label: 'Brush strokes' },
  { id: 'flash', label: 'Thin flash' },
  { id: 'ticks', label: 'Bold ticks' },
  { id: 'double', label: 'Double lines' },
  { id: 'sketch', label: 'Pencil sketch' },
  { id: 'zigzag', label: 'Zigzag shock' },
] as const;
export type EmanataLook = (typeof EMANATA_LOOKS)[number]['id'];

type Rand = () => number;
type Pt = [number, number];
const PAPER = '#fffaf0';

/**
 * A look is one pen. Every mark (the surprise lines, ?, !, ?! and the sweat
 * drop) is a stroke drawn with it, so they share the stroke's shape, its
 * width, and one outline colour and thickness.
 */
interface Pen {
  /** The shape of every stroke. */
  stroke: 'plain' | 'brush' | 'double' | 'sketch' | 'zigzag';
  /** Stroke width, as a fraction of the picture. */
  width: number;
  /** The paper outline around every stroke, as a multiple of the stroke width; 0 for none. */
  outline: number;
  /** How many surprise lines, and how long, relative to Ink lines. */
  count: number;
  length: number;
}

const PENS: Record<Exclude<EmanataLook, 'marker'>, Pen> = {
  lines: { stroke: 'plain', width: 0.018, outline: 0, count: 1, length: 1 },
  brush: { stroke: 'brush', width: 0.017, outline: 0, count: 1, length: 1.15 },
  flash: { stroke: 'plain', width: 0.009, outline: 0, count: 1.7, length: 1.5 },
  ticks: { stroke: 'plain', width: 0.034, outline: 0, count: 0.6, length: 0.55 },
  double: { stroke: 'double', width: 0.016, outline: 0, count: 0.8, length: 1 },
  sketch: { stroke: 'sketch', width: 0.012, outline: 0, count: 1, length: 1.1 },
  zigzag: { stroke: 'zigzag', width: 0.014, outline: 0, count: 0.8, length: 1.2 },
};

/** A stroke to draw: its points, whether it closes, and the fill inside a closed one. */
interface Mark { pts: Pt[]; closed?: boolean; fill?: string }

function lerp(a: Pt, b: Pt, steps: number): Pt[] {
  return Array.from({ length: steps + 1 }, (_, i) => [a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps]);
}

function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, steps: number): Pt[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps, u = 1 - t;
    return [0, 1].map(k => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]) as Pt;
  });
}

function quad(p0: Pt, p1: Pt, p2: Pt, steps: number): Pt[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps, u = 1 - t;
    return [0, 1].map(k => u * u * p0[k] + 2 * u * t * p1[k] + t * t * p2[k]) as Pt;
  });
}

/** Move unit-sized points to (x, y), `h` tall, turned by `rotate`. */
function place(pts: Pt[], x: number, y: number, h: number, rotate: number): Pt[] {
  const cos = Math.cos(rotate), sin = Math.sin(rotate);
  return pts.map(([px, py]) => [x + (px * cos - py * sin) * h, y + (px * sin + py * cos) * h]);
}

/** A question mark's hook and stem, and its dot, in a unit box. */
const QUESTION: Pt[] = [
  ...cubic([-0.28, -0.22], [-0.3, -0.56], [0.32, -0.58], [0.3, -0.24], 18),
  ...quad([0.3, -0.24], [0.27, -0.02], [0.02, 0.06], 8).slice(1),
  ...lerp([0.02, 0.06], [0, 0.22], 3).slice(1),
];
// As tall as the question mark, with its dot on the same line.
const EXCLAIM: Pt[] = lerp([0.01, -0.54], [0, 0.22], 8);
const MARK_DOT: Pt = [0, 0.4];

/** A sweat drop, point up, in a unit box. */
const DROP_SHAPE: Pt[] = [
  ...quad([0, -0.9], [0.55, -0.1], [0.45, 0.2], 8),
  ...Array.from({ length: 10 }, (_, i) => {
    const a = (i + 1) / 10 * Math.PI;
    return [Math.cos(a) * 0.45, 0.18 + Math.sin(a) * 0.45] as Pt;
  }),
  ...quad([-0.45, 0.2], [-0.55, -0.1], [0, -0.9], 8).slice(1),
];

/** Unit normal at each point of a path. */
function normals(pts: Pt[]): Pt[] {
  return pts.map((_, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
    return [-dy / len, dx / len];
  });
}

function polyline(g: CanvasRenderingContext2D, pts: Pt[], closed = false): void {
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  if (closed) g.closePath();
}

/** Turn a stroke's centre line into what this pen draws: one or more lines, or one filled outline for a brush. */
function penPaths(pen: Pen, mark: Mark, w: number, r: Rand): { lines: Pt[][]; brush: Pt[] | null } {
  const pts = mark.pts;
  const n = normals(pts);
  const shift = (o: (i: number) => number) => pts.map(([x, y], i) => [x + n[i][0] * o(i), y + n[i][1] * o(i)] as Pt);
  switch (pen.stroke) {
    case 'brush': {
      if (mark.closed) return { lines: [pts], brush: null };
      // Thin where it starts, full in the middle, to a point at the end.
      const last = pts.length - 1;
      const half = (i: number) => w * (0.12 + 0.88 * Math.pow(Math.sin(Math.PI * Math.min(1, (i / last) * 1.15)), 0.8));
      return { lines: [], brush: [...shift(half), ...shift(i => -half(i)).reverse()] };
    }
    case 'double':
      return { lines: [shift(() => w * 0.75), shift(() => -w * 0.75)], brush: null };
    case 'sketch': {
      // Two quick passes that don't quite agree, like pencil.
      const pass = () => { const dx = r() * w * 1.4, dy = r() * w * 1.4; return pts.map(([x, y]) => [x + dx + r() * w * 0.3, y + dy + r() * w * 0.3] as Pt); };
      return { lines: [pass(), pass()], brush: null };
    }
    case 'zigzag':
      return { lines: [shift(i => (i === 0 || i === pts.length - 1 ? 0 : (i % 2 ? 1 : -1) * w * 0.9))], brush: null };
    default:
      return { lines: [pts], brush: null };
  }
}

/** Draw every mark with one pen: the paper outline under all of them first, then the fills, then the ink. */
function drawWithPen(g: CanvasRenderingContext2D, pen: Pen, marks: Mark[], dots: Pt[], w: number, r: Rand): void {
  const lineWidth = pen.stroke === 'double' ? w * 0.6 : pen.stroke === 'sketch' ? w * 0.8 : w;
  const shapes = marks.map(m => ({ m, ...penPaths(pen, m, w, r) }));
  const dotRadius = w * 0.95;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const pass = (color: string, grow: number) => {
    g.strokeStyle = color;
    g.fillStyle = color;
    for (const { m, lines, brush } of shapes) {
      for (const line of lines) {
        polyline(g, line, m.closed);
        g.lineWidth = lineWidth + grow * 2;
        g.stroke();
      }
      if (brush) {
        polyline(g, brush, true);
        if (grow) { g.lineWidth = grow * 2; g.stroke(); }
        g.fill();
      }
    }
    for (const [x, y] of dots) {
      g.beginPath();
      g.arc(x, y, dotRadius + grow, 0, Math.PI * 2);
      g.fill();
    }
  };
  if (pen.outline > 0) pass(PAPER, w * pen.outline);
  for (const { m } of shapes) {
    if (!m.fill) continue;
    polyline(g, m.pts, true);
    g.fillStyle = m.fill;
    g.fill();
  }
  pass(INK, 0);
}

/**
 * One look, all with the look's pen: surprise lines in two fans for `!`, a question
 * mark and a sweat drop for `?`, and for `?!` the left fan with the two marks on the right.
 */
function inkLook(look: Exclude<EmanataLook, 'marker'>) {
  const pen = PENS[look];
  return (g: CanvasRenderingContext2D, size: number, kind: CueKind, strength: number, r: Rand, grow: number): void => {
    const c = size / 2;
    const w = size * pen.width * (0.6 + 0.4 * grow);
    const marks: Mark[] = [];
    const dots: Pt[] = [];
    if (kind !== 'question') {
      // Two fans from the head's upper corners leave the top clear, since a tightly framed view crops it.
      // With `?!` the marks take the right side, so only the left fan is drawn.
      const both = kind === 'exclaim';
      const perFan = Math.max(1, Math.round((1 + Math.round(strength * 3)) * pen.count));
      const count = both ? 2 * perFan : perFan;
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count;
        const degrees = both ? (t < 0.5 ? -170 + 110 * t : -120 + 110 * t) : -170 + 55 * t;
        const a = degrees * Math.PI / 180 + r() * 0.04;
        const from = size * (0.33 + r() * 0.01);
        const to = from + size * (0.1 + strength * 0.03 + r() * 0.01) * pen.length * grow;
        marks.push({ pts: lerp([c + Math.cos(a) * from, c + Math.sin(a) * from], [c + Math.cos(a) * to, c + Math.sin(a) * to], 6) });
      }
    }
    if (kind !== 'exclaim') {
      // Beside the cube's top-right corner: clear of its outline, and low enough that a tight frame doesn't crop it.
      const pair = kind === 'interrobang';
      const x = c + size * ((pair ? 0.25 : 0.28) + 0.04 * grow) + r() * size * 0.005;
      const y = c - size * ((pair ? 0.26 : 0.23) + 0.06 * grow) + r() * size * 0.005;
      const h = size * (0.15 + strength * 0.06) * grow * (pair ? 0.85 : 1);
      // A pair stands nearly upright, so the two marks share a baseline.
      const tilt = (pair ? 0.06 : 0.18) + r() * 0.03;
      const glyphs: [Pt[], number][] = pair ? [[QUESTION, -0.24], [EXCLAIM, 0.34]] : [[QUESTION, 0]];
      for (const [shape, dx] of glyphs) {
        const gx = x + dx * h * Math.cos(tilt), gy = y + dx * h * Math.sin(tilt);
        marks.push({ pts: place(shape, gx, gy, h, tilt) });
        dots.push(place([MARK_DOT], gx, gy, h, tilt)[0]);
      }
      if (kind === 'question') {
        const d = size * 0.085 * grow;
        if (d > 1) marks.push({ pts: place(DROP_SHAPE, c - size * 0.3, c - size * (0.1 + 0.04 * grow), d, 0), closed: true });
      }
    }
    drawWithPen(g, pen, marks, dots, w, r);
  };
}

/**
 * Shock and spiral, in one thick black marker and only curves: for `!` a burst of
 * flicked spikes hugging the head's upper-right corner, open toward the head; for
 * `?` a spinning coil that winds in toward its upper-left corner; for `?!` both.
 */
function markerLook(g: CanvasRenderingContext2D, size: number, kind: CueKind, strength: number, r: Rand, grow: number, drawing: number): void {
  const c = size / 2;
  const w = size * 0.024 * (0.6 + 0.4 * grow);
  const wobble = (pts: Pt[]) => pts.map(([x, y]) => [x + r() * size * 0.003, y + r() * size * 0.003] as Pt);
  const mix = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const marks: Mark[] = [];
  if (kind !== 'question') {
    // Dips close to the corner, spikes out from it: up, up-right and right, the middle one tallest.
    const px = c + size * 0.29, py = c - size * 0.25;
    const reach = size * 0.12 * (0.85 + 0.3 * strength) * grow;
    // Dips at 45% of a spike's length, as in jadereaper's broken stars, so each spike opens wide.
    const dip = size * 0.12 * 0.45 * grow;
    const valleys = [-155, -80, -22, 38], tips = [-118, -50, 8], tall = [0.85, 1.1, 0.8];
    const at = (deg: number, radius: number): Pt => [px + Math.cos(deg * Math.PI / 180) * radius, py + Math.sin(deg * Math.PI / 180) * radius];
    const v = valleys.map(d => at(d + r() * 6, dip));
    const t = tips.map((d, i) => at(d + r() * 6, reach * tall[i]));
    // No straight lines: each flank bows the same way round, like a flicked brush, and each dip is rounded.
    const flank = (from: Pt, to: Pt): Pt[] => {
      const dx = to[0] - from[0], dy = to[1] - from[1];
      return quad(from, [(from[0] + to[0]) / 2 - dy * 0.22, (from[1] + to[1]) / 2 + dx * 0.22], to, 8);
    };
    const pts: Pt[] = [];
    t.forEach((tip, i) => {
      const start = mix(v[i], tip, 0.2), end = mix(v[i + 1], tip, 0.2);
      if (i > 0) pts.push(...quad(pts[pts.length - 1], v[i], start, 6).slice(1));
      pts.push(...flank(start, tip).slice(i > 0 ? 1 : 0), ...flank(tip, end).slice(1));
    });
    marks.push({ pts: wobble(pts) });
  }
  if (kind !== 'exclaim') {
    // A coil that starts out away from the head and winds in toward its corner, its loops
    // turning away from the head and shrinking as they come in. Each new drawing moves the
    // loops along the coil, so on twos it reads as spinning.
    const loops = 2 + Math.round(strength * 1.5);
    const far: Pt = [c - size * 0.36, c - size * 0.38], near: Pt = [c - size * 0.22, c - size * 0.28];
    const len = Math.hypot(near[0] - far[0], near[1] - far[1]);
    const d: Pt = [(near[0] - far[0]) / len, (near[1] - far[1]) / len];
    const away: Pt = [d[1], -d[0]];
    const total = loops * 2 * Math.PI;
    const step = len / total;
    // Loops sit where th + spin is a whole turn, so a falling spin moves them toward the head.
    const spin = -drawing * 1.3;
    const height = size * 0.014 * grow;
    const pts: Pt[] = [];
    for (let th = 0; th <= total + 1e-9; th += 0.12) {
      const u = th / total;
      const along = (th - 2.3 * Math.sin(th + spin)) * step * grow;
      const out = -(1 - 2.3 * Math.cos(th + spin)) * height * (1 - 0.45 * u);
      // Anchored at the head end, so the pop-in grows outward from it.
      const start: Pt = [near[0] - d[0] * len * grow, near[1] - d[1] * len * grow];
      pts.push([start[0] + d[0] * along + away[0] * out, start[1] + d[1] * along + away[1] * out]);
    }
    marks.push({ pts: wobble(pts) });
  }
  drawWithPen(g, { stroke: 'plain', width: 0.024, outline: 0, count: 1, length: 1 }, marks, [], w, r);
}

const LOOKS = {
  marker: markerLook,
  ...Object.fromEntries(EMANATA_LOOKS.filter(l => l.id !== 'marker').map(l => [l.id, inkLook(l.id as Exclude<EmanataLook, 'marker'>)])),
} as Record<EmanataLook, (g: CanvasRenderingContext2D, size: number, kind: CueKind, strength: number, r: Rand, grow: number, drawing: number) => void>;

/**
 * Draw one emanata picture into a square of `size` pixels, centred on the head.
 * The head fills about the middle half; the marks sit around its top. `grow`
 * (0 to 1) shrinks the marks toward the head, for the pop-in and pop-out.
 */
export function drawEmanata(g: CanvasRenderingContext2D, size: number, kind: CueKind, strength: number, drawing: number, grow = 1, look: EmanataLook = 'marker'): void {
  g.clearRect(0, 0, size, size);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  LOOKS[look](g, size, kind, strength, jitter(drawing + 1), grow, drawing);
}

const cueKey = (cue: Cue) => `${cue.kind}|${cue.strength}|${cue.srcEnd}`;

/** Where the head is now and how wide the picture around it is, in world units. */
export type HeadAnchor = () => { center: THREE.Vector3; size: number };

/**
 * A camera-facing picture around a head, redrawn on twos from the active cues.
 * It pops in, holds at least MIN_HOLD_SECONDS, then pops out, and follows the
 * head at each new drawing.
 */
export class Emanata {
  readonly sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false }));
  /** Made on the first drawing, so a host can be built where there is no document. */
  private picture: { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture } | null = null;
  private cue: Cue | null = null;
  /** The reaction on screen: its cue, how long it has been up, which drawing of its pop-in, and of its pop-out once leaving. */
  private shown: { cue: Cue; age: number; step: number; out: number } | null = null;
  private clock = 0;
  private drawing = 0;
  /** How the marks are drawn; a change shows from the next drawing. */
  look: EmanataLook = 'marker';

  constructor(private readonly pixels = 512) {
    this.sprite.renderOrder = 10;
    this.sprite.visible = false;
  }

  /** The cues active now. The first one is drawn. */
  setCues(cues: readonly Cue[]): void {
    this.cue = cues[0] ?? null;
  }

  update(dtSeconds: number, anchor: HeadAnchor): void {
    const target = this.cue;
    const shown = this.shown;
    if (shown) shown.age += dtSeconds;
    // A new cue starts at once; anything else changes only on a new drawing.
    if (target && (!shown || cueKey(shown.cue) !== cueKey(target))) {
      this.shown = { cue: target, age: 0, step: 0, out: -1 };
      this.clock = 0;
    } else {
      if (!shown) return;
      this.clock += dtSeconds;
      if (this.clock < ON_TWOS_SECONDS) return;
      this.clock %= ON_TWOS_SECONDS;
      shown.step++;
      if (shown.out >= 0 || (!target && shown.age >= MIN_HOLD_SECONDS)) shown.out++;
      if (shown.out >= POP_OUT.length) {
        this.shown = null;
        this.sprite.visible = false;
        return;
      }
    }
    const now = this.shown!;
    const grow = now.out >= 0 ? POP_OUT[now.out] : POP_IN[now.step] ?? 1;
    const { center, size } = anchor();
    this.sprite.position.copy(center);
    this.sprite.scale.set(size, size, 1);
    this.drawing++;
    const picture = this.picture ??= this.makePicture();
    drawEmanata(picture.canvas.getContext('2d')!, this.pixels, now.cue.kind, now.cue.strength, this.drawing, grow, this.look);
    picture.texture.needsUpdate = true;
    this.sprite.visible = true;
  }

  private makePicture(): { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture } {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = this.pixels;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.sprite.material.map = texture;
    this.sprite.material.needsUpdate = true;
    return { canvas, texture };
  }
}
