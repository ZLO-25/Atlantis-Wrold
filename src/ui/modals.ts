import { BESTIARY } from '../gameplay/bestiary';
import { type GameMode, SPECIES_IDS, type SpeciesId } from '../gameplay/expedition';
import { GAME_TEXT } from '../i18n/gameText';
import type { QualityTier } from '../render/engine';
import { CONDUIT_LORE, DISTRICT_LORE, STELE_LORE } from '../gameplay/loreData';
import type { QuestProgress } from '../gameplay/questState';
import type { Locale, LocaleDict } from '../i18n/locales';
import { DISTRICTS, type DistrictId } from '../world/landmarks';

export type ModalKind = 'none' | 'codex' | 'settings';
export type CodexTab = 'stelae' | 'conduits' | 'districts' | 'species' | 'relics';

export interface CollectionSnapshot {
  relics: number;
  scans: ReadonlySet<SpeciesId>;
  bestRace: number;
}

export interface SettingsSnapshot {
  tier: QualityTier;
  fixedScale: number | null;
  volume: number;
  muted: boolean;
  sensitivity: number;
  headBob: boolean;
  mode: GameMode;
}

export interface ModalCallbacks {
  onClose: () => void;
  onWarpDistrict: (districtId: DistrictId) => void;
  onSetLocale: (locale: Locale) => void;
  onSetTier: (tier: QualityTier) => void;
  onSetScale: (scale: number | null) => void;
  onSetVolume: (vol: number) => void;
  onToggleMute: () => void;
  onSetSensitivity: (sens: number) => void;
  onToggleHeadBob: (enabled: boolean) => void;
  onSetMode: (mode: GameMode) => void;
  onResetProgress: () => void;
  onEnterTour: () => void;
  onReturnToTitle: () => void;
}

export class ModalController {
  private readonly backdrop: HTMLElement;
  private readonly callbacks: ModalCallbacks;
  private locale: Locale;
  private dict: LocaleDict;
  private openKind: ModalKind = 'none';
  private codexTab: CodexTab = 'species';
  private resetArmed = false;

  private lastProgress: QuestProgress = {
    awakenedBits: 0,
    discoveredStelae: [],
    visitedDistricts: [],
    astrolabeAwakened: false,
    astrolabeAwakeT: 0,
  };
  private lastSettings: SettingsSnapshot = {
    tier: 2,
    fixedScale: null,
    volume: 0.7,
    muted: false,
    sensitivity: 1.0,
    headBob: true,
    mode: 'expedition',
  };
  private collection: CollectionSnapshot = { relics: 0, scans: new Set(), bestRace: 0 };

  constructor(backdrop: HTMLElement, locale: Locale, dict: LocaleDict, callbacks: ModalCallbacks) {
    this.backdrop = backdrop;
    this.locale = locale;
    this.dict = dict;
    this.callbacks = callbacks;

    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) {
        this.close();
      }
    });
  }

  getOpenKind(): ModalKind {
    return this.openKind;
  }

  isOpen(): boolean {
    return this.openKind !== 'none';
  }

  applyLocale(locale: Locale, dict: LocaleDict): void {
    this.locale = locale;
    this.dict = dict;
    if (this.openKind !== 'none') {
      this.render();
    }
  }

  openCodex(progress: QuestProgress, collection: CollectionSnapshot, tab?: CodexTab): void {
    this.lastProgress = progress;
    this.collection = collection;
    if (tab) this.codexTab = tab;
    this.openKind = 'codex';
    this.resetArmed = false;
    this.render();
    this.backdrop.classList.remove('hidden');
  }

  openSettings(settings: SettingsSnapshot): void {
    this.lastSettings = settings;
    this.openKind = 'settings';
    this.resetArmed = false;
    this.render();
    this.backdrop.classList.remove('hidden');
  }

  close(): void {
    if (this.openKind === 'none') return;
    this.openKind = 'none';
    this.resetArmed = false;
    this.backdrop.classList.add('hidden');
    this.backdrop.innerHTML = '';
    this.callbacks.onClose();
  }

  private render(): void {
    if (this.openKind === 'codex') {
      this.renderCodex();
    } else if (this.openKind === 'settings') {
      this.renderSettings();
    }
  }

  private renderCodex(): void {
    const d = this.dict;
    const loc = this.locale;
    const p = this.lastProgress;

    const card = document.createElement('div');
    card.className = 'modal-card';

    const header = document.createElement('div');
    header.className = 'modal-header';
    const title = document.createElement('h2');
    title.className = 'modal-title';
    title.textContent = d.codexTitle;
    const closeBtn = document.createElement('button');
    closeBtn.id = 'btn-codex-close';
    closeBtn.type = 'button';
    closeBtn.className = 'btn btn-sm';
    closeBtn.textContent = d.codexClose;
    closeBtn.addEventListener('click', () => this.close());
    header.append(title, closeBtn);

    const tabs = document.createElement('div');
    tabs.className = 'modal-tabs';
    let awakeCount = 0;
    for (let i = 0; i < 4; i++) {
      if ((p.awakenedBits & (1 << i)) !== 0) awakeCount++;
    }

    const tabSpecs: Array<[CodexTab, string]> = [
      ['species', `${GAME_TEXT[loc].codexSpecies} ${this.collection.scans.size}/${SPECIES_IDS.length}`],
      ['relics', `${GAME_TEXT[loc].codexRelics} ${this.collection.relics}/30`],
      ['stelae', `${d.codexTabStelae} ${p.discoveredStelae.length}/8`],
      ['conduits', `${d.codexTabConduits} ${awakeCount}/4`],
      ['districts', `${d.codexTabDistricts} ${p.visitedDistricts.length}/8`],
    ];
    for (const [id, label] of tabSpecs) {
      const tb = document.createElement('button');
      tb.type = 'button';
      tb.className = `tab-btn${this.codexTab === id ? ' is-active' : ''}`;
      tb.dataset.codexTab = id;
      tb.textContent = label;
      tb.addEventListener('click', () => {
        this.codexTab = id;
        this.renderCodex();
      });
      tabs.appendChild(tb);
    }

    const body = document.createElement('div');
    body.className = 'modal-body';
    const grid = document.createElement('div');
    grid.className = 'codex-grid';

    if (this.codexTab === 'species') {
      const T = GAME_TEXT[loc];
      for (const id of SPECIES_IDS) {
        const e = BESTIARY[id];
        const known = this.collection.scans.has(id);
        const item = document.createElement('article');
        item.className = 'codex-item';
        const head = document.createElement('div');
        head.className = 'codex-item-head';
        const left = document.createElement('div');
        const t = document.createElement('div');
        t.className = 'codex-item-title';
        t.textContent = known ? e.name[loc] : '？？？';
        const sub = document.createElement('div');
        sub.className = 'codex-item-sub';
        sub.textContent = known ? e.latin : '';
        left.append(t, sub);
        const badge = document.createElement('span');
        badge.className = `codex-status${known ? ' is-done' : ''}`;
        badge.textContent = known ? T.scanned : T.notScanned;
        head.append(left, badge);
        const p1 = document.createElement('p');
        p1.className = 'codex-prose';
        p1.textContent = known ? e.fact[loc] : `${T.where}: ${e.where[loc]}`;
        item.append(head, p1);
        grid.appendChild(item);
      }
    } else if (this.codexTab === 'relics') {
      const T = GAME_TEXT[loc];
      const item = document.createElement('article');
      item.className = 'codex-item';
      const lines = [T.relicProgress(this.collection.relics), ...T.relicRewards.map((r, i) => `${this.collection.relics >= [8, 16, 24, 30][i] ? '◆' : '◇'} ${r}`)];
      if (this.collection.bestRace > 0) lines.push(T.best(this.collection.bestRace.toFixed(1)));
      for (const l of lines) {
        const pr = document.createElement('p');
        pr.className = 'codex-prose';
        pr.textContent = l;
        item.appendChild(pr);
      }
      grid.appendChild(item);
    } else if (this.codexTab === 'stelae') {
      for (const st of STELE_LORE) {
        const decoded = p.discoveredStelae.includes(st.id);
        const item = document.createElement('article');
        item.className = 'codex-item';

        const head = document.createElement('div');
        head.className = 'codex-item-head';
        const left = document.createElement('div');
        const t = document.createElement('div');
        t.className = 'codex-item-title';
        t.textContent = decoded ? st.title[loc] : `${DISTRICT_LORE[st.district].title[loc]} · #${st.id + 1}`;
        const sub = document.createElement('div');
        sub.className = 'codex-item-sub';
        sub.textContent = st.epoch[loc];
        left.append(t, sub);

        const badge = document.createElement('span');
        badge.className = `codex-status${decoded ? ' is-done' : ''}`;
        badge.textContent = decoded ? d.codexDecoded : d.codexUndecoded;
        head.append(left, badge);
        item.appendChild(head);

        if (decoded) {
          for (const para of st.chronicle[loc]) {
            const pr = document.createElement('p');
            pr.className = 'codex-prose';
            pr.textContent = para;
            item.appendChild(pr);
          }
        } else {
          const clue = document.createElement('p');
          clue.className = 'codex-prose';
          clue.textContent = `${d.codexClueLabel}: ${DISTRICT_LORE[st.district].title[loc]} (${DISTRICT_LORE[st.district].depthRange[loc]})`;
          item.appendChild(clue);
        }

        const warp = document.createElement('button');
        warp.type = 'button';
        warp.className = 'btn btn-sm';
        warp.dataset.warpDistrict = st.district;
        warp.textContent = d.codexWarpBtn;
        warp.addEventListener('click', () => {
          this.callbacks.onWarpDistrict(st.district);
          this.close();
        });
        item.appendChild(warp);
        grid.appendChild(item);
      }
    } else if (this.codexTab === 'conduits') {
      for (const c of CONDUIT_LORE) {
        const awake = (p.awakenedBits & (1 << c.id)) !== 0;
        const item = document.createElement('article');
        item.className = 'codex-item';

        const head = document.createElement('div');
        head.className = 'codex-item-head';
        const left = document.createElement('div');
        const t = document.createElement('div');
        t.className = 'codex-item-title';
        t.textContent = c.name[loc];
        const sub = document.createElement('div');
        sub.className = 'codex-item-sub';
        sub.textContent = c.epithet[loc];
        left.append(t, sub);

        const badge = document.createElement('span');
        badge.className = `codex-status${awake ? ' is-gold' : ''}`;
        badge.textContent = awake ? d.codexAwakened : d.codexDormant;
        head.append(left, badge);

        const desc = document.createElement('p');
        desc.className = 'codex-prose';
        desc.textContent = c.description[loc];

        const hint = document.createElement('p');
        hint.className = 'codex-prose mono';
        hint.textContent = c.directionHint[loc];

        const warp = document.createElement('button');
        warp.type = 'button';
        warp.className = 'btn btn-sm btn-gold';
        warp.dataset.warpDistrict = c.district;
        warp.textContent = d.codexWarpBtn;
        warp.addEventListener('click', () => {
          this.callbacks.onWarpDistrict(c.district);
          this.close();
        });

        item.append(head, desc, hint, warp);
        grid.appendChild(item);
      }
    } else {
      for (const distDef of DISTRICTS) {
        const lore = DISTRICT_LORE[distDef.id];
        const visited = p.visitedDistricts.includes(distDef.id);
        const item = document.createElement('article');
        item.className = 'codex-item';

        const head = document.createElement('div');
        head.className = 'codex-item-head';
        const left = document.createElement('div');
        const t = document.createElement('div');
        t.className = 'codex-item-title';
        t.textContent = lore.title[loc];
        const sub = document.createElement('div');
        sub.className = 'codex-item-sub';
        sub.textContent = `${lore.subtitle[loc]} · ${lore.depthRange[loc]}`;
        left.append(t, sub);

        const badge = document.createElement('span');
        badge.className = `codex-status${visited ? ' is-done' : ''}`;
        badge.textContent = visited ? d.codexVisited : d.codexUnvisited;
        head.append(left, badge);

        const summary = document.createElement('p');
        summary.className = 'codex-prose';
        summary.textContent = lore.summary[loc];

        const warp = document.createElement('button');
        warp.type = 'button';
        warp.className = 'btn btn-sm';
        warp.dataset.warpDistrict = distDef.id;
        warp.textContent = d.codexWarpBtn;
        warp.addEventListener('click', () => {
          this.callbacks.onWarpDistrict(distDef.id);
          this.close();
        });

        item.append(head, summary, warp);
        grid.appendChild(item);
      }
    }

    body.appendChild(grid);
    card.append(header, tabs, body);
    this.backdrop.innerHTML = '';
    this.backdrop.appendChild(card);
  }

  private renderSettings(): void {
    const d = this.dict;
    const s = this.lastSettings;

    const card = document.createElement('div');
    card.className = 'modal-card';

    const header = document.createElement('div');
    header.className = 'modal-header';
    const title = document.createElement('h2');
    title.className = 'modal-title';
    title.textContent = d.settingsTitle;
    const resumeBtn = document.createElement('button');
    resumeBtn.id = 'btn-settings-resume';
    resumeBtn.type = 'button';
    resumeBtn.className = 'btn btn-primary btn-sm';
    resumeBtn.textContent = d.settingsResume;
    resumeBtn.addEventListener('click', () => this.close());
    header.append(title, resumeBtn);

    const body = document.createElement('div');
    body.className = 'modal-body';

    const addRow = (label: string, buildCtrl: (wrap: HTMLElement) => void): void => {
      const row = document.createElement('div');
      row.className = 'settings-row';
      const lbl = document.createElement('span');
      lbl.className = 'settings-label';
      lbl.textContent = label;
      const ctrl = document.createElement('div');
      ctrl.className = 'settings-control';
      buildCtrl(ctrl);
      row.append(lbl, ctrl);
      body.appendChild(row);
    };

    // Language
    addRow(d.settingsLang, (ctrl) => {
      for (const [loc, txt] of [
        ['zh-TW', '繁體中文'],
        ['en', 'English'],
      ] as const) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `btn btn-sm${this.locale === loc ? ' btn-primary' : ''}`;
        b.textContent = txt;
        b.addEventListener('click', () => this.callbacks.onSetLocale(loc));
        ctrl.appendChild(b);
      }
    });

    // Mode
    const T = GAME_TEXT[this.locale];
    addRow(T.mode, (ctrl) => {
      for (const [m, txt] of [['expedition', T.modeExpedition], ['relax', T.modeRelax]] as const) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `btn btn-sm${s.mode === m ? ' btn-primary' : ''}`;
        b.textContent = txt;
        b.addEventListener('click', () => {
          this.lastSettings = { ...this.lastSettings, mode: m };
          this.callbacks.onSetMode(m);
          this.renderSettings();
        });
        ctrl.appendChild(b);
      }
    });

    // Tier
    addRow(d.settingsTier, (ctrl) => {
      const tiers: Array<[QualityTier, string]> = [
        [0, d.settingsTier0],
        [1, d.settingsTier1],
        [2, d.settingsTier2],
      ];
      for (const [tierVal, txt] of tiers) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `btn btn-sm${s.tier === tierVal ? ' btn-primary' : ''}`;
        b.textContent = txt;
        b.addEventListener('click', () => {
          this.lastSettings = { ...this.lastSettings, tier: tierVal };
          this.callbacks.onSetTier(tierVal);
          this.renderSettings();
        });
        ctrl.appendChild(b);
      }
    });

    // Scale
    addRow(d.settingsScale, (ctrl) => {
      const scales: Array<[number | null, string]> = [
        [null, d.settingsScaleAuto],
        [0.5, '50%'],
        [0.75, '75%'],
        [1.0, '100%'],
      ];
      for (const [sc, txt] of scales) {
        const active = s.fixedScale === sc;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `btn btn-sm${active ? ' btn-primary' : ''}`;
        b.textContent = txt;
        b.addEventListener('click', () => {
          this.lastSettings = { ...this.lastSettings, fixedScale: sc };
          this.callbacks.onSetScale(sc);
          this.renderSettings();
        });
        ctrl.appendChild(b);
      }
    });

    // Audio
    addRow(d.settingsVolume, (ctrl) => {
      const slider = document.createElement('input');
      slider.type = 'range';
      slider.min = '0';
      slider.max = '1';
      slider.step = '0.02';
      slider.value = String(s.volume);
      slider.className = 'settings-range';
      const valTxt = document.createElement('span');
      valTxt.className = 'mono';
      valTxt.textContent = `${Math.round(s.volume * 100)}%`;
      slider.addEventListener('input', () => {
        const v = Number(slider.value);
        this.lastSettings = { ...this.lastSettings, volume: v };
        valTxt.textContent = `${Math.round(v * 100)}%`;
        this.callbacks.onSetVolume(v);
      });
      const muteBtn = document.createElement('button');
      muteBtn.type = 'button';
      muteBtn.className = `btn btn-sm${s.muted ? ' btn-gold' : ''}`;
      muteBtn.textContent = s.muted ? d.settingsUnmute : d.settingsMute;
      muteBtn.addEventListener('click', () => {
        this.lastSettings = { ...this.lastSettings, muted: !this.lastSettings.muted };
        this.callbacks.onToggleMute();
        this.renderSettings();
      });
      ctrl.append(slider, valTxt, muteBtn);
    });

    // Sensitivity
    addRow(d.settingsSensitivity, (ctrl) => {
      const slider = document.createElement('input');
      slider.type = 'range';
      slider.min = '0.4';
      slider.max = '2.2';
      slider.step = '0.1';
      slider.value = String(s.sensitivity);
      slider.className = 'settings-range';
      const valTxt = document.createElement('span');
      valTxt.className = 'mono';
      valTxt.textContent = `${s.sensitivity.toFixed(1)}x`;
      slider.addEventListener('input', () => {
        const v = Number(slider.value);
        this.lastSettings = { ...this.lastSettings, sensitivity: v };
        valTxt.textContent = `${v.toFixed(1)}x`;
        this.callbacks.onSetSensitivity(v);
      });
      ctrl.append(slider, valTxt);
    });

    // Head Bob
    addRow(d.settingsHeadBob, (ctrl) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `btn btn-sm${s.headBob ? ' btn-primary' : ''}`;
      b.textContent = s.headBob ? d.onState : d.offState;
      b.addEventListener('click', () => {
        const next = !this.lastSettings.headBob;
        this.lastSettings = { ...this.lastSettings, headBob: next };
        this.callbacks.onToggleHeadBob(next);
        this.renderSettings();
      });
      ctrl.appendChild(b);
    });

    // Reset Progress
    addRow(d.settingsReset, (ctrl) => {
      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'btn btn-sm btn-danger';
      resetBtn.textContent = this.resetArmed ? d.settingsResetConfirm : d.settingsReset;
      resetBtn.addEventListener('click', () => {
        if (!this.resetArmed) {
          this.resetArmed = true;
          resetBtn.textContent = d.settingsResetConfirm;
          return;
        }
        this.resetArmed = false;
        this.callbacks.onResetProgress();
        this.renderSettings();
      });
      ctrl.appendChild(resetBtn);
    });

    const footer = document.createElement('div');
    footer.className = 'modal-footer-actions';

    const tourBtn = document.createElement('button');
    tourBtn.type = 'button';
    tourBtn.className = 'btn btn-gold';
    tourBtn.textContent = d.settingsTour;
    tourBtn.addEventListener('click', () => {
      this.close();
      this.callbacks.onEnterTour();
    });

    const titleBtn = document.createElement('button');
    titleBtn.type = 'button';
    titleBtn.className = 'btn';
    titleBtn.textContent = d.settingsReturnTitle;
    titleBtn.addEventListener('click', () => {
      this.close();
      this.callbacks.onReturnToTitle();
    });

    const resumeFooter = document.createElement('button');
    resumeFooter.type = 'button';
    resumeFooter.className = 'btn btn-primary';
    resumeFooter.textContent = d.settingsResume;
    resumeFooter.addEventListener('click', () => this.close());

    footer.append(tourBtn, titleBtn, resumeFooter);
    body.appendChild(footer);

    card.append(header, body);
    this.backdrop.innerHTML = '';
    this.backdrop.appendChild(card);
  }
}
