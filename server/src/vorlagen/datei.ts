import { readFileSync } from 'node:fs';
import { ANSCHLUESSE_HOECHSTENS, ANSCHLUSS_HALTE_HOECHSTENS, ANSCHLUSS_UEBERGANG_HOECHSTENS, SIGNETE_HOECHSTENS, VERKEHRSMITTEL, type AnschlussHalt, type Anschlussleiste, type ExportRouteSection, type FahrplantabelleTimetablePersisted, type KursbuchZusatz, type SignetWahl, type VerkehrsmittelId, type VorlagenArt, type VorlagenDatei } from '@kursbuch/shared';

const ARTEN: VorlagenArt[] = ['linie', 'familie', 'strecke'];

function istObjekt(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/** Prüft den Zusatzblock; falsche Typen würden sonst erst beim Tabellenabruf auffallen. */
function leseZusatz(roh: unknown): KursbuchZusatz | undefined {
  if (roh === undefined || roh === null) return undefined;
  if (!istObjekt(roh)) throw new Error('"kursbuch" ist kein Objekt');
  const text = (feld: string): string | undefined => {
    const w = roh[feld];
    if (w === undefined || w === null) return undefined;
    if (typeof w !== 'string') throw new Error(`"kursbuch.${feld}" ist kein Text`);
    return w;
  };
  const verkehrsmittel = VERKEHRSMITTEL.find((v) => v.id === roh.verkehrsmittel)?.id;
  if (roh.verkehrsmittel !== undefined && roh.verkehrsmittel !== null && !verkehrsmittel) {
    throw new Error(`"kursbuch.verkehrsmittel" ist unbekannt (erlaubt: ${VERKEHRSMITTEL.map((v) => v.id).join(', ')})`);
  }
  const arten = (w: unknown, wo: string): VerkehrsmittelId[] | undefined => {
    if (w === undefined || w === null) return undefined;
    if (!Array.isArray(w) || w.some((a) => !VERKEHRSMITTEL.some((v) => v.id === a))) throw new Error(`${wo} ist keine Liste bekannter Verkehrsmittel (erlaubt: ${VERKEHRSMITTEL.map((v) => v.id).join(', ')})`);
    return [...new Set(w as VerkehrsmittelId[])];
  };
  const liste = (feld: string): string[] | undefined => {
    const w = roh[feld];
    if (w === undefined || w === null) return undefined;
    if (!Array.isArray(w) || w.some((r) => typeof r !== 'string')) throw new Error(`"kursbuch.${feld}" ist keine Liste von Texten`);
    return w as string[];
  };
  const wahr = (feld: string): boolean | undefined => {
    const w = roh[feld];
    if (w === undefined || w === null) return undefined;
    if (typeof w !== 'boolean') throw new Error(`"kursbuch.${feld}" ist weder true noch false`);
    return w;
  };
  const minuten = (feld: string): number | undefined => {
    const w = roh[feld];
    if (w === undefined || w === null) return undefined;
    if (typeof w !== 'number' || !Number.isFinite(w) || w < 0 || w > 120) throw new Error(`"kursbuch.${feld}" ist keine Zahl von 0 bis 120`);
    return w;
  };
  const signete = (): SignetWahl[] | undefined => {
    const w = roh.signete;
    if (w === undefined || w === null) return undefined;
    if (!Array.isArray(w) || w.length > SIGNETE_HOECHSTENS) throw new Error(`"kursbuch.signete" ist keine Liste mit höchstens ${SIGNETE_HOECHSTENS} Einträgen`);
    return w.map((s: unknown, i) => {
      const vm = istObjekt(s) ? VERKEHRSMITTEL.find((v) => v.id === s.verkehrsmittel)?.id : undefined;
      if (!istObjekt(s) || typeof s.name !== 'string' || s.name === '' || !vm || (s.unternehmen !== undefined && s.unternehmen !== null && typeof s.unternehmen !== 'string')) {
        throw new Error(`"kursbuch.signete[${i}]" braucht einen Namen, ein bekanntes Verkehrsmittel und höchstens ein Unternehmen als Text`);
      }
      return { name: s.name, verkehrsmittel: vm, unternehmen: (s.unternehmen as string | null | undefined) ?? '', ...(s.haupt === true ? { haupt: true as const } : {}) };
    });
  };
  const anschluesse = (): Anschlussleiste[] | undefined => {
    const w = roh.anschluesse;
    if (w === undefined || w === null) return undefined;
    if (!Array.isArray(w) || w.length > ANSCHLUESSE_HOECHSTENS) throw new Error(`"kursbuch.anschluesse" ist keine Liste mit höchstens ${ANSCHLUESSE_HOECHSTENS} Einträgen`);
    return w.map((a: unknown, i) => {
      const wo = `"kursbuch.anschluesse[${i}]"`;
      if (!istObjekt(a)) throw new Error(`${wo} ist kein Objekt`);
      const pflicht = (feld: string): string => {
        const t = a[feld];
        if (typeof t !== 'string' || t === '' || t.length > 200) throw new Error(`${wo} braucht "${feld}" als Text`);
        return t;
      };
      const frei = (feld: string): string => {
        const t = a[feld] ?? '';
        if (typeof t !== 'string' || t.length > 2000) throw new Error(`${wo}: "${feld}" ist kein Text`);
        return t;
      };
      const texte = (feld: string, hoechstens: number): string[] => {
        const l = a[feld] ?? [];
        if (!Array.isArray(l) || l.length > hoechstens || l.some((r) => typeof r !== 'string')) throw new Error(`${wo}: "${feld}" ist keine Liste von Texten`);
        return l as string[];
      };
      const halt = (h: unknown, feld: string): AnschlussHalt => {
        if (!istObjekt(h) || typeof h.stopRef !== 'string' || h.stopRef === '' || (h.label !== undefined && h.label !== null && (typeof h.label !== 'string' || h.label.length > 80))) {
          throw new Error(`${wo}: "${feld}" braucht einen Halt (stopRef) und höchstens einen Namen mit 80 Zeichen`);
        }
        const s = h.stops;
        if (s !== undefined && s !== null && (!Array.isArray(s) || s.length > VORLAGE_HOECHSTENS.halteJeZeile || s.some((x) => typeof x !== 'string' || x === ''))) {
          throw new Error(`${wo}: "${feld}" nennt in "stops" keine Liste von höchstens ${VORLAGE_HOECHSTENS.halteJeZeile} Haltkennungen`);
        }
        return {
          stopRef: h.stopRef,
          ...(typeof h.label === 'string' && h.label !== '' ? { label: h.label } : {}),
          ...(Array.isArray(s) && s.length > 0 ? { stops: s as string[] } : {}),
        };
      };
      if (a.richtung !== 'von' && a.richtung !== 'nach') throw new Error(`${wo}: "richtung" ist weder "von" noch "nach"`);
      if (a.lineFilterMode !== undefined && a.lineFilterMode !== 'positive' && a.lineFilterMode !== 'negative') throw new Error(`${wo}: "lineFilterMode" ist unbekannt`);
      // Ohne Halte ist die Leiste noch nicht fertig (im Editor gerade angelegt); sie wird beim Rechnen übergangen.
      if (!Array.isArray(a.halte) || a.halte.length > ANSCHLUSS_HALTE_HOECHSTENS) throw new Error(`${wo} braucht eine Liste mit höchstens ${ANSCHLUSS_HALTE_HOECHSTENS} Halten`);
      const u = a.uebergang;
      if (u !== undefined && u !== null && (typeof u !== 'number' || !Number.isFinite(u) || u < 0 || u > ANSCHLUSS_UEBERGANG_HOECHSTENS)) {
        throw new Error(`${wo}: "uebergang" ist keine Zahl von 0 bis ${ANSCHLUSS_UEBERGANG_HOECHSTENS}`);
      }
      return {
        id: pflicht('id'),
        bezug: pflicht('bezug'),
        richtung: a.richtung,
        lineFilterMode: a.lineFilterMode === 'negative' ? 'negative' : 'positive',
        linePrimaryText: frei('linePrimaryText'),
        lineHardExcludeText: frei('lineHardExcludeText'),
        verkehrsmittel: arten(a.verkehrsmittel, `${wo}: "verkehrsmittel"`) ?? [],
        ...(a.routeIds !== undefined && a.routeIds !== null ? { routeIds: texte('routeIds', 2000) } : {}),
        ...(a.umstieg !== undefined && a.umstieg !== null ? { umstieg: halt(a.umstieg, 'umstieg') } : {}),
        ...(typeof u === 'number' ? { uebergang: u } : {}),
        halte: a.halte.map((h: unknown) => halt(h, 'halte')),
      };
    });
  };
  const routeIds = liste('routeIds');
  const art = roh.art === undefined || roh.art === null ? undefined : ARTEN.find((a) => a === roh.art);
  if (roh.art !== undefined && roh.art !== null && !art) throw new Error(`"kursbuch.art" ist unbekannt (erlaubt: ${ARTEN.join(', ')})`);
  return {
    art,
    linien: liste('linien'),
    verkehrsmittel,
    filterVerkehrsmittel: arten(roh.filterVerkehrsmittel, '"kursbuch.filterVerkehrsmittel"'),
    unternehmen: text('unternehmen'),
    linienFarbe: text('linienFarbe'),
    linienTextfarbe: text('linienTextfarbe'),
    routeIds,
    nurSchneller: liste('nurSchneller'),
    schnellerToleranz: minuten('schnellerToleranz'),
    gegenrichtungId: text('gegenrichtungId'),
    fruehereKennungen: liste('fruehereKennungen'),
    beideRichtungen: wahr('beideRichtungen'),
    gegenTitel: text('gegenTitel'),
    gegenRichtung: text('gegenRichtung'),
    ordner: text('ordner'),
    linie: text('linie'),
    bearbeitet: wahr('bearbeitet'),
    ring: wahr('ring'),
    signete: signete(),
    takt: wahr('takt'),
    zugnummern: wahr('zugnummern'),
    gattungen: wahr('gattungen'),
    zugnummernMitNullen: wahr('zugnummernMitNullen'),
    fluegel: wahr('fluegel'),
    anschluesse: anschluesse(),
  };
}

/**
 * Liest eine Vorlagendatei. Akzeptiert das eigene Format, FaspuleWeb-Dateien
 * (`{ schemaVersion: 1, timetable }`) und eine nackte `timetable`.
 * Wirft mit verständlicher Meldung, wenn die Datei unbrauchbar ist.
 */
export function leseVorlagenDatei(pfad: string): VorlagenDatei {
  let roh: unknown;
  try {
    roh = JSON.parse(readFileSync(pfad, 'utf8'));
  } catch (fehler) {
    throw new Error(`kein gültiges JSON (${fehler instanceof Error ? fehler.message : fehler})`);
  }
  return pruefeVorlage(roh);
}

/** Grenzen für Vorlagen, die über die Oberfläche kommen. */
export const VORLAGE_HOECHSTENS = { bytes: 256 * 1024, zeilen: 400, abschnitte: 40, gruppen: 26, halteJeZeile: 12, zeilenname: 80 };

/** Meldung, wenn die Vorlage zu groß für Editor und offene Routen ist, sonst null. */
export function pruefeGroesse(datei: VorlagenDatei): string | null {
  const abschnitte = datei.timetable.routeSections;
  if (abschnitte.length > VORLAGE_HOECHSTENS.abschnitte) return `Die Vorlage hat mehr als ${VORLAGE_HOECHSTENS.abschnitte} Abschnitte.`;
  const zeilen = abschnitte.reduce((n, a) => n + a.rows.length, 0);
  if (zeilen > VORLAGE_HOECHSTENS.zeilen) return `Die Vorlage hat mehr als ${VORLAGE_HOECHSTENS.zeilen} Zeilen.`;
  // Jede Gruppe kostet Rechenzeit je Fahrt: nur die Nummern, die der Editor vergibt (A bis Z).
  const gruppenOk = (n: number) => Number.isInteger(n) && n >= 1 && n <= VORLAGE_HOECHSTENS.gruppen;
  for (const a of abschnitte) {
    for (const z of a.rows) {
      const { requiredInGroups, excludedInGroups } = z as { requiredInGroups?: number[] | null; excludedInGroups?: number[] | null };
      for (const g of [requiredInGroups, excludedInGroups]) {
        if (g && (g.length > VORLAGE_HOECHSTENS.gruppen || !g.every(gruppenOk))) {
          return `Bedienungsgruppen müssen Nummern von 1 bis ${VORLAGE_HOECHSTENS.gruppen} sein.`;
        }
      }
      // Jeder weitere Halt einer Zeile kostet Rechenzeit je Fahrt.
      const zeile = z as { stops?: string[] | null; label?: string | null };
      if ((zeile.stops?.length ?? 0) > VORLAGE_HOECHSTENS.halteJeZeile) return `Eine Zeile kann höchstens ${VORLAGE_HOECHSTENS.halteJeZeile} Halte zusammenfassen.`;
      if ((zeile.label?.length ?? 0) > VORLAGE_HOECHSTENS.zeilenname) return `Der Name einer Zeile darf höchstens ${VORLAGE_HOECHSTENS.zeilenname} Zeichen haben.`;
    }
  }
  return null;
}

/** Trägt die Datei das Merkmal, dass sie in der Verwaltung bearbeitet wurde? Unlesbar gilt als nein. */
export function istBearbeitet(pfad: string): boolean {
  try {
    const roh = JSON.parse(readFileSync(pfad, 'utf8')) as { kursbuch?: { bearbeitet?: unknown } } | null;
    return roh?.kursbuch?.bearbeitet === true;
  } catch {
    return false;
  }
}

/**
 * Prüft eine schon gelesene Vorlage und liefert sie in fester Form. `roh` bleibt unverändert.
 * Wirft mit verständlicher Meldung, wenn sie unbrauchbar ist.
 */
export function pruefeVorlage(roh: unknown): VorlagenDatei {
  if (!istObjekt(roh)) throw new Error('kein JSON-Objekt');
  const t = istObjekt(roh.timetable) ? roh.timetable : Array.isArray(roh.routeSections) ? roh : null;
  if (!t) throw new Error('"timetable" fehlt');
  if (!Array.isArray(t.routeSections)) throw new Error('"routeSections" fehlt');

  const abschnitte: ExportRouteSection[] = t.routeSections.map((a: unknown, i: number) => {
    if (!istObjekt(a) || !Array.isArray(a.rows)) throw new Error(`Abschnitt ${i + 1} hat keine Zeilen`);
    for (const z of a.rows) {
      if (!istObjekt(z) || (z.kind !== 'station' && z.kind !== 'property')) throw new Error(`Abschnitt ${i + 1}: unbekannte Zeilenart`);
      if (z.kind === 'station' && (typeof z.stopRef !== 'string' || z.stopRef === '')) {
        throw new Error(`Abschnitt ${i + 1}: Haltzeile ohne stopRef`);
      }
      if (z.kind === 'station') {
        for (const feld of ['requiredInGroups', 'excludedInGroups'] as const) {
          const g = z[feld];
          if (g !== undefined && g !== null && (!Array.isArray(g) || g.some((n) => typeof n !== 'number'))) {
            throw new Error(`Abschnitt ${i + 1}: "${feld}" ist keine Liste von Zahlen`);
          }
        }
        const leerOderText = (wert: unknown) => wert === undefined || wert === null || typeof wert === 'string';
        if (!leerOderText(z.label)) throw new Error(`Abschnitt ${i + 1}: "label" ist kein Text`);
        if (!leerOderText(z.basePlatform)) throw new Error(`Abschnitt ${i + 1}: "basePlatform" ist kein Text`);
        const s = z.stops;
        if (s !== undefined && s !== null && (!Array.isArray(s) || s.some((ref) => typeof ref !== 'string' || ref === ''))) {
          throw new Error(`Abschnitt ${i + 1}: "stops" ist keine Liste von Haltkennungen`);
        }
      }
    }
    return {
      id: String(a.id ?? i),
      name: String(a.name ?? ''),
      indentationLevel: Number(a.indentationLevel) || 0,
      // Ohne stationId steht jede Zeile für ihren eigenen Halt.
      rows: (a.rows as Record<string, unknown>[]).map((z) =>
        z.kind === 'station' && (typeof z.stationId !== 'string' || z.stationId === '') ? { ...z, stationId: z.stopRef } : z,
      ) as unknown as ExportRouteSection['rows'],
    };
  });

  const timetable: FahrplantabelleTimetablePersisted = {
    id: String(t.id ?? ''),
    identifier: String(t.identifier ?? ''),
    title: String(t.title ?? ''),
    direction: String(t.direction ?? ''),
    lineFilterMode: t.lineFilterMode === 'negative' ? 'negative' : 'positive',
    linePrimaryText: String(t.linePrimaryText ?? ''),
    lineHardExcludeText: String(t.lineHardExcludeText ?? ''),
    includedRouteTypes: Array.isArray(t.includedRouteTypes) ? t.includedRouteTypes.map(String) : [],
    includeFullRoute: t.includeFullRoute === true,
    includeTripHeadsignAsTrainName: t.includeTripHeadsignAsTrainName === true,
    routeSections: abschnitte,
  };
  return {
    schemaVersion: 1,
    savedAt: String(roh.savedAt ?? ''),
    timetable,
    kursbuch: leseZusatz(roh.kursbuch),
  };
}

/** Kommagetrennte Liste aus dem Linienfilter. */
export function linienListe(text: string): string[] {
  return text.split(',').map((s) => s.trim()).filter(Boolean);
}
