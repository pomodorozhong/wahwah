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
  { id: 'manga', label: 'Manga' },
  { id: 'sticker', label: 'Sticker' },
  { id: 'jolt', label: 'Jolt and swirl' },
  { id: 'tag', label: 'Symbol tag' },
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
function drop(g: CanvasRenderingContext2D, x: number, y: number, d: number, tilt = 0): void {
  if (d <= 0) return;
  g.save();
  g.translate(x, y);
  g.rotate(tilt);
  g.beginPath();
  g.moveTo(0, -d * 1.8);
  g.quadraticCurveTo(d * 1.1, -d * 0.2, d * 0.9, d * 0.4);
  g.arc(0, d * 0.35, d * 0.9, 0, Math.PI);
  g.quadraticCurveTo(-d * 1.1, -d * 0.2, 0, -d * 1.8);
  g.fillStyle = DROP;
  g.fill();
  g.lineWidth = Math.max(1, d * 0.25);
  g.strokeStyle = INK;
  g.stroke();
  g.restore();
}

/** Ink lines: surprise lines in two fans for `!`, a question mark and a sweat drop for `?`. */
function lines(g: CanvasRenderingContext2D, size: number, kind: CueKind, strength: number, r: Rand, grow: number): void {
  const c = size / 2;
  if (kind !== 'question') {
    // Two fans from the head's upper corners leave the top clear, since a tightly framed view crops it.
    const count = 2 + Math.round(strength * 3) * 2;
    g.lineWidth = size * 0.018 * (0.6 + 0.4 * grow);
    g.strokeStyle = INK;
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
  if (kind !== 'exclaim') {
    const reach = 0.22 + 0.08 * grow;
    glyph(g, kind === 'interrobang' ? '?!' : '?', c + size * reach + r() * size * 0.005, c - size * reach + r() * size * 0.005,
      size * (0.15 + strength * 0.06) * grow, 0.18 + r() * 0.04);
    if (kind === 'question') drop(g, c - size * 0.3 + r() * size * 0.004, c - size * (0.1 + 0.04 * grow), size * 0.04 * grow);
  }
}

/** Manga: a big slanted mark with tapered speed wedges for `!`, a rising cascade of question marks for `?`. */
function manga(g: CanvasRenderingContext2D, size: number, kind: CueKind, strength: number, r: Rand, grow: number): void {
  const c = size / 2;
  if (kind !== 'question') {
    // Tapered wedges burst from the head's upper-left corner.
    const count = 3 + Math.round(strength * 2);
    g.fillStyle = INK;
    for (let i = 0; i < count; i++) {
      const a = (-165 + 75 * (i + 0.5) / count) * Math.PI / 180 + r() * 0.05;
      const from = size * 0.31;
      const to = from + size * (0.08 + 0.05 * strength) * grow;
      const half = size * 0.016 * grow;
      const nx = -Math.sin(a), ny = Math.cos(a);
      g.beginPath();
      g.moveTo(c + Math.cos(a) * from, c + Math.sin(a) * from);
      g.lineTo(c + Math.cos(a) * to + nx * half, c + Math.sin(a) * to + ny * half);
      g.lineTo(c + Math.cos(a) * to - nx * half, c + Math.sin(a) * to - ny * half);
      g.closePath();
      g.fill();
    }
  }
  if (kind === 'question') {
    // Three marks rise and grow, like a thought working itself out.
    [[0.2, -0.2, 0.08], [0.28, -0.27, 0.12], [0.37, -0.22, 0.17]].forEach(([x, y, px], i) => {
      if (grow < 0.4 + i * 0.25 && i > 0) return;
      glyph(g, '?', c + size * x + r() * size * 0.004, c + size * y, size * px * (0.7 + 0.3 * grow) * (0.85 + 0.25 * strength), -0.2 + i * 0.2 + r() * 0.05);
    });
  } else {
    glyph(g, kind === 'interrobang' ? '!?' : '!', c + size * 0.3, c - size * 0.26, size * (0.2 + 0.06 * strength) * grow, 0.22 + r() * 0.04);
  }
}

/** Sticker: a flat yellow starburst for `!`, a thought cloud for `?`. */
function sticker(g: CanvasRenderingContext2D, size: number, kind: CueKind, strength: number, r: Rand, grow: number): void {
  const c = size / 2;
  const x = c + size * 0.29, y = c - size * 0.27;
  const R = size * (0.1 + 0.025 * strength) * grow;
  if (R <= 1) return;
  g.lineJoin = 'round';
  g.lineWidth = size * 0.01;
  g.strokeStyle = INK;
  if (kind === 'question') {
    // Trail of bubbles from the head to the cloud.
    for (const [bx, by, br] of [[0.17, -0.15, 0.015], [0.21, -0.19, 0.022]]) {
      g.beginPath();
      g.arc(c + size * bx, c + size * by, size * br * grow, 0, Math.PI * 2);
      g.fillStyle = PAPER;
      g.fill();
      g.stroke();
    }
    const puffs = 7;
    const ring = (fill: boolean) => {
      g.beginPath();
      for (let i = 0; i < puffs; i++) {
        const a = (i / puffs) * Math.PI * 2;
        g.moveTo(x + Math.cos(a) * R * 0.75 + R * 0.42, y + Math.sin(a) * R * 0.6);
        g.arc(x + Math.cos(a) * R * 0.75, y + Math.sin(a) * R * 0.6, R * 0.42, 0, Math.PI * 2);
      }
      if (fill) { g.fillStyle = PAPER; g.fill(); } else { g.lineWidth = size * 0.02; g.stroke(); }
    };
    ring(false);
    ring(true);
    glyph(g, '?', x, y, R * 1.1, r() * 0.06);
  } else {
    const points = 12;
    g.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
      const radius = i % 2 ? R * 0.68 : R * (1 + r() * 0.12);
      g.lineTo(x + Math.cos(a) * radius, y + Math.sin(a) * radius);
    }
    g.closePath();
    g.fillStyle = '#ffd84a';
    g.fill();
    g.stroke();
    glyph(g, kind === 'interrobang' ? '?!' : '!', x, y + R * 0.05, R * (kind === 'interrobang' ? 0.95 : 1.25), 0.12 + r() * 0.05);
  }
}

/** Jolt and swirl: shake arcs and flying sweat beads for `!`, a dizzy spiral for `?`. */
function jolt(g: CanvasRenderingContext2D, size: number, kind: CueKind, strength: number, r: Rand, grow: number): void {
  const c = size / 2;
  g.lineCap = 'round';
  g.strokeStyle = INK;
  if (kind !== 'question') {
    g.lineWidth = size * 0.014;
    const rings = 1 + Math.round(strength * 2);
    for (const side of [0, Math.PI]) {
      for (let k = 0; k < rings; k++) {
        const radius = size * (0.33 + k * 0.045 * grow) + r() * size * 0.004;
        const spread = (0.28 + 0.06 * k) * grow;
        g.beginPath();
        g.arc(c, c + size * 0.02, radius, side - spread, side + spread);
        g.stroke();
      }
    }
    for (let i = 0; i < 2 + Math.round(strength); i++) {
      const a = (-150 + i * 22) * Math.PI / 180;
      const d = size * (0.33 + 0.06 * grow + i * 0.02);
      drop(g, c + Math.cos(a) * d, c + Math.sin(a) * d, size * 0.022 * grow, a + Math.PI / 2);
    }
  }
  if (kind !== 'exclaim') {
    const x = c + size * 0.27, y = c - size * 0.28;
    const turns = 2.6;
    g.lineWidth = size * 0.013;
    g.beginPath();
    const spin = r() * 0.6;
    for (let t = 0; t <= 1.0001; t += 0.02) {
      const a = t * turns * Math.PI * 2 + spin;
      const radius = size * 0.075 * grow * t;
      g.lineTo(x + Math.cos(a) * radius, y + Math.sin(a) * radius * 0.7);
    }
    g.stroke();
    if (kind === 'interrobang') glyph(g, '?', x + size * 0.09 * grow, y - size * 0.06, size * 0.09 * grow, 0.2);
  }
}

/** Symbol tag: one clean mark in a small rounded tag that points at the head, like a game's status icon. */
function tag(g: CanvasRenderingContext2D, size: number, kind: CueKind, strength: number, r: Rand, grow: number): void {
  const c = size / 2;
  const w = size * (kind === 'interrobang' ? 0.15 : 0.11) * grow, h = size * 0.11 * grow;
  if (w <= 1) return;
  const x = c + size * 0.2, y = c - size * 0.34 + (1 - grow) * size * 0.05;
  const fill = kind === 'exclaim' ? '#e8553d' : kind === 'question' ? '#3d7be8' : '#8b4fd1';
  g.beginPath();
  g.roundRect(x - w / 2, y - h / 2, w, h, h * 0.3);
  g.moveTo(x - h * 0.15, y + h / 2);
  g.lineTo(x - h * 0.3, y + h * 0.78);
  g.lineTo(x + h * 0.12, y + h / 2);
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = size * 0.008;
  g.strokeStyle = INK;
  g.stroke();
  g.font = `900 ${Math.round(h * 0.8)}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#fff';
  g.fillText(kind === 'exclaim' ? '!'.repeat(Math.max(1, Math.round(strength * 3))) : kind === 'question' ? '?' : '?!', x, y + h * 0.04 + r() * 0.5);
}

const LOOKS: Record<EmanataLook, typeof lines> = { lines, manga, sticker, jolt, tag };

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
