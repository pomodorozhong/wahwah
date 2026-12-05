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
 * How the marks are drawn: always Shock and spiral, in solid black curves (a
 * shock burst at the head's upper-right corner for `!`, a spinning spiral that
 * winds in to its upper-left corner for `?`, both for `?!`). The looks differ
 * only in the thickness of the stroke, as a fraction of the picture.
 */
export const EMANATA_LOOKS = [
  { id: 'hairline', label: 'Hairline', width: 0.009 },
  { id: 'thin', label: 'Thin', width: 0.015 },
  { id: 'regular', label: 'Regular', width: 0.024 },
  { id: 'bold', label: 'Bold', width: 0.034 },
  { id: 'heavy', label: 'Heavy', width: 0.046 },
] as const;
export type EmanataLook = (typeof EMANATA_LOOKS)[number]['id'];

type Rand = () => number;
type Pt = [number, number];
/** A stroke's centre line. */
type Stroke = Pt[];

function quad(p0: Pt, p1: Pt, p2: Pt, steps: number): Pt[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps, u = 1 - t;
    return [0, 1].map(k => u * u * p0[k] + 2 * u * t * p1[k] + t * t * p2[k]) as Pt;
  });
}

const mix = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Draw strokes in solid black at one width, with round ends. */
function ink(g: CanvasRenderingContext2D, strokes: Stroke[], w: number): void {
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = INK;
  g.lineWidth = w;
  for (const pts of strokes) {
    if (pts.length < 2) continue;
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  }
}

/**
 * A shock burst round (px, py): three spikes fanning up, up-right and right with
 * the middle one tallest, open toward the head. No straight lines: each flank
 * bows the same way round, like a flicked brush, and each dip is rounded.
 */
function burst(px: number, py: number, scale: number, strength: number, r: Rand): Stroke {
  const n = 3;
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
  const pts: Pt[] = [];
  tips.forEach((tip, i) => {
    const start = mix(valleys[i], tip, 0.2), end = mix(valleys[i + 1], tip, 0.2);
    if (i > 0) pts.push(...quad(pts[pts.length - 1], valleys[i], start, 6).slice(1));
    pts.push(...flank(start, tip).slice(i > 0 ? 1 : 0), ...flank(tip, end).slice(1));
  });
  return pts;
}

/**
 * A spiral that starts out at `far` and winds in to `near` beside the head, its
 * loops turning away from the head and shrinking as they come in. Each new
 * drawing moves the loops toward the head, so on twos it reads as spinning.
 */
function spiral(far: Pt, near: Pt, height: number, loops: number, drawing: number, grow: number): Stroke {
  const len = Math.hypot(near[0] - far[0], near[1] - far[1]);
  const d: Pt = [(near[0] - far[0]) / len, (near[1] - far[1]) / len];
  const away: Pt = [d[1], -d[0]];
  const total = loops * 2 * Math.PI;
  const step = len / total;
  // Loops sit where th + spin is a whole turn, so a falling spin moves them toward the head.
  const spin = -drawing * 1.3;
  // Anchored at the head end, so the pop-in grows outward from it.
  const start: Pt = [near[0] - d[0] * len * grow, near[1] - d[1] * len * grow];
  const pts: Pt[] = [];
  for (let th = 0; th <= total + 1e-9; th += 0.12) {
    const u = th / total;
    const along = (th - 2.3 * Math.sin(th + spin)) * step * grow;
    const out = -(1 - 2.3 * Math.cos(th + spin)) * height * grow * (1 - 0.45 * u);
    pts.push([start[0] + d[0] * along + away[0] * out, start[1] + d[1] * along + away[1] * out]);
  }
  return pts;
}

function look(width: number) {
  return (g: CanvasRenderingContext2D, size: number, kind: CueKind, strength: number, r: Rand, grow: number, drawing: number): void => {
    const c = size / 2;
    const at = (x: number, y: number): Pt => [c + size * x, c + size * y];
    const strokes: Stroke[] = [];
    if (kind !== 'question') strokes.push(burst(...at(0.29, -0.25), size * 0.12 * grow, strength, r));
    if (kind !== 'exclaim') {
      strokes.push(spiral(at(-0.36, -0.38), at(-0.22, -0.28), size * 0.014, 2 + Math.round(strength * 1.5), drawing, grow));
    }
    const wobble = (pts: Pt[]) => pts.map(([x, y]) => [x + r() * size * 0.003, y + r() * size * 0.003] as Pt);
    ink(g, strokes.map(wobble), size * width * (0.6 + 0.4 * grow));
  };
}

const LOOKS = Object.fromEntries(EMANATA_LOOKS.map(l => [l.id, look(l.width)])) as Record<EmanataLook, ReturnType<typeof look>>;

/**
 * Draw one emanata picture into a square of `size` pixels, centred on the head.
 * The head fills about the middle half; the marks sit around its top. `grow`
 * (0 to 1) shrinks the marks toward the head, for the pop-in and pop-out.
 */
export function drawEmanata(g: CanvasRenderingContext2D, size: number, kind: CueKind, strength: number, drawing: number, grow = 1, look: EmanataLook = 'regular'): void {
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
  look: EmanataLook = 'regular';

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
