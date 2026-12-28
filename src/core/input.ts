export interface InputState {
  /** -1..1, right positive */
  moveX: number;
  /** -1..1, forward positive */
  moveY: number;
  sprint: boolean;
  /** Jump. */
  action: boolean;
  /** Dive, or tuck. */
  crouch: boolean;
  grab: boolean;
  board: boolean;
  /** Dragging with the mouse; only the free camera of the debug panel uses it. */
  lookX: number;
  lookY: number;
}

const DEADZONE = 0.15;

export function applyDeadzone(v: number, zone = DEADZONE): number {
  const a = Math.abs(v);
  return a <= zone ? 0 : (Math.sign(v) * (a - zone)) / (1 - zone);
}

/** A page inside another one may be forbidden to look for gamepads. */
export function gamepad(): Gamepad | null {
  try {
    return navigator.getGamepads().find((p) => p?.connected) ?? null;
  } catch {
    return null;
  }
}
const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

/** Merges keyboard and the first connected gamepad. The mouse belongs to the menus. */
export class Input {
  private readonly keys = new Set<string>();
  private readonly pressed = new Set<string>();
  private turnX = 0;
  private turnY = 0;
  private dragging = false;
  private padBefore: boolean[] = [];

  constructor(target: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      // Only typing into a field blocks the game keys, not a clicked checkbox.
      if (e.target instanceof HTMLInputElement && e.target.type !== 'checkbox') return;
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
      if (e.code === 'Space' || e.code === 'F1' || e.code.startsWith('Arrow')) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    // Without this a key held while switching tabs would stay stuck down.
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.dragging = false;
    });
    target.addEventListener('pointerdown', () => (this.dragging = true));
    window.addEventListener('pointerup', () => (this.dragging = false));
    window.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      this.turnX += e.movementX;
      this.turnY += e.movementY;
    });
  }

  /** Forgets held and pressed keys, so that nothing pressed in a menu reaches the game. */
  clear(): void {
    this.keys.clear();
    this.pressed.clear();
  }

  /** True once per press of a gamepad button. */
  consumePad(i: number): boolean {
    const pad = gamepad();
    const down = !!pad?.buttons[i]?.pressed, before = this.padBefore[i];
    this.padBefore[i] = down;
    return down && !before;
  }

  /** True once per physical key press. */
  consume(code: string): boolean {
    return this.pressed.delete(code);
  }

  /** Reads the current state. */
  sample(): InputState {
    const k = (code: string) => (this.keys.has(code) ? 1 : 0);
    const pad = gamepad();
    const axis = (i: number) => applyDeadzone(pad?.axes[i] ?? 0);
    const button = (i: number) => !!pad?.buttons[i]?.pressed;
    const state: InputState = {
      moveX: clamp1(k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft') + axis(0) + (button(15) ? 1 : 0) - (button(14) ? 1 : 0)),
      moveY: clamp1(k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown') - axis(1) + (button(12) ? 1 : 0) - (button(13) ? 1 : 0)),
      sprint: k('ShiftLeft') + k('ShiftRight') > 0 || button(7) || button(5),
      action: k('Space') === 1 || button(0),
      crouch: k('KeyC') === 1 || button(1),
      grab: k('KeyE') === 1 || button(2),
      board: k('KeyQ') === 1 || button(3),
      lookX: this.turnX * 0.0024,
      lookY: this.turnY * 0.0024,
    };
    this.turnX = this.turnY = 0;
    return state;
  }
}
