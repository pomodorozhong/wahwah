// Page shell and the puppet view shared by every playground: the Tofu avatar or
// the debug puppet, the input mode and puppet controls, the control groups, and the monitor.

import './style.css';
import './writing-spread.css';
import './settings.css';
import './script-editor.css';
import { type Cue, type CueSpan, type FaceControls } from 'wahwah/performance';
import { MotionTracker, type FaceMotion } from '../puppet/motion';
import { ControlFollower } from '../host/follower';
import { DebugPuppet } from '../host/debug';
import { FaceRenderer } from '../host/renderer';
import type { FaceHost } from '../host/host';
import type { VrmFace } from '../host/vrm';
import { EMANATA_LOOKS, type EmanataLook } from '../host/emanata';
import { EXCITED_MARKS, type ExcitedMarkId } from '../host/inkArt';
import { MONITOR_SERIES, monitorSeriesOn, setMonitorSeries, type MonitorSeries } from './monitorTheme';

export interface ShellOptions {
  /** Primary transport buttons (play/stop, start/stop mic). */
  transportHtml: string;
  /** Page-specific panel content, usually built with section(). */
  inputHtml: string;
  voiceHtml: string;
  /** Length controls that sit with the line on a phone and in the control row elsewhere. */
  lengthHtml?: string;
  inputLabel?: string;
  analysisHtml?: string;
  /** Heading above the plot, e.g. "Input monitor" for the microphone. */
  monitorTitle?: string;
}

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export function section(title: string, body: string): string {
  return `<section class="section"><h3>${title}</h3><div class="section-body">${body}</div></section>`;
}

export function disclosure(title: string, body: string): string {
  return `<details class="section"><summary>${title}</summary><div class="section-body">${body}</div></details>`;
}

/** Update the editor, transport and analysis for a new input while retaining the stage and rig. */
export function renderMode(root: HTMLElement, opts: ShellOptions): void {
  byId('group-0').innerHTML = opts.inputHtml + '<div id="calibrationTools"></div>';
  byId('group-1').innerHTML = opts.voiceHtml;
  byId('group-2').innerHTML = opts.lengthHtml ?? '';
  byId('group-2').hidden = !opts.lengthHtml;
  // One fold, titled Diagnostics, holds the diagnostics and any analysis tools. Phones show it
  // closed at the bottom of the Voice tab, with the rows open inside it and no second heading.
  // Wider screens keep the fold open and hide its heading, so the rows (a closed Diagnostics
  // card of their own) and each tool show as separate cards in the list.
  const phone = phoneLayout?.matches ?? false;
  byId('group-3').innerHTML = `<details class="section analysis-fold" id="analysisFold"${phone ? '' : ' open'}><summary>Diagnostics</summary><div class="section-body">`
    + `<details class="section diag-fold" id="diagFold"${phone ? ' open' : ''}><summary>Diagnostics</summary><div class="section-body"><div id="diag">–</div></div></details>`
    + `${opts.analysisHtml ?? ''}</div></details>`;
  byId('tab-0').textContent = opts.inputLabel ?? 'Script';
  root.querySelector<HTMLElement>('.transport .buttons')!.innerHTML = opts.transportHtml;
  byId('monitorTitle').textContent = opts.monitorTitle ?? 'Playback monitor';
  byId('warnings').hidden = true;
  byId('warnings').textContent = '';
  showFitChips(false);
  byId('monitorNote').textContent = '';
  byId<HTMLButtonElement>('tab-0').click();
}

/** Matches the phone layout in writing-spread.css. */
const phoneLayout = typeof matchMedia === 'function' ? matchMedia('(max-width: 759.98px)') : null;

/** The masthead's two inputs. A line can be text or phonemes; the switch for that sits in the line row. */
const MODES = [
  { value: 'line', label: 'Text to wahwah', short: 'Text to wahwah' },
  { value: 'live', label: 'Live microphone', short: 'Microphone' },
];

const REPO_URL = 'https://github.com/pomodorozhong/wahwah';

/** The Text / Phonemes switch at the start of the line row; the studio swaps the mode when it changes. */
export function lineFormatHtml(current: 'mumble' | 'klattsch'): string {
  const option = (value: string, label: string) =>
    `<label><input type="radio" name="lineFormat" value="${value}"${value === current ? ' checked' : ''} /><span>${label}</span></label>`;
  return `<fieldset class="segmented line-format" id="lineFormat"><legend class="sr-only">Line written as</legend>${option('mumble', 'Text')}${option('klattsch', 'Phonemes')}</fieldset>`;
}

/** Example lines as a row of cards: each shows its name, its text and what it is good for. */
export function exampleShelfHtml(items: readonly { name: string; text: string; tag: string }[]): string {
  const escape = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
  return `<div class="example-shelf" role="group" aria-label="Examples. Choosing one replaces your line.">${items.map((item, i) =>
    `<button type="button" class="example" data-example="${i}" aria-pressed="false"><b>${escape(item.name)}</b><span class="example-text">${escape(item.text)}</span><span class="example-tag">${escape(item.tag)}</span></button>`).join('')}</div>`;
}

/** Mark the example whose text matches the line, or none once the line is the user's own. */
export function markExample(index: number): void {
  for (const card of document.querySelectorAll<HTMLButtonElement>('.example-shelf .example')) {
    card.setAttribute('aria-pressed', String(Number(card.dataset.example) === index));
  }
}

const chip = (key: MonitorSeries, label: string, fit = false) =>
  `<button type="button" class="chip${fit ? ' fit-chip' : ''}" data-series="${key}" aria-pressed="${monitorSeriesOn(key)}"><i style="--chip:${MONITOR_SERIES[key].color}" aria-hidden="true"></i>${label}</button>`;

/** Show or hide the speed, reached and fade chips, which only apply to a fitted line. */
export function showFitChips(show: boolean): void {
  for (const el of document.querySelectorAll<HTMLElement>('.fit-chip, .chip-divider')) el.hidden = !show;
  document.querySelector('.playback-monitor')?.classList.toggle('has-fit', show);
}

/**
 * On a phone the play bar floats over the page with a dark scrim behind it. Fade the scrim
 * with the distance the bar still floats above its resting place, so it follows the scroll
 * and is gone once the bar settles under the last card.
 */
function followScrim(root: HTMLElement): void {
  const bar = root.querySelector<HTMLElement>('.transport')!;
  const end = root.querySelector<HTMLElement>('.transport-end')!;
  const FADE_PX = 120;
  let queued = false;
  const update = () => {
    queued = false;
    const floating = end.getBoundingClientRect().top - bar.getBoundingClientRect().bottom;
    bar.style.setProperty('--scrim', String(Math.min(1, Math.max(0, floating / FADE_PX))));
  };
  const queue = () => {
    if (!queued) { queued = true; requestAnimationFrame(update); }
  };
  addEventListener('scroll', queue, { passive: true });
  addEventListener('resize', queue);
  new ResizeObserver(queue).observe(root.querySelector('.layout')!);
  queue();
}

export function renderShell(root: HTMLElement): void {
  // On a phone the tabs show one group at a time; wider layouts show them together.
  const tabs = [
    { label: 'Script', controls: 'group-0 group-2' },
    { label: 'Voice', controls: 'group-1 group-3' },
  ];
  root.innerHTML = `
    <main class="studio" data-tab="0">
      <header class="mast">
        <div class="mast-titles"><span class="brand"><svg class="brand-mark" width="30" height="30" viewBox="0 0 30 30" aria-hidden="true"><rect width="30" height="30" rx="8" fill="currentColor"/><path d="M7 13v5m5-10v15m6-18v17m5-13v9" fill="none" stroke="#f7ce4f" stroke-width="2.5" stroke-linecap="round"/></svg>wahwah</span><h1>Voice playground</h1></div>
        <div class="mast-actions">
          <fieldset class="segmented input-switch" id="inputMode"><legend class="sr-only">Input mode</legend>
            ${MODES.map(m => `<label><input type="radio" name="inputMode" value="${m.value}" /><span class="long">${m.label}</span><span class="short" aria-hidden="true">${m.short}</span></label>`).join('')}
          </fieldset>
        </div>
        <a class="repo-link" href="${REPO_URL}" target="_blank" rel="noopener" aria-label="wahwah on GitHub"><svg width="20" height="20" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8a8 8 0 0 0 5.47 7.59c.4.07.55-.17.55-.38v-1.33c-2.23.48-2.7-1.07-2.7-1.07-.36-.92-.89-1.17-.89-1.17-.73-.5.06-.49.06-.49.8.06 1.23.83 1.23.83.72 1.23 1.88.87 2.34.67.07-.52.28-.87.5-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg></a>
      </header>
      <div class="layout">
        <section class="stage" aria-labelledby="previewTitle">
          <div id="face" class="face">
            <p id="faceStatus" class="face-status" hidden></p>
            <div class="preview-head">
              <h2 id="previewTitle" class="sr-only">Puppet preview</h2>
              <fieldset class="segmented view-switch" id="view"><legend class="sr-only">View</legend>
                <label><input type="radio" name="view" id="view-tofu" value="tofu" checked /><span>Tofu</span></label>
                <label><input type="radio" name="view" id="view-debug" value="debug" /><span title="Debug (instructions)">Debug</span></label>
              </fieldset>
              <details class="puppet-menu">
                <summary>Puppet</summary>
                <div class="puppet-options">
                  <label><input id="idle" type="checkbox" checked /> Idle motion</label>
                  <label title="Comic marks from the line's ! and ?">Emanata <select id="emanata"><option value="word">Last word</option><option value="sentence">Whole sentence</option><option value="off">Off</option></select></label>
                  <label title="How thick the comic marks are drawn">Thickness <select id="emanataLook">${EMANATA_LOOKS.map(l => `<option value="${l.id}"${l.id === 'regular' ? ' selected' : ''}>${l.label}</option>`).join('')}</select></label>
                  <label title="The mark drawn for a !">Exclaim mark <select id="excitedMark">${EXCITED_MARKS.map(m => `<option value="${m.id}">${m.label}</option>`).join('')}</select></label>
                </div>
              </details>
              <div id="cameraTools" hidden>
                <button type="button" id="resetView" aria-label="Reset view"><span class="reset-text">Reset<span class="reset-long"> view</span></span></button>
              </div>
            </div>
          </div>
        </section>
        <nav class="group-switch" aria-label="Control groups" role="tablist">${tabs.map((t, i) => `<button type="button" id="tab-${i}" role="tab" aria-controls="${t.controls}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${t.label}</button>`).join('')}</nav>
        <aside class="side-list" aria-label="Voice and analysis">
          <div id="group-1" class="panel" role="tabpanel" aria-labelledby="tab-1" data-tab="1"></div>
          <section id="group-3" class="panel analysis" aria-label="Analysis" data-tab="1"></section>
        </aside>
        <div class="workspace">
          <section class="editor" aria-label="Line">
            <div id="group-0" class="panel" role="tabpanel" aria-labelledby="tab-0" data-tab="0"></div>
            <p id="warnings" class="warnings" hidden></p>
            <div class="transport"><div class="buttons"></div>
              <div class="status"><span>Elapsed <b id="time">–</b></span><span>Sound <b id="sound">–</b></span></div>
            </div>
            <div class="transport-end" aria-hidden="true"></div>
          </section>
          <section class="playback-monitor" aria-labelledby="monitorTitle">
            <div class="monitor-chips" role="group" aria-label="Plotted signals">
              <h2 id="monitorTitle" class="monitor-title">Playback monitor</h2>
              ${chip('jaw', 'Jaw')}${chip('width', 'Width')}${chip('round', 'Round')}${chip('level', 'Level')}<span class="chip-divider" aria-hidden="true" hidden></span>${chip('speed', 'Speed', true)}${chip('reached', 'Reached', true)}${chip('fade', 'Fade', true)}
              <span id="monitorNote" class="monitor-note" aria-live="polite"></span>
            </div>
            <canvas id="timeline" class="timeline" aria-label="Playback timeline"></canvas>
          </section>
          <section class="controls" aria-label="Length and response">
            <div id="group-2" class="panel" data-tab="0" hidden></div>
          </section>
        </div>
      </div>
    </main>`;
  const studio = root.querySelector<HTMLElement>('.studio')!;
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('.group-switch button'));
  for (const [index, button] of buttons.entries()) {
    button.addEventListener('click', () => {
      for (const item of buttons) {
        const selected = item === button;
        item.setAttribute('aria-selected', String(selected));
        item.tabIndex = selected ? 0 : -1;
      }
      studio.dataset.tab = String(index);
    });
    button.addEventListener('keydown', event => {
      const at = buttons.indexOf(button);
      const to = {
        ArrowRight: (at + 1) % buttons.length,
        ArrowLeft: (at + buttons.length - 1) % buttons.length,
        Home: 0,
        End: buttons.length - 1,
      }[event.key];
      if (to === undefined) return;
      event.preventDefault();
      buttons[to].focus();
      buttons[to].click();
    });
  }
  followScrim(root);
  // Crossing into the phone layout folds the diagnostics away and opens the rows inside;
  // leaving it opens the outer fold again and closes the rows' own card.
  phoneLayout?.addEventListener('change', () => {
    const outer = document.getElementById('analysisFold') as HTMLDetailsElement | null;
    const rows = document.getElementById('diagFold') as HTMLDetailsElement | null;
    if (outer) outer.open = !phoneLayout.matches;
    if (rows) rows.open = phoneLayout.matches;
  });
  for (const button of root.querySelectorAll<HTMLButtonElement>('.monitor-chips .chip')) {
    button.addEventListener('click', () => {
      const key = button.dataset.series as MonitorSeries;
      setMonitorSeries(key, !monitorSeriesOn(key));
      button.setAttribute('aria-pressed', String(monitorSeriesOn(key)));
    });
  }
}

export type PuppetViewMode = 'tofu' | 'debug';

export class PuppetView {
  readonly renderer: FaceRenderer;
  readonly follower = new ControlFollower();
  readonly debugPuppet: DebugPuppet;
  readonly motion = new MotionTracker();
  private mode: PuppetViewMode = 'tofu';
  private host: FaceHost | null = null;
  private tofu: Promise<VrmFace> | null = null;
  private idle = true;
  private readonly statusEl: HTMLElement;

  constructor() {
    const container = byId('face');
    this.renderer = new FaceRenderer(container);
    byId('resetView').addEventListener('click', () => this.host?.navigation?.reset());
    this.debugPuppet = new DebugPuppet(container);
    this.statusEl = byId('faceStatus');
    byId('view').addEventListener('change', (e) => void this.setMode((e.target as HTMLInputElement).value as PuppetViewMode));
    byId<HTMLSelectElement>('emanataLook').addEventListener('change', () => {
      if (this.host && 'emanataLook' in this.host) this.host.emanataLook = this.emanataLook;
    });
    byId<HTMLSelectElement>('excitedMark').addEventListener('change', () => {
      if (this.host && 'excitedMark' in this.host) this.host.excitedMark = this.excitedMark;
    });
    // The menu closes on a click or tap anywhere outside it, or on Escape.
    const menu = document.querySelector<HTMLDetailsElement>('.puppet-menu')!;
    document.addEventListener('pointerdown', (e) => {
      if (menu.open && !menu.contains(e.target as Node)) menu.open = false;
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && menu.open) {
        menu.open = false;
        menu.querySelector('summary')?.focus();
      }
    });
    byId<HTMLInputElement>('idle').addEventListener('change', (e) => {
      this.idle = (e.target as HTMLInputElement).checked;
      if (this.host) this.host.idleMotion = this.idle;
    });
    void this.setMode('tofu');
  }

  /** Which span the emanata cover, or null when they are off. */
  get cueSpan(): CueSpan | null {
    const value = byId<HTMLSelectElement>('emanata').value;
    return value === 'off' ? null : value as CueSpan;
  }

  get emanataLook(): EmanataLook {
    return byId<HTMLSelectElement>('emanataLook').value as EmanataLook;
  }

  get excitedMark(): ExcitedMarkId {
    return byId<HTMLSelectElement>('excitedMark').value || 'pair';
  }

  get view(): PuppetViewMode {
    return this.mode;
  }

  async setMode(mode: PuppetViewMode): Promise<void> {
    this.mode = mode;
    byId<HTMLInputElement>(`view-${mode}`).checked = true;
    this.renderer.canvas.hidden = mode === 'debug';
    this.debugPuppet.visible = mode === 'debug';
    this.host = null;
    this.renderer.setHost(null, false);
    byId('cameraTools').hidden = true;
    this.showStatus(mode === 'debug' ? '' : 'Loading…');
    if (mode === 'tofu') {
      const host = await this.tofuHost();
      if (this.mode === mode) this.useHost(host);
    }
  }

  private useHost(host: FaceHost): void {
    this.host = host;
    host.idleMotion = this.idle;
    if ('emanataLook' in host) host.emanataLook = this.emanataLook;
    if ('excitedMark' in host) host.excitedMark = this.excitedMark;
    const interactive = this.mode !== 'debug' && !!host.navigation;
    byId('cameraTools').hidden = !interactive;
    this.renderer.setHost(host, interactive);
  }

  private tofuHost(): Promise<VrmFace> {
    this.tofu ??= import('../host/vrm').then(async ({ VrmFace }) => {
      const host = new VrmFace();
      await host.load(`${import.meta.env.BASE_URL}tofu/corner-cut.vrm`, 'Tofu cube');
      return host;
    });
    return this.tofu;
  }

  private showStatus(text: string): void {
    this.statusEl.textContent = text;
    this.statusEl.hidden = !text;
  }

  /**
   * Advance one frame. Pass controls to follow them exactly, or null to let
   * the face keep easing (e.g. back to neutral after stop).
   */
  update(dtSeconds: number, controls: FaceControls | null, cues: readonly Cue[] = []): FaceMotion {
    if (controls) this.follower.follow(controls);
    this.follower.tick(dtSeconds);
    const motion = this.motion.update(this.follower.controls, dtSeconds);
    if (this.mode === 'debug') {
      this.showStatus('');
      this.debugPuppet.render(motion);
    } else {
      this.host?.setControls(this.follower.controls);
      this.host?.setCues?.(cues);
      this.renderer.render(dtSeconds);
      if (this.host) this.showStatus(this.host.status);
    }
    return motion;
  }

  showReadout(time: number | null, sound: string | null, level: number): void {
    byId('time').textContent = time === null ? '–' : `${Math.max(0, time).toFixed(2)} s`;
    byId('sound').textContent = sound ?? (time === null ? '–' : 'pause');
    // The level reaches only the debug hook now; the plot shows it over time.
    this.lastLevel = level;
  }

  /** The output or input level from the most recent frame. */
  lastLevel = 0;

  /** Stop following anything and hold a pose, e.g. for screenshots. */
  holdPose(c: FaceControls): HTMLCanvasElement {
    this.follower.follow(c);
    this.host?.setControls(c);
    this.renderer.render(0);
    return this.renderer.canvas;
  }
}

/** Match the canvas backing store to its CSS size; returns a 2D context in CSS pixels. */
export function fitCanvas(canvas: HTMLCanvasElement): { g: CanvasRenderingContext2D; w: number; h: number } {
  const dpr = Math.min(window.devicePixelRatio, 2);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const g = canvas.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  return { g, w, h };
}
