/**
 * Reine Logik der Strichlisten (FR-12, ADR-051).
 *
 * Die Datenbank liefert nur Zeitstempel - wie viele Striche ein Label hat,
 * wann zuletzt, wie viele in dieser Woche und wie der Verlauf nach Tagen
 * aussieht, entscheidet sich hier. Das hat zwei Gruende: Die Regeln lassen
 * sich ohne Geraet testen (Wochengrenze, Mitternacht), und es gibt nur eine
 * Stelle, an der "diese Woche" definiert ist.
 *
 * Alle Zeitangaben sind Millisekunden seit 1970. Tage und Wochen werden in
 * **Ortszeit** gerechnet, ueber die Datumsbestandteile von Date: So bleibt
 * ein Tag auch bei der Zeitumstellung ein Tag, obwohl er dann 23 oder 25
 * Stunden hat. Mit "24 * 60 * 60 * 1000" gerechnet laege der Strich von
 * 0:30 Uhr am Tag nach der Umstellung beim falschen Datum.
 */

export const MAX_TALLY_NAME_LENGTH = 40;

/**
 * Saeubert einen Namen fuer Strichliste oder Label: Leerraum zusammenfassen,
 * Raender abschneiden, Laenge begrenzen. Leer heisst null - dann gibt es
 * nichts anzulegen.
 */
export function cleanTallyName(value: string): string | null {
  const trimmed = value.replace(/\s+/g, ' ').trim();
  return trimmed.length === 0 ? null : trimmed.slice(0, MAX_TALLY_NAME_LENGTH);
}

/**
 * Gibt es den Namen schon? Ohne Ruecksicht auf Gross-/Kleinschreibung, wie
 * der Unique-Index in der Datenbank.
 *
 * `exceptId` ist fuer das Umbenennen: Ein Label darf seinen eigenen Namen
 * behalten oder nur die Schreibweise aendern ("pfand" -> "Pfand").
 */
export function hasNameConflict(
  name: string,
  existing: readonly { id: string; name: string }[],
  exceptId?: string,
): boolean {
  const wanted = name.toLocaleLowerCase('de-DE');
  return existing.some(
    (entry) => entry.id !== exceptId && entry.name.toLocaleLowerCase('de-DE') === wanted,
  );
}

/** Beginn des Tages (0 Uhr Ortszeit), in dem `at` liegt. */
export function startOfDay(at: number): number {
  const date = new Date(at);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Wochentag mit Montag = 0 bis Sonntag = 6 - die deutsche Woche. */
export function weekdayIndex(at: number): number {
  return (new Date(at).getDay() + 6) % 7;
}

/** Montag 0 Uhr Ortszeit der Woche, in der `at` liegt. */
export function startOfWeek(at: number): number {
  const date = new Date(at);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - weekdayIndex(at)).getTime();
}

/** Uhrzeit als "08:05", Ortszeit. Ohne Intl, damit sie ueberall gleich aussieht. */
export function formatClock(at: number): string {
  const date = new Date(at);
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export type DayKind = 'today' | 'yesterday' | 'date';

/**
 * Ein Tag, beschrieben in Bestandteilen statt als fertiger Text: Die Woerter
 * "Heute", "Gestern" und die Wochentagskuerzel stehen in de.json, nicht im
 * Code (CLAUDE.md, Regel 4). Der Screen setzt daraus den Text zusammen.
 */
export type DayRef = {
  kind: DayKind;
  dayStart: number;
  /** Montag = 0 bis Sonntag = 6. */
  weekday: number;
  day: number;
  /** 1 bis 12, wie man es schreibt - nicht 0 bis 11 wie in Date. */
  month: number;
  year: number;
  /** Liegt der Tag im selben Jahr wie `now`? Dann entfaellt die Jahreszahl. */
  sameYear: boolean;
};

export function dayRef(at: number, now: number): DayRef {
  const dayStart = startOfDay(at);
  const today = startOfDay(now);
  const nowDate = new Date(now);
  const yesterday = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate() - 1,
  ).getTime();

  // Ein Strich "aus der Zukunft" (Uhr des Telefons wurde zurueckgestellt)
  // zaehlt als heute - lieber das als ein Datum, das niemand erwartet.
  const kind: DayKind = dayStart >= today ? 'today' : dayStart === yesterday ? 'yesterday' : 'date';
  const date = new Date(dayStart);

  return {
    kind,
    dayStart,
    weekday: weekdayIndex(dayStart),
    day: date.getDate(),
    month: date.getMonth() + 1,
    year: date.getFullYear(),
    sameYear: date.getFullYear() === nowDate.getFullYear(),
  };
}

export type LabelStats = {
  count: number;
  /** Zeitpunkt des juengsten Strichs, null ohne Striche. */
  lastAt: number | null;
  /** Striche ab Montag 0 Uhr dieser Woche. */
  thisWeek: number;
};

export function labelStats(markTimes: readonly number[], now: number): LabelStats {
  const weekStart = startOfWeek(now);
  let lastAt: number | null = null;
  let thisWeek = 0;

  for (const at of markTimes) {
    if (lastAt === null || at > lastAt) {
      lastAt = at;
    }
    if (at >= weekStart) {
      thisWeek += 1;
    }
  }

  return { count: markTimes.length, lastAt, thisWeek };
}

type LabelInput = { id: string; name: string; position: number; createdAt: number };

export type TallyLabelRow = LabelInput & LabelStats;

/**
 * Die Zeilen einer Strichliste: Labels in ihrer Reihenfolge, jedes mit
 * seinen Kennzahlen. Striche fremder Labels werden ignoriert.
 *
 * Reihenfolge: position, dann Anlagezeitpunkt, dann Name - so stehen neue
 * Labels unten, auch wenn zwei dieselbe Position haben.
 */
export function buildLabelRows(
  labels: readonly LabelInput[],
  marks: readonly { labelId: string; createdAt: number }[],
  now: number,
): TallyLabelRow[] {
  const timesByLabel = new Map<string, number[]>();
  for (const mark of marks) {
    const times = timesByLabel.get(mark.labelId);
    if (times) {
      times.push(mark.createdAt);
    } else {
      timesByLabel.set(mark.labelId, [mark.createdAt]);
    }
  }

  return [...labels]
    .sort(
      (a, b) =>
        a.position - b.position ||
        a.createdAt - b.createdAt ||
        a.name.localeCompare(b.name, 'de-DE'),
    )
    .map((label) => ({ ...label, ...labelStats(timesByLabel.get(label.id) ?? [], now) }));
}

export type HistoryDay = DayRef & {
  count: number;
  /** Uhrzeiten dieses Tages, neueste zuerst. */
  times: number[];
};

/** Verlauf eines Labels: Tage mit Strichen, neuester Tag zuerst (FR-12.7). */
export function groupMarksByDay(markTimes: readonly number[], now: number): HistoryDay[] {
  const byDay = new Map<number, number[]>();

  for (const at of markTimes) {
    const day = startOfDay(at);
    const times = byDay.get(day);
    if (times) {
      times.push(at);
    } else {
      byDay.set(day, [at]);
    }
  }

  return [...byDay.entries()]
    .sort(([a], [b]) => b - a)
    .map(([day, times]) => {
      const sorted = [...times].sort((a, b) => b - a);
      return { ...dayRef(day, now), count: sorted.length, times: sorted };
    });
}

type ListInput = { id: string; name: string; position: number; createdAt: number };

export type TallyListCard = ListInput & {
  labelCount: number;
  markCount: number;
  lastAt: number | null;
};

/**
 * Karten der Strichlisten-Uebersicht: je Strichliste die Zahl ihrer Labels,
 * aller Striche darin und der juengste Strich.
 *
 * `markTotals` kommt aus einer gruppierten Abfrage (ein Eintrag je Label mit
 * Strichen) - Labels ohne Striche fehlen dort und zaehlen hier mit null.
 */
export function buildTallyListCards(
  lists: readonly ListInput[],
  labels: readonly { id: string; listId: string }[],
  markTotals: readonly { labelId: string; count: number; lastAt: number | null }[],
): TallyListCard[] {
  const totals = new Map(markTotals.map((entry) => [entry.labelId, entry]));
  const cards = new Map<string, { labelCount: number; markCount: number; lastAt: number | null }>(
    lists.map((list) => [list.id, { labelCount: 0, markCount: 0, lastAt: null }]),
  );

  for (const label of labels) {
    const card = cards.get(label.listId);
    if (!card) {
      continue;
    }
    card.labelCount += 1;

    const total = totals.get(label.id);
    if (total) {
      card.markCount += total.count;
      if (total.lastAt !== null && (card.lastAt === null || total.lastAt > card.lastAt)) {
        card.lastAt = total.lastAt;
      }
    }
  }

  return [...lists]
    .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt)
    .map((list) => ({
      ...list,
      ...(cards.get(list.id) ?? { labelCount: 0, markCount: 0, lastAt: null }),
    }));
}
