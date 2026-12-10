import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { INSTRUMENTS, renderInstrument } from 'wahwah';
import { sampleFaceTrack } from 'wahwah/performance';
import { jawHinge } from '../src/host/mappings';
import { REACTION_FACES } from '../src/host/reactionFaces';

/**
 * Each vowel's jaw hinge angle, as a share of its widest, read from the
 * bundled Tofu VRM's hingeOpen binds, the same binds the app turns into a
 * hinge rotation.
 */
function vrmHingeAngles() {
  const glb = readFileSync(new URL('../public/tofu/corner-cut.vrm', import.meta.url));
  const gltf = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
  const angles = {};
  for (const [vowel, { morphTargetBinds }] of Object.entries(gltf.extensions.VRMC_vrm.expressions.preset)) {
    for (const bind of morphTargetBinds ?? []) {
      if (gltf.meshes[gltf.nodes[bind.node].mesh].extras?.targetNames?.[bind.index] === 'hingeOpen') angles[vowel] = bind.weight;
    }
  }
  return angles;
}
const angles = vrmHingeAngles();

/** The voice's controls at 60 fps over a spoken line, the face starting with the line. */
function frames(preset, seed) {
  const p = renderInstrument('Hello there, how are you doing today', { ...preset, instrument: preset.id, seed, moodId: 'neutral' }, 24000);
  const out = [];
  for (let t = 0; t < p.timeline.durationSeconds; t += 1 / 60) out.push({ t, voice: sampleFaceTrack(p.track, t) });
  return out;
}

const cases = INSTRUMENTS.flatMap(preset => [7, 21].map(seed => ({ name: `${preset.id}, seed ${seed}`, frames: frames(preset, seed) })));

it('reads a hinge angle for every vowel from the Tofu VRM', () => {
  expect(Object.keys(angles).sort()).toEqual(['aa', 'ee', 'ih', 'oh', 'ou']);
  expect(angles.aa).toBe(1);
});

describe.each(cases)('$name', ({ frames }) => {
  const hinges = mouth => frames.map(({ t, voice }) => jawHinge(voice, mouth(voice, t).jawOpen, angles));
  const plain = hinges(c => c);

  it.each([
    // The excited grin's glee quiver, at most 0.08 of the jaw, is the only
    // movement a face adds to the hinge.
    ['excited', 0.08],
    ['curious', 1e-9],
    ['shock', 1e-9],
  ])('keeps the voice\'s jaw hinge with the %s face', (id, quiver) => {
    const face = hinges(REACTION_FACES[id].mouth);
    face.forEach((angle, i) => expect(Math.abs(angle - plain[i])).toBeLessThanOrEqual(quiver));
  });

  it.each(['excited', 'curious', 'shock'])('closes the %s mouth when the voice closes', id => {
    for (const { t, voice } of frames) if (voice.jawOpen === 0) expect(REACTION_FACES[id].mouth(voice, t).jawOpen).toBe(0);
  });
});
