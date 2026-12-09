import { and, desc, eq, inArray, sql } from 'drizzle-orm';

import { db } from '@/db/client';
import { tallyLabels, tallyLists, tallyMarks } from '@/db/schema';

import { hasNameConflict } from './logic';

/**
 * Datenzugriff fuer Strichlisten (FR-12, ADR-051).
 *
 * Hier stehen nur Lese- und Schreibvorgaenge. Was eine Zahl, "zuletzt",
 * "diese Woche" oder ein Verlaufstag ist, entscheidet logic.ts - dort ist es
 * getestet. Die Abfragen liefern deshalb rohe Zeitstempel.
 */

function newId(prefix: string): string {
  // Zeitanteil vorn: Bei zwei Strichen in derselben Millisekunde entscheidet
  // die ID, welcher der juengere ist - siehe removeLatestTallyMark.
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

// ---------------------------------------------------------------------------
// Bauplaene fuer useLiveQuery (ADR-027)
// ---------------------------------------------------------------------------

export function tallyListsQuery() {
  return db
    .select({
      id: tallyLists.id,
      name: tallyLists.name,
      position: tallyLists.position,
      createdAt: tallyLists.createdAt,
    })
    .from(tallyLists);
}

/** Alle Labels, nur mit ihrer Strichliste - fuer die Zaehlung der Uebersicht. */
export function tallyLabelOwnersQuery() {
  return db.select({ id: tallyLabels.id, listId: tallyLabels.listId }).from(tallyLabels);
}

/** Je Label mit Strichen: Anzahl und juengster Strich. Labels ohne Strich fehlen. */
export function tallyMarkTotalsQuery() {
  return db
    .select({
      labelId: tallyMarks.labelId,
      count: sql<number>`count(*)`,
      lastAt: sql<number | null>`max(${tallyMarks.createdAt})`,
    })
    .from(tallyMarks)
    .groupBy(tallyMarks.labelId);
}

export function tallyListQuery(listId: string) {
  return db
    .select({ id: tallyLists.id, name: tallyLists.name })
    .from(tallyLists)
    .where(eq(tallyLists.id, listId));
}

export function tallyLabelsOfQuery(listId: string) {
  return db
    .select({
      id: tallyLabels.id,
      name: tallyLabels.name,
      position: tallyLabels.position,
      createdAt: tallyLabels.createdAt,
    })
    .from(tallyLabels)
    .where(eq(tallyLabels.listId, listId));
}

/** Alle Striche der Labels einer Strichliste, als Zeitstempel. */
export function tallyMarksOfListQuery(listId: string) {
  return db
    .select({ labelId: tallyMarks.labelId, createdAt: tallyMarks.createdAt })
    .from(tallyMarks)
    .innerJoin(tallyLabels, eq(tallyMarks.labelId, tallyLabels.id))
    .where(eq(tallyLabels.listId, listId));
}

export function tallyLabelQuery(labelId: string) {
  return db
    .select({ id: tallyLabels.id, name: tallyLabels.name, listId: tallyLabels.listId })
    .from(tallyLabels)
    .where(eq(tallyLabels.id, labelId));
}

export function tallyMarksOfLabelQuery(labelId: string) {
  return db
    .select({ createdAt: tallyMarks.createdAt })
    .from(tallyMarks)
    .where(eq(tallyMarks.labelId, labelId));
}

// ---------------------------------------------------------------------------
// Strichlisten
// ---------------------------------------------------------------------------

export async function createTallyList(name: string): Promise<string> {
  const id = newId('tl');
  const [{ value: count } = { value: 0 }] = await db
    .select({ value: sql<number>`count(*)` })
    .from(tallyLists);

  await db.insert(tallyLists).values({ id, name, position: count });
  return id;
}

export async function renameTallyList(id: string, name: string): Promise<void> {
  await db.update(tallyLists).set({ name }).where(eq(tallyLists.id, id));
}

/** Labels und Striche verschwinden per Kaskade mit (PRAGMA foreign_keys, db/client.ts). */
export async function deleteTallyList(id: string): Promise<void> {
  await db.delete(tallyLists).where(eq(tallyLists.id, id));
}

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

export type LabelWriteResult = { ok: true; id: string } | { ok: false; reason: 'duplicate' };

/**
 * Legt ein Label am Ende der Strichliste an.
 *
 * Die Dublettenpruefung steht doppelt - hier gegen den aktuellen Stand und in
 * der Datenbank als Unique-Index. Der Screen prueft schon beim Tippen; diese
 * Pruefung faengt den Fall ab, dass zwischen Tippen und Speichern etwas
 * dazukam, und liefert dann eine Antwort statt einer Ausnahme.
 */
export async function createTallyLabel(listId: string, name: string): Promise<LabelWriteResult> {
  const existing = await db
    .select({ id: tallyLabels.id, name: tallyLabels.name, position: tallyLabels.position })
    .from(tallyLabels)
    .where(eq(tallyLabels.listId, listId));

  if (hasNameConflict(name, existing)) {
    return { ok: false, reason: 'duplicate' };
  }

  const id = newId('tb');
  const position = existing.reduce((max, entry) => Math.max(max, entry.position + 1), 0);
  await db.insert(tallyLabels).values({ id, listId, name, position });
  return { ok: true, id };
}

export async function renameTallyLabel(id: string, name: string): Promise<LabelWriteResult> {
  const [label] = await db
    .select({ listId: tallyLabels.listId })
    .from(tallyLabels)
    .where(eq(tallyLabels.id, id));
  if (!label) {
    return { ok: true, id };
  }

  const siblings = await db
    .select({ id: tallyLabels.id, name: tallyLabels.name })
    .from(tallyLabels)
    .where(eq(tallyLabels.listId, label.listId));

  if (hasNameConflict(name, siblings, id)) {
    return { ok: false, reason: 'duplicate' };
  }

  await db.update(tallyLabels).set({ name }).where(eq(tallyLabels.id, id));
  return { ok: true, id };
}

export async function deleteTallyLabel(id: string): Promise<void> {
  await db.delete(tallyLabels).where(eq(tallyLabels.id, id));
}

// ---------------------------------------------------------------------------
// Striche
// ---------------------------------------------------------------------------

/** Ein Strich, mit dem Zeitpunkt des Tippens (FR-12.3). */
export async function addTallyMark(labelId: string, at: number = Date.now()): Promise<void> {
  await db.insert(tallyMarks).values({ id: newId('tm'), labelId, createdAt: at });
}

/**
 * Entfernt den juengsten Strich des Labels (FR-12.4, ADR-051).
 *
 * Eine einzige Anweisung statt "erst suchen, dann loeschen": Bei zwei
 * schnellen Tipps auf Minus wuerden sonst beide denselben Strich finden, und
 * der zweite Tipp liefe ins Leere. So nimmt jeder Tipp genau einen Strich.
 * Bei Gleichstand der Zeit entscheidet die ID, deren Anfang ebenfalls die
 * Zeit ist.
 */
export async function removeLatestTallyMark(labelId: string): Promise<void> {
  const newest = db
    .select({ id: tallyMarks.id })
    .from(tallyMarks)
    .where(eq(tallyMarks.labelId, labelId))
    .orderBy(desc(tallyMarks.createdAt), desc(tallyMarks.id))
    .limit(1);

  await db
    .delete(tallyMarks)
    .where(and(eq(tallyMarks.labelId, labelId), inArray(tallyMarks.id, newest)));
}

/** Alle Striche eines Labels weg, das Label bleibt (FR-12.5). */
export async function resetTallyLabel(labelId: string): Promise<void> {
  await db.delete(tallyMarks).where(eq(tallyMarks.labelId, labelId));
}
