import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GATTUNGS_FELDER, GATTUNGS_VORGABEN, SIGNET_FORMEN, VERKEHRSMITTEL, type GattungsRegel, type GattungsSignet, type VerkehrsmittelId } from '@kursbuch/shared';
import { jeZeile } from './zeilenFehler.js';

export const GATTUNGEN_DATEI = 'gattungen.json';

/** Was die Regeln von einer Fahrt wissen dürfen. */
export interface GattungsMerkmale {
  routeId: string;
  unternehmen: string;
  verkehrsmittel: VerkehrsmittelId;
  /** route_type des Feeds. */
  typ: number;
  linie: string;
  langname: string;
  zugnummer: string | null;
  /** Fahrtziel (trip_headsign); erst gelesen, wenn eine Regel danach fragt. */
  ziel: () => string;
}

/** Liefert die Gattung einer Fahrt, mit dem Signet ihrer Regel, oder null. */
export type GattungsFinder = (m: GattungsMerkmale) => { name: string; signet?: GattungsSignet } | null;

const BEREICH = /^(\d+)(?:\s*-\s*(\d+))?$/;
const text = (wert: unknown, wo: string, feld: string): string | undefined => {
  if (wert === undefined || wert === null || wert === '') return undefined;
  if (typeof wert !== 'string') throw new Error(`${wo}: "${feld}" ist kein Text`);
  return wert.trim() || undefined;
};

/** Prüft den Inhalt von `gattungen.json` und liefert die Regeln in fester Form. Wirft mit verständlicher Meldung. */
export function pruefeGattungen(roh: unknown): GattungsRegel[] {
  const liste = (roh as { regeln?: unknown } | null)?.regeln;
  if (!Array.isArray(liste)) throw new Error('"regeln" fehlt oder ist keine Liste');
  return jeZeile(liste, (eintrag, i) => {
    const e = (typeof eintrag === 'object' && eintrag !== null ? eintrag : {}) as Record<string, unknown>;
    const wo = `Regel ${i + 1}`;
    if (typeof e.gattung !== 'string') throw new Error(`${wo}: "gattung" fehlt (leer heißt: keine Gattung)`);
    const feed = text(e.feed, wo, 'feed');
    const unternehmen = text(e.unternehmen, wo, 'unternehmen');
    const muster = text(e.muster, wo, 'muster');
    if (muster !== undefined) {
      try {
        new RegExp(muster, 'u');
      } catch (f) {
        throw new Error(`${wo}: "muster" ist kein gültiger regulärer Ausdruck (${f instanceof Error ? f.message : f})`);
      }
    }
    if (e.verkehrsmittel !== undefined && e.verkehrsmittel !== '' && !VERKEHRSMITTEL.some((v) => v.id === e.verkehrsmittel)) {
      throw new Error(`${wo}: "verkehrsmittel" ist unbekannt (erlaubt: ${VERKEHRSMITTEL.map((v) => v.id).join(', ')})`);
    }
    if (e.feld !== undefined && e.feld !== '' && !GATTUNGS_FELDER.some((f) => f.id === e.feld)) {
      throw new Error(`${wo}: "feld" ist unbekannt (erlaubt: ${GATTUNGS_FELDER.map((f) => f.id).join(', ')})`);
    }
    const hex = (feld: 'farbe' | 'textfarbe' | 'rand'): string | undefined => {
      const wert = text(e[feld], wo, feld)?.replace(/^#/, '').toLowerCase();
      if (wert !== undefined && !/^[0-9a-f]{6}$/.test(wert)) throw new Error(`${wo}: "${feld}" erwartet sechs Hex-Ziffern`);
      return wert;
    };
    const farbe = hex('farbe');
    const textfarbe = hex('textfarbe');
    const rand = hex('rand');
    const form = e.form === undefined || e.form === null || e.form === '' ? undefined : SIGNET_FORMEN.find((f) => f.id === e.form)?.id;
    if (e.form && !form) throw new Error(`${wo}: "form" ist unbekannt (erlaubt: ${SIGNET_FORMEN.map((f) => f.id).join(', ')})`);
    if (!farbe && (textfarbe || rand || form)) throw new Error(`${wo}: Textfarbe, Rand und Form brauchen eine "farbe"`);
    const typ = e.typ === undefined ? [] : e.typ;
    if (!Array.isArray(typ) || typ.some((t) => !Number.isInteger(t) || t < 0)) throw new Error(`${wo}: "typ" ist keine Liste ganzer Zahlen`);
    const zugnummern = e.zugnummern === undefined ? [] : e.zugnummern;
    if (!Array.isArray(zugnummern) || zugnummern.some((z) => typeof z !== 'string' || !BEREICH.test(z.trim()))) {
      throw new Error(`${wo}: "zugnummern" erwartet Nummern oder Bereiche wie 85100-85199`);
    }
    return {
      ...(feed ? { feed } : {}),
      ...(unternehmen ? { unternehmen } : {}),
      ...(e.verkehrsmittel ? { verkehrsmittel: e.verkehrsmittel as VerkehrsmittelId } : {}),
      ...(typ.length > 0 ? { typ: typ as number[] } : {}),
      ...(zugnummern.length > 0 ? { zugnummern: (zugnummern as string[]).map((z) => z.trim().replace(/\s/g, '')) } : {}),
      ...(muster ? { muster, feld: (e.feld || 'linie') as NonNullable<GattungsRegel['feld']> } : {}),
      gattung: e.gattung.trim(),
      ...(farbe ? { farbe, ...(textfarbe ? { textfarbe } : {}), ...(rand ? { rand } : {}), ...(form ? { form } : {}) } : {}),
    };
  });
}

/** Die Regeln als Nachschlagefunktion. */
export function gattungsFinder(regeln: GattungsRegel[]): GattungsFinder {
  const finde = regelFinder(regeln);
  return (m) => {
    const t = finde(m);
    return t && t.name ? { name: t.name, ...(t.signet ? { signet: t.signet } : {}) } : null;
  };
}

/**
 * Welche Regel entscheidet über eine Fahrt? Liefert ihre Stelle (ab 0), die Gattung und das Signet; null, wenn keine
 * passt. Ein leerer Name heißt: Die Regel nimmt die Fahrt aus.
 */
export function regelFinder(regeln: GattungsRegel[]): (m: GattungsMerkmale) => { regel: number; name: string; signet?: GattungsSignet } | null {
  const fertig = regeln.map((r) => ({
    feed: r.feed ? `${r.feed}:` : null,
    unternehmen: r.unternehmen?.trim().toLowerCase() ?? null,
    verkehrsmittel: r.verkehrsmittel ?? null,
    typ: r.typ?.length ? new Set(r.typ) : null,
    nummern: r.zugnummern?.length
      ? r.zugnummern.map((z) => {
          const [, von, bis] = BEREICH.exec(z) ?? [];
          return { von: Number(von), bis: Number(bis ?? von) };
        })
      : null,
    muster: r.muster ? new RegExp(r.muster, 'u') : null,
    feld: r.feld ?? 'linie',
    gattung: r.gattung,
    signet: r.farbe ? { farbe: r.farbe, ...(r.textfarbe ? { textfarbe: r.textfarbe } : {}), ...(r.rand ? { rand: r.rand } : {}), ...(r.form ? { form: r.form } : {}) } : undefined,
  }));
  return (m) => {
    for (const [regel, r] of fertig.entries()) {
      if (r.feed !== null && !m.routeId.startsWith(r.feed)) continue;
      if (r.unternehmen !== null && r.unternehmen !== m.unternehmen.trim().toLowerCase()) continue;
      if (r.verkehrsmittel !== null && r.verkehrsmittel !== m.verkehrsmittel) continue;
      if (r.typ !== null && !r.typ.has(m.typ)) continue;
      if (r.nummern !== null) {
        const nr = m.zugnummer !== null && /^\d+$/.test(m.zugnummer.trim()) ? Number(m.zugnummer) : null;
        if (nr === null || !r.nummern.some((b) => nr >= b.von && nr <= b.bis)) continue;
      }
      let gattung = r.gattung;
      if (r.muster !== null) {
        const wert = r.feld === 'ziel' ? m.ziel() : r.feld === 'zugnummer' ? (m.zugnummer ?? '') : r.feld === 'langname' ? m.langname : m.linie;
        const treffer = r.muster.exec(wert);
        if (!treffer) continue;
        gattung = gattung.replace(/\$(\d)/g, (_, n: string) => treffer[Number(n)] ?? '');
      }
      return { regel, name: gattung.trim(), ...(r.signet ? { signet: r.signet } : {}) };
    }
    return null;
  };
}

/** Die Regeln aus `gattungen.json`; ohne Datei die Vorgaben. Wirft bei einer fehlerhaften Datei. */
export function leseGattungen(daten: string): GattungsRegel[] {
  const pfad = join(daten, GATTUNGEN_DATEI);
  if (!existsSync(pfad)) return GATTUNGS_VORGABEN;
  try {
    return pruefeGattungen(JSON.parse(readFileSync(pfad, 'utf8')));
  } catch (f) {
    throw new Error(`${pfad}: ${f instanceof Error ? f.message : f}`);
  }
}
