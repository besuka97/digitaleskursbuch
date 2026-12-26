import type { LinienSignet } from '@kursbuch/shared';
import type { BrowserAblage, GespeicherteTabelle } from '../editor/browserAblage';
import { inUmschlag, kopf } from '../editor/modell';
import { liesZip, schreibeZip } from './zip';

/**
 * Sicherung aller eigenen Tabellen als ZIP, zum Übertragen auf ein anderes Gerät: je Tabelle eine JSON-Datei mit
 * ihrer Vorlage (so, wie „Aus JSON einfügen“ sie liest) und ein Verzeichnis mit Kennung, Stand und Signets.
 */
const VERZEICHNIS = 'kursbuch-eigene.json';

interface Verzeichniseintrag {
  id: string;
  datei: string;
  geaendertAm: string;
  linien?: LinienSignet[];
}

const dateiname = (titel: string): string => titel.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'tabelle';

export function packeSicherung(tabellen: GespeicherteTabelle[]): Uint8Array {
  const text = new TextEncoder();
  const vergeben = new Set<string>();
  const verzeichnis: Verzeichniseintrag[] = [];
  const dateien = tabellen.map((t) => {
    const stamm = dateiname(kopf(t.vorlage).titel);
    let datei = `${stamm}.json`;
    for (let nr = 2; vergeben.has(datei.toLowerCase()); nr++) datei = `${stamm}-${nr}.json`;
    vergeben.add(datei.toLowerCase());
    verzeichnis.push({ id: t.id, datei, geaendertAm: t.geaendertAm, ...(t.linien ? { linien: t.linien } : {}) });
    return { name: datei, inhalt: text.encode(JSON.stringify(t.vorlage, null, 1)) };
  });
  return schreibeZip([{ name: VERZEICHNIS, inhalt: text.encode(JSON.stringify({ tabellen: verzeichnis }, null, 1)) }, ...dateien]);
}

export interface Einleseergebnis {
  neu: number;
  ersetzt: number;
  /** Auf diesem Gerät gleich alt oder neuer: nicht angefasst. */
  behalten: number;
  /** Dateien, die keine Vorlage sind. */
  unlesbar: string[];
}

/**
 * Liest eine Sicherung ein. Eine Tabelle, die es hier schon gibt (gleiche Kennung), wird nur ersetzt, wenn die der
 * Sicherung neuer ist; so lassen sich zwei Geräte in beide Richtungen abgleichen. JSON-Dateien, die das Verzeichnis
 * nicht nennt (ein von Hand gepacktes Archiv), kommen als neue Tabellen dazu. Wirft, wenn das Archiv unlesbar ist.
 */
export async function liesSicherung(ablage: BrowserAblage, daten: Uint8Array): Promise<Einleseergebnis> {
  const dateien = (await liesZip(daten)).filter((d) => d.name.toLowerCase().endsWith('.json'));
  const lies = (inhalt: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(inhalt));
  const jeDatei = new Map<string, Verzeichniseintrag>();
  const liste = dateien.find((d) => d.name === VERZEICHNIS);
  if (liste) {
    try {
      const roh = lies(liste.inhalt) as { tabellen?: unknown };
      for (const e of Array.isArray(roh.tabellen) ? (roh.tabellen as Partial<Verzeichniseintrag>[]) : []) {
        if (e && typeof e.id === 'string' && /^[\w.-]{1,80}$/.test(e.id) && typeof e.datei === 'string' && typeof e.geaendertAm === 'string') {
          jeDatei.set(e.datei, { id: e.id, datei: e.datei, geaendertAm: e.geaendertAm, ...(Array.isArray(e.linien) ? { linien: e.linien } : {}) });
        }
      }
    } catch {
      // Ohne lesbares Verzeichnis zählen die Dateien als neue Tabellen.
    }
  }
  const hier = new Map(ablage.alle().map((t) => [t.id, t.geaendertAm]));
  const ergebnis: Einleseergebnis = { neu: 0, ersetzt: 0, behalten: 0, unlesbar: [] };
  for (const d of dateien) {
    if (d.name === VERZEICHNIS) continue;
    let vorlage;
    try {
      vorlage = inUmschlag(lies(d.inhalt));
    } catch {
      ergebnis.unlesbar.push(d.name);
      continue;
    }
    const e = jeDatei.get(d.name);
    const bisher = e ? hier.get(e.id) : undefined;
    if (e && bisher !== undefined && bisher >= e.geaendertAm) {
      ergebnis.behalten++;
      continue;
    }
    ablage.uebernimm({ id: e?.id ?? crypto.randomUUID(), vorlage, geaendertAm: e?.geaendertAm ?? new Date().toISOString(), ...(e?.linien ? { linien: e.linien } : {}) });
    if (bisher !== undefined) ergebnis.ersetzt++;
    else ergebnis.neu++;
  }
  if (ergebnis.neu + ergebnis.ersetzt + ergebnis.behalten === 0 && ergebnis.unlesbar.length === 0) throw new Error('Das Archiv enthält keine Tabellen.');
  return ergebnis;
}

/**
 * Liest eine Datei ein, wie sie aus der Dateiauswahl oder vom Hineinziehen kommt: eine Sicherung (ZIP) oder die
 * JSON-Datei einer einzelnen Vorlage, die als neue Tabelle dazukommt. Wirft mit einer Meldung für den Nutzer.
 */
export async function liesDatei(ablage: BrowserAblage, name: string, daten: Uint8Array): Promise<Einleseergebnis> {
  if (!name.toLowerCase().endsWith('.json')) return liesSicherung(ablage, daten);
  let vorlage;
  try {
    vorlage = inUmschlag(JSON.parse(new TextDecoder().decode(daten)));
  } catch {
    return { neu: 0, ersetzt: 0, behalten: 0, unlesbar: [name] };
  }
  ablage.uebernimm({ id: crypto.randomUUID(), vorlage, geaendertAm: new Date().toISOString() });
  return { neu: 1, ersetzt: 0, behalten: 0, unlesbar: [] };
}
