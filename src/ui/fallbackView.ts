import type { AbyssalSoundscape } from '../audio/soundscape';
import { CONDUIT_LORE, DISTRICT_LORE, STELE_LORE } from '../gameplay/loreData';
import type { Locale, LocaleDict } from '../i18n/locales';
import { CONDUITS, DISTRICTS, type DistrictId, STELAE } from '../world/landmarks';

interface FallbackOptions {
  root: HTMLElement;
  soundscape: AbyssalSoundscape;
  locale: Locale;
  dict: LocaleDict;
  reasonDetail?: string;
  onChangeLocale: (locale: Locale) => void;
}

interface Mote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
}

export class FallbackAtlasView {
  private readonly root: HTMLElement;
  private readonly soundscape: AbyssalSoundscape;
  private locale: Locale;
  private dict: LocaleDict;
  private readonly reasonDetail?: string;
  private readonly onChangeLocale: (locale: Locale) => void;

  private selectedDistrict: DistrictId = 'plaza';
  private guideOpen = false;
  private audioActive = false;
  private rafId: number | null = null;
  private pointerNormX = 0.5;
  private pointerNormY = 0.5;
  private hoveredDistrict: DistrictId | null = null;

  private causticsCanvas: HTMLCanvasElement | null = null;
  private mapCanvas: HTMLCanvasElement | null = null;
  private readonly motes: Mote[] = [];

  constructor(options: FallbackOptions) {
    this.root = options.root;
    this.soundscape = options.soundscape;
    this.locale = options.locale;
    this.dict = options.dict;
    this.reasonDetail = options.reasonDetail;
    this.onChangeLocale = options.onChangeLocale;

    for (let i = 0; i < 42; i++) {
      this.motes.push({
        x: Math.random(),
        y: Math.random(),
        vx: (Math.random() - 0.5) * 0.015,
        vy: -0.008 - Math.random() * 0.018,
        r: 1 + Math.random() * 2.2,
        alpha: 0.15 + Math.random() * 0.45,
      });
    }
  }

  mount(): void {
    this.root.classList.remove('hidden');
    this.render();
    this.startLoop();
  }

  applyLocale(locale: Locale, dict: LocaleDict): void {
    this.locale = locale;
    this.dict = dict;
    if (!this.root.classList.contains('hidden')) {
      this.render();
    }
  }

  dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private render(): void {
    const d = this.dict;
    const loc = this.locale;

    this.root.innerHTML = '';

    const bgCanvas = document.createElement('canvas');
    bgCanvas.id = 'fallback-caustics';
    this.causticsCanvas = bgCanvas;

    const shell = document.createElement('div');
    shell.className = 'fallback-shell';

    // Header
    const header = document.createElement('header');
    header.className = 'fallback-header';
    const titleWrap = document.createElement('div');
    const subTag = document.createElement('div');
    subTag.className = 'title-subline';
    subTag.textContent = d.fallbackBadge;
    const h1 = document.createElement('h1');
    h1.className = 'fallback-title';
    h1.textContent = d.fallbackTitle;
    const sub = document.createElement('p');
    sub.className = 'fallback-sub';
    sub.textContent = this.reasonDetail ? `${d.fallbackSubtitle} (${this.reasonDetail})` : d.fallbackSubtitle;
    titleWrap.append(subTag, h1, sub);

    const actions = document.createElement('div');
    actions.className = 'fallback-header-actions';

    const langBtn = document.createElement('button');
    langBtn.id = 'fb-lang-btn';
    langBtn.type = 'button';
    langBtn.className = 'btn';
    langBtn.textContent = d.langToggleShort;
    langBtn.addEventListener('click', () => {
      this.onChangeLocale(this.locale === 'zh-TW' ? 'en' : 'zh-TW');
    });

    const audioBtn = document.createElement('button');
    audioBtn.id = 'fb-audio-btn';
    audioBtn.type = 'button';
    audioBtn.className = `btn ${this.audioActive ? 'btn-primary' : 'btn-gold'}`;
    audioBtn.textContent = this.audioActive ? d.fallbackAudioPlaying : d.fallbackAudioBtn;
    audioBtn.addEventListener('click', () => {
      if (!this.audioActive) {
        void this.soundscape.resume().then(() => {
          this.soundscape.setMuted(false);
          this.soundscape.playSonarPing();
          this.audioActive = true;
          audioBtn.className = 'btn btn-primary';
          audioBtn.textContent = this.dict.fallbackAudioPlaying;
        });
      } else {
        this.audioActive = false;
        this.soundscape.setMuted(true);
        audioBtn.className = 'btn btn-gold';
        audioBtn.textContent = this.dict.fallbackAudioBtn;
      }
    });

    const guideBtn = document.createElement('button');
    guideBtn.id = 'fb-guide-btn';
    guideBtn.type = 'button';
    guideBtn.className = 'btn';
    guideBtn.textContent = d.fallbackGuideToggle;
    guideBtn.addEventListener('click', () => {
      this.guideOpen = !this.guideOpen;
      guideBox.classList.toggle('hidden', !this.guideOpen);
    });

    actions.append(langBtn, audioBtn, guideBtn);
    header.append(titleWrap, actions);

    const guideBox = document.createElement('div');
    guideBox.className = `fallback-guide-box${this.guideOpen ? '' : ' hidden'}`;
    const gTitle = document.createElement('strong');
    gTitle.textContent = d.fallbackGuideTitle;
    const gList = document.createElement('ol');
    for (const step of d.fallbackGuideSteps) {
      const li = document.createElement('li');
      li.textContent = step;
      gList.appendChild(li);
    }
    guideBox.append(gTitle, gList);

    // 2-Column Layout
    const layout = document.createElement('div');
    layout.className = 'fallback-layout';

    // Left: Interactive Radial Map
    const mapCard = document.createElement('section');
    mapCard.className = 'fallback-map-card glass-panel';
    const mapTitle = document.createElement('h2');
    mapTitle.className = 'modal-title';
    mapTitle.style.fontSize = '15px';
    mapTitle.style.marginBottom = '10px';
    mapTitle.textContent = d.fallbackMapTitle;

    const canvasWrap = document.createElement('div');
    canvasWrap.className = 'fallback-canvas-wrap';
    const mapCanvas = document.createElement('canvas');
    mapCanvas.id = 'fallback-map-canvas';
    mapCanvas.width = 640;
    mapCanvas.height = 640;
    this.mapCanvas = mapCanvas;
    canvasWrap.appendChild(mapCanvas);

    const mapHint = document.createElement('p');
    mapHint.className = 'codex-prose';
    mapHint.style.marginTop = '10px';
    mapHint.textContent = d.fallbackMapHint;

    const pillList = document.createElement('div');
    pillList.className = 'fallback-pill-list';
    for (const dist of DISTRICTS) {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = `fallback-pill${dist.id === this.selectedDistrict ? ' is-active' : ''}`;
      pill.dataset.fbDistrict = dist.id;
      pill.textContent = DISTRICT_LORE[dist.id].title[loc];
      pill.addEventListener('click', () => {
        this.selectedDistrict = dist.id;
        if (this.audioActive) this.soundscape.playSonarPing();
        this.render();
      });
      pillList.appendChild(pill);
    }

    mapCard.append(mapTitle, canvasWrap, pillList, mapHint);

    // Right: Lore & District Inspector
    const inspCard = document.createElement('section');
    inspCard.className = 'fallback-inspector-card glass-panel';

    const distLore = DISTRICT_LORE[this.selectedDistrict];
    const inspHead = document.createElement('div');
    inspHead.className = 'codex-item-head';
    const inspTitleWrap = document.createElement('div');
    const inspTitle = document.createElement('h2');
    inspTitle.className = 'modal-title';
    inspTitle.textContent = distLore.title[loc];
    const inspSub = document.createElement('div');
    inspSub.className = 'codex-item-sub';
    inspSub.textContent = `${distLore.subtitle[loc]} · ${distLore.depthRange[loc]}`;
    inspTitleWrap.append(inspTitle, inspSub);
    const depthTag = document.createElement('span');
    depthTag.className = 'codex-status is-done';
    depthTag.textContent = d.fallbackUnchartedLabel;
    inspHead.append(inspTitleWrap, depthTag);

    const inspSummary = document.createElement('p');
    inspSummary.className = 'codex-prose';
    inspSummary.style.margin = '12px 0 18px';
    inspSummary.textContent = distLore.summary[loc];

    inspCard.append(inspHead, inspSummary);

    // Matching Stele
    const stele = STELE_LORE.find((s) => s.district === this.selectedDistrict);
    if (stele) {
      const sHeading = document.createElement('h3');
      sHeading.className = 'codex-item-sub';
      sHeading.style.margin = '12px 0 8px';
      sHeading.textContent = d.fallbackStelaeHeading;
      inspCard.appendChild(sHeading);

      const sBox = document.createElement('div');
      sBox.className = 'codex-item';
      const stTitle = document.createElement('div');
      stTitle.className = 'codex-item-title';
      stTitle.textContent = stele.title[loc];
      const stEpoch = document.createElement('div');
      stEpoch.className = 'codex-item-sub';
      stEpoch.textContent = stele.epoch[loc];
      sBox.append(stTitle, stEpoch);
      for (const p of stele.chronicle[loc]) {
        const pr = document.createElement('p');
        pr.className = 'codex-prose';
        pr.textContent = p;
        sBox.appendChild(pr);
      }
      inspCard.appendChild(sBox);
    }

    // Matching Conduit (if any)
    const conduit = CONDUIT_LORE.find((c) => c.district === this.selectedDistrict);
    if (conduit) {
      const cHeading = document.createElement('h3');
      cHeading.className = 'codex-item-sub';
      cHeading.style.margin = '16px 0 8px';
      cHeading.textContent = d.fallbackConduitsHeading;
      inspCard.appendChild(cHeading);

      const cBox = document.createElement('div');
      cBox.className = 'codex-item';
      const cTitle = document.createElement('div');
      cTitle.className = 'codex-item-title';
      cTitle.textContent = `${conduit.name[loc]} (${conduit.epithet[loc]})`;
      const cDesc = document.createElement('p');
      cDesc.className = 'codex-prose';
      cDesc.textContent = conduit.description[loc];
      const cCoord = document.createElement('p');
      cCoord.className = 'codex-prose mono';
      cCoord.textContent = `${d.fallbackConduitCoordLabel}: ${conduit.directionHint[loc]}`;
      cBox.append(cTitle, cDesc, cCoord);
      inspCard.appendChild(cBox);
    }

    layout.append(mapCard, inspCard);
    shell.append(header, guideBox, layout);
    this.root.append(bgCanvas, shell);

    this.bindMapEvents(mapCanvas);
  }

  private getMapWorldXZ(dist: (typeof DISTRICTS)[number]): [number, number] {
    if (dist.id === 'colonnade') {
      return [0, 58];
    }
    return [dist.x, dist.z];
  }

  private worldToMap(wx: number, wz: number, w: number, h: number): [number, number] {
    // Map covers [-220..220] in X and [-320..200] in Z so -245 Abyssal Rift sits cleanly inside
    const nx = (wx + 210) / 420;
    const ny = (wz + 310) / 510;
    return [nx * w, ny * h];
  }

  private bindMapEvents(canvas: HTMLCanvasElement): void {
    const pickDistrict = (clientX: number, clientY: number): DistrictId | null => {
      const rect = canvas.getBoundingClientRect();
      const mx = ((clientX - rect.left) / rect.width) * canvas.width;
      const my = ((clientY - rect.top) / rect.height) * canvas.height;
      let best: DistrictId | null = null;
      let bestD = 42;
      for (const dist of DISTRICTS) {
        const [wx, wz] = this.getMapWorldXZ(dist);
        const [px, py] = this.worldToMap(wx, wz, canvas.width, canvas.height);
        const d = Math.hypot(mx - px, my - py);
        if (d < bestD) {
          bestD = d;
          best = dist.id;
        }
      }
      return best;
    };

    canvas.addEventListener('pointermove', (e) => {
      const rect = canvas.getBoundingClientRect();
      this.pointerNormX = (e.clientX - rect.left) / Math.max(1, rect.width);
      this.pointerNormY = (e.clientY - rect.top) / Math.max(1, rect.height);
      this.hoveredDistrict = pickDistrict(e.clientX, e.clientY);
    });

    canvas.addEventListener('click', (e) => {
      const picked = pickDistrict(e.clientX, e.clientY);
      if (picked) {
        this.selectedDistrict = picked;
        if (this.audioActive) this.soundscape.playSonarPing();
        this.render();
      }
    });
  }

  private startLoop(): void {
    const step = (nowMs: number): void => {
      const t = nowMs * 0.001;
      this.drawCaustics(t);
      this.drawAtlasMap(t);
      this.rafId = requestAnimationFrame(step);
    };
    this.rafId = requestAnimationFrame(step);
  }

  private drawCaustics(t: number): void {
    const c = this.causticsCanvas;
    if (!c) return;
    if (c.width !== window.innerWidth || c.height !== window.innerHeight) {
      c.width = window.innerWidth;
      c.height = window.innerHeight;
    }
    const ctx = c.getContext('2d');
    if (!ctx) return;

    const w = c.width;
    const h = c.height;
    const grad = ctx.createRadialGradient(
      w * (0.35 + this.pointerNormX * 0.25),
      h * (0.12 + this.pointerNormY * 0.16),
      20,
      w * 0.5,
      h * 0.5,
      Math.max(w, h) * 0.85,
    );
    grad.addColorStop(0, 'hsl(196, 68%, 12%)');
    grad.addColorStop(0.55, 'hsl(212, 72%, 6%)');
    grad.addColorStop(1, 'hsl(216, 78%, 3%)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Soft underwater caustic ribbons
    ctx.save();
    ctx.strokeStyle = 'hsla(188, 78%, 62%, 0.075)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 7; i++) {
      ctx.beginPath();
      const baseY = h * (0.12 + i * 0.13);
      for (let x = 0; x <= w; x += 28) {
        const wave = Math.sin(x * 0.006 + t * 0.7 + i * 1.1) * 24 + Math.cos(x * 0.011 - t * 0.45) * 12;
        if (x === 0) ctx.moveTo(x, baseY + wave);
        else ctx.lineTo(x, baseY + wave);
      }
      ctx.stroke();
    }

    // Bioluminescent motes
    for (const m of this.motes) {
      m.x = (m.x + m.vx * 0.016 + 1) % 1;
      m.y = (m.y + m.vy * 0.016 + 1) % 1;
      ctx.fillStyle = `hsla(188, 78%, 68%, ${m.alpha})`;
      ctx.beginPath();
      ctx.arc(m.x * w, m.y * h, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawAtlasMap(t: number): void {
    const c = this.mapCanvas;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    const w = c.width;
    const h = c.height;
    ctx.clearRect(0, 0, w, h);

    const [cx, cy] = this.worldToMap(0, 0, w, h);
    const scalePx = w / 420;

    // Concentric rings: Colonnade (62m), Canal (85m), Outer Wall (155m)
    const rings: Array<[number, string, number[]]> = [
      [34 * scalePx, 'hsla(38, 76%, 62%, 0.35)', []],
      [62 * scalePx, 'hsla(195, 40%, 80%, 0.22)', [4, 4]],
      [85 * scalePx, 'hsla(188, 78%, 62%, 0.32)', []],
      [155 * scalePx, 'hsla(195, 40%, 80%, 0.16)', [6, 6]],
    ];
    for (const [rad, col, dash] of rings) {
      ctx.save();
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.5;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Abyssal Rift trench contour
    const [ax, ay] = this.worldToMap(-78, -245, w, h);
    const riftGrad = ctx.createRadialGradient(ax, ay, 8, ax, ay, 88);
    riftGrad.addColorStop(0, 'hsla(188, 82%, 44%, 0.28)');
    riftGrad.addColorStop(1, 'hsla(214, 72%, 5%, 0)');
    ctx.fillStyle = riftGrad;
    ctx.beginPath();
    ctx.arc(ax, ay, 88, 0, Math.PI * 2);
    ctx.fill();

    // Conduits (gold diamonds)
    for (const cond of CONDUITS) {
      const [px, py] = this.worldToMap(cond.x, cond.z, w, h);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = 'hsla(38, 76%, 62%, 0.85)';
      ctx.fillRect(-4, -4, 8, 8);
      ctx.restore();
    }

    // Stelae (cyan dots)
    for (const st of STELAE) {
      const [px, py] = this.worldToMap(st.x, st.z, w, h);
      ctx.fillStyle = 'hsla(188, 78%, 62%, 0.8)';
      ctx.beginPath();
      ctx.arc(px, py, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // District nodes
    for (const dist of DISTRICTS) {
      const [wx, wz] = this.getMapWorldXZ(dist);
      const [px, py] = this.worldToMap(wx, wz, w, h);
      const isSelected = dist.id === this.selectedDistrict;
      const isHovered = dist.id === this.hoveredDistrict;

      if (isSelected) {
        const pulseR = 16 + Math.sin(t * 3) * 3;
        ctx.strokeStyle = 'hsla(188, 78%, 62%, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(px, py, pulseR, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = isSelected
        ? 'hsl(38, 76%, 62%)'
        : isHovered
          ? 'hsl(188, 78%, 62%)'
          : 'hsla(195, 45%, 88%, 0.78)';
      ctx.beginPath();
      ctx.arc(px, py, isSelected ? 7 : 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '12px "Plus Jakarta Sans", "Noto Sans TC", sans-serif';
      ctx.fillStyle = isSelected ? 'hsl(38, 86%, 78%)' : 'hsla(198, 22%, 82%, 0.88)';
      ctx.textAlign = 'center';
      ctx.fillText(DISTRICT_LORE[dist.id].title[this.locale], px, py - 12);
    }
  }
}
