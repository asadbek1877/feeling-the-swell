import { gamepad, type InputState } from '../core/input';
import { clamp } from '../core/vec';
import type { Attempt } from '../game/career';
import { save, saved } from '../game/save';
import { COMBO_TIME, waveBonus, type Score, type TrickPart, type TrickResult } from '../game/score';
import { number, onLanguage, t, tKeys, type StringKey } from '../i18n';
import type { OceanSimulation, Vec3 } from '../ocean/oceanSimulation';
import type { Wave } from '../ocean/waveSpawner';
import type { PlayerController } from '../player/playerController';
import type { FallReason } from '../player/types';
import { el, setText } from './dom';
import { amount, goalText, missionName, stars } from './goal';

/** Where a point of the world is on the screen, 0..1 from the top left; `front` is false behind the camera. */
export type Project = (p: Vec3) => { x: number; y: number; front: boolean };

function partName(p: TrickPart): string {
  const name = t(`trick.${p.name}`, { n: number(p.n) });
  if (p.name === 'edge') return t('hud.edge', { n: number(p.n, 1) });
  return p.n > 1 && ['frontflip', 'backflip', 'boardSpin', 'boardFlip', 'shove'].includes(p.name) ? t('trick.double', { trick: name.toLowerCase() }) : name;
}

/** One key in the strip at the bottom: what it does now, and how often it is shown until the player knows it. */
interface Move {
  id: string;
  keys: string;
  pad: string;
  label: StringKey;
  held: (c: InputState) => boolean;
  uses: number;
}
type Place = 'water' | 'wave' | 'air' | 'none';

const move = (id: string, keys: string, pad: string, label: StringKey, uses: number, held: Move['held']): Move => ({ id, keys, pad, label, uses, held });
/** `side` 1: the wall of the wave stands on the left. */
function movesFor(place: Place, side: number): Move[] {
  const up = side > 0 ? 'A' : 'D', down = side > 0 ? 'D' : 'A', towards = (c: InputState) => c.moveX * -side;
  switch (place) {
    case 'water': return [
      move('turn', 'A D', '← →', 'move.turn', 6, (c) => Math.abs(c.moveX) > 0.5),
      move('fast', 'Shift', 'RT', 'move.fast', 4, (c) => c.sprint),
      move('jump', 'Space', 'A', 'move.jump', 8, (c) => c.action),
    ];
    case 'wave': return [
      move('climb', up, side > 0 ? '←' : '→', 'move.climb', 5, (c) => towards(c) > 0.5),
      move('drop', down, side > 0 ? '→' : '←', 'move.drop', 4, (c) => towards(c) < -0.5),
      move('slow', 'S', '↓', 'move.slow', 4, (c) => c.moveY < -0.5),
      move('jump', 'Space', 'A', 'move.jump', 8, (c) => c.action),
    ];
    case 'air': return [
      move('spin', 'A D', '← →', 'move.spin', 7, (c) => Math.abs(c.moveX) > 0.5),
      move('flip', 'W S', '↑ ↓', 'move.flip', 6, (c) => Math.abs(c.moveY) > 0.5),
      move('grab', 'E', 'X', 'move.grab', 5, (c) => c.grab),
      move('board', 'Q', 'Y', 'move.board', 7, (c) => c.board),
    ];
    default: return [];
  }
}

/** Waves from this height on are announced from afar. */
const BIG = 6.5;

/**
 * Points, combo, the keys that matter right now, the way to the best wave and
 * what was just done. Everything appears when it helps and goes when it is known.
 */
export class GameHud {
  private readonly root = el(document.body, '<div id="hud"></div>');
  private readonly score = el(this.root, '<div id="score" class="fades"><b></b><div><i></i><u><s></s></u></div></div>');
  private readonly marker = el(this.root, '<div id="marker" class="fades gone"><svg viewBox="-12 -12 24 24"><path d="M-8 -5L0 5L8 -5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg><b></b><span></span></div>');
  private readonly trick = el(this.root, '<div id="trick" class="gone"></div>');
  private readonly goal = el(this.root, '<div id="goal" class="gone"><b></b><span></span><div></div><p></p></div>');
  private readonly tag = el(this.root, '<div id="tag" class="fades gone"></div>');
  private readonly now = el(this.root, '<div id="now" class="fades gone"></div>');
  private readonly foot = el(this.root, '<div id="foot"><div id="prompt" class="fades gone"></div><div id="moves" class="fades gone"></div></div>');
  private readonly prompt = this.foot.children[0];
  private readonly strip = this.foot.children[1];
  private readonly learned: Record<string, number> = saved.learned;
  private readonly arrow: Element;
  private trickLeft = 0;
  private slow = 0;
  private hint = '';
  private moves: Move[] = [];
  private stripKey = '';
  private held = new Set<string>();
  private place: Place = 'none';
  /** Seconds the player has been where the keys mean what the strip says. */
  private since = 0;
  private target: { wave: Wave; big: boolean } | null = null;
  private look = 0;
  /** Seconds the tip about big waves has been on the screen. */
  private told = 0;
  /** A wave that comes for the player across the others. */
  threat: Wave | null = null;
  private warned: Wave | null = null;
  private readonly warning = el(this.root, '<div id="warning" class="fades gone"><svg viewBox="-12 -12 24 24"><path d="M5 -8L-5 0L5 8" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg><b></b></div>');
  private warnLeft = 0;
  /** The way into a barrel: a ring over the place where the wave opens. */
  private readonly door = el(this.root, '<div id="door" class="fades gone"><svg viewBox="-24 -24 48 48"><path class="ring" d="M-15 13A20 20 0 1 1 17 10" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M-13 8A15 15 0 0 1 9 -12Q4 -4 13 1" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg><b></b></div>');
  private tube: { wave: Wave; side: -1 | 1 } | null = null;
  private seek = 0;
  /** The player may switch the tips off. */
  tips = true;

  constructor() {
    this.arrow = this.marker.querySelector('svg')!;
    onLanguage(() => {
      this.hint = this.stripKey = '';
    });
  }

  set visible(on: boolean) {
    this.root.classList.toggle('off', !on);
  }

  private times(what: string): number {
    return this.learned[what] ?? 0;
  }
  /** Marks a move as done; after a few times its tip is not shown any more. */
  learn(what: string): void {
    this.learned[what] = this.times(what) + 1;
  }

  showTrick(r: TrickResult): void {
    const landed = r.quality === 'perfect' || r.quality === 'clean' || r.quality === 'sketchy';
    const quality = landed ? `<em>${t(`land.${r.quality as 'perfect'}`)}</em>` : '';
    this.pop(r.quality, `<b>${r.parts.map(partName).join(' <i>+</i> ')}</b><span>${quality}+${number(r.points)}${r.combo > 1 ? ` <strong>×${r.combo}</strong>` : ''}</span>`, r.quality === 'turn' ? 1.1 : 1.9);
    // The number jumps with every trick that keeps the combo alive.
    this.score.classList.remove('beat');
    void this.score.offsetWidth;
    this.score.classList.add('beat');
    if (r.combo >= 4) this.learn('combo');
  }
  /** The mission at hand: time, goal, stars, and how the rival is doing. */
  showGoal(a: Attempt | null, rival: { points: number; head: Vec3 } | null, project: Project): void {
    this.goal.classList.toggle('gone', !a);
    this.tag.classList.toggle('gone', !a || !rival);
    if (!a) return;
    const [time, text, medal, other] = this.goal.children as unknown as HTMLElement[], m = a.plan, left = Math.ceil(a.left);
    setText(time, `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`);
    time.classList.toggle('last', left <= 10);
    setText(text, goalText(m, a.next));
    const state = `${a.stars}${m.goal === 'rival' || m.goal === 'points' ? '' : amount(m, a.value)}`;
    if (medal.dataset.state !== state) {
      medal.dataset.state = state;
      medal.innerHTML = `${stars(a.stars)}${m.goal === 'rival' || m.goal === 'points' ? '' : `<em>${amount(m, a.value)}</em>`}`;
    }
    setText(other, rival ? `${t('hud.rival')} ${number(Math.round(rival.points / 10) * 10)}` : '');
    if (!rival) return;
    const at = project(rival.head), seen = at.front && at.x > 0.02 && at.x < 0.98 && at.y > 0.04 && at.y < 0.95;
    this.tag.classList.toggle('gone', !seen);
    setText(this.tag, t('hud.rival'));
    if (seen) this.tag.style.transform = `translate(${(at.x * innerWidth).toFixed(1)}px, ${(at.y * innerHeight).toFixed(1)}px) translate(-50%, -100%)`;
  }
  showStart(a: Attempt): void {
    this.pop('start', `<b>${missionName(a.plan)}</b><span>${goalText(a.plan, a.plan.need[0])}</span>`, 3);
  }
  showFall(reason: FallReason): void {
    this.pop('fall', `<b>${t(`fall.${reason}`)}</b>`, 1.5);
  }
  showRecord(text: string): void {
    this.pop('record', `<b>${t('hud.record')}</b><span>${text}</span>`, 2.2);
  }
  private pop(kind: string, html: string, seconds: number): void {
    this.trick.className = kind;
    this.trick.innerHTML = html;
    this.trickLeft = seconds;
    // Restart the animation.
    this.trick.style.animation = 'none';
    void this.trick.offsetWidth;
    this.trick.style.animation = '';
  }

  update(player: PlayerController, score: Score, sea: OceanSimulation, keys: InputState, project: Project, dt: number): void {
    this.trickLeft -= dt;
    this.trick.classList.toggle('gone', this.trickLeft <= 0);
    this.warn(player, sea, project, dt);
    this.point(player, sea, project, dt);
    this.showDoor(player, sea, project, dt);
    this.showMoves(player, keys, dt);
    // Words need not change faster than they can be read.
    if ((this.slow -= dt) > 0) return;
    this.slow = 0.1;

    const [points, row] = this.score.children as unknown as HTMLElement[];
    this.score.classList.toggle('gone', !score.total);
    setText(points, number(score.total));
    row.classList.toggle('gone', score.combo < 2);
    setText(row.children[0], `×${score.combo}`);
    row.classList.toggle('ending', score.comboLeft < 3);
    (row.children[1].firstElementChild as HTMLElement).style.transform = `scaleX(${(score.comboLeft / COMBO_TIME).toFixed(3)})`;

    this.showNow(player, score);
    const hint = this.tips ? this.pickHint(player, score, 0.1) : '';
    if (hint !== this.hint) {
      this.hint = hint;
      if (hint) this.prompt.innerHTML = hint;
      this.prompt.classList.toggle('gone', !hint);
    }
  }

  /** What is being done this very moment: time in the barrel, or the trick as it grows in the air. */
  private showNow(p: PlayerController, score: Score): void {
    let text = '';
    if (p.inBarrel && p.barrelTime > 0.25) text = t('hud.barrel', { n: number(p.barrelTime, 1) });
    else if (score.edge > 0.8) text = t('hud.edge', { n: number(score.edge, 1) });
    else if (p.mode === 'air') text = p.trickNow().map(partName).join(' + ');
    this.now.classList.toggle('gone', !text || (this.trickLeft > 0 && !p.inBarrel));
    if (text) setText(this.now, text);
  }

  // ---- Keys ----

  private showMoves(p: PlayerController, keys: InputState, dt: number): void {
    const place: Place = p.mode === 'air' ? 'air' : p.mode === 'ride' ? (p.riding ? 'wave' : 'water') : p.mode === 'paddle' ? 'water' : 'none';
    if (place !== this.place) {
      this.place = place;
      this.since = 0;
      this.held.clear();
    }
    this.since += dt;
    const all = movesFor(place, p.side);
    // A key counts as used once per press, wherever it means the same.
    for (const m of all) {
      const on = m.held(keys);
      if (on && !this.held.has(m.id)) {
        this.held.add(m.id);
        this.learn(`key.${m.id}`);
      } else if (!on) this.held.delete(m.id);
    }
    // Passing over a wave takes a moment only: no new strip for that.
    const wait = place === 'wave' ? 0.6 : place === 'air' ? 0.05 : 0.35;
    const shown = this.tips && this.since > wait && (place !== 'air' || p.airTime + p.airLeft > 0.9) ? all.filter((m) => this.times(`key.${m.id}`) < m.uses) : [];
    const pad = !!gamepad(), id = shown.map((m) => m.id + m.keys).join() + pad;
    this.strip.classList.toggle('gone', !shown.length);
    if (shown.length && id !== this.stripKey) {
      this.stripKey = id;
      this.moves = shown;
      this.strip.innerHTML = shown.map((m) => `<span>${(pad ? m.pad : m.keys).split(' ').map((k) => `<kbd>${k}</kbd>`).join('')}${t(m.label)}</span>`).join('');
    }
    this.moves.forEach((m, i) => this.strip.children[i]?.classList.toggle('on', this.held.has(m.id)));
  }

  // ---- The way to the next wave ----

  /** The wave worth riding to: a big one from afar; for somebody who waits, simply the next. */
  private choose(p: PlayerController, sea: OceanSimulation): { wave: Wave; big: boolean } | null {
    const at = p.pose.position, near = p.coming;
    let best: Wave | null = null, most = 0;
    for (const s of sea.waves.states) {
      const w = s.wave;
      if (s.amp < BIG || s.amp < w.height * 0.6 || w === p.riding) continue;
      const dx = at.x - s.x, dz = at.z - s.z, ahead = dx * w.dirX + dz * w.dirZ, aside = Math.max(0, Math.abs(dx * w.dirZ - dz * w.dirX) - w.halfWidth * 0.6);
      if (ahead < 25 || ahead > 420 || aside > 200 || (s.since > 0 && w.breakTime + s.since > w.spent - 12)) continue;
      const worth = s.amp - ahead / 90 - aside / 40 + (w === this.target?.wave ? 1.5 : 0);
      if (worth > most) {
        most = worth;
        best = w;
      }
    }
    if (best) return { wave: best, big: true };
    return near && near.height > 1.6 && p.speed < 8 && near.eta > 0.8 && near.eta < 20 ? { wave: near.wave, big: false } : null;
  }

  /** Says from which side a wave comes across, as long as there is time to do something about it. */
  private warn(player: PlayerController, sea: OceanSimulation, project: Project, dt: number): void {
    const w = this.threat, s = w && sea.waves.states.find((o) => o.wave === w), p = player.pose.position;
    this.warnLeft -= dt;
    if (w && s && w !== this.warned) {
      const eta = ((p.x - s.x) * w.dirX + (p.z - s.z) * w.dirZ) / w.speed;
      if (s.amp > 0.35 * w.height && eta < 9 && eta > 1.2) {
        this.warned = w;
        this.warnLeft = Math.min(4.2, eta);
      }
    }
    const on = this.warnLeft > 0 && !!w && w === this.warned;
    this.warning.classList.toggle('gone', !on);
    if (!on) return;
    // Seen from the camera, so that left is left on the screen.
    const a = project({ x: p.x, y: p.y + 1, z: p.z }), b = project({ x: p.x - w.dirX * 3, y: p.y + 1, z: p.z - w.dirZ * 3 }), left = b.front ? b.x < a.x : b.x > a.x;
    this.warning.classList.toggle('right', !left);
    setText(this.warning.children[1], t(left ? 'hud.fromLeft' : 'hud.fromRight'));
  }

  /** The wave that opens near the player: the one being ridden, or the nearest hollow one that is breaking. */
  private findTube(p: PlayerController, sea: OceanSimulation): { wave: Wave; side: -1 | 1 } | null {
    const at = p.pose.position;
    if (p.mode !== 'ride' || p.inBarrel) return null;
    if (p.riding) {
      const s = p.surface;
      return s.wave && s.wave.wave === p.riding && p.riding.variant > 0 && s.height > 2.2 && s.breakDistance > 0.7 && s.breakDistance < 9 && p.rideTime > 0.8 ? { wave: p.riding, side: p.side } : null;
    }
    let best: { wave: Wave; side: -1 | 1 } | null = null, nearest = 105;
    for (const s of sea.waves.states) {
      const w = s.wave;
      if (w.variant === 0 || s.amp < 2.6 || s.since < -0.6 || w.breakTime + s.since > w.spent - 6) continue;
      const dx = at.x - s.x, dz = at.z - s.z, ahead = dx * w.dirX + dz * w.dirZ;
      // Only for somebody in front of it, with time left to get there.
      if (ahead < 8 || ahead > 90) continue;
      const along = dx * w.dirZ - dz * w.dirX - w.peak;
      for (const side of [-1, 1] as const) {
        const place = side * Math.max(0, (side > 0 ? w.peelRight : w.peelLeft) * s.since), far = Math.hypot(ahead, along - place);
        if (far < nearest && (along - place) * side > -4) {
          nearest = far;
          best = { wave: w, side };
        }
      }
    }
    return best;
  }

  /** Shows where the wave can be ridden through, and what to do to get in. */
  private showDoor(player: PlayerController, sea: OceanSimulation, project: Project, dt: number): void {
    if ((this.seek -= dt) <= 0) {
      this.seek = 0.25;
      this.tube = this.tips ? this.findTube(player, sea) : null;
    }
    const w = this.tube?.wave, s = w && sea.waves.states.find((o) => o.wave === w);
    if (!w || !s) return void this.door.classList.add('gone');
    const side = this.tube!.side, r = sea.restOn(s, w.peak + side * (Math.max(0, (side > 0 ? w.peelRight : w.peelLeft) * s.since) - 0.35 * s.amp), 1.05), at = sea.displace(r.x, r.z);
    const q = player.pose.position;
    // On the wave the barrel comes from behind: the ring is at the shoulder of the rider, on that side.
    const on = project(player.riding ? { x: q.x - w.dirZ * side * 3.4 - w.dirX * 1.2, y: q.y + 2.3, z: q.z + w.dirX * side * 3.4 - w.dirZ * 1.2 }
      : { x: at.x + w.dirX * 0.25 * s.amp, y: at.y + 0.42 * s.amp, z: at.z + w.dirZ * 0.25 * s.amp });
    const x = clamp(on.x, 0.06, 0.94), y = clamp(on.y, 0.16, 0.74), seen = on.front && Math.abs(on.x - 0.5) < 0.9 && !player.inBarrel;
    this.door.classList.toggle('gone', !seen || (this.trickLeft > 0 && y < 0.4));
    if (!seen) return;
    const far = Math.hypot(at.x - player.pose.position.x, at.z - player.pose.position.z), size = player.riding ? 1 : clamp(34 / Math.max(far, 1), 0.62, 1.5);
    this.door.style.transform = `translate(${(x * innerWidth).toFixed(1)}px, ${(y * innerHeight).toFixed(1)}px) translate(-50%, -50%) scale(${size.toFixed(3)})`;
    this.door.classList.toggle('near', !!player.riding);
    const pad = !!gamepad(), html = player.riding && this.times('barrel') < 12 ? `<kbd>${pad ? '↓' : 'S'}</kbd>${t('hud.intoTube')}` : t('hud.tube');
    if (this.doorText !== html) this.door.children[1].innerHTML = this.doorText = html;
  }
  private doorText = '';

  /** Over the crest when it is in view, at the edge of the screen when it is not. */
  private point(player: PlayerController, sea: OceanSimulation, project: Project, dt: number): void {
    if ((this.look -= dt) <= 0) {
      this.look = 0.4;
      this.target = player.mode === 'wipeout' || player.mode === 'dive' || player.rideFrame ? null : this.choose(player, sea);
    }
    const w = this.target?.wave, s = w && sea.waves.states.find((o) => o.wave === w), p = player.pose.position;
    this.marker.classList.toggle('gone', !s);
    if (!s || !w) return;
    // The point of the crest that is nearest to the player.
    const along = clamp((p.x - s.x) * w.dirZ - (p.z - s.z) * w.dirX, -0.7 * w.halfWidth, 0.7 * w.halfWidth);
    const at = project({ x: s.x + w.dirZ * along, y: s.amp * 0.72 + 1.5, z: s.z - w.dirX * along });
    let x = at.x, y = at.y, turn = 0;
    if (!(at.front && x > 0.06 && x < 0.94 && y > 0.05 && y < 0.8)) {
      // Behind: at the side it comes from.
      const side = (at.front ? x : 1 - x) < 0.5 ? -1 : 1;
      if (at.front) {
        x = clamp(x, 0.06, 0.94);
        y = clamp(y, 0.12, 0.7);
      } else {
        x = 0.5 + side * 0.44;
        y = 0.45;
      }
      turn = x < 0.1 ? 90 : x > 0.9 ? -90 : 0;
    }
    this.marker.style.transform = `translate(${(x * innerWidth).toFixed(1)}px, ${(y * innerHeight).toFixed(1)}px) translate(-50%, -100%)`;
    this.arrow.setAttribute('style', `rotate: ${turn}deg`);
    this.marker.classList.toggle('big', this.target!.big);
    // The words of a trick come first.
    this.marker.classList.toggle('quiet', this.trickLeft > 0 && y < 0.4);
    const bonus = Math.round((waveBonus(s.amp) - 1) * 10) * 10;
    setText(this.marker.children[1], t('hud.metres', { n: number(s.amp) }));
    setText(this.marker.children[2], bonus >= 30 ? t('hud.bonus', { n: bonus }) : '');
  }

  // ---- Tips ----

  private pickHint(p: PlayerController, score: Score, dt: number): string {
    const s = p.surface, w = s.wave, known = (k: string, times: number) => this.times(k) >= times;
    if (p.current > 0.3) return t('edge.current');
    if (p.inBarrel) return known('barrel', 3) ? '' : tKeys('tip.inBarrel');
    const v = p.pose.velocity;
    if (p.mode === 'ride' && !p.riding && w && s.height > 1.8 && s.xi > 0.25 && s.xi < 2.2 && v.x * w.wave.dirX + v.z * w.wave.dirZ < -2 && !known('over', 5)) return tKeys('tip.now');
    if (score.combo > 1 && score.comboLeft < 3.2 && !known('combo', 4) && p.mode === 'ride') return t('tip.combo');
    if (p.riding && w) {
      if (p.rideTime < 1) return '';
      if (w.wave.variant > 0 && s.height > 2.4 && s.breakDistance > 0.7 && s.breakDistance < 6 && known('takeoff', 2) && !known('barrel', 3)) return tKeys('tip.barrel');
      if (!known('launch', 2)) return tKeys('tip.jump');
      return '';
    }
    if (p.mode === 'air') {
      if (p.airLeft < 0.5 || known('boardTrick', 3) || !known('key.board', 2)) return '';
      return tKeys('tip.board');
    }
    if (p.mode !== 'ride' && p.mode !== 'paddle') return '';
    const wave = p.coming;
    if (wave && wave.breaking && wave.height > 3 && wave.eta > 0 && wave.eta < 3.5 && p.speed < 8 && !known('dive', 1)) return tKeys('tip.dive');
    if (!known('over', 1)) return tKeys('tip.go');
    if (!known('takeoff', 1) && known('over', 3)) return t('tip.wave');
    if (this.target?.big && !known('big', 1) && known('over', 2)) {
      if ((this.told += dt) > 7) {
        this.learn('big');
        save();
      }
      return t('tip.big');
    }
    return '';
  }
}

export type { StringKey };
