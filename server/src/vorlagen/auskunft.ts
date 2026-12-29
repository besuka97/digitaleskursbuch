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

/** Name oder Suchtext, vereinfacht zum Vergleichen: klein, „ß“ als „ss“, Satz- und Trennzeichen als ein Leerzeichen. */
const suchform = (text: string): string => text.toLowerCase().replaceAll('ß', 'ss').replace(/[\s,\-/().]+/g, ' ').trim();
/** Schreibungen, die bei der Haltsuche dasselbe meinen: Wer eine davon tippt, findet alle. */
const SUCH_VARIANTEN = new Map<string, string[]>(
  [['hauptbahnhof', 'hbf'], ['bahnhof', 'bf', 'bhf']].flatMap((gruppe) => gruppe.map((w) => [w, gruppe] as [string, string[]])),
);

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

  // Namen aller Bahnhöfe, für die Suche vereinfacht (`suchform`): Sie läuft im Speicher, auch bei mehreren hunderttausend Halten.
  interface Eintrag { id: string; name: string; klein: string; lat: number | null; lon: number | null }
  let verzeichnisDerHalte: Eintrag[] | null = null;
  const alleHalte = (): Eintrag[] => {
    verzeichnisDerHalte ??= (
      db.prepare(`SELECT bahnhof_id AS id, name, ${mitLage ? 'lat, lon' : 'NULL AS lat, NULL AS lon'} FROM bahnhoefe`).all() as Omit<Eintrag, 'klein'>[]
    )
      .filter((b) => b.name)
      .map((b) => ({ ...b, klein: suchform(b.name) }));
    return verzeichnisDerHalte;
  };
  // Gewicht eines Bahnhofs: die Zahl seiner Linien, Eisenbahn vierfach. So steht „Speyer, Hbf/ZOB“ vor den
  // Bushaltestellen der Stadt. Einmal für alle berechnet.
  let gewichte: Map<string, number> | null = null;
  const gewichtVon = (bahnhofId: string): number => {
    gewichte ??= new Map(
      mitLinien && mitLinieBahnhof
        ? (db
            .prepare("SELECT lb.bahnhof_id AS id, SUM(CASE WHEN l.verkehrsmittel IN ('fernverkehr', 'regionalverkehr', 'sbahn') THEN 4 ELSE 1 END) AS g FROM linie_bahnhof lb JOIN linien l USING (linie_id) GROUP BY lb.bahnhof_id")
            .all() as { id: string; g: number }[]).map((z) => [z.id, z.g] as [string, number])
        : [],
    );
    return gewichte.get(bahnhofId) ?? 0;
  };
  // Verzeichnis und Gewichte gleich nach dem Öffnen aufbauen, nicht erst bei der ersten Suche: Die wartete sonst Sekunden.
  setImmediate(() => {
    try {
      alleHalte();
      gewichtVon('');
    } catch {
      // Die Datenbank ist schon wieder geschlossen (neuer Stand): Dann baut die erste Suche beides auf.
    }
  });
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
        return { id: a.id, linien: linien(ids), halte: a.halte.flatMap((h) => (h.stops && h.stops.length > 0 ? h.stops : [h.stopRef]).map(haltName)), umstieg: a.umstieg ? haltName(a.umstieg.stopRef) : null };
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
      if (suche.trim().length < 2) return [];
      // Jedes Wort der Suche muss im Namen vorkommen, in beliebiger Schreibung der Trennzeichen („Speyer Hbf“ findet
      // „Speyer, Hbf/ZOB“) und mit den üblichen Abkürzungen („Hbf“ findet auch „Hauptbahnhof“ und umgekehrt).
      const gesucht = suchform(suche);
      const getippt = new Set(gesucht.split(' ').filter((w) => w !== ''));
      const worte = [...getippt].map((w) => SUCH_VARIANTEN.get(w) ?? [w]);
      if (worte.length === 0) return [];
      const bezug = nahe ? lage(nahe) : null;
      const abstand = (e: Eintrag): number =>
        bezug && e.lat !== null && e.lon !== null ? (e.lat - bezug.lat) ** 2 + ((e.lon - bezug.lon) * Math.cos((bezug.lat * Math.PI) / 180)) ** 2 : Infinity;
      /** Bester Fund eines Wortes im Namen: 0 = Namensanfang, 1 = Wortanfang, 2 = mitten im Wort, -1 = fehlt. */
      const fund = (name: string, varianten: string[]): number => {
        let bester = -1;
        varianten.forEach((v) => {
          for (let ort = name.indexOf(v); ort >= 0 && bester !== 0; ort = name.indexOf(v, ort + 1)) {
            const art = ort === 0 ? 0 : name[ort - 1] === ' ' ? 1 : 2;
            // Das getippte Wort (bei einer Gruppe von Schreibungen: jedes) darf auch nur ein Wortteil sein, eine
            // andere Schreibung muss als ganzes Wort dastehen – sonst fände „Bahnhof“ jedes „bf“.
            const ganz = art < 2 && (ort + v.length === name.length || name[ort + v.length] === ' ');
            if (varianten.length > 1 && !ganz && !getippt.has(v)) continue;
            if (bester < 0 || art < bester) bester = art;
            if (art < 2) break;
          }
        });
        return bester;
      };
      const treffer: { e: Eintrag; stufe: number; abstand: number; gewicht: number }[] = [];
      for (const e of alleHalte()) {
        // Namensanfang vor Wortanfang vor Treffer mitten im Wort: Das erste Wort gibt die Stufe vor, ein weiteres
        // Wort mitten in einem anderen stuft zurück.
        let stufe = -1;
        for (let i = 0; i < worte.length; i++) {
          const art = fund(e.klein, worte[i]!);
          if (art < 0) {
            stufe = -1;
            break;
          }
          stufe = i === 0 ? art : Math.max(stufe, art === 2 ? 2 : 0);
        }
        if (stufe < 0) continue;
        // Der Name ist genau das Getippte: ganz nach oben, sonst wäre „Husum“ unter „Husum, ZOB“ und „Husum Nord“ nicht zu finden.
        treffer.push({ e, stufe: e.klein === gesucht ? -1 : stufe, abstand: abstand(e), gewicht: gewichtVon(e.id) });
      }
      // Erst die Nähe in groben Ringen (ein Dorf weiter zählt wie nebenan), darin die Bedeutung des Halts in groben
      // Stufen (Bahnhof vor Bushaltestelle), dann die genaue Entfernung und der Name.
      const ring = (a: number): number => (a === Infinity ? 0 : [5, 25, 100].filter((km) => Math.sqrt(a) * 111 >= km).length);
      const rang = (g: number): number => Math.floor(Math.log2(1 + g));
      treffer.sort(
        (a, b) =>
          a.stufe - b.stufe ||
          ring(a.abstand) - ring(b.abstand) ||
          rang(b.gewicht) - rang(a.gewicht) ||
          a.abstand - b.abstand ||
          b.gewicht - a.gewicht ||
          sortierung.compare(a.e.name, b.e.name) ||
          (a.e.id < b.e.id ? -1 : 1),
      );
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
