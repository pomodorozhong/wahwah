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

/**
 * Draw one emanata picture into a square of `size` pixels, centred on the head.
 * The head fills about the middle half; the marks sit around its top. `grow`
 * (0 to 1) shrinks the marks toward the head, for the pop-in and pop-out.
 */
export function drawEmanata(g: CanvasRenderingContext2D, size: number, kind: CueKind, strength: number, drawing: number, grow = 1): void {
  const r = jitter(drawing + 1);
  const c = size / 2;
  g.clearRect(0, 0, size, size);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = INK;
  g.fillStyle = INK;
  const lines = kind !== 'question';
  const asks = kind !== 'exclaim';

  if (lines) {
    // Surprise lines: short strokes radiating from the head's upper corners, in two
    // fans that leave the top clear, since a tightly framed view crops it.
    const count = 2 + Math.round(strength * 3) * 2;
    g.lineWidth = size * 0.018 * (0.6 + 0.4 * grow);
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const degrees = t < 0.5 ? -170 + 110 * t : -120 + 110 * t;
      const a = degrees * Math.PI / 180 + r() * 0.04;
      const from = size * (0.33 + r() * 0.01);
      const to = from + size * (0.1 + strength * 0.03 + r() * 0.01) * grow;
      g.beginPath();
      g.moveTo(c + Math.cos(a) * from, c + Math.sin(a) * from);
      g.lineTo(c + Math.cos(a) * to, c + Math.sin(a) * to);
      g.stroke();
    }
  }

  if (asks) {
    // A question mark above and to the right, and a sweat drop on the other side.
    // Both grow out from the head's edge.
    const glyph = kind === 'interrobang' ? '?!' : '?';
    const reach = 0.22 + 0.08 * grow;
    g.save();
    g.translate(c + size * reach + r() * size * 0.005, c - size * reach + r() * size * 0.005);
    g.rotate(0.18 + r() * 0.04);
    g.font = `900 ${Math.round(size * (0.15 + strength * 0.06) * grow)}px "Comic Sans MS", "Chalkboard SE", system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = size * 0.012;
    g.strokeStyle = '#fffaf0';
    g.strokeText(glyph, 0, 0);
    g.fillText(glyph, 0, 0);
    g.restore();

    if (kind === 'question') {
      const x = c - size * 0.3 + r() * size * 0.004;
      const y = c - size * (0.1 + 0.04 * grow) + r() * size * 0.004;
      const d = size * 0.04 * grow;
      g.beginPath();
      g.moveTo(x, y - d * 1.8);
      g.quadraticCurveTo(x + d * 1.1, y - d * 0.2, x + d * 0.9, y + d * 0.4);
      g.arc(x, y + d * 0.35, d * 0.9, 0, Math.PI);
      g.quadraticCurveTo(x - d * 1.1, y - d * 0.2, x, y - d * 1.8);
      g.fillStyle = DROP;
      g.fill();
      g.lineWidth = size * 0.01;
      g.strokeStyle = INK;
      g.stroke();
    }
  }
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
    drawEmanata(picture.canvas.getContext('2d')!, this.pixels, now.cue.kind, now.cue.strength, this.drawing, grow);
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
