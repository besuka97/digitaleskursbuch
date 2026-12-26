import type { LinienSignet } from '@kursbuch/shared';

/** Präfix der Einträge im Speicher des Browsers; dahinter steht die Kennung der Tabelle. */
export const EIGENE_PRAEFIX = 'kursbuch.eigene.';

export function sichererSpeicher(speicher?: Storage): Storage | null {
  try {
    return speicher ?? window.localStorage;
  } catch {
    // z. B. Speicher im Browser gesperrt
    return null;
  }
}

/** Kennungen der eigenen Tabellen, ohne sie zu lesen (für Einstiege, die den Editor nicht laden sollen). */
export function eigeneKennungen(speicher?: Storage): string[] {
  const s = sichererSpeicher(speicher);
  if (!s) return [];
  const ids: string[] = [];
  try {
    for (let i = 0; i < s.length; i++) {
      const name = s.key(i);
      if (name?.startsWith(EIGENE_PRAEFIX)) ids.push(name.slice(EIGENE_PRAEFIX.length));
    }
  } catch {
    return [];
  }
  return ids;
}

/** Eine eigene Tabelle für Einstiege außerhalb des Editors. */
export interface EigeneKurz {
  id: string;
  titel: string;
  /** Signets der Linien vom letzten Speichern. */
  linien: LinienSignet[];
  /** Ordner der Tabelle, leer ohne. */
  ordner: string;
}

/** Die eigenen Tabellen mit Titel, Signets und Ordner, zuletzt Geändertes zuerst; Unlesbares fehlt. */
export function eigeneTitel(speicher?: Storage): EigeneKurz[] {
  const s = sichererSpeicher(speicher);
  const liste: (EigeneKurz & { geaendertAm: string })[] = [];
  for (const id of eigeneKennungen(speicher)) {
    try {
      const e = JSON.parse(s?.getItem(EIGENE_PRAEFIX + id) ?? 'null') as { geaendertAm?: unknown; linien?: unknown; vorlage?: { timetable?: { title?: unknown }; kursbuch?: { ordner?: unknown } } } | null;
      if (!e || typeof e.geaendertAm !== 'string') continue;
      const titel = e.vorlage?.timetable?.title;
      const ordner = e.vorlage?.kursbuch?.ordner;
      liste.push({
        id, titel: typeof titel === 'string' && titel.trim() ? titel : 'Ohne Titel', geaendertAm: e.geaendertAm,
        linien: Array.isArray(e.linien) ? (e.linien as LinienSignet[]) : [], ordner: typeof ordner === 'string' ? ordner : '',
      });
    } catch {
      // unlesbarer Eintrag
    }
  }
  liste.sort((a, b) => (a.geaendertAm < b.geaendertAm ? 1 : -1));
  return liste.map(({ geaendertAm: _, ...e }) => e);
}
