// Emanata traced from the user's reference drawing of a gumdrop-shaped head
// in two panels, "Shock" and "Confusion": the head's outline, which places the
// marks, and each panel's marks. (Tofu's matching faces are in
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
const CONFUSION_PANEL: Panel = { x: 388.55, y: 167, width: 127.3 };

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

/** The Confusion emanata: a cursive scribble at the head's upper left, drawn a little heavier. */
export const CONFUSION_MARK: Stroke = traced(CONFUSION_PANEL, [
  [327.7, 22.1], [311, 42], [296, 61.5], [297.7, 63.6], [303, 61.3], [316, 49], [328.5, 35.9], [330.4, 37.5], [320, 51], [310.8, 62], [313, 62.5], [327, 53], [340, 45.9], [341.5, 47.1], [331, 57], [323, 66.7], [326.2, 70.8], [335.4, 71], [341.5, 66.7],
]);
export const CONFUSION_MARK_WEIGHT = 6.5 / 5.5;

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

/** Stroke a polyline in solid black at one width, with round ends. */
export function inkLine(g: CanvasRenderingContext2D, pts: Stroke, width: number): void {
  if (pts.length < 2) return;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = '#000';
  g.lineWidth = width;
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.stroke();
}
