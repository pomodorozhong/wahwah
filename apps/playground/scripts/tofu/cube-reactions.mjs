// Tofu's reaction faces, made from Tofu's own painted face so they share its
// style. Shock (`shock`, for `?!`) shrinks the filled eyes to small round
// pupils and arches the brush brows up. The playground mixes the other shapes
// into its excited face for `!` and curious face for `?`
// (src/host/reactionFaces.ts): the brows lifted into view (`browUp`, or just
// the right one with `browUpRight`), the eyes opened wider (`eyeWide`), and a
// glint on each eye (`sparkle`). Every change is a morph of the same marks,
// never a second face drawn over the first, so a reaction eases in and out
// and only one face shows at any moment. Left and right are as seen from the
// front.
import * as T from 'three';

/** Shock: the eye shrinks to a small round pupil, a little low in the eye. */
export const shockPupil = {scale: .42, drop: .02};
/** How much `eyeWide` scales the eye. */
export const eyeWide = 1.16;

/** The eye under each reaction, given its rest point and middle. */
export function reactionEye(p, channel, x, y) {
  const scale = (sx, sy, drop = 0) => p.set(x + (p.x - x)*sx, y - drop + (p.y - y)*sy, p.z);
  if (channel === 'shock') scale(shockPupil.scale, shockPupil.scale, shockPupil.drop);
  if (channel === 'eyeWide') scale(eyeWide, eyeWide);
  return p;
}

/**
 * The brow under `shock` and `browUp`, given its rest point and the brow's
 * middle x (signed). The same brush stroke slides up out from behind the eye,
 * as it does when Tofu talks, so a reaction's brows ease in and out and hand
 * over from one face to the next without vanishing.
 */
export function reactionBrow(p, channel, middle) {
  const u = (p.x - middle)/.095;
  if (channel === 'shock' || channel === 'browUp' || (channel === 'browUpRight' && middle > 0)) {
    // Raised well above the eyes and arched higher in the middle.
    p.y += .085 + .025*(1 - u*u);
    p.z += .040;
  }
  return p;
}

/**
 * Two glints on each eye, an upper and a smaller lower one, as on a shiny
 * eye. Each rests collapsed to a point at its own middle, so it cannot show
 * until `sparkle` grows it in place; they are placed for the eye under `eyeWide`,
 * which the excited face that uses them always pairs with them, and move
 * with the eye's gaze.
 */
export function addSparkles(draw, {x, y, w, h, side, z, gaze}) {
  const glints = [[-.32, .34, .30], [.30, -.30, .14]];
  const index = [], target = [], samples = 16;
  for (const [gx, gy, r] of glints) {
    const cx = x + side*gx*w*eyeWide, cy = y + gy*h*eyeWide, radius = r*w;
    const base = target.length;
    target.push([cx, cy]);
    for (let i = 0; i < samples; i++) {
      const a = 2*Math.PI*i/samples;
      target.push([cx + Math.cos(a)*radius, cy + Math.sin(a)*radius*1.1]);
      index.push(base, base + 1 + i, base + 1 + (i + 1)%samples);
    }
  }
  // Every vertex rests on its glint's middle; `sparkle` opens each glint out from there.
  const middles = target.map((_, i) => target[i - i%(samples + 1)]);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(middles.flatMap(([mx, my]) => [mx, my, z]), 3));
  geometry.setIndex(index);
  draw('Eye glint', geometry, '#fffaf2', {
    expression(p, ch, i) {
      if (ch === 'sparkle') p.set(target[i][0], target[i][1], p.z);
      return gaze(p, ch);
    },
  });
}
