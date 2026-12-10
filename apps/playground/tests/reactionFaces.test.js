import { expect, it } from 'vitest';
import { INSTRUMENTS, renderInstrument } from 'wahwah';
import { sampleFaceTrack } from 'wahwah/performance';
import { jawWeights } from '../scripts/tofu/mesh.mjs';
import { controlsToVrmVisemes } from '../src/host/mappings';
import { REACTION_FACES } from '../src/host/reactionFaces';

/** Tofu's jaw hinge angle, as a share of its widest, for a mouth. */
const hinge = c => Object.entries(controlsToVrmVisemes(c)).reduce((sum, [name, w]) => sum + jawWeights[name] * w, 0);

/** How far the jaw travels in total over a spoken line at 60 fps. */
function jawTravel(mouth) {
  const preset = INSTRUMENTS[0];
  const p = renderInstrument('Hello there, how are you doing today', { ...preset, instrument: preset.id, seed: 7, moodId: 'neutral' }, 24000);
  let travel = 0, last = null;
  for (let t = 0; t < p.timeline.durationSeconds; t += 1 / 60) {
    const angle = hinge(mouth(sampleFaceTrack(p.track, t), t));
    if (last !== null) travel += Math.abs(angle - last);
    last = angle;
  }
  return travel;
}

it('keeps most of the voice\'s jaw movement in the excited and curious faces', () => {
  const plain = jawTravel(c => c);
  expect(jawTravel(REACTION_FACES.excited.mouth)).toBeGreaterThan(0.9 * plain);
  expect(jawTravel(REACTION_FACES.curious.mouth)).toBeGreaterThan(0.9 * plain);
});
