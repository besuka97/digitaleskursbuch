import { FEHLER_ZU_WENIG_HALTE, VERKEHRSMITTEL, type EditorHalt, type EditorLinie, type VerkehrsmittelId, type VorlagenAuskunft, type VorlagenDatei } from '@kursbuch/shared';
import type { Db } from '../gtfs/db.js';
import { pruefeGroesse, pruefeVorlage } from './datei.js';
import type { VorlagenVerzeichnis } from './verzeichnis.js';

const HALTE_HOECHSTENS = 20;
const LINIEN_HOECHSTENS = 30;
const AM_WEG_HOECHSTENS = 200;
const LINIEN_JE_HALT = 6;

const sortierung = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
const VM_RANG = new Map(VERKEHRSMITTEL.map((v, i) => [v.id, i]));
const linienFolge = (a: EditorLinie, b: EditorLinie): number =>
  VM_RANG.get(a.verkehrsmittel)! - VM_RANG.get(b.verkehrsmittel)! || sortierung.compare(a.name, b.name) || sortierung.compare(a.unternehmen, b.unternehmen);

export interface Auskunft {
  /** Löst die Kennungen einer Vorlage für die Anzeige auf. Wirft nie: Unbrauchbares steht unter `fehler`. */
  fuer(roh: unknown): VorlagenAuskunft;
  halte(suche: string, nahe?: string): EditorHalt[];
  linien(suche: string): EditorLinie[];
}

/** Auskünfte für den Editor: Namen statt Kennungen, Suche nach Halten und Linien. */
export function erstelleAuskunft(db: Db, verzeichnis: VorlagenVerzeichnis): Auskunft {
  const hat = (tabelle: string) => db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(tabelle) !== undefined;
  const hatSpalte = (tabelle: string, spalte: string) => db.prepare(`SELECT 1 FROM pragma_table_info('${tabelle}') WHERE name = ?`).get(spalte) !== undefined;
  // Tabellen und Spalten, die in Datenbanken aus älteren Importen fehlen.
  const mitLinien = hat('linien');
  const mitLinieBahnhof = hat('linie_bahnhof');
  const mitLage = hatSpalte('bahnhoefe', 'lat');
  const mitSteig = hatSpalte('stops', 'steig');

  const sqlHalt = db.prepare('SELECT name, bahnhof_id FROM stops WHERE stop_id = ?');
  const sqlBahnhof = db.prepare('SELECT name FROM bahnhoefe WHERE bahnhof_id = ?').pluck();
  const sqlRoute = db.prepare('SELECT linie_id FROM routes WHERE route_id = ?');
  const sqlRoutenDerLinie = db.prepare('SELECT route_id FROM routes WHERE linie_id = ? ORDER BY route_id').pluck();
  const sqlLinie = mitLinien ? db.prepare('SELECT linie_id, verkehrsmittel, name, unternehmen, farbe, textfarbe FROM linien WHERE linie_id = ?') : null;
  const sqlLinienAn = mitLinieBahnhof ? db.prepare('SELECT linie_id FROM linie_bahnhof WHERE bahnhof_id = ?').pluck() : null;
  const sqlLaufwege = hat('laufwege') ? db.prepare('SELECT bahnhoefe, fahrten FROM laufwege WHERE linie_id = ?') : null;
  const sqlSteige = db.prepare(`SELECT stop_id, name, ${mitSteig ? 'steig' : 'NULL AS steig'} FROM stops WHERE bahnhof_id = ? AND stop_id <> bahnhof_id ORDER BY stop_id`);
  const sqlLinienSuche = mitLinien
    ? db.prepare(
        "SELECT linie_id FROM linien WHERE lower(name) LIKE ? ESCAPE '\\' OR lower(unternehmen) LIKE ? ESCAPE '\\' ORDER BY (lower(name) = ?) DESC, length(name), name LIMIT ?",
      ).pluck()
    : null;

  interface LinieZeile { linie_id: number; verkehrsmittel: VerkehrsmittelId; name: string; unternehmen: string; farbe: string | null; textfarbe: string | null }
  const linieVon = (linieId: number): EditorLinie | null => {
    const l = sqlLinie?.get(linieId) as LinieZeile | undefined;
    if (!l) return null;
    const routeIds = sqlRoutenDerLinie.all(linieId) as string[];
    const schluessel = routeIds.map((r) => verzeichnis.schluesselDerRoute(r)).find((s) => s !== '') ?? '';
    return { schluessel, name: l.name, verkehrsmittel: l.verkehrsmittel, unternehmen: l.unternehmen ?? '', ...verzeichnis.signet(l.unternehmen ?? '', l.name, l.farbe, l.textfarbe), routeIds };
  };

  /** Bahnhof zu einer Kennung aus einer Vorlage: ein Halt (Steig) oder der Bahnhof selbst. */
  const loese = (ref: string): { bahnhofId: string; name: string; steig: string | null } | null => {
    const halt = sqlHalt.get(ref) as { name: string | null; bahnhof_id: string | null } | undefined;
    if (halt) {
      const bahnhofId = halt.bahnhof_id ?? ref;
      const name = (sqlBahnhof.get(bahnhofId) as string | undefined) || halt.name || 'Halt ohne Namen';
      return { bahnhofId, name, steig: bahnhofId !== ref ? halt.name || name : null };
    }
    const name = sqlBahnhof.get(ref) as string | undefined;
    return name === undefined ? null : { bahnhofId: ref, name: name || 'Halt ohne Namen', steig: null };
  };

  // Namen aller Bahnhöfe, klein geschrieben: Die Suche läuft im Speicher, auch bei mehreren hunderttausend Halten.
  interface Eintrag { id: string; name: string; klein: string; lat: number | null; lon: number | null }
  let verzeichnisDerHalte: Eintrag[] | null = null;
  const alleHalte = (): Eintrag[] => {
    verzeichnisDerHalte ??= (
      db.prepare(`SELECT bahnhof_id AS id, name, ${mitLage ? 'lat, lon' : 'NULL AS lat, NULL AS lon'} FROM bahnhoefe`).all() as Omit<Eintrag, 'klein'>[]
    )
      .filter((b) => b.name)
      .map((b) => ({ ...b, klein: b.name.toLowerCase() }));
    return verzeichnisDerHalte;
  };
  const lage = (ref: string): { lat: number; lon: number } | null => {
    const bahnhofId = loese(ref)?.bahnhofId;
    const b = bahnhofId === undefined ? undefined : alleHalte().find((x) => x.id === bahnhofId);
    return b && b.lat !== null && b.lon !== null ? { lat: b.lat, lon: b.lon } : null;
  };

  const steigeVon = (bahnhofId: string) => sqlSteige.all(bahnhofId) as { stop_id: string; name: string | null; steig: string | null }[];
  /** Bezeichnung eines Steigs: aus dem Feed, sonst seine laufende Nummer im Bahnhof (wie in der Haltsuche). */
  const steigName = (ref: string, bahnhofId: string): string => {
    const alle = steigeVon(bahnhofId);
    const i = alle.findIndex((s) => s.stop_id === ref);
    return alle[i]?.steig || String(i + 1);
  };

  /** Fahrten einer Linie, deren Laufweg mindestens zwei der Bahnhöfe berührt: Nur sie kämen in eine Tabelle über diese Bahnhöfe. */
  const gemeinsameFahrten = (linieId: number, bahnhoefe: Set<string>): number => {
    let summe = 0;
    for (const w of (sqlLaufwege?.all(linieId) ?? []) as { bahnhoefe: string; fahrten: number }[]) {
      if (new Set((JSON.parse(w.bahnhoefe) as string[]).filter((b) => bahnhoefe.has(b))).size >= 2) summe += w.fahrten;
    }
    return summe;
  };

  const leer = (fehler: string): VorlagenAuskunft => ({ zeilen: [], gewaehlt: { linien: [], fehlend: 0 }, amWeg: [], fehler: [fehler] });

  return {
    fuer(roh) {
      let datei: VorlagenDatei;
      try {
        datei = pruefeVorlage(roh);
      } catch (fehler) {
        return leer(`Die Vorlage ist fehlerhaft: ${fehler instanceof Error ? fehler.message : fehler}`);
      }
      const fehler: string[] = [];
      const zuGross = pruefeGroesse(datei);
      if (zuGross) return leer(zuGross);

      const zeilen: VorlagenAuskunft['zeilen'] = [];
      const bahnhoefe = new Set<string>();
      for (const abschnitt of datei.timetable.routeSections) {
        for (const z of abschnitt.rows) {
          if (z.kind !== 'station') continue;
          const g = loese(z.stopRef);
          if (g) bahnhoefe.add(g.bahnhofId);
          const stationen = new Map<string, string>();
          const halte = (z.stops && z.stops.length > 0 ? z.stops : [z.stopRef]).map((ref) => {
            const h = loese(ref);
            if (!h) return { ref, name: '', unbekannt: true };
            bahnhoefe.add(h.bahnhofId);
            stationen.set(h.bahnhofId, h.name);
            const steig = h.steig === null ? '' : `, nur Steig ${steigName(ref, h.bahnhofId)}`;
            return { ref, name: `${h.name}${steig}`, unbekannt: false };
          });
          const steige = [...stationen].flatMap(([bahnhofId, name]) =>
            steigeVon(bahnhofId).map((s, i) => ({ ref: s.stop_id, name: `${stationen.size > 1 ? `${name}, ` : ''}Steig ${s.steig || i + 1}` })),
          );
          zeilen.push({ rowId: String(z.rowId ?? ''), name: g?.name ?? '', steig: g?.steig ?? null, unbekannt: g === null, halte, steige });
        }
      }
      if (new Set(datei.timetable.routeSections.flatMap((a) => a.rows.flatMap((z) => (z.kind === 'station' ? [z.stationId] : [])))).size < 2) {
        fehler.push(FEHLER_ZU_WENIG_HALTE);
      }

      let fehlend = 0;
      const gewaehlteIds = new Set<number>();
      for (const routeId of datei.kursbuch?.routeIds ?? []) {
        const r = sqlRoute.get(routeId) as { linie_id: number | null } | undefined;
        if (!r) fehlend++;
        else if (r.linie_id !== null) gewaehlteIds.add(r.linie_id);
      }
      const linien = (ids: Iterable<number>) => [...ids].map(linieVon).filter((l): l is EditorLinie => l !== null).sort(linienFolge);

      const amWegIds = new Set<number>();
      if (sqlLinienAn) for (const b of bahnhoefe) for (const l of sqlLinienAn.all(b) as number[]) amWegIds.add(l);
      const haltName = (ref: string) => {
        const h = loese(ref);
        return h ? { ref, name: h.steig === null ? h.name : `${h.name}, nur Steig ${steigName(ref, h.bahnhofId)}`, unbekannt: false } : { ref, name: '', unbekannt: true };
      };
      const anschluesse = (datei.kursbuch?.anschluesse ?? []).map((a) => {
        const ids = new Set<number>();
        for (const routeId of a.routeIds ?? []) {
          const r = sqlRoute.get(routeId) as { linie_id: number | null } | undefined;
          if (r && r.linie_id !== null) ids.add(r.linie_id);
        }
        return { id: a.id, linien: linien(ids), halte: a.halte.map((h) => haltName(h.stopRef)), umstieg: a.umstieg ? haltName(a.umstieg.stopRef) : null };
      });
      const gewaehlt = linien(gewaehlteIds);
      // Vorschläge: zuerst die Verkehrsmittel der gewählten Linien, darin nach den Fahrten, die in die Tabelle kämen.
      const eigene = new Set(gewaehlt.map((l) => l.verkehrsmittel));
      const amWeg = [...amWegIds]
        .flatMap((id) => {
          const l = linieVon(id);
          return l ? [{ ...l, fahrten: gemeinsameFahrten(id, bahnhoefe) }] : [];
        })
        // Linien ohne solche Fahrten brächten nichts in die Tabelle: Sie stehen hinter allen anderen.
        .sort(
          (a, b) =>
            Number(b.fahrten > 0) - Number(a.fahrten > 0) ||
            Number(eigene.has(b.verkehrsmittel)) - Number(eigene.has(a.verkehrsmittel)) ||
            b.fahrten - a.fahrten ||
            linienFolge(a, b),
        );
      return { zeilen, gewaehlt: { linien: gewaehlt, fehlend }, amWeg: amWeg.slice(0, AM_WEG_HOECHSTENS), ...(anschluesse.length > 0 ? { anschluesse } : {}), fehler };
    },

    halte(suche, nahe) {
      const text = suche.trim().toLowerCase();
      if (text.length < 2) return [];
      const bezug = nahe ? lage(nahe) : null;
      const abstand = (e: Eintrag): number =>
        bezug && e.lat !== null && e.lon !== null ? (e.lat - bezug.lat) ** 2 + ((e.lon - bezug.lon) * Math.cos((bezug.lat * Math.PI) / 180)) ** 2 : Infinity;
      const treffer: { e: Eintrag; stufe: number; abstand: number }[] = [];
      for (const e of alleHalte()) {
        const ort = e.klein.indexOf(text);
        if (ort < 0) continue;
        // Namensanfang vor Wortanfang vor Treffer mitten im Wort
        const stufe = ort === 0 ? 0 : /[\s,\-/(.]/.test(e.klein[ort - 1]!) ? 1 : 2;
        treffer.push({ e, stufe, abstand: abstand(e) });
      }
      treffer.sort((a, b) => a.stufe - b.stufe || a.abstand - b.abstand || sortierung.compare(a.e.name, b.e.name) || (a.e.id < b.e.id ? -1 : 1));
      return treffer.slice(0, HALTE_HOECHSTENS).map(({ e }) => {
        const linienNamen = new Set<string>();
        if (sqlLinienAn && sqlLinie) {
          for (const l of sqlLinienAn.all(e.id) as number[]) {
            const name = (sqlLinie.get(l) as LinieZeile | undefined)?.name;
            if (name) linienNamen.add(name);
          }
        }
        const steige = steigeVon(e.id);
        return {
          ref: e.id,
          name: e.name,
          linien: [...linienNamen].sort(sortierung.compare).slice(0, LINIEN_JE_HALT),
          steige: steige.length > 1 ? steige.map((s) => ({ ref: s.stop_id, name: s.name || e.name, steig: s.steig })) : [],
        };
      });
    },

    linien(suche) {
      const text = suche.trim().toLowerCase();
      if (text === '' || !sqlLinienSuche) return [];
      const muster = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
      return (sqlLinienSuche.all(muster, muster, text, LINIEN_HOECHSTENS) as number[]).map(linieVon).filter((l): l is EditorLinie => l !== null);
    },
  };
}
