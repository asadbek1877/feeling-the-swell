export interface InputState {
  /** -1..1, right positive */
  moveX: number;
  /** -1..1, forward positive */
  moveY: number;
  lookX: number;
  lookY: number;
  up: number;
  boost: boolean;
  pump: boolean;
  kick: boolean;
  hold: boolean;
}

const DEADZONE = 0.15;

export function applyDeadzone(v: number, zone = DEADZONE): number {
  const a = Math.abs(v);
  return a <= zone ? 0 : (Math.sign(v) * (a - zone)) / (1 - zone);
}

const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

/** Merges keyboard, mouse drag and the first connected gamepad. */
export class Input {
  private readonly keys = new Set<string>();
  private readonly pressed = new Set<string>();
  private dragX = 0;
  private dragY = 0;
  private dragging = false;

  constructor(target: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      // Only typing into a field blocks the game keys, not a clicked checkbox.
      if (e.target instanceof HTMLInputElement && e.target.type !== 'checkbox') return;
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    // Without this a key held while switching tabs would stay stuck down.
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.dragging = false;
    });
    target.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      target.setPointerCapture(e.pointerId);
    });
    target.addEventListener('pointerup', () => (this.dragging = false));
    target.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      this.dragX += e.movementX;
      this.dragY += e.movementY;
    });
  }

  /** True once per physical key press. */
  consume(code: string): boolean {
    return this.pressed.delete(code);
  }

  /** Reads the current state. Mouse movement is returned once, then cleared. */
  sample(): InputState {
    const k = (code: string) => (this.keys.has(code) ? 1 : 0);
    const pad = navigator.getGamepads?.().find((p) => p?.connected) ?? null;
    const axis = (i: number) => applyDeadzone(pad?.axes[i] ?? 0);
    const state: InputState = {
      moveX: clamp1(k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft') + axis(0)),
      moveY: clamp1(k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown') - axis(1)),
      lookX: this.dragX * 0.003 + axis(2) * 0.04,
      lookY: this.dragY * 0.003 + axis(3) * 0.04,
      up: k('KeyE') - k('KeyQ'),
      pump: k('Space') === 1 || !!pad?.buttons[0]?.pressed,
      kick: k('KeyK') === 1 || !!pad?.buttons[3]?.pressed,
      hold: k('KeyL') === 1 || !!pad?.buttons[1]?.pressed,
      boost: k('ShiftLeft') === 1 || !!pad?.buttons[0]?.pressed,
    };
    this.dragX = 0;
    this.dragY = 0;
    return state;
  }
}
