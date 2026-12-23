import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Datenquelle, Quellenangaben } from '@kursbuch/shared';

export const QUELLEN_DATEI = 'quellen.json';

const text = (w: unknown): string => (typeof w === 'string' ? w.trim() : '');
/** Nur http(s)-Adressen werden zu Links; alles andere fällt weg (die Datei pflegt ein Mensch von Hand). */
const adresse = (w: unknown): string => (/^https?:\/\//i.test(text(w)) ? text(w) : '');

/**
 * Die Datenquellen und Lizenzen für die öffentliche Seite, aus `quellen.json` im Datenordner:
 * `{ "quellen": [{ "herausgeber", "datensatz"?, "seite"?, "lizenz", "lizenzSeite"? }], "hinweise"?: [..] }`.
 * Genannt wird nur, was dort steht; ein Feed ohne Eintrag erscheint nicht. Ohne Datei oder bei einer
 * unlesbaren Datei ist die Liste leer – die Seite soll deshalb nicht ausfallen.
 */
export function leseQuellen(datenOrdner: string): Quellenangaben {
  const pfad = join(datenOrdner, QUELLEN_DATEI);
  if (!existsSync(pfad)) return { quellen: [], hinweise: [] };
  try {
    return ordneQuellen(JSON.parse(readFileSync(pfad, 'utf8')));
  } catch {
    return { quellen: [], hinweise: [] };
  }
}

/** Die Angaben in fester Form; Einträge ohne Herausgeber oder Lizenz fallen weg. */
export function ordneQuellen(eingabe: unknown): Quellenangaben {
  const roh = eingabe as { quellen?: unknown; hinweise?: unknown } | null;
  const quellen = (Array.isArray(roh?.quellen) ? roh.quellen : [])
    .map((q: Record<string, unknown> | null): Datenquelle => ({
      herausgeber: text(q?.herausgeber),
      datensatz: text(q?.datensatz),
      seite: adresse(q?.seite),
      lizenz: text(q?.lizenz),
      lizenzSeite: adresse(q?.lizenzSeite),
    }))
    .filter((q) => q.herausgeber !== '' && q.lizenz !== '');
  const hinweise = (Array.isArray(roh?.hinweise) ? roh.hinweise : []).map(text).filter(Boolean);
  return { quellen, hinweise };
}
