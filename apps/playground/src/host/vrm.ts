// Tofu host: the bundled Tofu VRM (three-vrm) driven through its viseme and
// body expressions; see controlsToVrmVisemes.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMExpressionMorphTargetBind, VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import { NEUTRAL, type Cue, type CueKind, type FaceControls } from 'wahwah/performance';
import type { FaceHost } from './host';
import { Blinker, controlsToVrmVisemes } from './mappings';
import { FaceNavigation } from './faceNavigation';
import { StudyMotion } from './studyMotion';
import { Emanata, type EmanataLook } from './emanata';

const TOFU_CAMERA = new THREE.Vector3(0.43, 0.31, 1).normalize();

/** Tofu's reaction faces, after the user's reference drawing (scripts/tofu/cube-reactions.mjs). */
type ReactionFace = 'shock' | 'confusion';
const REACTION_FACES = ['shock', 'confusion'] as const;
const reactionFace = (kind: CueKind | null): ReactionFace | null => kind === 'question' ? 'confusion' : kind ? 'shock' : null;
/** How long a reaction face takes to morph in, and to morph back out. */
const REACTION_IN_SECONDS = 0.18;
const REACTION_OUT_SECONDS = 0.3;
const smoothstep = (t: number) => t * t * (3 - 2 * t);

/**
 * The mouth during a reaction, still moving with the voice: opened into a
 * round O for Shock, and barely opening under the wavy line for Confusion.
 * `amount` is each face's eased weight, so the mouth blends in with the face.
 */
function reactionMouth(c: FaceControls, amount: Record<ReactionFace, number>): FaceControls {
  const shock = amount.shock, calm = 1 - 0.7 * amount.confusion;
  return {
    ...c,
    jawOpen: (c.jawOpen + shock * (0.6 - 0.6 * c.jawOpen)) * calm,
    lipRound: c.lipRound + shock * Math.max(0, 0.8 - c.lipRound),
    lipWidth: c.lipWidth * (1 - 0.7 * shock),
  };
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
  /** The cube is taller than the gumdrop the marks were drawn around, with square shoulders. */
  private readonly emanata = new Emanata(512, { height: 1.1, spread: 1.15 });
  /** How far each reaction face has morphed in, linear and eased. */
  private readonly reactionProgress: Record<ReactionFace, number> = { shock: 0, confusion: 0 };
  private readonly reactionAmount: Record<ReactionFace, number> = { shock: 0, confusion: 0 };
  /** The emanata picture's width: twice the resting cube, so the head fills about its middle half. */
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
    this.scene.add(this.emanata.sprite);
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
      this.shadow.scale.set(this.extent.x * 0.47, this.extent.z * 0.46, 1);
      // Place the shadow under the resting cube, then frame its full
      // range of speaking poses and delayed weight shifts.
      const frame = gltf.scene.userData.tofuFrame;
      if (frame) {
        bounds.min.fromArray(frame.min);
        bounds.max.fromArray(frame.max);
        bounds.getSize(this.extent);
        bounds.getCenter(this.focus);
      }
      this.frame(this.focus);
      const rest = new THREE.Box3().setFromObject(vrm.scene, true);
      this.emanataSize = 2 * Math.max(rest.max.x - rest.min.x, rest.max.y - rest.min.y);
      this.status = '';
    } catch (e) {
      if (id === this.loadId) this.status = `Could not load ${label}: ${(e as Error).message}`;
    }
  }

  setControls(c: FaceControls): void {
    this.controls = c;
  }

  setCues(cues: readonly Cue[]): void {
    this.emanata.setCues(cues);
  }

  get emanataLook(): EmanataLook {
    return this.emanata.look;
  }

  set emanataLook(look: EmanataLook) {
    this.emanata.look = look;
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
    let angle = 0;
    for (const [name, w] of Object.entries(controlsToVrmVisemes(reactionMouth(this.controls, this.reactionAmount)))) {
      em?.setValue(name, w);
      angle += (this.jawAngles.get(name) ?? 0) * w;
    }
    if (this.jaw) this.jaw.rotation.x = angle;
  }

  update(dtSeconds: number): void {
    if (!this.vrm) return;
    this.elapsed += dtSeconds;
    // The reaction face follows the emanata on screen, morphing in and out
    // with an ease rather than switching; it holds the blink and brow lift.
    const face = reactionFace(this.emanata.reaction);
    for (const name of REACTION_FACES) {
      const seconds = face === name ? REACTION_IN_SECONDS : -REACTION_OUT_SECONDS;
      this.reactionProgress[name] = Math.min(1, Math.max(0, this.reactionProgress[name] + dtSeconds / seconds));
      this.reactionAmount[name] = smoothstep(this.reactionProgress[name]);
    }
    const reacting = Math.max(this.reactionAmount.shock, this.reactionAmount.confusion);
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
    for (const name of REACTION_FACES) this.vrm.expressionManager?.setValue(name, this.reactionAmount[name]);
    neck?.rotation.set(0, 0, 0);
    this.vrm.update(dtSeconds);
    // The cube leans and squashes through morph shapes, not bones, so follow the
    // centre of its deformed shape, measured only when a new drawing is made.
    const vrm = this.vrm;
    this.emanata.update(dtSeconds, () => ({
      center: this.headBox.setFromObject(vrm.scene, true).getCenter(this.headCenter),
      size: this.emanataSize,
    }));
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
