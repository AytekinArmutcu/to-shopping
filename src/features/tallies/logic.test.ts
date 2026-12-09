import {
  MAX_TALLY_NAME_LENGTH,
  buildLabelRows,
  buildTallyListCards,
  cleanTallyName,
  dayRef,
  formatClock,
  groupMarksByDay,
  hasNameConflict,
  labelStats,
  startOfDay,
  startOfWeek,
  weekdayIndex,
} from './logic';

/**
 * Zeitpunkte werden in Ortszeit gebaut (new Date(Jahr, Monat, Tag, ...)).
 * Damit gelten die Tests in jeder Zeitzone, in der Jest laeuft - genau wie
 * die Logik, die auch in Ortszeit rechnet.
 */
const at = (day: number, hour = 12, minute = 0, month = 12, year = 2026) =>
  new Date(year, month - 1, day, hour, minute).getTime();

// Mittwoch, 9. Dezember 2026, 15:00. Die Woche beginnt Montag, 7. Dezember.
const JETZT = at(9, 15);

describe('cleanTallyName', () => {
  it('fasst Leerraum zusammen und schneidet die Raender ab', () => {
    expect(cleanTallyName('  Wäsche   waschen ')).toBe('Wäsche waschen');
  });

  it('gibt null fuer leere Namen', () => {
    expect(cleanTallyName('   ')).toBeNull();
    expect(cleanTallyName('')).toBeNull();
  });

  it('begrenzt die Laenge', () => {
    expect(cleanTallyName('x'.repeat(100))).toHaveLength(MAX_TALLY_NAME_LENGTH);
  });
});

describe('hasNameConflict', () => {
  const vorhanden = [
    { id: 'a', name: 'Pfand' },
    { id: 'b', name: 'Wäsche' },
  ];

  it('erkennt denselben Namen ohne Ruecksicht auf Gross-/Kleinschreibung', () => {
    expect(hasNameConflict('pfand', vorhanden)).toBe(true);
    expect(hasNameConflict('WÄSCHE', vorhanden)).toBe(true);
  });

  it('laesst neue Namen durch', () => {
    expect(hasNameConflict('Kaffee', vorhanden)).toBe(false);
  });

  it('erlaubt beim Umbenennen den eigenen Namen in anderer Schreibweise', () => {
    expect(hasNameConflict('PFAND', vorhanden, 'a')).toBe(false);
    expect(hasNameConflict('Pfand', vorhanden, 'b')).toBe(true);
  });
});

describe('Tage und Wochen', () => {
  it('kennt Montag als ersten Wochentag', () => {
    expect(weekdayIndex(at(7))).toBe(0); // Montag
    expect(weekdayIndex(at(13))).toBe(6); // Sonntag
  });

  it('beginnt die Woche am Montag um 0 Uhr', () => {
    expect(startOfWeek(JETZT)).toBe(at(7, 0));
  });

  it('rechnet den Sonntag noch zur alten Woche', () => {
    expect(startOfWeek(at(13, 23, 59))).toBe(at(7, 0));
    expect(startOfWeek(at(14, 0, 0))).toBe(at(14, 0));
  });

  it('findet die Woche auch ueber einen Monatswechsel', () => {
    // Donnerstag, 3. Dezember 2026 -> Montag, 30. November
    expect(startOfWeek(at(3))).toBe(at(30, 0, 0, 11));
  });

  it('beginnt den Tag um Mitternacht', () => {
    expect(startOfDay(at(9, 23, 59))).toBe(at(9, 0));
  });

  it('bleibt bei der Zeitumstellung beim richtigen Tag', () => {
    // 29. Maerz 2026: In Mitteleuropa hat der Tag nur 23 Stunden. Der Strich
    // um 0:30 am Folgetag gehoert zum 30. Maerz, nicht zum 29.
    const nachUmstellung = new Date(2026, 2, 30, 0, 30).getTime();
    expect(startOfDay(nachUmstellung)).toBe(new Date(2026, 2, 30).getTime());
  });
});

describe('formatClock', () => {
  it('schreibt Stunden und Minuten zweistellig', () => {
    expect(formatClock(at(9, 8, 5))).toBe('08:05');
    expect(formatClock(at(9, 23, 59))).toBe('23:59');
  });
});

describe('dayRef', () => {
  it('erkennt heute, gestern und aeltere Tage', () => {
    expect(dayRef(at(9, 0, 1), JETZT).kind).toBe('today');
    expect(dayRef(at(8, 23, 59), JETZT).kind).toBe('yesterday');
    expect(dayRef(at(7, 12), JETZT).kind).toBe('date');
  });

  it('liefert die Bestandteile fuer den Text', () => {
    const tag = dayRef(at(7, 19, 10), JETZT);
    expect(tag).toMatchObject({ weekday: 0, day: 7, month: 12, year: 2026, sameYear: true });
  });

  it('kennzeichnet ein anderes Jahr', () => {
    expect(dayRef(at(31, 12, 0, 12, 2025), JETZT).sameYear).toBe(false);
  });

  it('nennt gestern auch ueber den Jahreswechsel', () => {
    const neujahr = at(1, 9, 0, 1, 2027);
    expect(dayRef(at(31, 22, 0, 12, 2026), neujahr).kind).toBe('yesterday');
  });

  it('nimmt einen Strich aus der Zukunft als heute', () => {
    expect(dayRef(at(10, 8), JETZT).kind).toBe('today');
  });
});

describe('labelStats', () => {
  it('zaehlt alle Striche, den juengsten und die dieser Woche', () => {
    const striche = [at(6, 20), at(7, 0, 0), at(8, 9), at(9, 14)];
    expect(labelStats(striche, JETZT)).toEqual({ count: 4, lastAt: at(9, 14), thisWeek: 3 });
  });

  it('zaehlt den Sonntagabend nicht zur neuen Woche', () => {
    expect(labelStats([at(6, 23, 59)], JETZT).thisWeek).toBe(0);
  });

  it('kommt ohne Striche aus', () => {
    expect(labelStats([], JETZT)).toEqual({ count: 0, lastAt: null, thisWeek: 0 });
  });

  it('haengt nicht von der Reihenfolge ab', () => {
    expect(labelStats([at(9, 14), at(1), at(8)], JETZT).lastAt).toBe(at(9, 14));
  });
});

describe('buildLabelRows', () => {
  const label = (id: string, name: string, position: number, createdAt = 0) => ({
    id,
    name,
    position,
    createdAt,
  });

  it('ordnet jedem Label seine Striche zu und ignoriert fremde', () => {
    const rows = buildLabelRows(
      [label('w', 'Wäsche', 0), label('p', 'Pfand', 1)],
      [
        { labelId: 'w', createdAt: at(9, 8) },
        { labelId: 'w', createdAt: at(1) },
        { labelId: 'fremd', createdAt: at(9, 9) },
      ],
      JETZT,
    );

    expect(rows.map((row) => [row.name, row.count, row.thisWeek])).toEqual([
      ['Wäsche', 2, 1],
      ['Pfand', 0, 0],
    ]);
    expect(rows[1]?.lastAt).toBeNull();
  });

  it('sortiert nach Position, dann nach Anlage', () => {
    const rows = buildLabelRows(
      [label('c', 'C', 1, 5), label('b', 'B', 1, 3), label('a', 'A', 0, 9)],
      [],
      JETZT,
    );
    expect(rows.map((row) => row.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('groupMarksByDay', () => {
  it('gruppiert nach Tagen, neuester Tag und neueste Uhrzeit zuerst', () => {
    const tage = groupMarksByDay([at(7, 19, 10), at(9, 8, 12), at(9, 14, 32)], JETZT);

    expect(tage).toHaveLength(2);
    expect(tage[0]).toMatchObject({ kind: 'today', count: 2 });
    expect(tage[0]?.times).toEqual([at(9, 14, 32), at(9, 8, 12)]);
    expect(tage[1]).toMatchObject({ kind: 'date', weekday: 0, day: 7, count: 1 });
  });

  it('trennt 23:59 und 0:00 in zwei Tage', () => {
    const tage = groupMarksByDay([at(8, 23, 59), at(9, 0, 0)], JETZT);
    expect(tage.map((tag) => tag.kind)).toEqual(['today', 'yesterday']);
  });

  it('liefert fuer keine Striche keine Tage', () => {
    expect(groupMarksByDay([], JETZT)).toEqual([]);
  });
});

describe('buildTallyListCards', () => {
  const liste = (id: string, position: number, createdAt = 0) => ({
    id,
    name: id,
    position,
    createdAt,
  });

  it('zaehlt Labels und Striche je Strichliste und findet den juengsten Strich', () => {
    const karten = buildTallyListCards(
      [liste('haushalt', 0), liste('sport', 1)],
      [
        { id: 'w', listId: 'haushalt' },
        { id: 'p', listId: 'haushalt' },
        { id: 'l', listId: 'sport' },
      ],
      [
        { labelId: 'w', count: 3, lastAt: at(8) },
        { labelId: 'p', count: 2, lastAt: at(9, 10) },
      ],
    );

    expect(karten[0]).toMatchObject({ labelCount: 2, markCount: 5, lastAt: at(9, 10) });
    expect(karten[1]).toMatchObject({ labelCount: 1, markCount: 0, lastAt: null });
  });

  it('zeigt leere Strichlisten und uebergeht Labels ohne Strichliste', () => {
    const karten = buildTallyListCards([liste('neu', 0)], [{ id: 'x', listId: 'weg' }], []);
    expect(karten).toEqual([{ ...liste('neu', 0), labelCount: 0, markCount: 0, lastAt: null }]);
  });

  it('sortiert nach Position, dann nach Anlage', () => {
    const karten = buildTallyListCards(
      [liste('b', 1, 2), liste('a', 1, 1), liste('c', 0, 9)],
      [],
      [],
    );
    expect(karten.map((karte) => karte.id)).toEqual(['c', 'a', 'b']);
  });
});
