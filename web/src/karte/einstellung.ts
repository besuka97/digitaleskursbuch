import { KARTEN_ZOOM, VERKEHRSMITTEL, type VerkehrsmittelId } from '@kursbuch/shared';

/** Was jemand an der Karte selbst eingestellt hat; bleibt in diesem Browser. */
export interface KartenEinstellung {
  /** Abgeschaltete Verkehrsmittel. */
  aus: VerkehrsmittelId[];
  /** Eigene Zoomstufen, ab denen ein Verkehrsmittel erscheint; nicht genannte gelten wie vorgegeben. */
  ab: Partial<Record<VerkehrsmittelId, number>>;
}

const SCHLUESSEL = 'kursbuch.karte';
export const ZOOM_VON = 3;
export const ZOOM_BIS = 18;
/** Über jeder Zoomstufe der Karte: So nennt die Anfrage ein abgeschaltetes Verkehrsmittel. */
const NIE = 99;

const istVm = (x: unknown): x is VerkehrsmittelId => VERKEHRSMITTEL.some((v) => v.id === x);

export function liesKartenEinstellung(): KartenEinstellung {
  try {
    const roh = JSON.parse(localStorage.getItem(SCHLUESSEL) ?? 'null') as { aus?: unknown; ab?: unknown } | null;
    const ab: KartenEinstellung['ab'] = {};
    for (const [vm, stufe] of Object.entries((roh?.ab ?? {}) as Record<string, unknown>)) {
      if (istVm(vm) && Number.isInteger(stufe) && (stufe as number) >= ZOOM_VON && (stufe as number) <= ZOOM_BIS) ab[vm] = stufe as number;
    }
    return { aus: Array.isArray(roh?.aus) ? roh.aus.filter(istVm) : [], ab };
  } catch {
    return { aus: [], ab: {} };
  }
}

export function merkeKartenEinstellung(e: KartenEinstellung): void {
  try {
    localStorage.setItem(SCHLUESSEL, JSON.stringify(e));
  } catch {
    // Ohne Speicher gilt die Einstellung nur für diesen Besuch.
  }
}

/** Ab welcher Zoomstufe das Verkehrsmittel erscheint; abgeschaltet nie. */
export const stufeVon = (e: KartenEinstellung, vm: VerkehrsmittelId): number => (e.aus.includes(vm) ? NIE : (e.ab[vm] ?? KARTEN_ZOOM[vm]));

/** Die Abweichungen von der Vorgabe für die Anfrage an den Server (`bus:11,fernverkehr:99`); leer ohne solche. */
export function alsParameter(e: KartenEinstellung): string {
  return VERKEHRSMITTEL.flatMap((v) => (stufeVon(e, v.id) === KARTEN_ZOOM[v.id] ? [] : [`${v.id}:${stufeVon(e, v.id)}`])).join(',');
}
