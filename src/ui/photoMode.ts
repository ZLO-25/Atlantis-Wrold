import { nrmz } from '../core/math';
import type { LocaleDict } from '../i18n/locales';

export interface PhotoModeCallbacks {
  onExit: () => void;
  onCapture: () => void;
}

export class PhotoModeController {
  private readonly root: HTMLElement;
  private readonly callbacks: PhotoModeCallbacks;
  private dict: LocaleDict;

  private active = false;
  private sunElevationDeg = 62;
  private timeFrozen = false;
  private gridVisible = true;

  private readonly gridOverlay: HTMLElement;
  private readonly barEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly sunLabelEl: HTMLElement;
  private readonly sunValEl: HTMLElement;
  private readonly sunSlider: HTMLInputElement;
  private readonly freezeBtn: HTMLButtonElement;
  private readonly gridBtn: HTMLButtonElement;
  private readonly captureBtn: HTMLButtonElement;
  private readonly exitBtn: HTMLButtonElement;

  constructor(root: HTMLElement, dict: LocaleDict, callbacks: PhotoModeCallbacks) {
    this.root = root;
    this.dict = dict;
    this.callbacks = callbacks;
    this.root.innerHTML = '';

    this.gridOverlay = document.createElement('div');
    this.gridOverlay.className = 'photo-grid-overlay';
    for (const cls of ['v1', 'v2', 'h1', 'h2']) {
      const line = document.createElement('div');
      line.className = `photo-grid-line ${cls}`;
      this.gridOverlay.appendChild(line);
    }

    this.barEl = document.createElement('div');
    this.barEl.className = 'photo-bar glass-panel';

    this.titleEl = document.createElement('span');
    this.titleEl.className = 'display';
    this.titleEl.style.fontSize = '12px';
    this.titleEl.style.color = 'var(--accent-gold)';

    const sunField = document.createElement('label');
    sunField.className = 'photo-field';
    this.sunLabelEl = document.createElement('span');
    this.sunSlider = document.createElement('input');
    this.sunSlider.type = 'range';
    this.sunSlider.min = '15';
    this.sunSlider.max = '85';
    this.sunSlider.step = '1';
    this.sunSlider.value = String(this.sunElevationDeg);
    this.sunSlider.className = 'settings-range';
    this.sunValEl = document.createElement('span');
    this.sunValEl.className = 'mono';
    this.sunValEl.textContent = `${this.sunElevationDeg}°`;
    this.sunSlider.addEventListener('input', () => {
      this.sunElevationDeg = Number(this.sunSlider.value);
      this.sunValEl.textContent = `${this.sunElevationDeg}°`;
    });
    sunField.append(this.sunLabelEl, this.sunSlider, this.sunValEl);

    this.freezeBtn = document.createElement('button');
    this.freezeBtn.type = 'button';
    this.freezeBtn.className = 'btn btn-sm';
    this.freezeBtn.addEventListener('click', () => {
      this.timeFrozen = !this.timeFrozen;
      this.syncButtons();
    });

    this.gridBtn = document.createElement('button');
    this.gridBtn.type = 'button';
    this.gridBtn.className = 'btn btn-sm btn-primary';
    this.gridBtn.addEventListener('click', () => {
      this.gridVisible = !this.gridVisible;
      this.syncButtons();
    });

    this.captureBtn = document.createElement('button');
    this.captureBtn.type = 'button';
    this.captureBtn.className = 'btn btn-sm btn-gold';
    this.captureBtn.addEventListener('click', () => this.callbacks.onCapture());

    this.exitBtn = document.createElement('button');
    this.exitBtn.type = 'button';
    this.exitBtn.className = 'btn btn-sm';
    this.exitBtn.addEventListener('click', () => {
      this.setActive(false);
      this.callbacks.onExit();
    });

    this.barEl.append(
      this.titleEl,
      sunField,
      this.freezeBtn,
      this.gridBtn,
      this.captureBtn,
      this.exitBtn,
    );
    this.root.append(this.gridOverlay, this.barEl);
    this.applyLocale(dict);
    this.syncButtons();
  }

  isActive(): boolean {
    return this.active;
  }

  isTimeFrozen(): boolean {
    return this.active && this.timeFrozen;
  }

  setActive(active: boolean): void {
    this.active = active;
    this.root.classList.toggle('hidden', !active);
    this.syncButtons();
  }

  toggle(): boolean {
    this.setActive(!this.active);
    return this.active;
  }

  getSunDirection(): [number, number, number] {
    const rad = (this.sunElevationDeg * Math.PI) / 180;
    const horiz = Math.cos(rad);
    return nrmz([horiz * 0.66, Math.sin(rad), horiz * 0.75]);
  }

  applyLocale(dict: LocaleDict): void {
    this.dict = dict;
    this.titleEl.textContent = dict.photoTitle;
    this.sunLabelEl.textContent = dict.photoSunElevation;
    this.captureBtn.textContent = dict.photoCapture;
    this.exitBtn.textContent = dict.photoExit;
    this.syncButtons();
  }

  private syncButtons(): void {
    this.freezeBtn.className = `btn btn-sm${this.timeFrozen ? ' btn-primary' : ''}`;
    this.freezeBtn.textContent = `${this.dict.photoFreezeTime}: ${this.timeFrozen ? this.dict.onState : this.dict.offState}`;

    this.gridBtn.className = `btn btn-sm${this.gridVisible ? ' btn-primary' : ''}`;
    this.gridBtn.textContent = `${this.dict.photoGrid}: ${this.gridVisible ? this.dict.onState : this.dict.offState}`;

    this.gridOverlay.classList.toggle('hidden', !this.active || !this.gridVisible);
  }
}
