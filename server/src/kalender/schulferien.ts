import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { datumAusIndex, zeitraumLaenge } from './datum.js';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
/** Schutz vor Tippfehlern wie einem Ende im falschen Jahrzehnt. */
const LAENGSTER_ZEITRAUM = 100;

function tageVon(von: string, bis: string, nr: number): string[] {
  if (!ISO.test(von)) throw new Error(`Zeitraum ${nr}: "von" ist kein Datum der Form JJJJ-MM-TT`);
  if (!ISO.test(bis)) throw new Error(`Zeitraum ${nr}: "bis" ist kein Datum der Form JJJJ-MM-TT`);
  if (bis < von) throw new Error(`Zeitraum ${nr}: "bis" liegt vor "von"`);
  const laenge = zeitraumLaenge(von, bis);
  if (laenge > LAENGSTER_ZEITRAUM) throw new Error(`Zeitraum ${nr}: länger als ${LAENGSTER_ZEITRAUM} Tage`);
  return Array.from({ length: laenge }, (_, i) => datumAusIndex(von, i));
}

/**
 * Liest Schulferien als Menge von Tagen (JJJJ-MM-TT).
 * - json: `{ "zeitraeume": [ { "name": "…", "von": "2026-12-23", "bis": "2027-01-09" } ] }`, „bis“ ist der letzte Ferientag.
 * - ics: iCalendar mit ganztägigen Terminen, wie ihn die Kultusministerien und Ferienportale anbieten.
 */
export function leseSchulferien(text: string, format: 'json' | 'ics'): Set<string> {
  const tage = new Set<string>();
  if (format === 'json') {
    let roh: unknown;
    try {
      roh = JSON.parse(text);
    } catch (fehler) {
      throw new Error(`kein gültiges JSON (${fehler instanceof Error ? fehler.message : fehler})`);
    }
    const liste = (roh as { zeitraeume?: unknown } | null)?.zeitraeume;
    if (!Array.isArray(liste)) throw new Error('"zeitraeume" fehlt oder ist keine Liste');
    liste.forEach((z: { von?: unknown; bis?: unknown }, i) => {
      for (const t of tageVon(String(z?.von ?? ''), String(z?.bis ?? z?.von ?? ''), i + 1)) tage.add(t);
    });
    return tage;
  }
  // iCalendar: Folgezeilen (beginnen mit Leerzeichen) gehören zur Zeile davor.
  const zeilen = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const iso = (wert: string) => `${wert.slice(0, 4)}-${wert.slice(4, 6)}-${wert.slice(6, 8)}`;
  let start: string | null = null;
  let ende: string | null = null;
  let nr = 0;
  for (const zeile of zeilen) {
    const m = /^(DTSTART|DTEND)[^:]*:(\d{8})/.exec(zeile);
    if (zeile.startsWith('BEGIN:VEVENT')) {
      start = null;
      ende = null;
    } else if (m) {
      if (m[1] === 'DTSTART') start = iso(m[2]);
      else ende = iso(m[2]);
    } else if (zeile.startsWith('END:VEVENT') && start) {
      nr++;
      // DTEND ist bei ganztägigen Terminen der Tag nach dem letzten Tag.
      const letzter = ende && ende > start ? datumAusIndex(ende, -1) : start;
      for (const t of tageVon(start, letzter, nr)) tage.add(t);
    }
  }
  if (nr === 0) throw new Error('keine Termine (VEVENT) gefunden');
  return tage;
}

export interface Schulferien {
  /** Zählt hoch, wenn die Datei neu eingelesen wurde. */
  stand: number;
  /** Name der Datei, aus der die Tage stammen; null ohne Datei. */
  quelle: string | null;
  tage: Set<string>;
}

const DATEIEN = [
  { name: 'schulferien.json', format: 'json' as const },
  { name: 'schulferien.ics', format: 'ics' as const },
];

/**
 * Schulferien aus `schulferien.json` oder `schulferien.ics` im Datenordner. Die Datei wird
 * im Betrieb gelegentlich ersetzt: Änderungen werden ohne Neustart bemerkt (Prüfung alle paar Sekunden).
 */
export function oeffneSchulferien(ordner: string, protokoll: (t: string) => void, jetzt: () => number = Date.now): () => Schulferien {
  let aktuell: Schulferien = { stand: 0, quelle: null, tage: new Set() };
  let kennung = '';
  let geprueft = -Infinity;
  const pruefe = () => {
    const datei = DATEIEN.find((d) => existsSync(join(ordner, d.name)));
    let neu = '';
    try {
      if (datei) neu = `${datei.name}:${statSync(join(ordner, datei.name)).mtimeMs}`;
    } catch {
      neu = '';
    }
    if (neu === kennung) return;
    kennung = neu;
    if (!datei) {
      aktuell = { stand: aktuell.stand + 1, quelle: null, tage: new Set() };
      protokoll(`Keine Schulferien hinterlegt (${DATEIEN.map((d) => d.name).join(' oder ')} im Datenordner).`);
      return;
    }
    try {
      const tage = leseSchulferien(readFileSync(join(ordner, datei.name), 'utf8'), datei.format);
      aktuell = { stand: aktuell.stand + 1, quelle: datei.name, tage };
      const sortiert = [...tage].sort();
      protokoll(`Schulferien eingelesen aus ${datei.name}: ${tage.size} Tage, ${sortiert[0] ?? '–'} bis ${sortiert[sortiert.length - 1] ?? '–'}`);
    } catch (fehler) {
      // Die bisherigen Ferien bleiben gültig, bis die Datei wieder lesbar ist.
      protokoll(`Schulferien nicht übernommen (${datei.name}): ${fehler instanceof Error ? fehler.message : fehler}`);
    }
  };
  return () => {
    if (jetzt() - geprueft >= 5_000) {
      geprueft = jetzt();
      pruefe();
    }
    return aktuell;
  };
}
