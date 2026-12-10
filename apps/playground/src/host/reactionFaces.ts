// The faces Tofu makes for the line's cues: excited for `!`, curious for `?`
// and shocked for `?!`. Each mixes the reaction shapes baked into Tofu's model
// (scripts/tofu/cube-reactions.mjs) with a glance, a move of the head and a
// mouth, all eased in and out with the emanata.

import { normalizeControls, type CueKind, type FaceControls } from 'wahwah/performance';

/** The shapes in Tofu's model that a reaction face can mix. */
export type ReactionShape = 'shock' | 'browUp' | 'browUpRight' | 'eyeWide' | 'sparkle';
export const REACTION_SHAPES: readonly ReactionShape[] = ['shock', 'browUp', 'browUpRight', 'eyeWide', 'sparkle'];

export interface ReactionFace {
  shapes: Partial<Record<ReactionShape, number>>;
  /** How long the face takes to morph in, and to morph back out. */
  seconds: [number, number];
  /** Head lean toward the viewer and turn toward the viewer's right, in radians. */
  lean?: number;
  turn?: number;
  /** How far the body tilts, 0 to 1: its right top corner (as seen from the front) rises and its left drops, while its base stays planted. */
  tilt?: number;
  /** How much taller the body stretches as the face comes in, as a share of its height; it narrows to keep its volume, then wobbles back like jelly. */
  stretch?: number;
  /**
   * The mouth, still moving with the voice; `seconds` is the time since the
   * face began to come in, for a mouth that moves on its own. The host's jaw
   * hinge follows the returned jawOpen but the voice's own lips, so a face
   * can reshape the lips without shrinking the jaw's movement.
   */
  mouth(c: FaceControls, seconds: number): FaceControls;
}

export type ReactionFaceId = 'excited' | 'curious' | 'shock';

/**
 * The in and out times are close, so `!` and `?` feel like the same
 * character; the curious face, which tilts the whole body, takes a touch
 * longer.
 */
export const REACTION_FACES: Record<ReactionFaceId, ReactionFace> = {
  // Bright wide eyes with glints, both brows up, a wider grin, the chin
  // lifted, and the body stretching up tall and wobbling back like jelly.
  excited: {
    shapes: { eyeWide: 1, sparkle: 1, browUp: 1 },
    seconds: [0.14, 0.34],
    lean: -0.1,
    stretch: 0.1,
    // The lips spread toward a grin while the jaw follows the voice, closing
    // when it closes. The grin quivers with glee, about four times a second,
    // but only while the voice sounds, so it holds still in silence.
    mouth: (c, seconds) => normalizeControls({
      jawOpen: c.jawOpen + 0.08 * Math.sin(seconds * 2 * Math.PI * 4) * Math.min(1, 4 * c.jawOpen) * (1 - c.jawOpen),
      lipWidth: c.lipWidth + 0.2 * (1 - c.lipWidth),
      lipRound: c.lipRound * 0.4,
    }),
  },
  // One brow up, the body tilted so one top corner rises and the other drops,
  // and narrower lips that still open fully with the voice.
  curious: {
    shapes: { browUpRight: 1 },
    seconds: [0.28, 0.38],
    tilt: 1,
    mouth: c => ({ ...c, lipWidth: c.lipWidth * 0.5 }),
  },
  // Small pupils, brows arched high, and a round O that still opens and
  // closes with the voice.
  shock: {
    shapes: { shock: 1 },
    seconds: [0.22, 0.34],
    mouth: c => normalizeControls({ jawOpen: c.jawOpen, lipRound: 0.55, lipWidth: c.lipWidth * 0.2 }),
  },
};

export const reactionFaceFor = (kind: CueKind | null): ReactionFaceId | null =>
  kind === 'exclaim' ? 'excited' : kind === 'question' ? 'curious' : kind === 'interrobang' ? 'shock' : null;
