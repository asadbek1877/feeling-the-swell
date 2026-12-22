import { COMBO_TIME, qualityName, type Score, type TrickResult } from '../game/score';
import type { SurferController } from '../surfer/controller';

const KEYS: [string, string][] = [
  ['D', "to'lqin tepasiga — labdan uchasiz"],
  ['A', "pastga — tezlik yig'asiz"],
  ['W / S', 'oldinga / orqaga, barrel ichiga'],
  ['Space', "bosib turing, tepada qo'yib yuboring — balandroq uchasiz"],
];
const AIR_KEYS: [string, string][] = [
  ['A / D', 'aylanish'],
  ['W / S', 'salto'],
  ['Space', "taxtani ushlash (yo'nalish bilan — 4 xil)"],
  ['K', 'taxtani oyoq ostida aylantirish'],
  ['L', "taxtani qo'lda ushlab turish"],
];
const rows = (list: [string, string][]) => list.map(([k, v]) => `<div><kbd>${k}</kbd><span>${v}</span></div>`).join('');

const el = (id: string, html = '') => {
  const e = document.createElement('div');
  e.id = id;
  e.innerHTML = html;
  document.body.append(e);
  return e;
};

/** Score, trick names, hints for the first ride and the title screen. */
export class Hud {
  private readonly title = el(
    'title',
    `<h1>Ko'k Devor</h1>
     <div class="keys"><section><h2>Suvda</h2>${rows(KEYS)}</section><section><h2>Havoda</h2>${rows(AIR_KEYS)}</section></div>
     <p class="go">Boshlash uchun istalgan tugmani bosing</p>
     <p class="more">Strelkalar ham ishlaydi · R qayta boshlash · P pauza · M ovozni o'chirish · H yordam</p>`,
  );
  private readonly score = el('score', '<b></b><i></i><u></u>');
  private readonly trick = el('trick');
  private readonly hint = el('hint');
  private readonly fade = el('fade');
  private readonly speed = el('speed');
  private done = new Set<string>();
  private trickLeft = 0;

  constructor(private readonly visible: boolean) {
    for (const e of [this.title, this.score, this.trick, this.hint, this.speed]) e.hidden = !visible;
    this.title.hidden = true;
  }

  get titleOpen(): boolean {
    return !this.title.hidden;
  }

  showTitle(open: boolean): void {
    this.title.hidden = !open;
    this.score.hidden = this.speed.hidden = this.hint.hidden = open || !this.visible;
  }

  showTrick(r: TrickResult): void {
    this.trick.className = r.quality;
    this.trick.innerHTML = `<b>${r.name}</b><span>${qualityName(r.quality)} · +${r.points}${r.combo > 1 ? ` · ×${r.combo}` : ''}</span>`;
    this.trickLeft = 1.9;
    // Restart the pop-in animation.
    this.trick.style.animation = 'none';
    void this.trick.offsetWidth;
    this.trick.style.animation = '';
  }

  showFall(): void {
    this.trick.className = 'fall';
    this.trick.innerHTML = '<b>Yiqildingiz</b>';
    this.trickLeft = 1.4;
  }

  /** Marks a move as learned, so its hint is not shown again. */
  learned(what: 'launch' | 'trick' | 'board'): void {
    this.done.add(what);
  }

  update(s: SurferController, score: Score, dt: number, right: boolean): void {
    this.trickLeft -= dt;
    this.trick.style.opacity = this.trickLeft > 0 ? '1' : '0';
    this.fade.style.opacity = s.mode === 'recover' ? '1' : '0';
    if (!this.visible) return;
    const [total, combo, bar] = this.score.children as unknown as HTMLElement[];
    total.textContent = score.total.toLocaleString('ru-RU');
    combo.textContent = score.combo > 1 ? `×${score.combo}` : '';
    bar.style.width = `${(100 * score.comboLeft) / COMBO_TIME}%`;
    this.speed.textContent = `${(s.speed * 3.6).toFixed(0)} km/soat`;

    let hint = '';
    const up = right ? 'D' : 'A';
    if (s.mode === 'ride' && !this.done.has('launch')) hint = `<kbd>${up}</kbd> bosib turing — to'lqin tepasidan uchasiz`;
    else if (s.mode === 'air' && !this.done.has('trick')) hint = "Havoda <kbd>W</kbd> yoki <kbd>S</kbd> — salto, <kbd>A</kbd> yoki <kbd>D</kbd> — aylanish. Qo'nishdan oldin qo'yib yuboring";
    else if (s.mode === 'air' && !this.done.has('board')) hint = "Havoda <kbd>K</kbd> — taxtani aylantirish, <kbd>L</kbd> bosib turing — taxtani qo'lda ushlash";
    if (this.hint.innerHTML !== hint) this.hint.innerHTML = hint;
    this.hint.style.opacity = hint ? '1' : '0';
  }
}
