import { cl } from '../core/math';
import type { TelemetrySnapshot } from '../core/telemetry';
import { getDistrictLore } from '../gameplay/loreData';
import type { NearbyInteractable, QuestProgress } from '../gameplay/questState';
import { type Locale, type LocaleDict } from '../i18n/locales';
import { CONDUITS, type DistrictId, STELAE, TOUR_DURATION_SEC } from '../world/landmarks';
import { terrainHeight } from '../world/terrain';

export interface HUDCallbacks {
  onToggleSpotlight: () => void;
  onTriggerSonar: () => void;
  onOpenCodex: () => void;
  onEnterPhotoMode: () => void;
  onOpenSettings: () => void;
  onToggleTourPlay: () => void;
  onSeekTour: (timeSec: number) => void;
  onSelectTourPose: (poseIdx: number) => void;
  onExitTour: () => void;
  onTouchAscend: (dir: number) => void;
  onTouchBoost: (active: boolean) => void;
  onTouchInteract: () => void;
  onTouchJoystick: (forward: number, strafe: number) => void;
  onTouchLookDelta: (dx: number, dy: number) => void;
}

export interface HUDUpdateState {
  playerPos: readonly [number, number, number];
  playerYaw: number;
  district: DistrictId;
  spotlightOn: boolean;
  mantaGliding: boolean;
  pointerLocked: boolean;
  nearby: NearbyInteractable | null;
  progress: Readonly<QuestProgress>;
  telemetry: TelemetrySnapshot;
  tourActive: boolean;
  tourPlaying: boolean;
  tourTimeSec: number;
  touchEnabled: boolean;
}

interface CompassMarker {
  id: string;
  kind: 'conduit' | 'stele';
  x: number;
  z: number;
  done: boolean;
}

export class VisorHUD {
  private readonly root: HTMLElement;
  private readonly touchRoot: HTMLElement;
  private readonly toastStack: HTMLElement;
  private readonly callbacks: HUDCallbacks;
  private dict: LocaleDict;
  private locale: Locale;

  private readonly compassTrack: HTMLElement;
  private readonly compassHeadingEl: HTMLElement;
  private readonly compassCountersEl: HTMLElement;
  private readonly compassTicks: Array<{ deg: number; el: HTMLElement }> = [];
  private readonly compassPips: Array<{ marker: CompassMarker; el: HTMLElement }> = [];

  private readonly depthNeedleEl: HTMLElement;
  private readonly depthValueEl: HTMLElement;
  private readonly depthAtmEl: HTMLElement;
  private readonly depthSectorEl: HTMLElement;

  private readonly districtBannerEl: HTMLElement;
  private readonly districtPrefixEl: HTMLElement;
  private readonly districtTitleEl: HTMLElement;
  private readonly districtSubEl: HTMLElement;
  private bannerHideTimer: number | null = null;
  private lastBannerDistrict: DistrictId | null = null;

  private readonly reticleEl: HTMLElement;
  private readonly promptEl: HTMLElement;
  private readonly pointerHintEl: HTMLElement;

  private readonly btnSpot: HTMLButtonElement;
  private readonly btnSonar: HTMLButtonElement;
  private readonly btnCodex: HTMLButtonElement;
  private readonly btnPhoto: HTMLButtonElement;
  private readonly btnMenu: HTMLButtonElement;
  private readonly conduitNodeEls: HTMLElement[] = [];

  private readonly telemetryEl: HTMLElement;
  private readonly telValues: Record<string, HTMLElement> = {};
  private telemetryVisible = false;

  private readonly tourBarEl: HTMLElement;
  private readonly tourTitleEl: HTMLElement;
  private readonly tourPlayBtn: HTMLButtonElement;
  private readonly tourExitBtn: HTMLButtonElement;
  private readonly tourScrubber: HTMLInputElement;
  private readonly tourTimeEl: HTMLElement;
  private readonly tourChipEls: HTMLButtonElement[] = [];

  private readonly touchStickEl: HTMLElement;
  private readonly touchKnobEl: HTMLElement;
  private readonly touchLookZone: HTMLElement;
  private readonly touchButtons: Record<string, HTMLButtonElement> = {};

  private readonly touchAscendState = { up: false, down: false };
  private stickPointerId: number | null = null;
  private lookPointerId: number | null = null;
  private lookLastX = 0;
  private lookLastY = 0;

  constructor(
    root: HTMLElement,
    touchRoot: HTMLElement,
    toastStack: HTMLElement,
    locale: Locale,
    dict: LocaleDict,
    callbacks: HUDCallbacks,
  ) {
    this.root = root;
    this.touchRoot = touchRoot;
    this.toastStack = toastStack;
    this.locale = locale;
    this.dict = dict;
    this.callbacks = callbacks;

    this.root.innerHTML = '';

    // 1. Top Horizontal Compass
    const compassBox = document.createElement('div');
    compassBox.className = 'hud-compass glass-panel';
    this.compassTrack = document.createElement('div');
    this.compassTrack.className = 'compass-track';
    const caret = document.createElement('div');
    caret.className = 'compass-center-caret';
    this.compassTrack.appendChild(caret);

    const cardinals: Array<[number, keyof LocaleDict]> = [
      [0, 'compassN'],
      [45, 'compassNE'],
      [90, 'compassE'],
      [135, 'compassSE'],
      [180, 'compassS'],
      [225, 'compassSW'],
      [270, 'compassW'],
      [315, 'compassNW'],
    ];
    for (const [deg, key] of cardinals) {
      const el = document.createElement('span');
      el.className = 'compass-tick' + (deg % 90 === 0 ? ' is-cardinal' : '');
      el.dataset.localeKey = key;
      el.textContent = String(dict[key]);
      this.compassTrack.appendChild(el);
      this.compassTicks.push({ deg, el });
    }

    const markers: CompassMarker[] = [
      ...CONDUITS.map((c) => ({ id: `c_${c.id}`, kind: 'conduit' as const, x: c.x, z: c.z, done: false })),
      ...STELAE.map((s) => ({ id: `s_${s.id}`, kind: 'stele' as const, x: s.x, z: s.z, done: false })),
    ];
    for (const marker of markers) {
      const pip = document.createElement('span');
      pip.className = `compass-pip ${marker.kind === 'conduit' ? 'is-conduit' : 'is-stele'}`;
      this.compassTrack.appendChild(pip);
      this.compassPips.push({ marker, el: pip });
    }

    const compassMeta = document.createElement('div');
    compassMeta.className = 'compass-meta mono';
    this.compassHeadingEl = document.createElement('span');
    this.compassHeadingEl.className = 'compass-heading';
    this.compassCountersEl = document.createElement('span');
    this.compassCountersEl.className = 'compass-counters';
    compassMeta.append(this.compassHeadingEl, this.compassCountersEl);
    compassBox.append(this.compassTrack, compassMeta);
    this.root.appendChild(compassBox);

    // 2. District Entry Banner
    this.districtBannerEl = document.createElement('div');
    this.districtBannerEl.className = 'hud-district-banner glass-panel';
    this.districtPrefixEl = document.createElement('div');
    this.districtPrefixEl.className = 'district-banner-prefix';
    this.districtTitleEl = document.createElement('div');
    this.districtTitleEl.className = 'district-banner-title';
    this.districtSubEl = document.createElement('div');
    this.districtSubEl.className = 'district-banner-sub';
    this.districtBannerEl.append(this.districtPrefixEl, this.districtTitleEl, this.districtSubEl);
    this.root.appendChild(this.districtBannerEl);

    // 3. Right Depth Gauge
    const depthBox = document.createElement('div');
    depthBox.className = 'hud-depth-gauge glass-panel';
    const scaleWrap = document.createElement('div');
    scaleWrap.className = 'depth-scale-wrap';
    for (const yMark of [75, 25, 0, -45, -95]) {
      const m = document.createElement('span');
      m.className = 'depth-mark';
      const pct = ((75 - yMark) / 170) * 100;
      m.style.top = `${pct}%`;
      m.textContent = `${yMark > 0 ? '+' : ''}${yMark}m`;
      scaleWrap.appendChild(m);
    }
    this.depthNeedleEl = document.createElement('div');
    this.depthNeedleEl.className = 'depth-needle';
    scaleWrap.appendChild(this.depthNeedleEl);

    const depthReadout = document.createElement('div');
    depthReadout.className = 'depth-readout';
    this.depthValueEl = document.createElement('div');
    this.depthValueEl.className = 'depth-value mono';
    this.depthAtmEl = document.createElement('div');
    this.depthAtmEl.className = 'depth-atm mono';
    this.depthSectorEl = document.createElement('div');
    this.depthSectorEl.className = 'depth-sector';
    depthReadout.append(this.depthValueEl, this.depthAtmEl, this.depthSectorEl);
    depthBox.append(scaleWrap, depthReadout);
    this.root.appendChild(depthBox);

    // 4. Center Reticle & Contextual Prompt
    this.reticleEl = document.createElement('div');
    this.reticleEl.className = 'hud-reticle';
    this.promptEl = document.createElement('div');
    this.promptEl.className = 'hud-prompt glass-panel';
    this.pointerHintEl = document.createElement('div');
    this.pointerHintEl.className = 'hud-pointer-hint';
    this.root.append(this.reticleEl, this.promptEl, this.pointerHintEl);

    // 5. Bottom Compact Tool Bar
    const toolbar = document.createElement('div');
    toolbar.className = 'hud-toolbar glass-panel';

    const makeToolBtn = (label: string, onClick: () => void): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tool-btn';
      b.textContent = label;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        onClick();
      });
      return b;
    };

    this.btnSpot = makeToolBtn(dict.toolSpotlight, () => this.callbacks.onToggleSpotlight());
    this.btnSpot.id = 'btn-tool-spot';
    this.btnSonar = makeToolBtn(dict.toolSonar, () => this.callbacks.onTriggerSonar());
    this.btnSonar.id = 'btn-tool-sonar';
    this.btnCodex = makeToolBtn(`${dict.toolCodex} 0/8`, () => this.callbacks.onOpenCodex());
    this.btnCodex.id = 'btn-tool-codex';
    this.btnPhoto = makeToolBtn(dict.toolPhoto, () => this.callbacks.onEnterPhotoMode());
    this.btnPhoto.id = 'btn-tool-photo';
    this.btnMenu = makeToolBtn(dict.toolMenu, () => this.callbacks.onOpenSettings());
    this.btnMenu.id = 'btn-tool-menu';

    const nodesWrap = document.createElement('div');
    nodesWrap.className = 'conduit-nodes';
    for (let i = 0; i < 4; i++) {
      const node = document.createElement('span');
      node.className = 'conduit-node';
      nodesWrap.appendChild(node);
      this.conduitNodeEls.push(node);
    }

    toolbar.append(this.btnSpot, this.btnSonar, this.btnCodex, this.btnPhoto, this.btnMenu, nodesWrap);
    this.root.appendChild(toolbar);

    // 6. Top-Left SRE Telemetry Card [F3]
    this.telemetryEl = document.createElement('div');
    this.telemetryEl.className = 'hud-telemetry glass-panel hidden';
    const telHeader = document.createElement('div');
    telHeader.className = 'telemetry-title';
    const telGrid = document.createElement('div');
    telGrid.className = 'telemetry-grid';
    const telKeys = [
      'telFps',
      'telFrame',
      'telGpu',
      'telDraws',
      'telGeo',
      'telDrs',
      'telCanvas',
      'telTier',
      'telBoids',
      'telRecoveries',
      'telAdapter',
    ] as const;
    for (const k of telKeys) {
      const kEl = document.createElement('span');
      kEl.className = 'tel-k';
      kEl.dataset.telKey = k;
      const vEl = document.createElement('span');
      vEl.className = 'tel-v';
      telGrid.append(kEl, vEl);
      this.telValues[k] = vEl;
    }
    this.telemetryEl.append(telHeader, telGrid);
    this.root.appendChild(this.telemetryEl);

    // 7. Tour Mode Control Bar
    this.tourBarEl = document.createElement('div');
    this.tourBarEl.className = 'hud-tour-bar glass-panel hidden';
    const tourTop = document.createElement('div');
    tourTop.className = 'tour-top-row';
    this.tourTitleEl = document.createElement('span');
    this.tourTitleEl.className = 'tour-title';
    this.tourPlayBtn = document.createElement('button');
    this.tourPlayBtn.type = 'button';
    this.tourPlayBtn.className = 'btn btn-sm';
    this.tourPlayBtn.addEventListener('click', () => this.callbacks.onToggleTourPlay());

    this.tourScrubber = document.createElement('input');
    this.tourScrubber.type = 'range';
    this.tourScrubber.min = '0';
    this.tourScrubber.max = String(TOUR_DURATION_SEC);
    this.tourScrubber.step = '0.1';
    this.tourScrubber.value = '0';
    this.tourScrubber.className = 'tour-scrubber';
    this.tourScrubber.addEventListener('input', () => {
      this.callbacks.onSeekTour(Number(this.tourScrubber.value));
    });

    this.tourTimeEl = document.createElement('span');
    this.tourTimeEl.className = 'tour-time mono';
    this.tourExitBtn = document.createElement('button');
    this.tourExitBtn.type = 'button';
    this.tourExitBtn.className = 'btn btn-sm btn-gold';
    this.tourExitBtn.addEventListener('click', () => this.callbacks.onExitTour());

    tourTop.append(this.tourTitleEl, this.tourPlayBtn, this.tourScrubber, this.tourTimeEl, this.tourExitBtn);

    const posesRow = document.createElement('div');
    posesRow.className = 'tour-poses';
    for (let i = 0; i < 8; i++) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'tour-chip';
      chip.addEventListener('click', () => this.callbacks.onSelectTourPose(i));
      posesRow.appendChild(chip);
      this.tourChipEls.push(chip);
    }
    this.tourBarEl.append(tourTop, posesRow);
    this.root.appendChild(this.tourBarEl);

    // 8. Touch Controls Setup
    this.touchRoot.innerHTML = '';
    this.touchLookZone = document.createElement('div');
    this.touchLookZone.className = 'touch-look-zone';
    this.touchStickEl = document.createElement('div');
    this.touchStickEl.className = 'touch-stick';
    this.touchKnobEl = document.createElement('div');
    this.touchKnobEl.className = 'touch-knob';
    this.touchStickEl.appendChild(this.touchKnobEl);

    const actions = document.createElement('div');
    actions.className = 'touch-actions';
    const makeTouchBtn = (id: string): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'touch-btn';
      actions.appendChild(b);
      this.touchButtons[id] = b;
      return b;
    };
    const bUp = makeTouchBtn('up');
    const bDown = makeTouchBtn('down');
    const bSonar = makeTouchBtn('sonar');
    const bSpot = makeTouchBtn('spot');
    const bBoost = makeTouchBtn('boost');
    const bInteract = makeTouchBtn('interact');

    this.bindTouchHold(bUp, (held) => {
      this.touchAscendState.up = held;
      this.syncTouchAscend();
    });
    this.bindTouchHold(bDown, (held) => {
      this.touchAscendState.down = held;
      this.syncTouchAscend();
    });
    this.bindTouchHold(bBoost, (held) => {
      bBoost.classList.toggle('is-active', held);
      this.callbacks.onTouchBoost(held);
    });
    bSonar.addEventListener('click', () => this.callbacks.onTriggerSonar());
    bSpot.addEventListener('click', () => this.callbacks.onToggleSpotlight());
    bInteract.addEventListener('click', () => this.callbacks.onTouchInteract());

    this.bindTouchStick();
    this.bindTouchLook();
    this.touchRoot.append(this.touchLookZone, this.touchStickEl, actions);

    this.applyLocale(locale, dict);
  }

  private syncTouchAscend(): void {
    const val = (this.touchAscendState.up ? 1 : 0) - (this.touchAscendState.down ? 1 : 0);
    this.callbacks.onTouchAscend(val);
  }

  private bindTouchHold(btn: HTMLButtonElement, onHold: (held: boolean) => void): void {
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      onHold(true);
    });
    const release = (): void => onHold(false);
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('pointerleave', release);
  }

  private bindTouchStick(): void {
    const maxRadius = 38;
    const updateStick = (clientX: number, clientY: number): void => {
      const rect = this.touchStickEl.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxRadius) {
        dx = (dx / dist) * maxRadius;
        dy = (dy / dist) * maxRadius;
      }
      this.touchKnobEl.style.transform = `translate(${dx}px, ${dy}px)`;
      this.callbacks.onTouchJoystick(-dy / maxRadius, dx / maxRadius);
    };

    this.touchStickEl.addEventListener('pointerdown', (e) => {
      if (this.stickPointerId !== null) return;
      this.stickPointerId = e.pointerId;
      this.touchStickEl.setPointerCapture(e.pointerId);
      updateStick(e.clientX, e.clientY);
    });
    this.touchStickEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.stickPointerId) return;
      updateStick(e.clientX, e.clientY);
    });
    const reset = (e: PointerEvent): void => {
      if (e.pointerId !== this.stickPointerId) return;
      this.stickPointerId = null;
      this.touchKnobEl.style.transform = 'translate(0px, 0px)';
      this.callbacks.onTouchJoystick(0, 0);
    };
    this.touchStickEl.addEventListener('pointerup', reset);
    this.touchStickEl.addEventListener('pointercancel', reset);
  }

  private bindTouchLook(): void {
    this.touchLookZone.addEventListener('pointerdown', (e) => {
      if (this.lookPointerId !== null) return;
      this.lookPointerId = e.pointerId;
      this.lookLastX = e.clientX;
      this.lookLastY = e.clientY;
    });
    this.touchLookZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookPointerId) return;
      const dx = e.clientX - this.lookLastX;
      const dy = e.clientY - this.lookLastY;
      this.lookLastX = e.clientX;
      this.lookLastY = e.clientY;
      this.callbacks.onTouchLookDelta(dx, dy);
    });
    const endLook = (e: PointerEvent): void => {
      if (e.pointerId === this.lookPointerId) {
        this.lookPointerId = null;
      }
    };
    this.touchLookZone.addEventListener('pointerup', endLook);
    this.touchLookZone.addEventListener('pointercancel', endLook);
  }

  applyLocale(locale: Locale, dict: LocaleDict): void {
    this.locale = locale;
    this.dict = dict;

    for (const tick of this.compassTicks) {
      const key = tick.el.dataset.localeKey as keyof LocaleDict | undefined;
      if (key) tick.el.textContent = String(dict[key]);
    }

    const telTitle = this.telemetryEl.querySelector('.telemetry-title');
    if (telTitle) telTitle.textContent = dict.telemetryTitle;

    this.telemetryEl.querySelectorAll<HTMLElement>('[data-tel-key]').forEach((el) => {
      const key = el.dataset.telKey as keyof LocaleDict | undefined;
      if (key) el.textContent = String(dict[key]);
    });

    this.btnSonar.textContent = dict.toolSonar;
    this.btnPhoto.textContent = dict.toolPhoto;
    this.btnMenu.textContent = dict.toolMenu;
    this.pointerHintEl.textContent = dict.promptPointerHint;
    this.tourTitleEl.textContent = dict.tourTitle;
    this.tourExitBtn.textContent = dict.tourExit;

    for (let i = 0; i < this.tourChipEls.length; i++) {
      this.tourChipEls[i].textContent = dict.poseNames[i] ?? `#${i + 1}`;
    }

    this.touchButtons.up.textContent = dict.touchUp;
    this.touchButtons.down.textContent = dict.touchDown;
    this.touchButtons.sonar.textContent = dict.touchSonar;
    this.touchButtons.spot.textContent = dict.touchSpot;
    this.touchButtons.boost.textContent = dict.touchBoost;
    this.touchButtons.interact.textContent = dict.touchInteract;
  }

  setVisible(visible: boolean): void {
    this.root.classList.toggle('is-hidden', !visible);
  }

  toggleTelemetry(force?: boolean): boolean {
    this.telemetryVisible = force !== undefined ? force : !this.telemetryVisible;
    this.telemetryEl.classList.toggle('hidden', !this.telemetryVisible);
    return this.telemetryVisible;
  }

  isTelemetryVisible(): boolean {
    return this.telemetryVisible;
  }

  showDistrictBanner(district: DistrictId): void {
    if (district === this.lastBannerDistrict) return;
    this.lastBannerDistrict = district;
    const lore = getDistrictLore(district);
    this.districtPrefixEl.textContent = this.dict.districtPrefix;
    this.districtTitleEl.textContent = lore.title[this.locale];
    this.districtSubEl.textContent = `${lore.subtitle[this.locale]} · ${lore.depthRange[this.locale]}`;
    this.districtBannerEl.classList.add('is-visible');

    if (this.bannerHideTimer !== null) {
      window.clearTimeout(this.bannerHideTimer);
    }
    this.bannerHideTimer = window.setTimeout(() => {
      this.districtBannerEl.classList.remove('is-visible');
      this.bannerHideTimer = null;
    }, 3800);
  }

  pushToast(title: string, body = '', gold = false): void {
    const card = document.createElement('div');
    card.className = `toast-card glass-panel${gold ? ' is-gold' : ''}`;
    const tEl = document.createElement('div');
    tEl.className = 'toast-title';
    tEl.textContent = title;
    card.appendChild(tEl);
    if (body) {
      const bEl = document.createElement('div');
      bEl.className = 'toast-body';
      bEl.textContent = body;
      card.appendChild(bEl);
    }
    this.toastStack.appendChild(card);
    window.setTimeout(() => {
      card.remove();
    }, 4600);
  }

  update(state: HUDUpdateState): void {
    // Compass azimuth: yaw=0 -> fwd=[0,0,-1] (North = 0 deg), yaw=PI/2 -> fwd=[1,0,0] (East = 90 deg)
    const headingDeg = (((state.playerYaw * 180) / Math.PI) % 360 + 360) % 360;
    const fovSpanDeg = 135;

    const placeAngle = (deg: number): { xPct: number; visible: boolean } => {
      let delta = ((deg - headingDeg + 540) % 360) - 180;
      const visible = Math.abs(delta) <= fovSpanDeg * 0.55;
      const xPct = 50 + (delta / (fovSpanDeg * 0.5)) * 50;
      return { xPct, visible };
    };

    for (const tick of this.compassTicks) {
      const { xPct, visible } = placeAngle(tick.deg);
      tick.el.style.left = `${xPct}%`;
      tick.el.style.display = visible ? 'block' : 'none';
    }

    for (const pip of this.compassPips) {
      const idx = Number(pip.marker.id.slice(2));
      const done =
        pip.marker.kind === 'conduit'
          ? (state.progress.awakenedBits & (1 << idx)) !== 0
          : state.progress.discoveredStelae.includes(idx);
      if (done) {
        pip.el.style.display = 'none';
        continue;
      }
      const dx = pip.marker.x - state.playerPos[0];
      const dz = pip.marker.z - state.playerPos[2];
      const targetDeg = (((Math.atan2(dx, -dz) * 180) / Math.PI) % 360 + 360) % 360;
      const { xPct, visible } = placeAngle(targetDeg);
      pip.el.style.left = `${cl(xPct, 2, 98)}%`;
      pip.el.style.display = visible ? 'block' : 'none';
    }

    let awakeCount = 0;
    for (let i = 0; i < 4; i++) {
      const awake = (state.progress.awakenedBits & (1 << i)) !== 0;
      if (awake) awakeCount++;
      this.conduitNodeEls[i]?.classList.toggle('is-awake', awake);
    }

    this.compassHeadingEl.textContent = `${String(Math.round(headingDeg)).padStart(3, '0')}°`;
    this.compassCountersEl.textContent = `${this.dict.conduitsLabel} ${awakeCount}/4 · ${this.dict.stelaeLabel} ${state.progress.discoveredStelae.length}/8`;

    // Depth Gauge & Pressure
    const y = state.playerPos[1];
    const needlePct = cl(((75 - y) / 170) * 100, 0, 100);
    this.depthNeedleEl.style.top = `${needlePct}%`;
    const yRounded = Math.round(y);
    this.depthValueEl.textContent = `${yRounded > 0 ? '+' : ''}${yRounded}${this.dict.depthUnit}`;
    const atm = 1 + Math.max(0, 75 - y) * 0.1;
    this.depthAtmEl.textContent = `${atm.toFixed(1)} ${this.dict.pressureUnit}`;
    this.depthSectorEl.textContent = getDistrictLore(state.district).title[this.locale];

    // Tools
    this.btnSpot.classList.toggle('is-active', state.spotlightOn);
    this.btnSpot.textContent = `${this.dict.toolSpotlight} · ${state.spotlightOn ? this.dict.onState : this.dict.offState}`;
    this.btnCodex.textContent = `${this.dict.toolCodex} ${state.progress.discoveredStelae.length}/8`;

    // Prompt
    let promptText = '';
    if (state.mantaGliding) {
      promptText = this.dict.promptMantaGlideActive;
    } else if (state.nearby) {
      if (state.nearby.kind === 'conduit') {
        promptText = state.nearby.alreadyDone ? this.dict.promptConduitDone : this.dict.promptConduitPulse;
      } else {
        promptText = state.nearby.alreadyDone ? this.dict.promptSteleDone : this.dict.promptSteleDecode;
      }
    } else if (!state.tourActive && terrainHeight(state.playerPos[0], state.playerPos[2]) < -999) {
      promptText = '';
    }

    this.promptEl.textContent = promptText;
    this.promptEl.classList.toggle('is-visible', promptText.length > 0);
    this.pointerHintEl.classList.toggle('hidden', state.pointerLocked || state.tourActive || state.touchEnabled);

    // Tour bar
    this.tourBarEl.classList.toggle('hidden', !state.tourActive);
    if (state.tourActive) {
      this.tourPlayBtn.textContent = state.tourPlaying ? this.dict.tourPause : this.dict.tourPlay;
      if (document.activeElement !== this.tourScrubber) {
        this.tourScrubber.value = state.tourTimeSec.toFixed(1);
      }
      this.tourTimeEl.textContent = `${state.tourTimeSec.toFixed(1)} / ${TOUR_DURATION_SEC}s`;
    }

    // Touch controls
    this.touchRoot.classList.toggle('hidden', !state.touchEnabled || state.tourActive);

    // Telemetry
    if (this.telemetryVisible) {
      const snap = state.telemetry;
      this.telValues.telFps.textContent = `${Math.round(snap.fps)}`;
      this.telValues.telFrame.textContent = `${snap.rafMs.toFixed(2)} ms`;
      this.telValues.telGpu.textContent = snap.hasGpuTimestamps
        ? `${snap.gpuMsEma.toFixed(2)} ms`
        : `~${snap.gpuMsEma.toFixed(1)} ms (${this.dict.telGpuEst})`;
      this.telValues.telDraws.textContent = `${snap.drawCalls} / ${snap.totalChunks}`;
      this.telValues.telGeo.textContent = `${(snap.verts / 1000).toFixed(1)}k / ${(snap.tris / 1000).toFixed(1)}k`;
      this.telValues.telDrs.textContent = `${Math.round(snap.drsScale * 100)}% (${snap.renderWidth}×${snap.renderHeight})`;
      this.telValues.telCanvas.textContent = `${snap.canvasWidth}×${snap.canvasHeight}`;
      this.telValues.telTier.textContent = `T${snap.tier}`;
      this.telValues.telBoids.textContent = `${snap.activeBoidCount}`;
      this.telValues.telRecoveries.textContent = `${snap.recoveryCount}`;
      this.telValues.telAdapter.textContent = snap.adapterDescription.slice(0, 20);
    }
  }

  setPromptOverride(text: string): void {
    if (!text) return;
    this.promptEl.textContent = text;
    this.promptEl.classList.add('is-visible');
  }
}
