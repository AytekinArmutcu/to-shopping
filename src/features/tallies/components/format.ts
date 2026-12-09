import type { TFunction } from 'i18next';

import { dayRef, formatClock, type DayRef } from '../logic';

/**
 * Setzt Tage und "zuletzt" aus den Bestandteilen der Logik und den Woertern
 * aus de.json zusammen. Die Logik entscheidet, welcher Tag es ist; hier steht
 * nur, wie er heisst (CLAUDE.md, Regel 4: kein sichtbarer Text im Code).
 */

export function formatDay(t: TFunction, ref: DayRef): string {
  if (ref.kind === 'today') {
    return t('tallies.today');
  }
  if (ref.kind === 'yesterday') {
    return t('tallies.yesterday');
  }

  const parts = { weekday: t(`tallies.weekday${ref.weekday}`), day: ref.day, month: ref.month };
  return ref.sameYear
    ? t('tallies.dateShort', parts)
    : t('tallies.dateLong', { ...parts, year: ref.year });
}

/** "zuletzt heute 14:32", "zuletzt gestern 19:10", "zuletzt Mo. 7.12." oder "noch kein Strich". */
export function formatLast(t: TFunction, lastAt: number | null, now: number): string {
  if (lastAt === null) {
    return t('tallies.never');
  }

  const ref = dayRef(lastAt, now);
  const time = formatClock(lastAt);

  if (ref.kind === 'today') {
    return t('tallies.lastToday', { time });
  }
  if (ref.kind === 'yesterday') {
    return t('tallies.lastYesterday', { time });
  }
  return t('tallies.lastDate', { date: formatDay(t, ref) });
}
