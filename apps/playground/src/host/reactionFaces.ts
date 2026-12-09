// The faces Tofu makes for the line's cues: excited for `!`, curious for `?`
// and shocked for `?!`. Each mixes the reaction shapes baked into Tofu's model
// (scripts/tofu/cube-reactions.mjs) with a glance, a move of the head and a
// mouth, all eased in and out with the emanata.

import type { CueKind, FaceControls } from 'wahwah/performance';

/** The shapes in Tofu's model that a reaction face can mix. */
export type ReactionShape = 'shock' | 'browUp' | 'eyeWide' | 'sparkle';
export const REACTION_SHAPES: readonly ReactionShape[] = ['shock', 'browUp', 'eyeWide', 'sparkle'];

export interface ReactionFace {
  shapes: Partial<Record<ReactionShape, number>>;
  /** How long the face takes to morph in, and to morph back out. */
  seconds: [number, number];
  /** Where the eyes look: -1 to 1 across (right is +) and up. */
  gaze?: [number, number];
  /** Head lean toward the viewer and turn toward the viewer's right, in radians. */
  lean?: number;
  turn?: number;
  /** How much taller the body stretches as the face comes in, as a share of its height; it narrows to keep its volume, then wobbles back like jelly. */
  stretch?: number;
  /** The mouth, still moving with the voice; `seconds` is the time on the face's clock, for a mouth that moves on its own. */
  mouth(c: FaceControls, seconds: number): FaceControls;
}

export type ReactionFaceId = 'excited' | 'curious' | 'shock';

/**
 * The in and out times are close, so `!` and `?` feel like the same
 * character; the curious face, which moves the whole head, takes a touch
 * longer.
 */
export const REACTION_FACES: Record<ReactionFaceId, ReactionFace> = {
  // Bright wide eyes with glints, both brows up, an open grin that still
  // talks, the chin lifted, and the body stretching up tall and
  // wobbling back like jelly.
  excited: {
    shapes: { eyeWide: 1, sparkle: 1, browUp: 1 },
    seconds: [0.14, 0.34],
    lean: -0.1,
    stretch: 0.1,
    // The grin quivers with glee, about four times a second, even between words.
    mouth: (c, seconds) => ({ jawOpen: 0.5 + 0.5 * c.jawOpen + 0.08 * Math.sin(seconds * 2 * Math.PI * 4), lipWidth: 0.75, lipRound: 0 }),
  },
  // Looks up at the question mark, turning the head a little toward it, with a small "ooh".
  curious: {
    shapes: { browUp: 0.7 },
    seconds: [0.28, 0.38],
    gaze: [-1, 1],
    lean: -0.12,
    turn: -0.3,
    mouth: c => ({ jawOpen: Math.max(0.04, c.jawOpen * 0.4), lipRound: 0.45, lipWidth: 0 }),
  },
  // Small pupils, brows arched high, and a small round O.
  shock: {
    shapes: { shock: 1 },
    seconds: [0.22, 0.34],
    mouth: c => ({ jawOpen: Math.max(0.06, c.jawOpen * 0.4), lipRound: 0.55, lipWidth: c.lipWidth * 0.2 }),
  },
};

export const reactionFaceFor = (kind: CueKind | null): ReactionFaceId | null =>
  kind === 'exclaim' ? 'excited' : kind === 'question' ? 'curious' : kind === 'interrobang' ? 'shock' : null;
