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

const INK = '#3a2a1c';
const DROP = '#7cc3ea';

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
const PAPER = '#fffaf0';
const FONT = '"Comic Sans MS", "Chalkboard SE", system-ui, sans-serif';

/** A bold glyph with a paper outline, so it reads over the cube and the backdrop. */
function glyph(g: CanvasRenderingContext2D, text: string, x: number, y: number, px: number, rotate: number, fill = INK): void {
  if (px < 1) return;
  g.save();
  g.translate(x, y);
  g.rotate(rotate);
  g.font = `900 ${Math.round(px)}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = px * 0.16;
  g.strokeStyle = PAPER;
  g.strokeText(text, 0, 0);
  g.fillStyle = fill;
  g.fillText(text, 0, 0);
  g.restore();
}

/** A sweat drop, point up, `d` across. */
function drop(g: CanvasRenderingContext2D, x: number, y: number, d: number, tilt = 0, fill = DROP): void {
  if (d <= 0) return;
  g.save();
  g.translate(x, y);
  g.rotate(tilt);
  g.beginPath();
  g.moveTo(0, -d * 1.8);
  g.quadraticCurveTo(d * 1.1, -d * 0.2, d * 0.9, d * 0.4);
  g.arc(0, d * 0.35, d * 0.9, 0, Math.PI);
  g.quadraticCurveTo(-d * 1.1, -d * 0.2, 0, -d * 1.8);
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = Math.max(1, d * 0.25);
  g.strokeStyle = INK;
  g.stroke();
  g.restore();
}

/** How one ink look draws its marks. Every look is ink lines around the head; they differ in the stroke and the marks. */
interface InkStyle {
  /** How each surprise line is drawn. */
  stroke: 'plain' | 'brush' | 'double' | 'sketch' | 'zigzag';
  /** Scales the number of lines, their length and their width. */
  count: number;
  length: number;
  width: number;
  /** `font` sets ? and ! in type; `drawn` draws them as ink strokes, like the lines. */
  marks: 'font' | 'drawn';
  /** A blue sweat drop, or one in ink only. */
  drop: 'blue' | 'ink';
}

const INK_STYLES: Record<EmanataLook, InkStyle> = {
  lines: { stroke: 'plain', count: 1, length: 1, width: 1, marks: 'font', drop: 'blue' },
  brush: { stroke: 'brush', count: 1, length: 1.15, width: 1.7, marks: 'drawn', drop: 'ink' },
  flash: { stroke: 'plain', count: 1.7, length: 1.5, width: 0.5, marks: 'drawn', drop: 'blue' },
  ticks: { stroke: 'plain', count: 0.6, length: 0.55, width: 2, marks: 'font', drop: 'blue' },
  double: { stroke: 'double', count: 0.8, length: 1, width: 0.8, marks: 'font', drop: 'blue' },
  sketch: { stroke: 'sketch', count: 1, length: 1.1, width: 0.7, marks: 'drawn', drop: 'ink' },
  zigzag: { stroke: 'zigzag', count: 0.8, length: 1.2, width: 0.8, marks: 'drawn', drop: 'blue' },
};

/** One surprise line from (x0, y0) out to (x1, y1), `w` pixels wide. */
function strokeLine(g: CanvasRenderingContext2D, style: InkStyle['stroke'], x0: number, y0: number, x1: number, y1: number, w: number, r: Rand): void {
  const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  g.strokeStyle = INK;
  g.fillStyle = INK;
  g.lineWidth = w;
  if (style === 'brush') {
    // Thin where it leaves the head, full in the middle, to a point at the tip.
    g.beginPath();
    g.moveTo(x0 + nx * w * 0.15, y0 + ny * w * 0.15);
    g.quadraticCurveTo(x0 + dx * 0.45 + nx * w * 0.9, y0 + dy * 0.45 + ny * w * 0.9, x1, y1);
    g.quadraticCurveTo(x0 + dx * 0.45 - nx * w * 0.9, y0 + dy * 0.45 - ny * w * 0.9, x0 - nx * w * 0.15, y0 - ny * w * 0.15);
    g.closePath();
    g.fill();
  } else if (style === 'double') {
    for (const side of [-1, 1]) {
      const o = side * w * 1.1;
      const shorten = side > 0 ? 0.82 : 1;
      g.beginPath();
      g.moveTo(x0 + nx * o, y0 + ny * o);
      g.lineTo(x0 + dx * shorten + nx * o, y0 + dy * shorten + ny * o);
      g.stroke();
    }
  } else if (style === 'sketch') {
    // Two quick passes that don't quite agree, like pencil.
    g.globalAlpha = 0.85;
    for (let pass = 0; pass < 2; pass++) {
      const j = () => r() * w * 1.6;
      g.beginPath();
      g.moveTo(x0 + j(), y0 + j());
      g.lineTo(x1 + dx * 0.06 * pass + j(), y1 + dy * 0.06 * pass + j());
      g.stroke();
    }
    g.globalAlpha = 1;
  } else if (style === 'zigzag') {
    const steps = 4;
    g.beginPath();
    g.moveTo(x0, y0);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, side = i === steps ? 0 : (i % 2 ? 1 : -1) * w * 1.6;
      g.lineTo(x0 + dx * t + nx * side, y0 + dy * t + ny * side);
    }
    g.stroke();
  } else {
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
  }
}

/** A question mark or exclamation mark drawn as ink strokes, `h` pixels tall, with a paper edge. */
function drawnMark(g: CanvasRenderingContext2D, mark: '?' | '!', x: number, y: number, h: number, rotate: number, brush: boolean): void {
  if (h < 2) return;
  const path = () => {
    g.beginPath();
    if (mark === '?') {
      g.moveTo(-0.28 * h, -0.22 * h);
      g.bezierCurveTo(-0.3 * h, -0.56 * h, 0.32 * h, -0.58 * h, 0.3 * h, -0.24 * h);
      g.quadraticCurveTo(0.27 * h, -0.02 * h, 0.02 * h, 0.06 * h);
      g.lineTo(0, 0.22 * h);
    } else {
      g.moveTo(0.02 * h, -0.5 * h);
      g.lineTo(0, 0.2 * h);
    }
  };
  const dot = (fill: string, grow: number) => {
    g.beginPath();
    g.arc(0, 0.42 * h, h * 0.075 * grow, 0, Math.PI * 2);
    g.fillStyle = fill;
    g.fill();
  };
  const width = h * (brush ? 0.15 : 0.11) * (mark === '!' ? 1.35 : 1);
  g.save();
  g.translate(x, y);
  g.rotate(rotate);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  path();
  g.strokeStyle = PAPER;
  g.lineWidth = width + h * 0.08;
  g.stroke();
  dot(PAPER, 1.7);
  path();
  g.strokeStyle = INK;
  g.lineWidth = width;
  g.stroke();
  dot(INK, 1);
  g.restore();
}

/** Ink lines and their variants: surprise lines in two fans for `!`, a question mark and a sweat drop for `?`. */
function ink(look: EmanataLook) {
  const style = INK_STYLES[look];
  return (g: CanvasRenderingContext2D, size: number, kind: CueKind, strength: number, r: Rand, grow: number): void => {
    const c = size / 2;
    if (kind !== 'question') {
      // Two fans from the head's upper corners leave the top clear, since a tightly framed view crops it.
      const count = Math.max(2, 2 * Math.round((1 + Math.round(strength * 3)) * style.count));
      const w = size * 0.018 * style.width * (0.6 + 0.4 * grow);
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count;
        const degrees = t < 0.5 ? -170 + 110 * t : -120 + 110 * t;
        const a = degrees * Math.PI / 180 + r() * 0.04;
        const from = size * (0.33 + r() * 0.01);
        const to = from + size * (0.1 + strength * 0.03 + r() * 0.01) * style.length * grow;
        strokeLine(g, style.stroke, c + Math.cos(a) * from, c + Math.sin(a) * from, c + Math.cos(a) * to, c + Math.sin(a) * to, w, r);
      }
    }
    if (kind !== 'exclaim') {
      const reach = 0.22 + 0.08 * grow;
      const x = c + size * reach + r() * size * 0.005, y = c - size * reach + r() * size * 0.005;
      const h = size * (0.15 + strength * 0.06) * grow;
      const tilt = 0.18 + r() * 0.04;
      if (style.marks === 'font') {
        glyph(g, kind === 'interrobang' ? '?!' : '?', x, y, h, tilt);
      } else {
        const brush = style.stroke === 'brush';
        if (kind === 'interrobang') {
          drawnMark(g, '?', x - h * 0.22, y, h, tilt, brush);
          drawnMark(g, '!', x + h * 0.25, y + h * 0.04, h, tilt, brush);
        } else {
          drawnMark(g, '?', x, y, h, tilt, brush);
        }
      }
      if (kind === 'question') {
        const dx = c - size * 0.3 + r() * size * 0.004, dy = c - size * (0.1 + 0.04 * grow), d = size * 0.04 * grow;
        drop(g, dx, dy, d, 0, style.drop === 'blue' ? DROP : PAPER);
      }
    }
  };
}

const LOOKS = Object.fromEntries(EMANATA_LOOKS.map(l => [l.id, ink(l.id)])) as Record<EmanataLook, ReturnType<typeof ink>>;

/**
 * Draw one emanata picture into a square of `size` pixels, centred on the head.
 * The head fills about the middle half; the marks sit around its top. `grow`
 * (0 to 1) shrinks the marks toward the head, for the pop-in and pop-out.
 */
export function drawEmanata(g: CanvasRenderingContext2D, size: number, kind: CueKind, strength: number, drawing: number, grow = 1, look: EmanataLook = 'lines'): void {
  g.clearRect(0, 0, size, size);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  LOOKS[look](g, size, kind, strength, jitter(drawing + 1), grow);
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
  look: EmanataLook = 'lines';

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
