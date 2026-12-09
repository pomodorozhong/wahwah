import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Cue } from 'wahwah/performance';
import { Emanata, MIN_HOLD_SECONDS, ON_TWOS_SECONDS, drawEmanata } from '../src/host/emanata';
import { EXCITED_MARKS } from '../src/host/inkArt';

const cue = (srcEnd: number): Cue => ({
  kind: 'exclaim', strength: 1 / 3, wordStartSeconds: 0, sentenceStartSeconds: 0, endSeconds: 0.2, srcStart: 0, wordSrcStart: 0, srcEnd,
});

// A canvas whose 2D context accepts every call, so drawings can be counted without a browser.
const context = new Proxy({}, { get: () => () => {} });
beforeEach(() => {
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => context }) });
});
afterEach(() => vi.unstubAllGlobals());

const FRAME = 1 / 60;

/** Run `seconds` of frames and count the drawings made, with the cue list `cues` throughout. */
function run(e: Emanata, seconds: number, cues: Cue[], anchor = () => ({ center: new THREE.Vector3(), size: 1 })) {
  let drawings = 0;
  const counted = () => { drawings++; return anchor(); };
  e.setCues(cues);
  for (let t = 0; t < seconds - 1e-9; t += FRAME) e.update(FRAME, counted);
  return drawings;
}

describe('Emanata', () => {
  it('draws on twos, not every frame', () => {
    const e = new Emanata(8);
    const drawings = run(e, 0.5, [cue(1)]);
    expect(drawings).toBeGreaterThanOrEqual(Math.floor(0.5 / ON_TWOS_SECONDS) - 1);
    expect(drawings).toBeLessThanOrEqual(Math.ceil(0.5 / ON_TWOS_SECONDS) + 1);
  });

  it('holds a short cue for the minimum time, then pops out and hides', () => {
    const e = new Emanata(8);
    run(e, 0.1, [cue(1)]);
    run(e, MIN_HOLD_SECONDS - 0.15, []);
    expect(e.sprite.visible).toBe(true);
    run(e, 0.4, []);
    expect(e.sprite.visible).toBe(false);
  });

  it('follows the head at each new drawing', () => {
    const e = new Emanata(8);
    run(e, 0.1, [cue(1)], () => ({ center: new THREE.Vector3(0, 2, 0), size: 3 }));
    expect(e.sprite.position.y).toBe(2);
    expect(e.sprite.scale.x).toBe(3);
  });

  it('starts a new cue at once', () => {
    const e = new Emanata(8);
    run(e, 0.1, [cue(1)]);
    let drew = false;
    e.setCues([cue(2)]);
    e.update(0.001, () => { drew = true; return { center: new THREE.Vector3(), size: 1 }; });
    expect(drew).toBe(true);
  });
});

describe('question mark', () => {
  it('draws inside the picture, around a head shaped like Tofu', () => {
    const points: number[][] = [];
    const recorder = new Proxy({}, { get: (_, key) => key === 'moveTo' || key === 'lineTo' || key === 'ellipse' ? (x: number, y: number) => points.push([x, y]) : () => {} });
    drawEmanata(recorder as CanvasRenderingContext2D, 100, 'question', 1, 1, 1, 'regular', { height: 1.25, spread: 1.45 });
    expect(points.length).toBeGreaterThan(2);
    for (const [x, y] of points) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(100);
      expect(y).toBeGreaterThan(0);
    }
  });
});

describe('excited marks', () => {
  it('each draws inside the picture, around a head shaped like Tofu', () => {
    for (const mark of EXCITED_MARKS) {
      const points: number[][] = [];
      const recorder = new Proxy({}, { get: (_, key) => key === 'moveTo' || key === 'lineTo' ? (x: number, y: number) => points.push([x, y]) : () => {} });
      drawEmanata(recorder as CanvasRenderingContext2D, 100, 'exclaim', 1, 1, 1, 'regular', { height: 1.25, spread: 1.45 }, mark.id);
      expect(points.length).toBeGreaterThan(mark.flashes.length * 3);
      for (const [x, y] of points) {
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(100);
        expect(y).toBeGreaterThan(0);
      }
    }
  });
});
