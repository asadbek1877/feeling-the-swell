import { en, ru, type StringKey } from './strings';

export type Language = 'en' | 'ru';
export const LANGUAGES: { id: Language; name: string }[] = [{ id: 'en', name: 'English' }, { id: 'ru', name: 'Русский' }];
const TABLES: Record<Language, Record<StringKey, string>> = { en, ru };

let current: Language = typeof navigator !== 'undefined' && /^(ru|uz|kk|ky|tg|be|uk)\b/i.test(navigator.language) ? 'ru' : 'en';
const listeners: (() => void)[] = [];

export const language = (): Language => current;
export function setLanguage(l: Language): void {
  current = l;
  document.documentElement.lang = l;
  for (const f of listeners) f();
}
export const onLanguage = (f: () => void) => listeners.push(f);

/** The text for `key`, with its `{places}` filled in. */
export function t(key: StringKey, values: Record<string, string | number> = {}): string {
  return TABLES[current][key].replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''));
}
/** The same as HTML, with `[Key]` drawn as key caps. */
export const tKeys = (key: StringKey, values: Record<string, string | number> = {}) => t(key, values).replace(/\[([^\]]+)\]/g, '<kbd>$1</kbd>');
export const number = (n: number, digits = 0) => n.toLocaleString(current === 'ru' ? 'ru-RU' : 'en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
export type { StringKey };
