/** Goal card, air gauge, on-screen markers and the scan ring. */
import { cl } from '../core/math';
import { BESTIARY } from '../gameplay/bestiary';
import type { Expedition, Objective, SpeciesId } from '../gameplay/expedition';
import { GAME_TEXT, type GameText, forTouch } from '../i18n/gameText';
import type { Locale } from '../i18n/locales';

export interface CameraFrame {
  pos: readonly [number, number, number];
  fwd: readonly [number, number, number];
  right: readonly [number, number, number];
  up: readonly [number, number, number];
  tanHalfFov: number;
}

const el = (cls: string, parent: HTMLElement, tag = 'div'): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  parent.appendChild(e);
  return e;
};
const put = (e: HTMLElement, s: string): void => {
  if (e.textContent !== s) e.textContent = s;
};

export class GameHud {
  private text: GameText;
  private readonly root: HTMLElement;
  private readonly title: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly switchBtn: HTMLButtonElement;
  private readonly counts: HTMLElement;
  private readonly airBox: HTMLElement;
  private readonly airFill: HTMLElement;
  private readonly airLabel: HTMLElement;
  private readonly mark: HTMLElement;
  private readonly markDist: HTMLElement;
  private readonly vent: HTMLElement;
  private readonly ventDist: HTMLElement;
  private readonly ring: SVGCircleElement;
  private readonly ringBox: HTMLElement;
  private readonly timer: HTMLElement;
  private readonly species: HTMLElement;
  private readonly controls: HTMLElement;
  private readonly echoes: { e: HTMLElement; d: HTMLElement }[] = [];
  private controlsLeft = 0;

  constructor(parent: HTMLElement, private locale: Locale, private readonly touch: boolean, onSwitch: () => void) {
    this.text = GAME_TEXT[locale];
    this.root = el('game-hud', parent);
    const card = el('goal-card glass-panel', this.root);
    this.title = el('goal-title', card);
    this.hint = el('goal-hint', card);
    this.bar = el('goal-steps', card);
    const foot = el('goal-foot', card);
    this.counts = el('goal-counts mono', foot);
    this.switchBtn = el('goal-switch', foot, 'button') as HTMLButtonElement;
    this.switchBtn.type = 'button';
    this.switchBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onSwitch();
    });

    this.airBox = el('air-gauge glass-panel', this.root);
    this.airLabel = el('air-label', this.airBox);
    this.airFill = el('air-fill', el('air-track', this.airBox));

    this.mark = el('way-mark', this.root);
    el('way-gem', this.mark);
    this.markDist = el('way-dist mono', this.mark);
    this.vent = el('way-mark is-vent', this.root);
    el('way-gem', this.vent);
    this.ventDist = el('way-dist mono', this.vent);

    for (let i = 0; i < 4; i++) {
      const e = el('way-mark is-relic hidden', this.root);
      el('way-gem', e);
      this.echoes.push({ e, d: el('way-dist mono', e) });
    }

    this.ringBox = el('scan-ring', this.root);
    this.ringBox.innerHTML = '<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="26"/><circle class="fill" cx="32" cy="32" r="26"/></svg>';
    this.ring = this.ringBox.querySelector('.fill') as SVGCircleElement;
    this.species = el('scan-name', this.root);
    this.timer = el('race-timer mono', this.root);
    this.controls = el('controls-card glass-panel', this.root);
    this.applyLocale(locale);
  }

  applyLocale(locale: Locale): void {
    this.locale = locale;
    this.text = GAME_TEXT[locale];
    this.switchBtn.textContent = this.say(this.text.switchHint);
    this.controls.innerHTML = '';
    const h = el('controls-title', this.controls);
    h.textContent = this.text.controlsTitle;
    const g = el('controls-grid', this.controls);
    for (const [k, v] of this.text.controls) {
      el('controls-key mono', g, 'kbd').textContent = k;
      el('controls-what', g, 'span').textContent = v;
    }
  }

  private say(s: string): string {
    return this.touch ? forTouch(s, this.locale) : s;
  }

  /** Show the key list again for a while. */
  showControls(seconds: number): void {
    this.controlsLeft = seconds;
  }

  private place(e: HTMLElement, d: HTMLElement, target: readonly [number, number, number], cam: CameraFrame, label: string): void {
    const v = [target[0] - cam.pos[0], target[1] - cam.pos[1], target[2] - cam.pos[2]];
    const dot = (a: readonly number[]): number => a[0] * v[0] + a[1] * v[1] + a[2] * v[2];
    const z = dot(cam.fwd);
    const w = window.innerWidth;
    const h = window.innerHeight;
    const k = h / 2 / cam.tanHalfFov;
    let x = dot(cam.right) * k;
    let y = -dot(cam.up) * k;
    const lim = [w / 2 - (w > 900 ? 150 : 40), h / 2 - (h > 520 ? 118 : 60)];
    if (z > 0.1) {
      x /= z;
      y /= z;
    } else {
      // behind: push the marker to the edge the diver should turn toward
      const l = Math.hypot(x, y) || 1;
      x = (x / l) * w * 2;
      y = (y / l) * h * 0.4;
    }
    const off = Math.abs(x) > lim[0] || Math.abs(y) > lim[1] || z <= 0.1;
    if (off) {
      const s = Math.min(lim[0] / Math.max(1, Math.abs(x)), lim[1] / Math.max(1, Math.abs(y)));
      x *= s;
      y *= s;
    }
    e.classList.toggle('is-edge', off);
    e.style.transform = `translate(${(w / 2 + x).toFixed(1)}px, ${(h / 2 + y).toFixed(1)}px)`;
    put(d, label);
  }

  update(q: {
    dt: number;
    game: Expedition;
    goal: Objective;
    cam: CameraFrame;
    speciesInView: SpeciesId | null;
    /** Seconds left of the relic echo after a sonar pulse. */
    ping: number;
  }): void {
    const { game, goal, cam } = q;
    const T = this.text;
    const o = T.objective[goal.id];
    put(this.title, o.title);
    put(this.hint, this.say(o.hint));
    const steps = goal.total > 1 ? '◆'.repeat(goal.done) + '◇'.repeat(Math.max(0, goal.total - goal.done)) : '';
    put(this.bar, steps);
    put(this.counts, `${T.relics} ${game.relics.size}/30 · ${T.species} ${game.scans.size}/14`);
    this.switchBtn.classList.toggle('hidden', game.objectives(cam.pos as [number, number, number]).length < 2);

    const hunted = game.mode === 'expedition';
    this.airBox.classList.toggle('hidden', !hunted);
    if (hunted) {
      this.airFill.style.width = `${(game.air * 100).toFixed(1)}%`;
      this.airBox.classList.toggle('is-low', game.air < 0.25);
      put(this.airLabel, `${T.air} ${Math.ceil(game.air * game.tank)}s`);
    }

    if (goal.target) {
      const d = Math.hypot(goal.target[0] - cam.pos[0], goal.target[1] - cam.pos[1], goal.target[2] - cam.pos[2]);
      this.mark.classList.toggle('hidden', d < 5);
      this.place(this.mark, this.markDist, goal.target, cam, T.far(Math.round(d)));
    } else this.mark.classList.add('hidden');
    const low = hunted && game.air < 0.45;
    this.vent.classList.toggle('hidden', !low);
    if (low) {
      const v = game.nearestVent(cam.pos as [number, number, number]);
      this.place(this.vent, this.ventDist, v.pos, cam, `${T.air} ${T.far(Math.round(v.d))}`);
    }

    const near = q.ping > 0 ? game.relicsNear(cam.pos, 85).slice(0, this.echoes.length) : [];
    this.echoes.forEach((m, i) => {
      const r = near[i];
      m.e.classList.toggle('hidden', !r);
      if (r) this.place(m.e, m.d, [r.x, r.y, r.z], cam, T.far(Math.round(r.d)));
    });

    const hold = game.altarHeld > 0 ? game.altarHeld / 4 : game.scan;
    this.ringBox.classList.toggle('is-on', hold > 0);
    if (hold > 0) this.ring.style.strokeDashoffset = String(163.4 * (1 - cl(hold, 0, 1)));
    const s = q.speciesInView;
    this.species.classList.toggle('is-on', s !== null);
    if (s) put(this.species, this.say(game.scans.has(s) ? T.scanKnown(BESTIARY[s].name[this.locale]) : T.scanHint(BESTIARY[s].name[this.locale])));

    this.timer.classList.toggle('is-on', game.hoop >= 0);

    this.controlsLeft -= q.dt;
    this.controls.classList.toggle('is-on', this.controlsLeft > 0 && !this.touch);
  }

  setVisible(on: boolean): void {
    this.root.classList.toggle('hidden', !on);
  }

  setTimer(s: string): void {
    put(this.timer, s);
  }
}
