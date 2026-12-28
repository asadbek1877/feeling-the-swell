import { exported } from '../game/save';

export type Card = 'strong' | 'saving';
/** How the window of the game was started; both can only be chosen from outside the page. */
export interface WindowPlan {
  card: Card;
  /** Off: the game may draw more frames than the screen shows. */
  vsync: boolean;
}

/** "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Laptop GPU (0x...) Direct3D11 ...)" -> "NVIDIA GeForce RTX 3060 Laptop GPU" */
export function cardName(renderer: string): string {
  const inner = /^ANGLE \([^,]+, (.+)\)$/.exec(renderer)?.[1] ?? renderer;
  return inner.replace(/^ANGLE Metal Renderer: /, '').replace(/ \(0x.*$| Direct3D.*$|, .*$/g, '').replace(/\((R|TM)\)/g, '').trim();
}

/** Asks the program that serves the game on this computer how it opened this window; anywhere else nobody answers. */
export async function windowPlan(): Promise<(WindowPlan & { app: boolean }) | null> {
  if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return null;
  try {
    const r = await fetch('/__card');
    if (!r.ok) return null;
    const a = (await r.json()) as { ok: boolean; app?: boolean; card?: Card; vsync?: boolean };
    // The development server does not know its windows: they carry it in their address.
    const own = new URLSearchParams(location.search);
    return a.ok ? { app: !!a.app, card: a.card ?? (own.get('card') === 'strong' ? 'strong' : 'saving'), vsync: a.vsync ?? own.get('vsync') !== '0' } : null;
  } catch {
    return null;
  }
}

/** Opens the game again in a window started the wanted way. */
export async function reopen(plan: WindowPlan): Promise<boolean> {
  try {
    const r = await fetch('/__card', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ card: plan.card, vsync: plan.vsync, save: exported() }) });
    return r.ok;
  } catch {
    return false;
  }
}
