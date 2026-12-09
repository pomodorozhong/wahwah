// Emanata: the comic marks around a head that show a reaction, drawn from the
// performance's timed cues. They are the marks traced from the user's reference
// drawing (see inkArt.ts): a mark of excitement around the head's upper right
// for `!`, a hand-drawn question mark at its upper left for `?`, and for `?!`
// the question mark with a three-spike shock mark at the upper right,
// as tapered brush strokes in Tofu's outline ink, a little finer than the outline.
// Drawings are swapped "on twos" (a new drawing every 2 frames at 24 fps) and
// held in between, with a slight jitter so each new drawing boils like ink.
// Like the brows, a reaction eases in and out, but in held drawings: it pops in
// over two drawings, holds for at least MIN_HOLD_SECONDS even when its cue is
// short, and shrinks away over three.

import * as THREE from 'three';
import { type Cue, type CueKind } from 'wahwah/performance';
import { EXCITED_MARKS, HEAD, HEAD_HEIGHT, QUESTION_DOT, QUESTION_DOT_WIDTH, QUESTION_HOOK, SHOCK_MARK, brushLine, flashStrokes, inkDot, smooth, type ExcitedMarkId, type Pt, type Stroke } from './inkArt';

/** A new drawing every 2 frames at 24 fps. */
export const ON_TWOS_SECONDS = 2 / 24;
/** A reaction stays up at least this long, so a cue on one short word still reads. */
export const MIN_HOLD_SECONDS = 0.7;
/** How big each drawing of the pop-in and the pop-out is; 1 is the held size. */
const POP_IN = [0.45, 0.8];
const POP_OUT = [0.75, 0.45, 0.2];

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
 * How thick the marks are drawn at their widest, as a fraction of the
 * picture. Regular is a little finer than Tofu's outline, so the marks read
 * as accents and not as part of the body.
 */
export const EMANATA_LOOKS = [
  { id: 'hairline', label: 'Hairline', width: 0.004 },
  { id: 'thin', label: 'Thin', width: 0.006 },
  { id: 'regular', label: 'Regular', width: 0.008 },
  { id: 'bold', label: 'Bold', width: 0.011 },
  { id: 'heavy', label: 'Heavy', width: 0.015 },
] as const;
/** How many head widths the picture spans, so the marks above the head always fit. */
export const PICTURE_HEADS = 3;
export type EmanataLook = (typeof EMANATA_LOOKS)[number]['id'];

type Rand = () => number;

/**
 * The head the marks sit around, in the reference head's units (its width at
 * the base is 1): its height, and how far out the marks spread sideways. The
 * marks keep their place relative to the top of the head.
 */
export interface HeadShape { height: number; spread: number }
/** The head in the reference drawing. */
export const REFERENCE_HEAD: HeadShape = { height: HEAD_HEIGHT, spread: 1 };

/** The point of `mark` nearest the head's outline: where it seems to spring from. */
function root(mark: Stroke): Pt {
  const gap = (p: Pt) => Math.min(...HEAD.map(h => Math.hypot(h[0] - p[0], h[1] - p[1])));
  return mark.reduce((best, p) => gap(p) < gap(best) ? p : best);
}

/**
 * A mark's strokes, shrunk toward the head by `size`: on the cube the
 * reference's Shock mark crowds the stage and outweighs the face. The
 * question mark is drawn at its size already.
 */
interface Mark { strokes: Stroke[]; root: Pt; size: number }
const SHOCK: Mark = { strokes: [SHOCK_MARK], root: root(SHOCK_MARK), size: 0.8 };
/** The question mark's hook, then its dot as a stroke of one point, so both boil and scale together. */
const QUESTION: Mark = { strokes: [QUESTION_HOOK, [QUESTION_DOT]], root: QUESTION_DOT, size: 1 };

/**
 * The mark's strokes scaled toward its root by `size`, then about the mark's
 * middle by `scale`, each point nudged by up to `boil` head units.
 */
function place(mark: Mark, scale: number, boil: number, r: Rand): Stroke[] {
  const [rx, ry] = mark.root;
  const sized = mark.strokes.map(s => s.map(([x, y]): Pt => [rx + (x - rx) * mark.size, ry + (y - ry) * mark.size]));
  const all = sized.flat();
  const mid = all.reduce<Pt>((m, p) => [m[0] + p[0] / all.length, m[1] + p[1] / all.length], [0, 0]);
  return sized.map(s => s.map(([x, y]): Pt => [mid[0] + (x - mid[0]) * scale + r() * boil, mid[1] + (y - mid[1]) * scale + r() * boil]));
}

/**
 * Draw one emanata picture into a square of `size` pixels, centred on the head.
 * The head fills the middle third; the marks sit around its top. `grow`
 * (0 to 1) shrinks each mark about its own middle, for the pop-in and pop-out.
 */
export function drawEmanata(g: CanvasRenderingContext2D, size: number, kind: CueKind, strength: number, drawing: number, grow = 1, look: EmanataLook = 'regular', head: HeadShape = REFERENCE_HEAD, excited: ExcitedMarkId = 'pair'): void {
  g.clearRect(0, 0, size, size);
  const r = jitter(drawing + 1);
  // Head units to pixels: the head is a third of the picture wide, its middle at the picture's middle.
  const unit = size / PICTURE_HEADS;
  const toPicture = (pts: Stroke) => pts.map(([x, y]) => [size / 2 + x * head.spread * unit, size / 2 + (y + HEAD_HEIGHT - head.height / 2) * unit] as Pt);
  const width = size * (EMANATA_LOOKS.find(l => l.id === look) ?? EMANATA_LOOKS[2]).width * (0.6 + 0.4 * grow);
  const scale = grow * (0.85 + 0.15 * strength);
  if (kind === 'interrobang') brushLine(g, smooth(toPicture(place(SHOCK, scale, 0.006, r)[0])), width);
  if (kind === 'exclaim') {
    const mark = EXCITED_MARKS.find(m => m.id === excited) ?? EXCITED_MARKS[0];
    // Around the picture's middle, which is the middle of the whole silhouette.
    const aroundMiddle = (pts: Stroke) => pts.map(([x, y]): Pt => [size / 2 + (x + r() * 0.006) * unit, size / 2 + (y + r() * 0.006) * unit]);
    // A flash drawn out only a little reads as a speck, so it starts well
    // drawn out and is gone before it would get that small.
    if (scale >= FLASH_LEAST) {
      const amount = Math.min(1, 0.45 + 0.6 * scale);
      for (const flash of mark.flashes) {
        for (const stroke of flashStrokes(flash, amount)) brushLine(g, smooth(aroundMiddle(stroke)), width);
      }
    }
  }
  if (kind !== 'exclaim') {
    const [hook, dot] = place(QUESTION, scale, 0.006, r);
    brushLine(g, smooth(toPicture(hook)), width, 0.18);
    inkDot(g, toPicture(dot)[0], width * QUESTION_DOT_WIDTH);
  }
}

/** Below this pop size a flash isn't drawn; see drawEmanata. */
const FLASH_LEAST = 0.3;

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
  /** Which mark `!` draws; a change shows from the next drawing. */
  excitedMark: ExcitedMarkId = 'pair';

  constructor(private readonly pixels = 1024, private readonly head: HeadShape = REFERENCE_HEAD) {
    this.sprite.renderOrder = 10;
    this.sprite.visible = false;
  }

  /** The kind of reaction on screen, from its pop-in until its pop-out starts, or null; a host's face can ease along with it. */
  get reaction(): CueKind | null {
    return this.shown && this.shown.out < 0 ? this.shown.cue.kind : null;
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
    drawEmanata(picture.canvas.getContext('2d')!, this.pixels, now.cue.kind, now.cue.strength, this.drawing, grow, this.look, this.head, this.excitedMark);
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
