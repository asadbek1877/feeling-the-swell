import type { Goal, MissionPlan } from '../game/career';
import { number, t, type StringKey } from '../i18n';

const DIGITS: Partial<Record<Goal, number>> = { air: 1, edge: 1, barrel: 1 };
export const amount = (m: MissionPlan, n: number) => {
  const text = number(DIGITS[m.goal] ? Math.floor(n * 10) / 10 : n, DIGITS[m.goal] ?? 0);
  return DIGITS[m.goal] ? t('hud.seconds', { n: text }) : m.goal === 'combo' ? `×${text}` : text;
};
/** What to do for `n`: the goal of one, two or three stars. */
export const goalText = (m: MissionPlan, n: number) =>
  m.goal === 'rival' ? (n > 1 ? t('goal.rivalBy', { n: number(Math.round((n - 1) * 100)) }) : t('goal.rival')) : t(`goal.${m.goal}`, { n: amount(m, n) });
export const missionName = (m: MissionPlan) => t(`mission.${m.id}` as StringKey);

const STAR = '<svg viewBox="0 0 24 24"><path d="M12 1.8l3.1 6.6 7.2.9-5.3 4.9 1.4 7.1L12 17.8l-6.4 3.5L7 14.2 1.7 9.3l7.2-.9z"/></svg>';
export const stars = (n: number) => `<span class="stars" role="img" aria-label="${n} / 3">${[1, 2, 3].map((i) => (i <= n ? STAR.replace('<svg', '<svg class="got"') : STAR)).join('')}</span>`;
export const coins = (n: number) => `<span class="coins"><i></i>${number(n)}</span>`;
