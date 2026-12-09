import {
  BACKUP_FORMAT,
  BACKUP_TABLES,
  BACKUP_VERSION,
  OPTIONAL_BACKUP_TABLES,
  REQUIRED_BACKUP_TABLES,
  buildBackup,
  countRows,
  needsBackupReminder,
  parseBackup,
  serializeBackup,
  type BackupData,
} from './backup';

const leer = (): BackupData =>
  Object.fromEntries(BACKUP_TABLES.map((table) => [table, []])) as unknown as BackupData;

const gefuellt = (): BackupData => ({
  ...leer(),
  categories: [{ id: 'obst', name: 'Obst', defaultPosition: 1 }],
  products: [{ id: 'p-milch', name: 'Milch', categoryId: 'obst' }],
  lists: [{ id: 'l-1', name: 'Rewe', position: 0 }],
  listItems: [{ id: 'i-1', listId: 'l-1', name: 'Milch', quantity: 2 }],
});

const TAG = 24 * 60 * 60 * 1000;

describe('buildBackup und serializeBackup', () => {
  it('setzt Format, Version, Schemastand und Zeitpunkt', () => {
    const file = buildBackup(leer(), 3, new Date('2026-08-18T18:22:00Z'));
    expect(file.format).toBe(BACKUP_FORMAT);
    expect(file.version).toBe(BACKUP_VERSION);
    expect(file.schemaVersion).toBe(3);
    expect(file.exportedAt).toBe('2026-08-18T18:22:00.000Z');
  });

  it('enthaelt alle Tabellen aus architecture.md 5.2 (T-9.1)', () => {
    const file = buildBackup(leer(), 1);
    // Dieselbe Aufzaehlung wie im JSON-Beispiel in architecture.md 5.2.
    expect(Object.keys(file.data).sort()).toEqual(
      [
        'categories',
        'products',
        'lists',
        'listCategoryOrder',
        'listItems',
        'templates',
        'templateItems',
        'purchaseHistory',
        'pantry',
        'recipes',
        'recipeItems',
        'recipeSteps',
        'weeklyPlan',
        'tallyLists',
        'tallyLabels',
        'tallyMarks',
      ].sort(),
    );
  });

  it('nennt app_state nicht - Geraete-Sachen gehoeren nicht in die Sicherung', () => {
    expect([...BACKUP_TABLES]).not.toContain('appState');
  });

  it('erzeugt eine Datei, die sich wieder einlesen laesst', () => {
    const file = buildBackup(gefuellt(), 1);
    const result = parseBackup(serializeBackup(file), 1);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.file.data).toEqual(gefuellt());
    }
  });
});

describe('parseBackup lehnt ab', () => {
  const mit = (overrides: Record<string, unknown>) =>
    parseBackup(
      JSON.stringify({
        format: BACKUP_FORMAT,
        version: 1,
        schemaVersion: 1,
        exportedAt: '',
        data: leer(),
        ...overrides,
      }),
      1,
    );

  it('was kein JSON ist', () => {
    expect(parseBackup('kaputt', 1)).toEqual({ ok: false, reason: 'unlesbar' });
  });

  it('ein fremdes Format', () => {
    expect(mit({ format: 'to-shopping.list' })).toEqual({ ok: false, reason: 'fremdesFormat' });
  });

  it('eine Datei aus einer neueren Fassung der App', () => {
    expect(mit({ version: BACKUP_VERSION + 1 })).toEqual({ ok: false, reason: 'zuNeu' });
  });

  it('eine Sicherung aus einem neueren Datenbankstand', () => {
    expect(mit({ schemaVersion: 2 })).toEqual({ ok: false, reason: 'neueresSchema' });
  });

  it('nimmt einen aelteren Datenbankstand an', () => {
    expect(parseBackup(JSON.stringify(buildBackup(leer(), 1)), 5).ok).toBe(true);
  });

  it('eine unsinnige Version oder einen unsinnigen Schemastand', () => {
    expect(mit({ version: 0 })).toEqual({ ok: false, reason: 'unlesbar' });
    expect(mit({ schemaVersion: 'drei' })).toEqual({ ok: false, reason: 'unlesbar' });
  });

  it('eine Datei ohne data-Abschnitt', () => {
    expect(mit({ data: null })).toEqual({ ok: false, reason: 'unlesbar' });
  });

  it('eine Datei, in der eine Tabelle fehlt', () => {
    const ohneListen = { ...leer() } as Record<string, unknown>;
    delete ohneListen.lists;
    expect(mit({ data: ohneListen })).toEqual({ ok: false, reason: 'unlesbar' });
  });

  it('eine Tabelle, die keine Liste von Zeilen ist', () => {
    expect(mit({ data: { ...leer(), lists: 'keine Liste' } })).toEqual({
      ok: false,
      reason: 'unlesbar',
    });
    expect(mit({ data: { ...leer(), lists: [1, 2, 3] } })).toEqual({
      ok: false,
      reason: 'unlesbar',
    });
  });
});

describe('optionale Tabellen (ADR-046)', () => {
  /** Eine Sicherung, wie V1 sie geschrieben hat: nur die Pflichttabellen. */
  const v1Daten = () =>
    Object.fromEntries(REQUIRED_BACKUP_TABLES.map((table) => [table, []])) as Record<
      string,
      unknown
    >;

  const datei = (data: unknown) =>
    JSON.stringify({ format: BACKUP_FORMAT, version: 1, schemaVersion: 1, exportedAt: '', data });

  it('haelt die Pflichtliste beim Stand von V1 fest (T-13.6)', () => {
    expect([...REQUIRED_BACKUP_TABLES]).toEqual([
      'categories',
      'products',
      'lists',
      'listCategoryOrder',
      'listItems',
      'templates',
      'templateItems',
      'purchaseHistory',
    ]);
    // recipeSteps kam mit M16 dazu (T-16.6), die Strichlisten mit M19
    // (T-19.5) - immer hinten an die optionale Liste, nie an die Pflichtliste.
    expect([...OPTIONAL_BACKUP_TABLES]).toEqual([
      'pantry',
      'recipes',
      'recipeItems',
      'recipeSteps',
      'weeklyPlan',
      'tallyLists',
      'tallyLabels',
      'tallyMarks',
    ]);
    expect(BACKUP_VERSION).toBe(1);
  });

  it('nimmt eine Datei ohne pantry an und setzt den Vorrat leer - der V1-Fall (T-13.6)', () => {
    const result = parseBackup(datei(v1Daten()), 1);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.file.data.pantry).toEqual([]);
      expect(Object.keys(result.file.data).sort()).toEqual([...BACKUP_TABLES].sort());
    }
  });

  it('lehnt eine Datei ab, deren pantry keine Liste von Zeilen ist (T-13.6)', () => {
    expect(parseBackup(datei({ ...v1Daten(), pantry: 'keine Liste' }), 1)).toEqual({
      ok: false,
      reason: 'unlesbar',
    });
    expect(parseBackup(datei({ ...v1Daten(), pantry: null }), 1)).toEqual({
      ok: false,
      reason: 'unlesbar',
    });
    expect(parseBackup(datei({ ...v1Daten(), pantry: ['p-milch'] }), 1)).toEqual({
      ok: false,
      reason: 'unlesbar',
    });
  });

  it('buildBackup nimmt pantry mit, und es kommt beim Einlesen zurueck (T-13.6)', () => {
    const data: BackupData = {
      ...gefuellt(),
      pantry: [{ productId: 'p-milch', addedAt: 1_000 }],
    };
    const file = buildBackup(data, 1);
    expect(file.data.pantry).toEqual([{ productId: 'p-milch', addedAt: 1_000 }]);

    const result = parseBackup(serializeBackup(file), 1);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.file.data.pantry).toEqual([{ productId: 'p-milch', addedAt: 1_000 }]);
    }
  });

  it('countRows zaehlt pantry mit (T-13.6)', () => {
    expect(
      countRows({
        ...gefuellt(),
        pantry: [
          { productId: 'p-milch', addedAt: 1_000 },
          { productId: 'p-brot', addedAt: 2_000 },
        ],
      }),
    ).toBe(6);
  });
});

describe('missingOptional (T-14.6)', () => {
  const datei = (data: unknown) =>
    JSON.stringify({ format: BACKUP_FORMAT, version: 1, schemaVersion: 1, exportedAt: '', data });

  const v1Daten = () =>
    Object.fromEntries(REQUIRED_BACKUP_TABLES.map((table) => [table, []])) as Record<
      string,
      unknown
    >;

  it('nennt bei einer V1-Datei alle optionalen Tabellen (T-14.6, T-16.6)', () => {
    const result = parseBackup(datei(v1Daten()), 1);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.missingOptional).toEqual([
        'pantry',
        'recipes',
        'recipeItems',
        'recipeSteps',
        'weeklyPlan',
        'tallyLists',
        'tallyLabels',
        'tallyMarks',
      ]);
      expect(result.file.missingOptional).toEqual(result.missingOptional);
      expect(result.file.data.recipes).toEqual([]);
    }
  });

  it('ist leer bei einer V2-Datei mit allen Tabellen, auch leeren (T-14.6)', () => {
    const result = parseBackup(datei(leer()), 1);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.missingOptional).toEqual([]);
    }
  });

  it('nennt genau weeklyPlan, wenn nur der Wochenplan fehlt (T-14.6)', () => {
    const data = { ...leer() } as Record<string, unknown>;
    data.recipes = [{ id: 'r-1', name: 'Pfannkuchen' }];
    delete data.weeklyPlan;

    const result = parseBackup(datei(data), 1);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.missingOptional).toEqual(['weeklyPlan']);
      expect(result.file.data.recipes).toEqual([{ id: 'r-1', name: 'Pfannkuchen' }]);
    }
  });

  it('nennt genau recipeSteps bei einer V2-Datei aus der Zeit vor M16 (T-16.6)', () => {
    // So sah eine Sicherung zwischen M14 und M16 aus: Rezepte und Zutaten da,
    // Schritte gab es noch nicht. restoreBackup setzt daraufhin den
    // Katalog-Merker zurueck (ADR-047, letzter Absatz).
    const data = { ...leer() } as Record<string, unknown>;
    data.recipes = [{ id: 'r-1', name: 'Pfannkuchen' }];
    delete data.recipeSteps;

    const result = parseBackup(datei(data), 1);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.missingOptional).toEqual(['recipeSteps']);
      expect(result.file.missingOptional).toEqual(['recipeSteps']);
      expect(result.file.data.recipeSteps).toEqual([]);
      expect(result.file.data.recipes).toEqual([{ id: 'r-1', name: 'Pfannkuchen' }]);
    }
  });

  it('lehnt eine Datei ab, deren recipeSteps keine Liste von Zeilen ist (T-16.6)', () => {
    expect(parseBackup(datei({ ...leer(), recipeSteps: 'Teig ruehren' }), 1)).toEqual({
      ok: false,
      reason: 'unlesbar',
    });
  });

  it('buildBackup schreibt die Angabe nicht in die Datei (T-14.6)', () => {
    expect('missingOptional' in buildBackup(leer(), 1)).toBe(false);
  });
});

describe('countRows', () => {
  it('zaehlt ueber alle Tabellen', () => {
    expect(countRows(gefuellt())).toBe(4);
  });

  it('zaehlt eine leere Sicherung als null', () => {
    expect(countRows(leer())).toBe(0);
  });
});

describe('needsBackupReminder', () => {
  const start = 1_000_000_000_000;

  it('schweigt in den ersten vierzehn Tagen nach dem ersten Start', () => {
    expect(needsBackupReminder(null, null, start, start + 13 * TAG)).toBe(false);
  });

  it('meldet sich, wenn nie gesichert wurde und die Frist um ist', () => {
    expect(needsBackupReminder(null, null, start, start + 14 * TAG)).toBe(true);
  });

  it('schweigt nach einer frischen Sicherung', () => {
    const gesichert = start + 20 * TAG;
    expect(needsBackupReminder(gesichert, null, start, gesichert + 1 * TAG)).toBe(false);
  });

  it('meldet sich vierzehn Tage nach der letzten Sicherung wieder', () => {
    const gesichert = start + 20 * TAG;
    expect(needsBackupReminder(gesichert, null, start, gesichert + 14 * TAG)).toBe(true);
  });

  it('schweigt nach dem Wegklicken - aber nur fuer eine weitere Frist', () => {
    const weggeklickt = start + 30 * TAG;
    expect(needsBackupReminder(null, weggeklickt, start, weggeklickt + 13 * TAG)).toBe(false);
    expect(needsBackupReminder(null, weggeklickt, start, weggeklickt + 14 * TAG)).toBe(true);
  });

  it('nimmt den spaeteren der beiden Zeitpunkte', () => {
    const gesichert = start + 40 * TAG;
    const weggeklickt = start + 10 * TAG;
    expect(needsBackupReminder(gesichert, weggeklickt, start, gesichert + 5 * TAG)).toBe(false);
  });

  it('laesst sich die Frist vorgeben', () => {
    expect(needsBackupReminder(null, null, start, start + 3 * TAG, 3)).toBe(true);
    expect(needsBackupReminder(null, null, start, start + 2 * TAG, 3)).toBe(false);
  });
});

describe('Strichlisten in der Sicherung (T-19.5, ADR-051)', () => {
  const datei = (data: Record<string, unknown>) =>
    JSON.stringify({
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: '2026-12-09T12:00:00.000Z',
      schemaVersion: 5,
      data,
    });

  it('nimmt eine Datei aus der Zeit vor M19 an und setzt die Strichlisten leer', () => {
    const data = { ...leer() } as Record<string, unknown>;
    delete data.tallyLists;
    delete data.tallyLabels;
    delete data.tallyMarks;

    const result = parseBackup(datei(data), 5);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.missingOptional).toEqual(['tallyLists', 'tallyLabels', 'tallyMarks']);
      expect(result.file.data.tallyMarks).toEqual([]);
    }
  });

  it('bringt Strichlisten, Labels und Striche unveraendert zurueck', () => {
    const data: BackupData = {
      ...leer(),
      tallyLists: [{ id: 'tl-1', name: 'Haushalt', position: 0 }],
      tallyLabels: [{ id: 'tb-1', listId: 'tl-1', name: 'Pfand', position: 0 }],
      tallyMarks: [{ id: 'tm-1', labelId: 'tb-1', createdAt: 1_765_281_600_000 }],
    };

    const result = parseBackup(serializeBackup(buildBackup(data, 5)), 5);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.file.data.tallyMarks).toEqual(data.tallyMarks);
      expect(result.missingOptional).toEqual([]);
    }
  });
});
