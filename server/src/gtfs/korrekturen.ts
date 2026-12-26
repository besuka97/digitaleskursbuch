import { existsSync, readFileSync } from 'node:fs';
import { VERKEHRSMITTEL, type VerkehrsmittelId, type VerkehrsmittelVorgabe } from '@kursbuch/shared';
import { jeZeile } from '../zeilenFehler.js';

/** Liefert das von Hand vorgegebene Verkehrsmittel einer Route oder null, wenn der Feed gilt. */
export type VerkehrsmittelKorrektur = (unternehmen: string, linienName: string, ausFeed: VerkehrsmittelId) => VerkehrsmittelId | null;

export const KORREKTUR_DATEI = 'verkehrsmittel.json';

const gleich = (text: string) => text.trim().toLowerCase();

/** Prüft den Inhalt von `verkehrsmittel.json` und liefert die Vorgaben in fester Form. Wirft mit verständlicher Meldung. */
export function pruefeVorgaben(roh: unknown): VerkehrsmittelVorgabe[] {
  const liste = (roh as { korrekturen?: unknown } | null)?.korrekturen;
  if (!Array.isArray(liste)) throw new Error('"korrekturen" fehlt oder ist keine Liste');
  const erlaubt = `(erlaubt: ${VERKEHRSMITTEL.map((v) => v.id).join(', ')})`;
  return jeZeile(liste, (eintrag, i) => {
    const e = (typeof eintrag === 'object' && eintrag !== null ? eintrag : {}) as Record<string, unknown>;
    const wo = `Eintrag ${i + 1}`;
    if (typeof e.unternehmen !== 'string' || e.unternehmen.trim() === '') throw new Error(`${wo}: "unternehmen" fehlt`);
    const vm = VERKEHRSMITTEL.find((v) => v.id === e.verkehrsmittel);
    if (!vm) throw new Error(`${wo}: "verkehrsmittel" ist unbekannt ${erlaubt}`);
    if (e.linie !== undefined && (typeof e.linie !== 'string' || e.linie.trim() === '')) throw new Error(`${wo}: "linie" ist kein Text`);
    const statt = e.statt === undefined ? undefined : VERKEHRSMITTEL.find((v) => v.id === e.statt)?.id;
    if (e.statt !== undefined && statt === undefined) throw new Error(`${wo}: "statt" ist unbekannt ${erlaubt}`);
    return {
      unternehmen: e.unternehmen.trim(),
      ...(typeof e.linie === 'string' ? { linie: e.linie.trim() } : {}),
      ...(statt ? { statt } : {}),
      verkehrsmittel: vm.id,
    };
  });
}

/** Die Vorgaben als Nachschlagefunktion. */
export function korrekturAus(vorgaben: VerkehrsmittelVorgabe[]): VerkehrsmittelKorrektur {
  const jeUnternehmen = new Map<string, VerkehrsmittelId>();
  const jeLinie = new Map<string, VerkehrsmittelId>();
  for (const e of vorgaben) {
    const statt = e.statt ?? '';
    if (e.linie !== undefined) jeLinie.set(`${gleich(e.unternehmen)}\u0001${gleich(e.linie)}\u0001${statt}`, e.verkehrsmittel);
    else jeUnternehmen.set(`${gleich(e.unternehmen)}\u0001${statt}`, e.verkehrsmittel);
  }
  return (unternehmen, linienName, ausFeed) => {
    const u = gleich(unternehmen);
    const l = `${u}\u0001${gleich(linienName)}`;
    return (
      jeLinie.get(`${l}\u0001${ausFeed}`) ?? jeLinie.get(`${l}\u0001`) ?? jeUnternehmen.get(`${u}\u0001${ausFeed}`) ?? jeUnternehmen.get(`${u}\u0001`) ?? null
    );
  };
}

/** Die Vorgaben aus `verkehrsmittel.json`, leer ohne Datei. Wirft bei einer fehlerhaften Datei. */
export function leseVorgaben(pfad: string): VerkehrsmittelVorgabe[] {
  if (!existsSync(pfad)) return [];
  let roh: unknown;
  try {
    roh = JSON.parse(readFileSync(pfad, 'utf8'));
  } catch (f) {
    throw new Error(`${pfad}: kein gültiges JSON (${f instanceof Error ? f.message : f})`);
  }
  try {
    return pruefeVorgaben(roh);
  } catch (f) {
    throw new Error(`${pfad}: ${f instanceof Error ? f.message : f}`);
  }
}

/**
 * Liest `verkehrsmittel.json`: Vorgaben für Feeds, die ein Verkehrsmittel falsch angeben.
 * `{ "korrekturen": [{ "unternehmen": "…", "linie": "…", "statt": "tram", "verkehrsmittel": "bus" }] }`; `linie` und
 * `statt` sind freiwillig. Mit `statt` gilt die Vorgabe nur für Routen, die der Feed unter diesem Verkehrsmittel
 * führt: So lässt sich ein Fehler richtigstellen, ohne die richtig eingeordneten Linien desselben Unternehmens
 * (etwa seine Rufbusse) mitzunehmen.
 * Eine Vorgabe mit Linie geht der ohne Linie vor, eine mit `statt` der ohne; bei gleichem Rang gilt die spätere.
 * Wirft bei einer fehlerhaften Datei: Ein Import mit halb gelesenen Korrekturen wäre schlimmer als keiner.
 */
export function leseVerkehrsmittelKorrekturen(pfad: string): VerkehrsmittelKorrektur | null {
  return existsSync(pfad) ? korrekturAus(leseVorgaben(pfad)) : null;
}
