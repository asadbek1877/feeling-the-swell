import { gamepad } from '../core/input';
import type { Volumes } from '../audio/audioManager';
import type { Speakers } from '../audio/space';
import { allStars, BOARDS, isOpen, levelOf, MISSIONS, owns, SHORTS, SKILLS, starsOf, take, train, type MissionPlan, type Outcome, type Skill, type Ware } from '../game/career';
import { saved, save } from '../game/save';
import { language, LANGUAGES, number, onLanguage, setLanguage, t, type Language, type StringKey } from '../i18n';
import type { Card, WindowPlan } from '../quality/card';
import type { QualityName } from '../quality/presets';
import { el } from './dom';
import { amount, coins, goalText, missionName, stars } from './goal';

export const TITLE = ['Feeling', 'the Swell'] as const;

export type Quality = QualityName | 'auto';
const QUALITIES: Quality[] = ['auto', 'low', 'medium', 'high', 'ultra'];
type Screen = 'main' | 'confirm' | 'pause' | 'settings' | 'controls' | 'missions' | 'shop' | 'result';
/** What the end card tells. */
export interface Result extends Outcome {
  plan: MissionPlan;
  value: number;
  points: number;
}
type Tab = 'graphics' | 'sound' | 'game';
type Shelf = Ware | 'skill';

/** Everything the settings can change. */
export interface Settings {
  volumes: Volumes;
  /** How the sound reaches the ears. */
  sound: { speakers: Speakers };
  comfort: { motionBlur: boolean; lensDrops: boolean };
  camera: { shake: number; body: number };
  hud: { tips: boolean };
  quality: () => Quality;
  setQuality: (q: Quality) => void;
  /** The graphics card in use and how the window was started; `reopen` where it can be started another way. */
  card: { name: string; now: Card; vsync: boolean; app: boolean; reopen: ((p: WindowPlan) => Promise<boolean>) | null };
  /** Other surfers round the player. */
  crew: { on: boolean };
  /** Whole screen instead of a window. */
  full: { readonly on: boolean; set: (on: boolean) => void };
  showFps: (on: boolean) => void;
}

const caps = (keys: string) => keys.split(' ').map((k) => (k === '+' ? k : `<kbd>${k}</kbd>`)).join(' ');
/** Label, keyboard, gamepad. */
const KEYS: [StringKey, [StringKey, string, string][]][] = [
  ['keys.water', [['keys.move', 'W A S D', 'pad.stick'], ['keys.fast', 'Shift', 'RT'], ['keys.jump', 'Space', 'A'], ['keys.dive', 'C', 'B']]],
  ['keys.wave', [['keys.along', 'W S', '↑ ↓'], ['keys.wall', 'A D', '← →'], ['keys.jump', 'Space', 'A']]],
  ['keys.air', [['keys.spin', 'A D', '← →'], ['keys.flip', 'W S', '↑ ↓'], ['keys.grab', 'E', 'X'], ['keys.board', 'Q', 'Y'], ['keys.kickflip', 'Q + W', 'Y + ↑'], ['keys.shove', 'Q + A', 'Y + ←'], ['keys.hold', 'Q', 'Y']]],
  ['keys.other', [['keys.pause', 'Esc', 'Menu'], ['keys.reset', 'R', 'View'], ['keys.mute', 'M', '']]],
];

/** Main menu, pause, settings and controls. Works with mouse, keyboard and gamepad. */
export class Menu {
  private readonly root = el(document.body, '<div id="menu" hidden></div>');
  private readonly curtain = el(document.body, '<div id="curtain"></div>');
  private stack: Screen[] = [];
  private tab: Tab = 'graphics';
  private ready = false;
  private fps = false;
  private held = '';
  private repeat = 0;

  private result: Result | null = null;
  /** What became of the wish for another window, and which row asked for it. */
  private moved: { row: 'card' | 'vsync'; text: StringKey } | null = null;
  private shelf: Shelf = 'skill';
  /** What is chosen in the shop. Nothing is paid for before the button next to it is pressed. */
  private pick = '';

  onStart: (fresh: boolean) => void = () => undefined;
  onMission: (m: MissionPlan) => void = () => undefined;
  /** Shows things in the shop on the surfer; without a name, what is really worn. */
  onTry: (ware?: Ware, id?: string) => void = () => undefined;
  /** Something was learned. */
  onTrain: () => void = () => undefined;
  /** Whether a free ride is running that would be lost. */
  unsaved: () => boolean = () => false;
  onResume: () => void = () => undefined;
  onRestart: () => void = () => undefined;
  /** Back to the title, or to the list of missions there. */
  onMain: (missions?: boolean) => void = () => undefined;
  onMove: () => void = () => undefined;

  constructor(private readonly settings: Settings) {
    this.root.addEventListener('click', (e) => this.click(e.target as Element));
    this.root.addEventListener('input', (e) => this.change(e.target as HTMLInputElement));
    this.root.addEventListener('pointerover', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('.list button');
      if (b && document.activeElement !== b) b.focus({ preventScroll: true });
    });
    this.root.addEventListener('focusin', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('[data-ware]');
      if (this.stack.at(-1) === 'shop' && this.shelf !== 'skill') this.onTry(this.shelf, b?.dataset.value ?? (this.pick || undefined));
    });
    window.addEventListener('keydown', (e) => this.key(e));
    onLanguage(() => this.render());
    this.restore();
  }

  get open(): boolean {
    return this.stack.length > 0;
  }
  /** The game has not begun: the ocean behind the menu shows itself. */
  get titleOpen(): boolean {
    return this.stack[0] === 'main';
  }

  /** Behind the menu somebody rides by themselves. */
  get live(): boolean {
    return this.titleOpen || this.stack[0] === 'result';
  }
  showResult(r: Result): void {
    this.result = r;
    this.go(['result']);
  }
  showMissions(): void {
    this.go(['main', 'missions']);
  }

  /** The world is there: the player may begin. */
  loaded(): void {
    this.ready = true;
    this.render();
  }
  showMain(): void {
    this.go(['main']);
  }
  showPause(): void {
    this.go(['pause']);
  }
  close(): void {
    this.go([]);
  }
  /** Runs `change` behind a dark screen, so nothing is seen jumping. */
  async fade(change: () => void): Promise<void> {
    this.curtain.classList.add('down');
    await new Promise((r) => setTimeout(r, 260));
    change();
    await new Promise((r) => setTimeout(r, 90));
    this.curtain.classList.remove('down');
  }

  private go(stack: Screen[]): void {
    if (this.stack.at(-1) === 'shop') this.onTry();
    this.pick = '';
    this.moved = null;
    this.stack = stack;
    this.render();
    if (!stack.length) (document.activeElement as HTMLElement | null)?.blur();
  }
  private back(): void {
    if (this.stack.length > 1) this.go(this.stack.slice(0, -1));
    else if (this.stack[0] === 'pause') this.onResume();
    else if (this.stack[0] === 'result') this.onMain();
  }

  // ---- What is on the screen ----

  private render(): void {
    const screen = this.stack.at(-1);
    this.root.hidden = !screen;
    if (!screen) return;
    const before = document.activeElement?.getAttribute('data-id') ?? '';
    this.root.className = `${screen} ${this.live ? 'title' : 'over'}`;
    this.root.innerHTML = { main: () => this.main(), confirm: () => this.confirm(), pause: () => this.pause(), settings: () => this.settingsPage(), controls: () => this.controls(), missions: () => this.missions(), shop: () => this.shop(), result: () => this.end() }[screen]();
    (this.root.querySelector<HTMLElement>(`[data-id="${before}"]`) ?? this.root.querySelector<HTMLElement>('[data-first]') ?? this.root.querySelector<HTMLElement>('.list button'))?.focus({ preventScroll: true });
  }

  private item(act: string, key: StringKey, note = ''): string {
    return `<button type="button" data-act="${act}" data-id="${act}"><span>${t(key)}</span>${note ? `<small>${note}</small>` : ''}</button>`;
  }

  private main(): string {
    const r = saved.records, game = saved.game, c = saved.career;
    const list = !this.ready
      ? `<p class="wait" role="status">${t('menu.loading')}</p>`
      : `<nav class="list">${this.item('missions', 'menu.missions', t('menu.stars', { n: allStars(), all: MISSIONS.length * 3 }))}${this.item('free', 'menu.free', game?.score ? t('menu.score', { n: number(game.score) }) : '')}${this.item('shop', 'menu.shop', coins(c.coins))}
          ${this.item('settings', 'menu.settings')}${this.item('controls', 'menu.controls')}</nav>`;
    const best = r.score
      ? `<dl><div><dt>${t('menu.best')}</dt><dd>${number(r.score)}</dd></div><div><dt>${t('menu.bestAir')}</dt><dd>${t('hud.seconds', { n: number(r.air, 1) })}</dd></div><div><dt>${t('menu.bestRide')}</dt><dd>${t('hud.metres', { n: number(r.ride) })}</dd></div></dl>`
      : '';
    return `<h1 aria-label="${TITLE.join(' ')}">${TITLE.map((w) => `<span>${w}</span>`).join('')}</h1>${list}${best}
      <div class="languages" role="group" aria-label="${t('menu.language')}">${LANGUAGES.map((l) => `<button type="button" data-lang="${l.id}" data-id="lang-${l.id}" aria-pressed="${l.id === language()}">${l.name}</button>`).join('')}</div>`;
  }

  private confirm(): string {
    return `<h2>${t('confirm.title')}</h2><p>${t('confirm.text')}</p><nav class="list">${this.item('back', 'confirm.no')}${this.item('fresh', 'confirm.yes')}</nav>`;
  }

  private missions(): string {
    const card = (m: MissionPlan, i: number) => {
      const open = isOpen(i), got = starsOf(m.id);
      return `<button type="button" data-mission="${i}" data-id="mission-${i}"${open ? '' : ' aria-disabled="true"'}${open && (!isOpen(i + 1) || i === MISSIONS.length - 1) ? ' data-first' : ''}><b>${missionName(m)}</b><span>${open ? goalText(m, m.need[Math.min(2, got)]) : t('mission.locked')}</span>${stars(got)}</button>`;
    };
    const rows = [0, 4, 8].map((k) => `<div class="deck">${MISSIONS.slice(k, k + 4).map((m, i) => card(m, k + i)).join('')}</div>`).join('');
    return `<h2>${t('menu.missions')}</h2><div class="decks">${rows}</div><nav class="list small">${this.item('back', 'menu.back')}</nav>`;
  }

  private shop(): string {
    const c = saved.career, shelf = this.shelf, pips = (n: number, all: number) => `<i class="pips" aria-hidden="true">${Array.from({ length: all }, (_, i) => `<i${i < n ? ' class="got"' : ''}></i>`).join('')}</i>`;
    const wornId = (ware: Ware) => c[ware] || (ware === 'board' ? BOARDS : SHORTS)[0].id;
    const card = (ware: Ware, id: string, price: number, colours: string[]) => {
      const state = wornId(ware) === id ? t('shop.worn') : owns(ware, id) ? t('shop.owned') : coins(price);
      return `<button type="button" data-ware="${ware}" data-value="${id}" data-id="${ware}-${id}" aria-pressed="${this.pick === id}"${wornId(ware) === id ? ' data-first' : ''}><i class="swatch" style="background:linear-gradient(100deg,${colours.map((h, i) => `${h} ${(i * 100) / colours.length}% ${((i + 1) * 100) / colours.length}%`).join(',')})"></i><b>${t(`${ware}.${id}` as StringKey)}</b><span>${state}</span></button>`;
    };
    const skill = (s: Skill, i: number) => {
      const level = levelOf(s.id), price = s.prices[level];
      return `<button type="button" data-ware="skill" data-value="${s.id}" data-id="skill-${s.id}" aria-pressed="${this.pick === s.id}"${i ? '' : ' data-first'}><b>${t(`skill.${s.id}`)}</b>${pips(level, s.prices.length)}<span>${price === undefined ? t('shop.full') : coins(price)}</span></button>`;
    };
    const rows = shelf === 'skill' ? [0, 2].map((k) => SKILLS.slice(k, k + 2).map((s, i) => skill(s, k + i))) : [0, 3].map((k) => (shelf === 'board' ? BOARDS : SHORTS).slice(k, k + 3).map((o) => card(shelf, o.id, o.price, o.colours)));
    const tabs = (['skill', 'board', 'shorts'] as const).map((v) => `<button type="button" role="tab" aria-selected="${v === shelf}" data-shelf="${v}" data-id="shelf-${v}">${t(`shop.${v}`)}</button>`).join('');
    return `<h2>${t('menu.shop')}</h2><p class="purse">${coins(c.coins)} <small>${t('shop.note')}</small></p><div class="tabs" role="tablist">${tabs}</div>
      <div class="decks ${shelf}">${rows.map((r) => `<div class="deck">${r.join('')}</div>`).join('')}</div>${this.offer()}<nav class="list small">${this.item('back', 'menu.back')}</nav>`;
  }

  /** What is chosen, what it does, and the one button that really pays for it. */
  private offer(): string {
    const id = this.pick, c = saved.career, shelf = this.shelf;
    if (!id) return `<div class="offer"><p>${t('shop.choose')}</p></div>`;
    let name: string, text = '', price: number | undefined, button: StringKey = 'shop.buy', done = '';
    if (shelf === 'skill') {
      const s = SKILLS.find((o) => o.id === id)!;
      [name, text, price] = [t(`skill.${s.id}`), t(`skill.${s.id}.text`), s.prices[levelOf(s.id)]];
      if (price === undefined) done = t('shop.full');
      else button = 'shop.train';
    } else {
      name = t(`${shelf}.${id}` as StringKey);
      const all = shelf === 'board' ? BOARDS : SHORTS;
      if ((c[shelf] || all[0].id) === id) done = t('shop.worn');
      else if (owns(shelf, id)) button = 'shop.wear';
      else price = all.find((o) => o.id === id)!.price;
    }
    const short = price === undefined ? 0 : Math.max(0, price - c.coins);
    if (short) text += `${text ? ' ' : ''}${t('shop.short', { n: number(short) })}`;
    return `<div class="offer"><div><b>${name}</b>${text ? `<p>${text}</p>` : ''}</div>${done ? `<span>${done}</span>` : `<button type="button" class="buy" data-act="buy" data-id="buy"${short ? ' aria-disabled="true"' : ''}>${t(button)}${price === undefined ? '' : coins(price)}</button>`}</div>`;
  }
  private buy(): void {
    const id = this.pick, done = this.shelf === 'skill' ? train(id as Skill['id']) : take(this.shelf, id);
    if (!done) return;
    if (this.shelf === 'skill') this.onTrain();
    save();
    this.render();
    // Everything is done with this one: back to where it was chosen.
    if (!this.root.querySelector('[data-id="buy"]')) this.root.querySelector<HTMLElement>(`[data-id="${this.shelf}-${id}"]`)?.focus({ preventScroll: true });
  }

  /** The card at the end of a mission. */
  private end(): string {
    const r = this.result!, m = r.plan, rival = m.goal === 'rival', i = MISSIONS.indexOf(m);
    const title = t(rival ? (r.stars ? 'end.won' : 'end.lost') : r.stars ? 'end.done' : 'end.failed');
    const fact = (key: StringKey, text: string) => `<div><dt>${t(key)}</dt><dd>${text}</dd></div>`;
    const facts = (rival || m.goal === 'points' ? '' : fact('end.result', amount(m, r.value))) + fact('end.points', number(r.points)) + fact('end.coins', `+${number(r.coins)}`);
    const next = r.stars && isOpen(i + 1) ? this.item('next', 'end.next') : '';
    return `<h2>${title}</h2>${stars(r.stars)}<dl>${facts}</dl>${r.stars < 3 ? `<p>${t('end.need')}: ${goalText(m, m.need[r.stars])}</p>` : ''}
      <nav class="list">${next}${this.item('again', 'end.again')}${this.item('all', 'end.missions')}${this.item('main', 'pause.main')}</nav>`;
  }

  private pause(): string {
    return `<h2>${t('pause.title')}</h2><nav class="list">${this.item('resume', 'pause.resume')}${this.item('restart', 'pause.restart')}${this.item('settings', 'menu.settings')}${this.item('controls', 'menu.controls')}${this.item('main', 'pause.main')}</nav>`;
  }

  private settingsPage(): string {
    const s = this.settings, q = s.quality();
    const choice = (name: string, value: string, options: [string, string][]) =>
      `<div class="choice" role="radiogroup">${options.map(([v, text]) => `<button type="button" role="radio" aria-checked="${v === value}" data-set="${name}" data-value="${v}" data-id="${name}-${v}">${text}</button>`).join('')}</div>`;
    const toggle = (name: string, on: boolean) => choice(name, on ? '1' : '0', [['1', t('set.on')], ['0', t('set.off')]]);
    const slider = (name: string, value: number, max: number) => `<input type="range" min="0" max="${max}" step="0.05" value="${value}" data-set="${name}" data-id="${name}" aria-label="${t(`set.${name}` as StringKey)}">`;
    const row = (key: StringKey, control: string, note = '') => `<div class="row"><div>${t(key)}${note ? `<small>${note}</small>` : ''}</div>${control}</div>`;
    const pages: Record<Tab, () => string> = {
      graphics: () => row('set.quality', choice('quality', q, QUALITIES.map((v) => [v, t(`set.${v}`)])), t(`set.${q}.note`))
        + this.cardRow(row, choice)
        + (s.card.reopen ? row('set.vsync', toggle('vsync', s.card.vsync), t(this.moved?.row === 'vsync' ? this.moved.text : s.card.vsync ? 'set.vsync.on' : 'set.vsync.off')) : '')
        + (document.fullscreenEnabled ? row('set.full', toggle('full', s.full.on)) : '')
        + row('set.blur', toggle('blur', s.comfort.motionBlur)) + row('set.drops', toggle('drops', s.comfort.lensDrops)) + row('set.fps', toggle('fps', this.fps)),
      sound: () => row('set.music', slider('music', s.volumes.music, 1)) + row('set.effects', slider('effects', s.volumes.effects, 1)) + row('set.voice', slider('voice', s.volumes.voice, 1))
        + row('set.speakers', choice('speakers', s.sound.speakers, [['headphones', t('set.headphones')], ['speakers', t('set.loud')]]), t('set.speakers.note')),
      game: () => row('menu.language', choice('language', language(), LANGUAGES.map((l) => [l.id, l.name]))) + row('set.crew', toggle('crew', s.crew.on)) + row('set.hints', toggle('hints', s.hud.tips)) + row('set.body', slider('body', s.camera.body, 1)) + row('set.shake', slider('shake', s.camera.shake, 1.5)),
    };
    const tabs = (['graphics', 'sound', 'game'] as const).map((v) => `<button type="button" role="tab" aria-selected="${v === this.tab}" data-tab="${v}" data-id="tab-${v}"${v === this.tab ? ' data-first' : ''}>${t(`menu.${v}`)}</button>`).join('');
    return `<h2>${t('menu.settings')}</h2><div class="tabs" role="tablist">${tabs}</div><div class="rows">${pages[this.tab]()}</div><nav class="list small">${this.item('back', 'menu.back')}</nav>`;
  }

  /** Which graphics card draws the game. A page alone cannot decide that: Windows or a new window can. */
  private cardRow(row: (key: StringKey, control: string, note?: string) => string, choice: (name: string, value: string, options: [string, string][]) => string): string {
    const c = this.settings.card, name = c.name.replace(/[<>&]/g, '');
    if (c.reopen) return row('set.card', choice('card', c.now, [['strong', t('set.strong')], ['saving', t('set.saving')]]), this.moved?.row === 'card' ? t(this.moved.text) : `${t('set.card.now', { n: name })} ${t(c.app ? 'set.card.again' : 'set.card.note')}`);
    const windows = /Windows/.test(navigator.userAgent) && c.now === 'saving';
    return row('set.card', windows ? `<div class="choice"><a href="ms-settings:display-advancedgraphics" data-id="card-link">${t('set.card.open')}</a></div>` : '', `${t('set.card.now', { n: name })}${windows ? ` ${t('set.card.how')}` : ''}`);
  }

  private controls(): string {
    const pad = (p: string) => (p.startsWith('pad.') ? t(p as StringKey) : p ? caps(p) : '');
    const part = ([title, rows]: (typeof KEYS)[number]) => `<table><thead><tr><th>${t(title)}</th><td>${t('keys.device')}</td><td>${t('keys.pad')}</td></tr></thead><tbody>${rows.map(([k, keys, p]) => `<tr><td>${t(k)}</td><td>${caps(keys)}</td><td>${pad(p)}</td></tr>`).join('')}</tbody></table>`;
    return `<h2>${t('menu.controls')}</h2><div class="keys">${KEYS.map(part).join('')}</div><nav class="list small">${this.item('back', 'menu.back')}</nav>`;
  }

  // ---- What the player does ----

  private click(target: Element): void {
    const b = target.closest<HTMLElement>('button');
    if (!b) return;
    this.onMove();
    const { act, tab, lang, set, value, mission, ware, shelf } = b.dataset;
    if (mission) {
      if (isOpen(Number(mission))) this.onMission(MISSIONS[Number(mission)]);
      return;
    }
    if (ware) {
      // Choosing only shows it; the button beside it buys.
      this.pick = value!;
      this.render();
      this.root.querySelector<HTMLElement>('[data-id="buy"]')?.focus({ preventScroll: true });
      return;
    }
    if (shelf) {
      this.shelf = shelf as Shelf;
      this.pick = '';
      this.onTry();
      this.render();
      return;
    }
    if (tab) {
      this.tab = tab as Tab;
      this.render();
    } else if (lang) this.apply('language', lang);
    else if (set) this.apply(set, value!);
    else if (act) this.act(act);
  }

  private act(act: string): void {
    if (act === 'back') this.back();
    else if (act === 'buy') this.buy();
    else if (act === 'settings' || act === 'controls' || act === 'missions' || act === 'shop') this.go([...this.stack, act]);
    else if (act === 'free') this.onStart(false);
    else if (act === 'restart' && this.unsaved()) this.go([...this.stack, 'confirm']);
    else if (act === 'next') this.onMission(MISSIONS[MISSIONS.indexOf(this.result!.plan) + 1]);
    else if (act === 'again') this.onMission(this.result!.plan);
    else if (act === 'all') this.onMain(true);
    else if (act === 'resume') this.onResume();
    else if (act === 'restart' || act === 'fresh') this.onRestart();
    else if (act === 'main') this.onMain();
  }

  private change(e: HTMLInputElement): void {
    if (e.type === 'range') this.apply(e.dataset.set!, e.value, false);
  }

  private async reopen(row: 'card' | 'vsync', plan: WindowPlan): Promise<void> {
    const c = this.settings.card;
    if ((plan.card === c.now && plan.vsync === c.vsync) || !c.reopen || this.moved?.text === 'set.card.wait') return;
    this.moved = { row, text: 'set.card.wait' };
    this.render();
    const done = await c.reopen(plan);
    // The program closes this window itself.
    if (done && c.app) return;
    this.moved = { row, text: done ? 'set.card.done' : 'set.card.failed' };
    this.render();
  }

  private apply(name: string, value: string, draw = true): void {
    const s = this.settings, on = value === '1';
    if (name === 'card' || name === 'vsync') {
      void this.reopen(name, name === 'card' ? { card: value as Card, vsync: s.card.vsync } : { card: s.card.now, vsync: on });
      return;
    }
    switch (name) {
      case 'music': s.volumes.music = Number(value); break;
      case 'effects': s.volumes.effects = Number(value); break;
      case 'voice': s.volumes.voice = Number(value); break;
      case 'speakers': s.sound.speakers = value === 'speakers' ? 'speakers' : 'headphones'; break;
      case 'body': s.camera.body = Number(value); break;
      case 'shake': s.camera.shake = Number(value); break;
      case 'blur': s.comfort.motionBlur = on; break;
      case 'drops': s.comfort.lensDrops = on; break;
      case 'hints': s.hud.tips = on; break;
      case 'crew': s.crew.on = on; break;
      case 'fps': s.showFps((this.fps = on)); break;
      case 'full': s.full.set(on); break;
      case 'quality': s.setQuality(value as Quality); break;
      case 'language': setLanguage(value as Language); break;
    }
    saved.settings[name] = value;
    save();
    if (draw && name !== 'language') this.render();
  }

  private restore(): void {
    setLanguage(language());
    for (const [name, value] of Object.entries(saved.settings)) {
      // A quality named in the address wins over the stored one.
      if (name === 'quality' && (this.settings.quality() !== 'auto' || !QUALITIES.includes(value as Quality))) continue;
      if (name === 'language' && !LANGUAGES.some((l) => l.id === value)) continue;
      this.apply(name, String(value), false);
    }
  }

  private key(e: KeyboardEvent): void {
    if (!this.open || e.ctrlKey || e.altKey || e.metaKey) return;
    const move = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' }[e.code];
    if (e.code === 'Escape' && !e.repeat) this.back();
    else if (move && this.move(move)) e.preventDefault();
  }

  /** Moves the focus; returns whether the key was used. */
  private move(way: string): boolean {
    const all = [...this.root.querySelectorAll<HTMLElement>('button, input, a')];
    const now = document.activeElement as HTMLElement | null, i = now ? all.indexOf(now) : -1;
    if (i < 0) {
      all[0]?.focus();
      return true;
    }
    const group = now!.closest('.choice, .tabs, .languages, .deck');
    if (way === 'left' || way === 'right') {
      if (now instanceof HTMLInputElement) return false; // the slider moves itself
      if (!group) return false;
      const inside = all.filter((e) => group.contains(e)), k = inside.indexOf(now!) + (way === 'right' ? 1 : -1);
      if (!inside[k]) return true;
      inside[k].focus();
      // Things with consequences wait for Enter.
      if (!group.matches('.languages, .deck') && !['card', 'vsync'].includes(inside[k].dataset.set ?? '') && !inside[k].matches('a')) inside[k].click();
      return true;
    }
    // Up and down step from row to row; in a row the chosen value comes first.
    const rows: HTMLElement[][] = [];
    for (const e of all) {
      const g = e.closest('.choice, .tabs, .languages, .deck'), last = rows.at(-1);
      if (g && last && last[0].closest('.choice, .tabs, .languages, .deck') === g) last.push(e);
      else rows.push([e]);
    }
    const r = rows.findIndex((x) => x.includes(now!)), next = rows[(r + (way === 'down' ? 1 : -1) + rows.length) % rows.length];
    // In a deck straight up and down.
    const column = now!.closest('.deck') && next[0].closest('.deck') ? next[rows[r].indexOf(now!)] : null;
    (column ?? next.find((e) => e.matches('[aria-checked=true], [aria-selected=true], [aria-pressed=true]')) ?? next[0]).focus();
    this.onMove();
    return true;
  }

  /** The gamepad has no key events, so it is asked every frame. */
  pad(seconds: number): void {
    const pad = this.open ? gamepad() : null;
    if (!pad) return;
    const down = (i: number) => !!pad.buttons[i]?.pressed, y = pad.axes[1] ?? 0, x = pad.axes[0] ?? 0;
    const now = down(0) ? 'ok' : down(1) ? 'back' : down(12) || y < -0.6 ? 'up' : down(13) || y > 0.6 ? 'down' : down(14) || x < -0.6 ? 'left' : down(15) || x > 0.6 ? 'right' : '';
    this.repeat -= seconds;
    if (now === this.held && (now === '' || now === 'ok' || now === 'back' || this.repeat > 0)) return;
    this.repeat = now === this.held ? 0.13 : 0.4;
    this.held = now;
    const at = document.activeElement as HTMLElement | null;
    if (now === 'ok') at?.click();
    else if (now === 'back') this.back();
    else if (now && !this.move(now) && at instanceof HTMLInputElement) {
      at.value = String(Number(at.value) + (now === 'right' ? 0.05 : -0.05));
      this.change(at);
    }
  }
}
