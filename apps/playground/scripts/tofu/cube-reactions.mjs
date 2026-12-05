// Tofu's reaction faces, after the user's reference drawing of two panels,
// "Shock" and "Confusion", but made from Tofu's own painted face so they share
// its style: under `shock` the filled eyes shrink to small round pupils and the
// brush brows arch up high; under `confusion` the eyes squeeze into filled `>`
// and `<` marks and a brush-stroke wavy mouth appears. Every change is a morph,
// so the playground can ease a reaction in and out.
import * as T from 'three';

/** The squeezed eye, as a filled `>` (apex toward +x) around the eye's middle, its arms tapering like a brush. */
function chevronOutline() {
  const angle = 32 * Math.PI / 180, arm = .33, apex = .14;
  const centre = [], steps = 12;
  for (let j = 0; j <= 2 * steps; j++) {
    // From the upper arm's end, through the apex, to the lower arm's end.
    const t = j / steps - 1, along = 1 - Math.abs(t);
    centre.push([apex - (1 - along) * arm * Math.cos(angle), -Math.sign(t) * (1 - along) * arm * Math.sin(angle)]);
  }
  const half = j => .036 + .026 * (1 - Math.abs(j / steps - 1));
  const side = (sign) => centre.map(([x, y], j) => {
    const a = centre[Math.max(0, j - 1)], b = centre[Math.min(centre.length - 1, j + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy);
    return [x - sign * dy / d * half(j), y + sign * dx / d * half(j)];
  });
  const cap = ([x, y], from, r, n = 5) => Array.from({length: n}, (_, k) => {
    const a = from + Math.PI * (k + 1) / (n + 1);
    return [x + Math.cos(a) * r, y + Math.sin(a) * r];
  });
  const outer = side(1), inner = side(-1).reverse();
  const end = centre[centre.length - 1], start = centre[0];
  const dirEnd = Math.atan2(end[1] - centre[centre.length - 2][1], end[0] - centre[centre.length - 2][0]);
  const dirStart = Math.atan2(start[1] - centre[1][1], start[0] - centre[1][0]);
  let loop = [...outer, ...cap(end, dirEnd - Math.PI / 2, half(2 * steps)), ...inner, ...cap(start, dirStart - Math.PI / 2, half(0))];
  // Run counterclockwise from the apex tip, like the round eye's samples.
  const area = loop.reduce((s, [x, y], i) => { const [x2, y2] = loop[(i + 1) % loop.length]; return s + x * y2 - x2 * y; }, 0);
  if (area < 0) loop.reverse();
  const tip = loop.reduce((best, p, i) => p[0] > loop[best][0] ? i : best, 0);
  return [...loop.slice(tip), ...loop.slice(0, tip)];
}

/** `samples` points spaced evenly along a closed loop, starting at its first point. */
function resample(loop, samples) {
  const lengths = [0];
  for (let i = 0; i < loop.length; i++) {
    const [a, b] = [loop[i], loop[(i + 1) % loop.length]];
    lengths.push(lengths[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = lengths[loop.length];
  return Array.from({length: samples}, (_, k) => {
    const at = total * k / samples;
    let i = 0;
    while (lengths[i + 1] < at) i++;
    const t = (at - lengths[i]) / (lengths[i + 1] - lengths[i]);
    const [a, b] = [loop[i], loop[(i + 1) % loop.length]];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  });
}

/**
 * Where vertex `i` of a round eye stamp (vertex 0 its middle, then `samples`
 * points counterclockwise from +x) goes when squeezed, relative to the eye's
 * middle. `side` is -1 for the eye on the left, which squeezes to `>`.
 */
export function squeezedEye(samples, side) {
  const loop = resample(chevronOutline(), samples);
  const middle = [.14 - .055, 0];
  return i => {
    if (i === 0) return [side < 0 ? middle[0] : -middle[0], 0];
    // The right eye is the mirror image: its sample at angle a is the left's at π - a.
    const k = side < 0 ? i - 1 : (samples - (i - 1) + samples / 2) % samples;
    const [x, y] = loop[k];
    return [side < 0 ? x : -x, y];
  };
}

/** Shock: the eye shrinks to a small round pupil, a little low in the eye. */
export const shockPupil = {scale: .55, drop: .03};

/** The brow under each reaction, given its rest point and the brow's middle x (signed). */
export function reactionBrow(p, channel, middle) {
  const u = (p.x - middle) / .095;
  if (channel === 'shock') {
    p.y += .13 + .05 * (1 - u * u);
    p.z += .040;
  }
  if (channel === 'confusion') {
    // Worried: the inner ends rise, the outer ends drop.
    const inner = Math.sign(middle) * -u;
    p.y += .015 + .045 * inner;
    p.z += .040;
  }
  return p;
}

// The reference's wavy mouth, traced in the drawing's pixels (y down) and
// centred, drawn as one brush stroke that tapers at both ends.
const wave = [[360.7,141.8],[369.9,133.4],[379,138],[388.2,135],[400.4,127.3],[409.5,131.9],[414.1,139.5]];

function brushLine(pts, half, z) {
  const smooth = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    for (let s = 0; s < 8; s++) {
      const t = s / 8, t2 = t * t, t3 = t2 * t;
      smooth.push([0, 1].map(k => .5 * (2*p1[k] + (p2[k]-p0[k])*t + (2*p0[k]-5*p1[k]+4*p2[k]-p3[k])*t2 + (3*p1[k]-p0[k]-3*p2[k]+p3[k])*t3)));
    }
  }
  smooth.push(pts[pts.length - 1]);
  const pos = [], index = [];
  smooth.forEach(([x, y], i) => {
    const a = smooth[Math.max(0, i - 1)], b = smooth[Math.min(smooth.length - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy);
    // The same taper as the brows' brush strokes.
    const r = half * (.055 + .945 * Math.sin(Math.PI * i / (smooth.length - 1)) ** .62);
    pos.push([x - dy / d * r, y + dx / d * r], [x + dy / d * r, y - dx / d * r]);
    if (i) { const k = 2 * i; index.push(k - 2, k - 1, k, k, k - 1, k + 1); }
  });
  return {pos, index, z};
}

/** The wavy mouth, resting collapsed to its middle so it is hidden until `confusion` draws it. */
export function addConfusedMouth({part}, profile, body) {
  const width = .40, xs = wave.map(p => p[0]), ys = wave.map(p => p[1]);
  const scale = width / (Math.max(...xs) - Math.min(...xs));
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  const {pos, index, z} = brushLine(wave.map(([x, y]) => [(x - cx) * scale, profile.mouthY - (y - cy) * scale]), .03, .93);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos.flatMap(() => [0, profile.mouthY, z]), 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(pos.flatMap(() => [0, 0, 1]), 3));
  g.setIndex(index);
  part('Confusion mouth', g, {body, color:'#632c36', surface:'print', doubleSided:true,
    expression(p, ch, i) {
      if (ch === 'confusion') p.set(pos[i][0], pos[i][1], z);
      return p;
    },
  });
}
