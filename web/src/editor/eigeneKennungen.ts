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

/** Kennung und Titel der eigenen Tabellen, zuletzt Geändertes zuerst; Unlesbares fehlt. */
export function eigeneTitel(speicher?: Storage): { id: string; titel: string }[] {
  const s = sichererSpeicher(speicher);
  const liste: { id: string; titel: string; geaendertAm: string }[] = [];
  for (const id of eigeneKennungen(speicher)) {
    try {
      const e = JSON.parse(s?.getItem(EIGENE_PRAEFIX + id) ?? 'null') as { geaendertAm?: unknown; vorlage?: { timetable?: { title?: unknown } } } | null;
      if (!e || typeof e.geaendertAm !== 'string') continue;
      const titel = e.vorlage?.timetable?.title;
      liste.push({ id, titel: typeof titel === 'string' && titel.trim() ? titel : 'Ohne Titel', geaendertAm: e.geaendertAm });
    } catch {
      // unlesbarer Eintrag
    }
  }
  liste.sort((a, b) => (a.geaendertAm < b.geaendertAm ? 1 : -1));
  return liste.map(({ id, titel }) => ({ id, titel }));
}
