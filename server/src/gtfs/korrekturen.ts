import { existsSync, readFileSync } from 'node:fs';
import { VERKEHRSMITTEL, type VerkehrsmittelId } from '@kursbuch/shared';

/** Liefert das von Hand vorgegebene Verkehrsmittel einer Route oder null, wenn der Feed gilt. */
export type VerkehrsmittelKorrektur = (unternehmen: string, linienName: string, ausFeed: VerkehrsmittelId) => VerkehrsmittelId | null;

export const KORREKTUR_DATEI = 'verkehrsmittel.json';

const gleich = (text: string) => text.trim().toLowerCase();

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
  if (!existsSync(pfad)) return null;
  const fehler = (text: string) => new Error(`${pfad}: ${text}`);
  let roh: unknown;
  try {
    roh = JSON.parse(readFileSync(pfad, 'utf8'));
  } catch (f) {
    throw fehler(`kein gültiges JSON (${f instanceof Error ? f.message : f})`);
  }
  const liste = (roh as { korrekturen?: unknown } | null)?.korrekturen;
  if (!Array.isArray(liste)) throw fehler('"korrekturen" fehlt oder ist keine Liste');
  const jeUnternehmen = new Map<string, VerkehrsmittelId>();
  const jeLinie = new Map<string, VerkehrsmittelId>();
  liste.forEach((eintrag: unknown, i) => {
    const e = (typeof eintrag === 'object' && eintrag !== null ? eintrag : {}) as Record<string, unknown>;
    const wo = `Eintrag ${i + 1}`;
    if (typeof e.unternehmen !== 'string' || e.unternehmen.trim() === '') throw fehler(`${wo}: "unternehmen" fehlt`);
    const vm = VERKEHRSMITTEL.find((v) => v.id === e.verkehrsmittel);
    if (!vm) throw fehler(`${wo}: "verkehrsmittel" ist unbekannt (erlaubt: ${VERKEHRSMITTEL.map((v) => v.id).join(', ')})`);
    if (e.linie !== undefined && (typeof e.linie !== 'string' || e.linie.trim() === '')) throw fehler(`${wo}: "linie" ist kein Text`);
    const statt = e.statt === undefined ? '' : VERKEHRSMITTEL.find((v) => v.id === e.statt)?.id;
    if (statt === undefined) throw fehler(`${wo}: "statt" ist unbekannt (erlaubt: ${VERKEHRSMITTEL.map((v) => v.id).join(', ')})`);
    if (typeof e.linie === 'string') jeLinie.set(`${gleich(e.unternehmen)}\u0001${gleich(e.linie)}\u0001${statt}`, vm.id);
    else jeUnternehmen.set(`${gleich(e.unternehmen)}\u0001${statt}`, vm.id);
  });
  return (unternehmen, linienName, ausFeed) => {
    const u = gleich(unternehmen);
    const l = `${u}\u0001${gleich(linienName)}`;
    return (
      jeLinie.get(`${l}\u0001${ausFeed}`) ?? jeLinie.get(`${l}\u0001`) ?? jeUnternehmen.get(`${u}\u0001${ausFeed}`) ?? jeUnternehmen.get(`${u}\u0001`) ?? null
    );
  };
}
