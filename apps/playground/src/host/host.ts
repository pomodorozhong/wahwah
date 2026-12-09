// Face host interface: anything that can turn FaceControls into a picture.
// Every host draws with the one shared Three.js renderer (see renderer.ts), so
// switching faces never creates a second WebGL context.

import type * as THREE from 'three';
import { type Cue, type FaceControls } from 'wahwah/performance';
import type { FaceNavigation } from './faceNavigation';
import type { EmanataLook } from './emanata';
import type { ExcitedMarkId } from './inkArt';

export interface FaceHost {
  readonly scene: THREE.Scene;
  readonly camera: THREE.Camera;
  readonly navigation?: FaceNavigation;
  /** Idle blinking, breathing and head sway; purely cosmetic. */
  idleMotion: boolean;
  /** Empty when ready; otherwise a short message shown over the stage. */
  readonly status: string;
  /** Map controls onto this host's rig. Called every frame before update(). */
  setControls(c: FaceControls): void;
  /** The performance's cues active now, for hosts that draw reactions such as emanata. */
  setCues?(cues: readonly Cue[]): void;
  /** How a host that draws emanata draws them. */
  emanataLook?: EmanataLook;
  /** Which mark a host that draws emanata draws for a `!`. */
  excitedMark?: ExcitedMarkId;
  /** Advance cosmetic motion and physics. */
  update(dtSeconds: number): void;
  /** Fit the camera to a viewport in CSS pixels. */
  resize(width: number, height: number): void;
}
