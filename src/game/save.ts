/** What stays in the player's browser: settings, records and the game to continue. */
const STORE = 'feeling-the-swell';
/** Name of the game until 28 December 2026: its saves are taken over. */
const OLD_STORE = 'overcrest';

export interface Records {
  score: number;
  /** Seconds in the air and metres on one wave. */
  air: number;
  ride: number;
}
export interface SavedGame {
  score: number;
  x: number;
  z: number;
  time: number;
}
export interface Career {
  coins: number;
  /** Best result of each mission, 1..3, and defeats in a row against the rival. */
  stars: Record<string, number>;
  losses: Record<string, number>;
  owned: string[];
  board: string;
  shorts: string;
  /** Trained levels of the surfer. */
  skills: Record<string, number>;
}
interface Stored {
  career: Career;
  settings: Record<string, string | number | boolean>;
  records: Records;
  game: SavedGame | null;
  /** How often each move was done; tips stop when it is known. */
  learned: Record<string, number>;
}

const empty = (): Stored => ({ career: { coins: 0, stars: {}, losses: {}, owned: [], board: '', shorts: '', skills: {} }, settings: {}, records: { score: 0, air: 0, ride: 0 }, game: null, learned: {} });

/** The stored text; a save made under an earlier name of the game is taken over. */
function stored(): string {
  const mine = localStorage.getItem(STORE) ?? localStorage.getItem(OLD_STORE);
  if (mine) return mine;
  for (let i = 0; i < localStorage.length; i++) {
    const text = localStorage.getItem(localStorage.key(i)!) ?? '';
    if (/^\{"settings":\{.*"records":\{"score":/.test(text)) return text;
  }
  return '{}';
}

function read(text: string): Stored {
  try {
    const all = JSON.parse(text) as Partial<Stored>;
    const base = empty(), g = all.game;
    const whole = g && [g.score, g.x, g.z, g.time].every(Number.isFinite) ? g : null;
    const career = { ...base.career, ...all.career };
    if (!Number.isFinite(career.coins)) career.coins = 0;
    if (!Array.isArray(career.owned)) career.owned = [];
    if (!career.skills || typeof career.skills !== 'object') career.skills = {};
    for (const k of Object.keys(career.skills)) if (!Number.isInteger(career.skills[k]) || career.skills[k] < 0) career.skills[k] = 0;
    return { career, settings: { ...base.settings, ...all.settings }, records: { ...base.records, ...all.records }, game: whole, learned: { ...all.learned } };
  } catch {
    return empty();
  }
}

/** How far somebody has got; tells which of two saves is worth more. */
function worth(s: Stored): number {
  const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + (Number(b) || 0), 0);
  return 1000 * sum(s.career.stars) + 500 * (s.career.owned.length + sum(s.career.skills)) + s.career.coins + s.records.score / 1000;
}
/** The save as text for an address. */
export const exported = () => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(saved)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** A window opened on another graphics card gets the save along; whichever got further is kept. */
function begun(): Stored {
  let text = '{}';
  try {
    text = stored();
  } catch {
    // Private windows may refuse.
  }
  const mine = read(text), given = /^#save=([\w-]+)$/.exec(globalThis.location?.hash ?? '')?.[1];
  if (!given) return mine;
  history.replaceState(null, '', location.pathname);
  try {
    const other = read(new TextDecoder().decode(Uint8Array.from(atob(given.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))));
    return worth(other) > worth(mine) ? other : mine;
  } catch {
    return mine;
  }
}

export const saved = begun();

export function save(): void {
  try {
    localStorage.setItem(STORE, JSON.stringify(saved));
  } catch {
    // Private windows may refuse; everything then lasts until the page is closed.
  }
}
