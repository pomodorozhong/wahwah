// Emanata: the comic marks around a head that show a reaction, drawn from the
// performance's timed cues. A worked example: a shock burst for `!`, a spinning
// spiral for `?`, both for `?!`, in solid black curves.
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

/**
 * How the marks are drawn. Every look is the same idea in thick black marker,
 * made only of curves: a shock burst at the head's upper-right corner for `!`,
 * a spinning spiral that winds in to its upper-left corner for `?`, both for `?!`.
 * The looks differ in weight, count and how the strokes are cut.
 */
export const EMANATA_LOOKS = [
  { id: 'spiral', label: 'Shock and spiral' },
  { id: 'bold', label: 'Bold' },
  { id: 'fine', label: 'Fine' },
  { id: 'broken', label: 'Broken' },
  { id: 'brush', label: 'Brush pen' },
  { id: 'twin', label: 'Twin' },
] as const;
export type EmanataLook = (typeof EMANATA_LOOKS)[number]['id'];

type Rand = () => number;
type Pt = [number, number];

interface Variant {
  /** Stroke width, as a fraction of the picture. */
  width: number;
  /** A brush pen tapers each stroke to thin ends; a marker keeps one width. */
  brush: boolean;
  /** How many spikes the burst has, and its size relative to the default. */
  spikes: number;
  burst: number;
  /** `joined`: one stroke round the burst. `spikes`: each spike its own stroke, not touching at the dips. `flanks`: each side of a spike its own stroke. */
  cut: 'joined' | 'spikes' | 'flanks';
  /** Loops in the spiral at the weakest cue, how tall they are, and whether each loop is its own stroke. */
  loops: number;
  coil: number;
  brokenCoil: boolean;
  /** Two smaller bursts and two smaller spirals instead of one of each. */
  twin: boolean;
}

const VARIANTS: Record<EmanataLook, Variant> = {
  spiral: { width: 0.024, brush: false, spikes: 3, burst: 1, cut: 'joined', loops: 2, coil: 1, brokenCoil: false, twin: false },
  bold: { width: 0.038, brush: false, spikes: 3, burst: 1.2, cut: 'joined', loops: 1, coil: 1.35, brokenCoil: false, twin: false },
  fine: { width: 0.012, brush: false, spikes: 6, burst: 0.95, cut: 'joined', loops: 4, coil: 0.75, brokenCoil: false, twin: false },
  broken: { width: 0.022, brush: false, spikes: 4, burst: 1.05, cut: 'spikes', loops: 2, coil: 1, brokenCoil: true, twin: false },
  brush: { width: 0.022, brush: true, spikes: 4, burst: 1.1, cut: 'flanks', loops: 2, coil: 1.1, brokenCoil: false, twin: false },
  twin: { width: 0.02, brush: false, spikes: 3, burst: 0.62, cut: 'joined', loops: 2, coil: 0.7, brokenCoil: false, twin: true },
};

/** A stroke's centre line. */
type Stroke = Pt[];

function quad(p0: Pt, p1: Pt, p2: Pt, steps: number): Pt[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps, u = 1 - t;
    return [0, 1].map(k => u * u * p0[k] + 2 * u * t * p1[k] + t * t * p2[k]) as Pt;
  });
}

const mix = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Draw strokes in solid black: a marker at one width, or a brush pen that tapers each stroke to thin ends. */
function ink(g: CanvasRenderingContext2D, strokes: Stroke[], w: number, brush: boolean): void {
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = INK;
  g.fillStyle = INK;
  for (const pts of strokes) {
    if (pts.length < 2) continue;
    if (!brush) {
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.lineWidth = w;
      g.stroke();
      continue;
    }
    const last = pts.length - 1;
    const half = (i: number) => w * (0.1 + 0.9 * Math.pow(Math.sin(Math.PI * i / last), 0.7)) * 0.75;
    const side = (sign: number) => pts.map(([x, y], i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(last, i + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
      return [x - dy / len * half(i) * sign, y + dx / len * half(i) * sign] as Pt;
    });
    const outline = [...side(1), ...side(-1).reverse()];
    g.beginPath();
    outline.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fill();
  }
}

/**
 * A shock burst round (px, py): spikes fanning up, up-right and right with the
 * middle ones tallest, open toward the head. No straight lines: each flank bows
 * the same way round, like a flicked brush, and each dip is rounded.
 */
function burst(v: Variant, px: number, py: number, scale: number, strength: number, r: Rand): Stroke[] {
  const n = v.spikes;
  const reach = scale * (0.85 + 0.3 * strength);
  // Dips at 45% of a spike's length, as in jadereaper's broken stars, so each spike opens wide.
  const dip = scale * 0.45;
  const from = -160, to = 42, step = (to - from) / n;
  const at = (deg: number, radius: number): Pt => [px + Math.cos(deg * Math.PI / 180) * radius, py + Math.sin(deg * Math.PI / 180) * radius];
  const valleys = Array.from({ length: n + 1 }, (_, i) => at(from + i * step + r() * 5, dip));
  const tips = Array.from({ length: n }, (_, i) => at(from + (i + 0.5) * step + r() * 5, reach * (0.8 + 0.3 * Math.sin(Math.PI * (i + 0.5) / n))));
  const flank = (a: Pt, b: Pt): Pt[] => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    return quad(a, [(a[0] + b[0]) / 2 - dy * 0.22, (a[1] + b[1]) / 2 + dx * 0.22], b, 8);
  };
  const strokes: Stroke[] = [];
  let joined: Pt[] = [];
  tips.forEach((tip, i) => {
    // `spikes` stops each flank short of the dips, so neighbouring spikes don't touch.
    const reachIn = v.cut === 'spikes' ? 0.3 : 0.2;
    const start = mix(valleys[i], tip, reachIn), end = mix(valleys[i + 1], tip, reachIn);
    const up = flank(start, tip), down = flank(tip, end);
    if (v.cut === 'flanks') strokes.push(up, down);
    else if (v.cut === 'spikes') strokes.push([...up, ...down.slice(1)]);
    else {
      if (i > 0) joined.push(...quad(joined[joined.length - 1], valleys[i], start, 6).slice(1));
      joined.push(...up.slice(i > 0 ? 1 : 0), ...down.slice(1));
    }
  });
  if (joined.length) strokes.push(joined);
  return strokes;
}

/**
 * A spiral that starts out at `far` and winds in to `near` beside the head, its
 * loops turning away from the head and shrinking as they come in. Each new
 * drawing moves the loops toward the head, so on twos it reads as spinning.
 */
function spiral(v: Variant, far: Pt, near: Pt, height: number, loops: number, drawing: number, grow: number): Stroke[] {
  const len = Math.hypot(near[0] - far[0], near[1] - far[1]);
  const d: Pt = [(near[0] - far[0]) / len, (near[1] - far[1]) / len];
  const away: Pt = [d[1], -d[0]];
  const total = loops * 2 * Math.PI;
  const step = len / total;
  // Loops sit where th + spin is a whole turn, so a falling spin moves them toward the head.
  const spin = -drawing * 1.3;
  // Anchored at the head end, so the pop-in grows outward from it.
  const start: Pt = [near[0] - d[0] * len * grow, near[1] - d[1] * len * grow];
  const strokes: Stroke[] = [[]];
  let turn = Math.floor(spin / (2 * Math.PI));
  for (let th = 0; th <= total + 1e-9; th += 0.12) {
    const u = th / total;
    const along = (th - 2.3 * Math.sin(th + spin)) * step * grow;
    const out = -(1 - 2.3 * Math.cos(th + spin)) * height * grow * (1 - 0.45 * u);
    // A broken spiral lifts the pen at the bottom of each loop.
    const phase = (th + spin + Math.PI) / (2 * Math.PI);
    if (v.brokenCoil && Math.floor(phase) !== turn) {
      turn = Math.floor(phase);
      strokes.push([]);
      continue;
    }
    if (v.brokenCoil && Math.abs(phase - Math.round(phase)) < 0.06) continue;
    strokes[strokes.length - 1].push([start[0] + d[0] * along + away[0] * out, start[1] + d[1] * along + away[1] * out]);
  }
  return strokes.filter(s => s.length > 1);
}

function look(id: EmanataLook) {
  const v = VARIANTS[id];
  return (g: CanvasRenderingContext2D, size: number, kind: CueKind, strength: number, r: Rand, grow: number, drawing: number): void => {
    const c = size / 2;
    const at = (x: number, y: number): Pt => [c + size * x, c + size * y];
    const strokes: Stroke[] = [];
    if (kind !== 'question') {
      const s = size * 0.12 * v.burst * grow;
      if (v.twin) {
        strokes.push(...burst(v, ...at(0.33, -0.17), s, strength, r), ...burst(v, ...at(0.21, -0.31), s * 0.85, strength, r));
      } else {
        strokes.push(...burst(v, ...at(0.29, -0.25), s, strength, r));
      }
    }
    if (kind !== 'exclaim') {
      const loops = v.loops + Math.round(strength * 1.5);
      const h = size * 0.014 * v.coil;
      if (v.twin) {
        strokes.push(...spiral(v, at(-0.37, -0.37), at(-0.27, -0.3), h, loops, drawing, grow));
        strokes.push(...spiral(v, at(-0.45, -0.25), at(-0.37, -0.2), h * 0.85, Math.max(1, loops - 1), drawing + 1, grow));
      } else {
        strokes.push(...spiral(v, at(-0.36, -0.38), at(-0.22, -0.28), h, loops, drawing, grow));
      }
    }
    const wobble = (pts: Pt[]) => pts.map(([x, y]) => [x + r() * size * 0.003, y + r() * size * 0.003] as Pt);
    ink(g, strokes.map(wobble), size * v.width * (0.6 + 0.4 * grow), v.brush);
  };
}

const LOOKS = Object.fromEntries(EMANATA_LOOKS.map(l => [l.id, look(l.id)])) as Record<EmanataLook, ReturnType<typeof look>>;

/**
 * Draw one emanata picture into a square of `size` pixels, centred on the head.
 * The head fills about the middle half; the marks sit around its top. `grow`
 * (0 to 1) shrinks the marks toward the head, for the pop-in and pop-out.
 */
export function drawEmanata(g: CanvasRenderingContext2D, size: number, kind: CueKind, strength: number, drawing: number, grow = 1, look: EmanataLook = 'spiral'): void {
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
  look: EmanataLook = 'spiral';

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
