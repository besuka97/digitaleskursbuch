import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { VERKEHRSMITTEL, type SystemAuswahl, type SystemVorgabe, type VerkehrsmittelId } from '@kursbuch/shared';
import { jeZeile } from './zeilenFehler.js';

/**
 * Systeme, nach denen die Linienlisten gegliedert sind (S-Bahn RheinNeckar statt „DB Regio AG Mitte Region
 * Südwest“). Die Verwaltung pflegt sie in `<daten>/systeme.json`; eine Linie kann zu mehreren gehören.
 */
export const SYSTEME_DATEI = 'systeme.json';

/** Was die Zuordnung von einer Linie wissen muss. `feeds`: Kennungen vor dem Doppelpunkt ihrer Routen; `halte`: Namen in Kleinbuchstaben. */
export interface SystemLinie {
  feeds: readonly string[];
  unternehmen: string;
  verkehrsmittel: VerkehrsmittelId;
  name: string;
  halte: ReadonlySet<string>;
}

/** Die Namen der Systeme einer Linie, in der Reihenfolge der Datei; `kategorien` nennt je System das festgelegte Verkehrsmittel. */
export type SystemZuordnung = ((linie: SystemLinie) => string[]) & { kategorien?: ReadonlyMap<string, VerkehrsmittelId> };

export const KEINE_SYSTEME: SystemZuordnung = () => [];

const gleich = (text: string) => text.trim().toLowerCase();

const text = (wert: unknown, wo: string, feld: string): string | undefined => {
  if (wert === undefined || wert === null) return undefined;
  if (typeof wert !== 'string') throw new Error(`${wo}: "${feld}" ist kein Text`);
  return wert.trim() === '' ? undefined : wert.trim();
};

const liste = (wert: unknown, wo: string, feld: string): string[] | undefined => {
  if (wert === undefined || wert === null) return undefined;
  if (!Array.isArray(wert) || wert.some((w) => typeof w !== 'string')) throw new Error(`${wo}: "${feld}" ist keine Liste von Texten`);
  const namen = (wert as string[]).map((w) => w.trim()).filter((w) => w !== '');
  return namen.length > 0 ? namen : undefined;
};

const verkehrsmittelAus = (wert: unknown, wo: string): VerkehrsmittelId | undefined => {
  if (wert === undefined || wert === null || wert === '') return undefined;
  const verkehrsmittel = VERKEHRSMITTEL.find((v) => v.id === wert)?.id;
  if (!verkehrsmittel) throw new Error(`${wo}: "verkehrsmittel" ist unbekannt (erlaubt: ${VERKEHRSMITTEL.map((v) => v.id).join(', ')})`);
  return verkehrsmittel;
};

function pruefeAuswahl(roh: unknown, wo: string): SystemAuswahl {
  const e = (typeof roh === 'object' && roh !== null ? roh : {}) as Record<string, unknown>;
  const feed = text(e.feed, wo, 'feed');
  const unternehmen = text(e.unternehmen, wo, 'unternehmen');
  const muster = text(e.muster, wo, 'muster');
  const halt = text(e.halt, wo, 'halt');
  const linien = liste(e.linien, wo, 'linien');
  const ohne = liste(e.ohne, wo, 'ohne');
  const verkehrsmittel = verkehrsmittelAus(e.verkehrsmittel, wo);
  if (muster !== undefined) {
    try {
      new RegExp(muster);
    } catch (fehler) {
      throw new Error(`${wo}: "muster" ist kein gültiger regulärer Ausdruck (${fehler instanceof Error ? fehler.message : fehler})`);
    }
  }
  if (!feed && !unternehmen && !verkehrsmittel && !linien && !muster && !halt) {
    throw new Error(`${wo}: mindestens eine Bedingung fehlt (feed, unternehmen, verkehrsmittel, linien, muster oder halt)`);
  }
  return {
    ...(feed ? { feed } : {}),
    ...(unternehmen ? { unternehmen } : {}),
    ...(verkehrsmittel ? { verkehrsmittel } : {}),
    ...(linien ? { linien } : {}),
    ...(muster ? { muster } : {}),
    ...(ohne ? { ohne } : {}),
    ...(halt ? { halt } : {}),
  };
}

/** Prüft den Inhalt von `systeme.json` und liefert die Systeme in fester Form. Wirft mit verständlicher Meldung. */
export function pruefeSysteme(roh: unknown): SystemVorgabe[] {
  const systeme = (roh as { systeme?: unknown } | null)?.systeme;
  if (!Array.isArray(systeme)) throw new Error('"systeme" fehlt oder ist keine Liste');
  const namen = new Set<string>();
  return jeZeile(systeme, (eintrag, i) => {
    const e = (typeof eintrag === 'object' && eintrag !== null ? eintrag : {}) as Record<string, unknown>;
    const wo = `System ${i + 1}`;
    const name = text(e.name, wo, 'name');
    if (!name) throw new Error(`${wo}: "name" fehlt`);
    if (namen.has(gleich(name))) throw new Error(`${wo}: Den Namen „${name}“ gibt es schon`);
    namen.add(gleich(name));
    if (!Array.isArray(e.auswahl) || e.auswahl.length === 0) throw new Error(`${wo} („${name}“): "auswahl" fehlt oder ist leer`);
    const verkehrsmittel = verkehrsmittelAus(e.verkehrsmittel, wo);
    return { name, ...(verkehrsmittel ? { verkehrsmittel } : {}), auswahl: e.auswahl.map((a: unknown, j) => pruefeAuswahl(a, `${wo}, Auswahl ${j + 1}`)) };
  });
}

/** Die Systeme aus `systeme.json`, leer ohne Datei. Wirft bei einer fehlerhaften Datei. */
export function leseSysteme(daten: string): SystemVorgabe[] {
  const pfad = join(daten, SYSTEME_DATEI);
  if (!existsSync(pfad)) return [];
  let roh: unknown;
  try {
    roh = JSON.parse(readFileSync(pfad, 'utf8'));
  } catch (f) {
    throw new Error(`${pfad}: kein gültiges JSON (${f instanceof Error ? f.message : f})`);
  }
  try {
    return pruefeSysteme(roh);
  } catch (f) {
    throw new Error(`${pfad}: ${f instanceof Error ? f.message : f}`);
  }
}

/** Eine Auswahl in der Form, in der sie viele Linien schnell prüft. */
function bereite(auswahl: SystemAuswahl): (linie: SystemLinie) => boolean {
  const unternehmen = auswahl.unternehmen === undefined ? null : gleich(auswahl.unternehmen);
  const linien = auswahl.linien ? new Set(auswahl.linien.map(gleich)) : null;
  const ohne = auswahl.ohne ? new Set(auswahl.ohne.map(gleich)) : null;
  const muster = auswahl.muster === undefined ? null : new RegExp(auswahl.muster);
  const halt = auswahl.halt === undefined ? null : gleich(auswahl.halt);
  return (l) => {
    if (auswahl.feed !== undefined && !l.feeds.includes(auswahl.feed)) return false;
    if (unternehmen !== null && gleich(l.unternehmen) !== unternehmen) return false;
    if (auswahl.verkehrsmittel !== undefined && l.verkehrsmittel !== auswahl.verkehrsmittel) return false;
    const name = gleich(l.name);
    if (linien && !linien.has(name)) return false;
    if (ohne?.has(name)) return false;
    if (muster && !muster.test(l.name)) return false;
    if (halt !== null && !l.halte.has(halt)) return false;
    return true;
  };
}

/** Trifft die Auswahl diese Linie? */
export function trifft(auswahl: SystemAuswahl, linie: SystemLinie): boolean {
  return bereite(auswahl)(linie);
}

/** Die Systeme als Nachschlagefunktion. */
export function zuordnungAus(vorgaben: SystemVorgabe[]): SystemZuordnung {
  if (vorgaben.length === 0) return KEINE_SYSTEME;
  const systeme = vorgaben.map((s) => ({ name: s.name, auswahl: s.auswahl.map(bereite) }));
  const kategorien = new Map(vorgaben.flatMap((s) => (s.verkehrsmittel ? [[s.name, s.verkehrsmittel] as const] : [])));
  return Object.assign((linie: SystemLinie) => systeme.filter((s) => s.auswahl.some((a) => a(linie))).map((s) => s.name), { kategorien });
}
