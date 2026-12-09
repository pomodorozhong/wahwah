// Emanata traced from the user's reference drawing of a gumdrop-shaped head
// in two panels, "Shock" and "Confusion": the head's outline, which places the
// marks, and the Shock panel's mark, with a hand-drawn question mark in the
// same pen for `?`. (Tofu's matching faces are in
// scripts/tofu/cube-reactions.mjs.) Every stroke was traced over the drawing in its own
// pixels (a 496 × 240 image) and is stored here in head units: x from the middle
// of the head's feet, y up from the feet as negative, both divided by the
// distance between the feet. So 1 is the head's width at its base.

export type Pt = [number, number];
/** A stroke's centre line, through which a smooth curve is drawn. */
export type Stroke = Pt[];

/** Where a panel's head stands in the reference: the middle of its feet, and the distance between them. */
interface Panel { x: number; y: number; width: number }
const SHOCK_PANEL: Panel = { x: 114.55, y: 171.75, width: 132.3 };

const traced = (panel: Panel, pts: Pt[]): Stroke => pts.map(([x, y]) => [(x - panel.x) / panel.width, (y - panel.y) / panel.width]);

/** The head the marks were drawn around: an open arch with no base line, as in the Shock panel. */
export const HEAD: Stroke = traced(SHOCK_PANEL, [
  [48.4, 168], [52, 148], [59.8, 128.2], [75, 90], [94.9, 67.2], [117.7, 59.6], [139, 65], [159.4, 82.5], [169.3, 113], [174.6, 143.5], [180.7, 175.5],
]);
/** How tall the head is, in head units. */
export const HEAD_HEIGHT = -Math.min(...HEAD.map(p => p[1]));

/** The Shock emanata: one stroke of three spikes at the head's upper right. */
export const SHOCK_MARK: Stroke = traced(SHOCK_PANEL, [
  [146.7, 55], [153.2, 35.8], [158.5, 47], [165, 53.5], [172.5, 55], [186, 50.8], [178, 58.5], [176.3, 64], [179, 70.5], [188, 74], [199.4, 76.2], [188, 78], [183.5, 82], [181.7, 88], [183.6, 95],
]);

/**
 * The question mark for `?`: a slanted hook and dot, like quick handwriting,
 * in the same pen as the Shock mark, at the head's upper left where the
 * reference's Confusion scribble was. It is drawn in its own units (u across,
 * v down, 1 = its height, 0 at the top middle), then slanted and placed.
 */
const SLANT = 0.18, HEIGHT = 0.38, TOP: Pt = [-0.36, -1.16];
const placeGlyph = (pts: Pt[]): Stroke => pts.map(([u, v]): Pt => [TOP[0] + (u - (v - 0.5) * SLANT) * HEIGHT, TOP[1] + v * HEIGHT]);
export const QUESTION_HOOK: Stroke = placeGlyph([[-0.27, 0.24], [-0.26, 0.1], [-0.16, 0.01], [0, -0.02], [0.16, 0.02], [0.27, 0.13], [0.26, 0.28], [0.15, 0.4], [0.04, 0.48], [0, 0.58], [0, 0.68]]);
export const QUESTION_DOT: Pt = placeGlyph([[0, 0.86]])[0];
/** How wide the question mark's dot is against its stroke. */
export const QUESTION_DOT_WIDTH = 1.5;

/**
 * The mark for `!`, for Tofu's excited face: surprise lines, five short
 * strokes spread evenly over the top of Tofu's whole silhouette, like a
 * crown, each pointing at its middle. They are in the picture's own units,
 * around its middle, which is where the silhouette's middle is: 1 is the
 * resting head's size, the same across and down, so the lines keep their
 * spacing on screen. Angles are in degrees, 0 to the right and 90 up.
 */
const CROWN = { degrees: 90, span: 120, radius: 1, lines: 5, inside: 0.08, outside: 0.11 };

const polar = (r: number, degrees: number): Pt => {
  const a = degrees * Math.PI / 180;
  return [r * Math.cos(a), -r * Math.sin(a)];
};

/**
 * The crown's lines, drawn `amount` of the way out (0 to 1): they gather
 * toward the top and shorten as `amount` falls, and spread and lengthen as it
 * grows, so the crown comes and goes at its own place rather than shrinking
 * to a speck.
 */
export function crownStrokes(amount: number): Stroke[] {
  const { degrees, span, radius, lines, inside, outside } = CROWN;
  const reach = 0.5 + 0.5 * amount;
  return Array.from({ length: lines }, (_, i) => {
    const at = degrees + span * amount * (i / (lines - 1) - 0.5);
    return [polar(radius - inside * reach, at), polar(radius, at), polar(radius + outside * reach, at)];
  });
}

/** A smooth curve through the points (Catmull-Rom), as a polyline. */
export function smooth(pts: Stroke, steps = 8): Stroke {
  if (pts.length < 3) return pts;
  const out: Pt[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    for (let s = 0; s < steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map(k => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t3)) as Pt);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Tofu's outline ink, so the marks read as drawn with the same pen. */
export const INK = '#211e25';

/**
 * Fill a polyline as one brush stroke: full `width` along its body, tapering
 * to a fine point over the first and last `taper` of its length, like Tofu's
 * brows. A stroke of even width reads as a marker; a tapered one reads as ink.
 */
export function brushLine(g: CanvasRenderingContext2D, pts: Stroke, width: number, taper = 0.22): void {
  if (pts.length < 2) return;
  const along = [0];
  for (let i = 1; i < pts.length; i++) along.push(along[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = along[along.length - 1] || 1;
  const left: Pt[] = [], right: Pt[] = [];
  pts.forEach(([x, y], i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1;
    const t = along[i] / total;
    const end = Math.min(1, t / taper, (1 - t) / taper);
    const half = width / 2 * (0.12 + 0.88 * Math.sin(end * Math.PI / 2));
    left.push([x - dy / d * half, y + dx / d * half]);
    right.push([x + dy / d * half, y - dx / d * half]);
  });
  g.fillStyle = INK;
  g.beginPath();
  [...left, ...right.reverse()].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fill();
}

/** A round dot of ink, `width` across, as at the foot of a question mark. */
export function inkDot(g: CanvasRenderingContext2D, [x, y]: Pt, width: number): void {
  g.fillStyle = INK;
  g.beginPath();
  g.ellipse(x, y, width / 2, width / 2 * 1.1, 0, 0, Math.PI * 2);
  g.fill();
}
