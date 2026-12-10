// Tofu host: the bundled Tofu VRM (three-vrm) driven through its viseme and
// body expressions; see controlsToVrmVisemes.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMExpressionMorphTargetBind, VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import { NEUTRAL, type Cue, type FaceControls } from 'wahwah/performance';
import type { FaceHost } from './host';
import { Blinker, controlsToVrmVisemes, jawHinge } from './mappings';
import { FaceNavigation } from './faceNavigation';
import { StudyMotion } from './studyMotion';
import { Emanata, PICTURE_HEADS } from './emanata';
import { REACTION_FACES, REACTION_SHAPES, reactionFaceFor, type ReactionFaceId, type ReactionShape } from './reactionFaces';

const TOFU_CAMERA = new THREE.Vector3(0.43, 0.31, 1).normalize();

const FACE_IDS = Object.keys(REACTION_FACES) as ReactionFaceId[];
/** Eased with zero speed and zero acceleration at both ends, so a face never jolts as it starts or stops. */
const smootherstep = (t: number) => t * t * t * (t * (6 * t - 15) + 10);
/** The head follows a reaction face on a spring: it moves off softly and settles with a slight overshoot. */
const HEAD_SPRING_HZ = 3.4;
const HEAD_SPRING_DAMPING = 0.75;
/**
 * The body stretches on a loose spring, like jelly: it shoots up tall, holds
 * there for STRETCH_HOLD_SECONDS, then is let go and wobbles back to rest.
 */
const STRETCH_SPRING_HZ = 3;
const STRETCH_SPRING_DAMPING = 0.35;
const STRETCH_HOLD_SECONDS = 0.25;
/** How far the emanata reach above the resting head, as a share of its height. */
const EMANATA_HEADROOM = 0.3;

/**
 * The mouth during a reaction, still moving with the voice: each face's own
 * mouth, blended in by `amount`, the face's eased weight, and run on
 * `seconds`, the time since the face began to come in.
 */
function reactionMouth(c: FaceControls, amount: Record<ReactionFaceId, number>, seconds: Record<ReactionFaceId, number>): FaceControls {
  let out = c;
  for (const id of FACE_IDS) {
    const k = REACTION_FACES[id].mouth(c, seconds[id]), a = amount[id];
    out = { jawOpen: out.jawOpen + a * (k.jawOpen - out.jawOpen), lipRound: out.lipRound + a * (k.lipRound - out.lipRound), lipWidth: out.lipWidth + a * (k.lipWidth - out.lipWidth) };
  }
  return out;
}

export class VrmFace implements FaceHost {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(20, 1, 0.05, 20);
  readonly navigation = new FaceNavigation(this.camera);
  idleMotion = true;
  status = '';
  private vrm: VRM | null = null;
  private readonly focus = new THREE.Vector3(0, 1.4, 0);
  private readonly blinker = new Blinker();
  private elapsed = 0;
  private loadId = 0;
  private controls: FaceControls = NEUTRAL;
  private readonly stage = new THREE.Group();
  private readonly softbox = new THREE.DirectionalLight(0xfffdf8, .85);
  private readonly shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1, 48),
    new THREE.MeshBasicMaterial({ color: 0xc8a784, side: THREE.DoubleSide, depthWrite: false }),
  );
  private body: StudyMotion | null = null;
  private jaw?: THREE.Object3D;
  private readonly jawAngles = new Map<string, number>();
  private readonly extent = new THREE.Vector3();
  private poseClock = 0;
  /** The cube is taller than the gumdrop the marks were drawn around, with square shoulders the marks must clear. */
  private readonly marks = new Emanata(1024, { height: 1.25, spread: 1.45 });
  /** How far each reaction face has morphed in, linear and eased. */
  private readonly reactionProgress: Record<ReactionFaceId, number> = { excited: 0, curious: 0, shock: 0 };
  private readonly reactionAmount: Record<ReactionFaceId, number> = { excited: 0, curious: 0, shock: 0 };
  private readonly reactionClock: Record<ReactionFaceId, number> = { excited: 0, curious: 0, shock: 0 };
  /** The head's lean, turn and roll, and how fast each is changing, following the reaction face. */
  private readonly head = new THREE.Vector3();
  private readonly headSpeed = new THREE.Vector3();
  private readonly headGoal = new THREE.Vector3();
  /** How much taller the body is stretched, how fast that is changing, the stretch it is heading for and how long it has been held there, and the face that set it off. */
  private stretch = 0;
  private stretchSpeed = 0;
  private stretchGoal = 0;
  private stretchHeld = 0;
  private stretchFace: ReactionFaceId | null = null;
  /** The middle of the resting body's base, which stays put as it stretches. */
  private readonly feet = new THREE.Vector3();
  /** The emanata picture's width: PICTURE_HEADS resting cubes, so the head fills its middle third. */
  private emanataSize = 1;
  private readonly headBox = new THREE.Box3();
  private readonly headCenter = new THREE.Vector3();

  constructor() {
    this.scene.background = new THREE.Color(0xf4dab2);
    this.shadow.renderOrder = -1; // The illustrated shadow stays behind every deformed pose.
    this.shadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.stage, this.shadow);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445066, 1.2));
    const key = new THREE.DirectionalLight(0xffffff, 2);
    key.position.set(1, 2, 3);
    this.scene.add(key);
    this.softbox.position.set(-2, 3, 5);
    this.scene.add(this.softbox);
    this.scene.add(this.camera); // so lookAt can target it
    this.scene.add(this.marks.sprite);
  }

  async load(url: string, label: string): Promise<void> {
    const id = ++this.loadId;
    this.status = `Loading ${label}…`;
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));
    try {
      const gltf = await loader.loadAsync(url);
      const vrm = gltf.userData.vrm as VRM | undefined;
      if (!vrm) throw new Error('not a VRM file');
      if (id !== this.loadId) return VRMUtils.deepDispose(gltf.scene);
      VRMUtils.removeUnnecessaryVertices(gltf.scene);
      VRMUtils.combineSkeletons(gltf.scene);
      VRMUtils.rotateVRM0(vrm);
      vrm.scene.traverse((o) => (o.frustumCulled = false));
      if (this.vrm) {
        this.stage.remove(this.vrm.scene);
        VRMUtils.deepDispose(this.vrm.scene);
      }
      this.vrm = vrm;
      this.stage.add(vrm.scene);
      if (vrm.lookAt) vrm.lookAt.target = this.camera;
      vrm.update(0);
      const timing = gltf.scene.userData.tofuMotion;
      this.body = timing ? new StudyMotion(timing) : null;
      this.bindJaw(vrm.scene.getObjectByName('DialogueJaw'));
      this.poseClock = 0;
      const bounds = new THREE.Box3().setFromObject(vrm.scene, true);
      bounds.getSize(this.extent);
      bounds.getCenter(this.focus);
      this.shadow.position.set(this.focus.x, bounds.min.y - 0.002, this.focus.z);
      this.feet.set(this.focus.x, bounds.min.y, this.focus.z);
      this.shadow.scale.set(this.extent.x * 0.47, this.extent.z * 0.46, 1);
      // Place the shadow under the resting cube, then frame its full
      // range of speaking poses and delayed weight shifts.
      const frame = gltf.scene.userData.tofuFrame;
      const restHeight = this.extent.y;
      if (frame) {
        bounds.min.fromArray(frame.min);
        bounds.max.fromArray(frame.max);
      }
      // Leave room above the head for the emanata, so a wide stage doesn't cut them off.
      bounds.max.y += EMANATA_HEADROOM * restHeight;
      bounds.getSize(this.extent);
      bounds.getCenter(this.focus);
      this.frame(this.focus);
      const rest = new THREE.Box3().setFromObject(vrm.scene, true);
      this.emanataSize = PICTURE_HEADS * Math.max(rest.max.x - rest.min.x, rest.max.y - rest.min.y);
      this.status = '';
    } catch (e) {
      if (id === this.loadId) this.status = `Could not load ${label}: ${(e as Error).message}`;
    }
  }

  setControls(c: FaceControls): void {
    this.controls = c;
  }

  setCues(cues: readonly Cue[]): void {
    this.marks.setCues(cues);
  }

  get emanata(): boolean {
    return this.marks.visible;
  }

  set emanata(on: boolean) {
    this.marks.visible = on;
    if (!on) this.marks.sprite.visible = false;
  }

  /** The mandible travels on its hinge arc, so remove the embedded vowel
   * morph's positional fallback. */
  private bindJaw(jaw?: THREE.Object3D): void {
    this.jaw = jaw;
    this.jawAngles.clear();
    if (!jaw) return;
    for (const vowel of ['aa','ih','ee','oh','ou']) {
      const expression = this.vrm?.expressionManager?.getExpression(vowel);
      if (!expression) continue;
      for (const bind of [...expression.binds]) {
        if (bind instanceof VRMExpressionMorphTargetBind &&
            bind.primitives.every(mesh => mesh.morphTargetDictionary?.hingeOpen === bind.index)) {
          this.jawAngles.set(vowel, jaw.userData.maxOpenAngle * bind.weight);
          expression.deleteBind(bind);
        }
      }
    }
  }

  private applyMouth(): void {
    const em = this.vrm?.expressionManager;
    const mouth = reactionMouth(this.controls, this.reactionAmount, this.reactionClock);
    for (const [name, w] of Object.entries(controlsToVrmVisemes(mouth))) em?.setValue(name, w);
    if (this.jaw) this.jaw.rotation.x = jawHinge(this.controls, mouth.jawOpen, Object.fromEntries(this.jawAngles));
  }

  update(dtSeconds: number): void {
    if (!this.vrm) return;
    this.elapsed += dtSeconds;
    // The reaction face follows the emanata on screen, morphing in and out
    // with an ease rather than switching; it holds the blink and brow lift.
    const face = reactionFaceFor(this.marks.reaction);
    const shapes = Object.fromEntries(REACTION_SHAPES.map(name => [name, 0])) as Record<ReactionShape, number>;
    let reacting = 0;
    this.headGoal.set(0, 0, 0);
    if (face !== this.stretchFace) [this.stretchGoal, this.stretchHeld] = [face ? REACTION_FACES[face].stretch ?? 0 : 0, 0];
    this.stretchFace = face;
    this.stretchHeld += dtSeconds;
    if (this.stretchHeld >= STRETCH_HOLD_SECONDS) this.stretchGoal = 0;
    for (const id of FACE_IDS) {
      const recipe = REACTION_FACES[id], [inSeconds, outSeconds] = recipe.seconds;
      const seconds = face === id ? inSeconds : -outSeconds;
      if (face === id && this.reactionProgress[id] === 0) this.reactionClock[id] = 0;
      this.reactionClock[id] += dtSeconds;
      this.reactionProgress[id] = Math.min(1, Math.max(0, this.reactionProgress[id] + dtSeconds / seconds));
      const a = this.reactionAmount[id] = smootherstep(this.reactionProgress[id]);
      reacting = Math.max(reacting, a);
      for (const name of REACTION_SHAPES) shapes[name] += a * (recipe.shapes[name] ?? 0);
      this.headGoal.x += a * (recipe.lean ?? 0);
      this.headGoal.y += a * (recipe.turn ?? 0);
      this.headGoal.z += a * (recipe.tilt ?? 0);
    }
    const blink = this.idleMotion ? this.blinker.update(dtSeconds) * (1 - reacting) : 0;
    const breath = this.idleMotion ? .05 * (1 - Math.cos(this.elapsed * 2)) : 0;
    this.body?.update(this.controls, dtSeconds, breath);
    const fps = this.body?.timing.fps;
    this.poseClock += dtSeconds;
    const expose = !fps || dtSeconds === 0 || this.poseClock >= 1/fps;
    if (expose) {
      this.applyMouth();
      if (this.body) {
        const expressions = this.vrm.expressionManager;
        expressions?.setValue('drive', this.body.drive);
        expressions?.setValue('follow', this.body.follow);
        // Ease gaze back to the authored crease during a blink.
        const x = this.body.gazeX * (1-blink), y = this.body.gazeY * (1-blink);
        expressions?.setValue('gazeLeft', Math.max(0, -x));
        expressions?.setValue('gazeRight', Math.max(0, x));
        expressions?.setValue('gazeDown', Math.max(0, -y));
        expressions?.setValue('gazeUp', Math.max(0, y));
        expressions?.setValue('browAccent', this.body.brow * (1 - reacting));
      }
      this.poseClock = fps ? this.poseClock % (1/fps) : 0;
    }
    const neck = this.vrm.humanoid.getNormalizedBoneNode('neck');
    this.vrm.expressionManager?.setValue('blink', blink);
    for (const name of REACTION_SHAPES) this.vrm.expressionManager?.setValue(name, Math.min(1, shapes[name]));
    this.followHead(dtSeconds);
    neck?.rotation.set(this.head.x, this.head.y, 0);
    // The tilt follows the head's spring, but bends the body through its model shape.
    this.vrm.expressionManager?.setValue('tilt', Math.max(0, this.head.z));
    this.followStretch(dtSeconds);
    this.vrm.update(dtSeconds);
    // The cube leans and squashes through morph shapes, not bones, so follow the
    // centre of its deformed shape, measured only when a new drawing is made.
    const vrm = this.vrm;
    this.marks.update(dtSeconds, () => ({
      center: this.headBox.setFromObject(vrm.scene, true).getCenter(this.headCenter),
      size: this.emanataSize,
    }));
  }

  /** Move the head toward its goal on a damped spring, in small steps so a long frame stays stable. */
  private followHead(dtSeconds: number): void {
    const w = 2 * Math.PI * HEAD_SPRING_HZ;
    for (let left = Math.min(dtSeconds, 0.1); left > 1e-6; left -= 1 / 240) {
      const dt = Math.min(left, 1 / 240);
      const pull = this.headGoal.clone().sub(this.head).multiplyScalar(w * w).addScaledVector(this.headSpeed, -2 * HEAD_SPRING_DAMPING * w);
      this.headSpeed.addScaledVector(pull, dt);
      this.head.addScaledVector(this.headSpeed, dt);
    }
  }

  /**
   * Stretch the body up from its feet toward its goal on a spring, narrowing
   * it so it keeps its volume (and widening it as it wobbles below rest).
   */
  private followStretch(dtSeconds: number): void {
    const w = 2 * Math.PI * STRETCH_SPRING_HZ;
    for (let left = Math.min(dtSeconds, 0.1); left > 1e-6; left -= 1 / 240) {
      const dt = Math.min(left, 1 / 240);
      this.stretchSpeed += (w * w * (this.stretchGoal - this.stretch) - 2 * STRETCH_SPRING_DAMPING * w * this.stretchSpeed) * dt;
      this.stretch += this.stretchSpeed * dt;
    }
    const tall = 1 + this.stretch, narrow = 1 / Math.sqrt(tall);
    const scene = this.vrm!.scene;
    scene.scale.set(narrow, tall, narrow);
    // Scale about the feet, not the scene's origin, which is below the floor.
    scene.position.set(this.feet.x * (1 - narrow), this.feet.y * (1 - tall), this.feet.z * (1 - narrow));
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / h;
    this.frame();
  }

  private frame(newCenter?: THREE.Vector3): void {
    const halfFov = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const height = 1.12 * Math.max(this.extent.y + this.extent.z * 0.32, (this.extent.x + this.extent.z * 0.43) / this.camera.aspect);
    const dist = height / 2 / Math.tan(halfFov);
    this.navigation.frame(dist, newCenter, TOFU_CAMERA);
    this.camera.updateProjectionMatrix();
  }
}
