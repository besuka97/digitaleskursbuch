import { createHash } from 'node:crypto';
import { tagIndex } from '../kalender/datum.js';
import type { Db } from './db.js';
import type { VerkehrsmittelKorrektur } from './korrekturen.js';
import { verkehrsmittelVon } from './verkehrsmittel.js';

export const OHNE_LINIENNAME = 'ohne Nummer';

interface VorlaeufigerLaufweg {
  routeIndex: number;
  richtung: number;
  bahnhoefe: number[];
  fahrten: number;
  /** Je Bahnhof: Fahrten, die dort mindestens LANGER_HALT Sekunden stehen. */
  langeHalte: number[];
  /** Teil für Fahrgäste als [von, bis] in `bahnhoefe`; der Rest ist Betriebsfahrt. */
  fahrgast: [number, number];
  /** Bediente Halte der ersten Fahrt, je Stelle einer. Fast alle Laufwege kennen je Stelle nur diesen. */
  halte: string[];
  /**
   * Fahrten, die an einer Stelle einen anderen Halt bedienen als die erste, Schlüssel `stelle\u0001halt`.
   * Nur bei Bedarf angelegt: Eine eigene Zählung je Stelle kostete bei Millionen Stellen Gigabytes.
   */
  andere: Map<string, number> | null;
  endgueltig: number;
}

/** Zählt `n` Fahrten, die an `stelle` den Halt `halt` bedienen. */
function zaehleHalt(w: { halte: string[]; andere: Map<string, number> | null }, stelle: number, halt: string, n: number): void {
  if (w.halte[stelle] === halt || n <= 0) return;
  const k = `${stelle}\u0001${halt}`;
  (w.andere ??= new Map()).set(k, (w.andere.get(k) ?? 0) + n);
}

/** Je Stelle der meistgenutzte Halt (bei Gleichstand die kleinere Kennung). */
function meistgenutzteHalte(w: { halte: string[]; andere: Map<string, number> | null; fahrten: number }): string[] {
  if (!w.andere) return w.halte;
  const jeStelle = new Map<number, [string, number][]>();
  for (const [k, n] of w.andere) {
    const t = k.indexOf('\u0001');
    const stelle = Number(k.slice(0, t));
    const liste = jeStelle.get(stelle);
    if (liste) liste.push([k.slice(t + 1), n]);
    else jeStelle.set(stelle, [[k.slice(t + 1), n]]);
  }
  return w.halte.map((erster, stelle) => {
    const liste = jeStelle.get(stelle);
    if (!liste) return erster;
    const alle: [string, number][] = [[erster, w.fahrten - liste.reduce((s, [, n]) => s + n, 0)], ...liste];
    return alle.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]![0];
  });
}

/** Ab dieser Standzeit (Sekunden) lohnt eine eigene Ankunfts- und Abfahrtszeile; eine Minute ist bei minutengenauen Feeds gewöhnlich. */
const LANGER_HALT = 120;

/**
 * Prüft die Richtungen, die der Feed den Laufwegen einer Linie gibt, an der Reihenfolge der Bahnhöfe. Die Angabe
 * taugt nicht immer: Jede Route zählt ihre Richtungen für sich, bei zwei Unternehmen auf derselben Linie oft gegenläufig
 * (RE4: Mainz → Frankfurt bei der einen Richtung 1, bei der anderen 0), und manche Feeds trennen damit gar nicht Hin
 * und Rück, sondern zwei Fahrplanabschnitte (RE45: beide Fahrtrichtungen in Richtung 0).
 * Der meistbefahrene Laufweg der Hauptroute gilt mit seiner Richtung. Die übrigen kommen der Reihe nach dazu, erst die
 * der Hauptroute: Wer gemeinsame Bahnhöfe gegen seine genannte Richtung anfährt, wechselt sie.
 */
export function gleicheRichtungenAn(wege: { bahnhoefe: number[]; fahrten: number; richtung: number }[], vonHauptroute: (weg: number) => boolean): void {
  const lage = new Map<number, number>();
  const trageEin = (folge: number[]) => {
    const erster = folge.findIndex((b) => lage.has(b));
    let p = erster < 0 ? lage.size : lage.get(folge[erster])! - (erster + 1) * 1e-4;
    for (const b of folge) {
      const bekannt = lage.get(b);
      if (bekannt !== undefined) p = bekannt;
      else lage.set(b, (p += 1e-4));
    }
  };
  /** Bahnhöfe in der Reihenfolge von Richtung 0. */
  const vorwaerts = (w: { bahnhoefe: number[]; richtung: number }) => (w.richtung === 1 ? [...w.bahnhoefe].reverse() : w.bahnhoefe);
  const nachFahrten = (a: number, b: number) => wege[b].fahrten - wege[a].fahrten || wege[b].bahnhoefe.length - wege[a].bahnhoefe.length;
  const alle = wege.map((_, i) => i);
  const reihe = [...alle.filter(vonHauptroute).sort(nachFahrten), ...alle.filter((i) => !vonHauptroute(i)).sort(nachFahrten)];
  reihe.forEach((i, nr) => {
    const weg = wege[i];
    if (nr === 0) {
      vorwaerts(weg).forEach((b, p) => lage.set(b, p));
      return;
    }
    let vor = 0;
    let zurueck = 0;
    let letzte: number | undefined;
    for (const b of vorwaerts(weg)) {
      const p = lage.get(b);
      if (p === undefined) continue;
      if (letzte !== undefined) {
        if (p > letzte) vor++;
        else if (p < letzte) zurueck++;
      }
      letzte = p;
    }
    // Eine andere Route zählt ihre Richtungen ohnehin für sich: Dort entscheidet die Mehrheit. Innerhalb der Hauptroute
    // steht die Angabe des Feeds gegen die Reihenfolge, und Schulbusse fahren ihre Halte oft kreuz und quer: Gedreht
    // wird nur, wer klar gegenläufig ist (mindestens zwei Schritte zurück und dreimal so viele wie vor).
    const gegenlaeufig = vonHauptroute(i) ? zurueck >= 2 && zurueck >= 3 * vor : zurueck > vor;
    if (gegenlaeufig) weg.richtung = weg.richtung === 1 ? 0 : 1;
    trageEin(vorwaerts(weg));
  });
}

/**
 * Setzt `richtung` für die Laufwege einer Linie, deren Feed keine Richtung nennt.
 * Der längste Laufweg gibt Richtung 0 vor; wer gemeinsame Bahnhöfe überwiegend in
 * umgekehrter Reihenfolge anfährt, ist Richtung 1. Laufwege ohne gemeinsamen Bahnhof
 * mit dem bisher Eingeordneten kommen später noch einmal dran und bleiben sonst bei 0.
 */
export function leiteRichtungenAb(wege: { bahnhoefe: number[]; fahrten: number; richtung: number }[]): void {
  const offen = [...wege].sort((a, b) => b.bahnhoefe.length - a.bahnhoefe.length || b.fahrten - a.fahrten);
  const lage = new Map<number, number>();
  const trageEin = (folge: number[]) => {
    // Unbekannte Bahnhöfe knapp hinter ihrem bekannten Vorgänger (oder vor dem ersten bekannten) einordnen.
    const erster = folge.findIndex((b) => lage.has(b));
    let p = erster < 0 ? 0 : lage.get(folge[erster])! - (erster + 1) * 1e-4;
    for (const b of folge) {
      const bekannt = lage.get(b);
      if (bekannt !== undefined) p = bekannt;
      else lage.set(b, (p += 1e-4));
    }
  };
  offen[0].bahnhoefe.forEach((b, i) => lage.set(b, i));
  offen.shift();
  let fortschritt = true;
  while (offen.length > 0 && fortschritt) {
    fortschritt = false;
    for (let i = 0; i < offen.length; i++) {
      const weg = offen[i];
      let vor = 0;
      let zurueck = 0;
      let letzte: number | undefined;
      for (const b of weg.bahnhoefe) {
        const p = lage.get(b);
        if (p === undefined) continue;
        if (letzte !== undefined) {
          if (p > letzte) vor++;
          else if (p < letzte) zurueck++;
        }
        letzte = p;
      }
      if (vor + zurueck === 0) continue;
      weg.richtung = zurueck > vor ? 1 : 0;
      trageEin(weg.richtung === 1 ? [...weg.bahnhoefe].reverse() : weg.bahnhoefe);
      offen.splice(i--, 1);
      fortschritt = true;
    }
  }
}

/**
 * Füllt laufwege, linien, linie_bahnhof, routes.linie_id und trips.laufweg_id.
 * Ein Durchlauf über die Haltezeiten; im Speicher bleiben nur die eindeutigen Laufwege.
 * Mehrere Feeds kommen nacheinander dran: Linien reichen nie über Feedgrenzen, und so bleibt
 * immer nur ein Feed im Speicher (der Bedarf richtet sich nach dem größten, nicht nach der Summe).
 */
export function berechneAbleitungen(db: Db, fortschritt?: (t: string) => void, korrektur?: VerkehrsmittelKorrektur | null): void {
  const melde = fortschritt ?? (() => {});
  // Ein zweiter Lauf über dieselbe Datenbank (nach geänderten Korrekturen) beginnt von vorn.
  db.exec('DELETE FROM linien; DELETE FROM laufwege; DELETE FROM linie_bahnhof; UPDATE routes SET linie_id = NULL WHERE linie_id IS NOT NULL;');

  // Halte → Bahnhof (als Zahl, damit Laufweg-Schlüssel kurz bleiben)
  const bahnhofNr = new Map<string, number>();
  const bahnhofIds: string[] = [];
  const stopBahnhof = new Map<string, number>();
  for (const z of db.prepare('SELECT stop_id, bahnhof_id FROM stops').iterate() as Iterable<{ stop_id: string; bahnhof_id: string }>) {
    let nr = bahnhofNr.get(z.bahnhof_id);
    if (nr === undefined) {
      nr = bahnhofIds.length;
      bahnhofIds.push(z.bahnhof_id);
      bahnhofNr.set(z.bahnhof_id, nr);
    }
    stopBahnhof.set(z.stop_id, nr);
  }

  // Bei mehreren Feeds bleibt jede Linie in ihrem Feed: Gleicher Name und ein gemeinsamer Bahnhof heißt über
  // Feedgrenzen oft nur, dass sich zwei verschiedene Linien berühren. Dieselbe Linie aus zwei Feeds wird am Ende
  // zusammengeführt (verbindeLinienUeberFeeds), doppelt gelieferte Fahrten entfallen vorher (kuerzeDoppelteFahrten),
  // auch die, die ein Feed selbst zweimal enthält.
  const feeds = JSON.parse((db.prepare("SELECT wert FROM meta WHERE schluessel = 'feeds'").pluck().get() as string | undefined) ?? '[]') as { kennung: string; tabellenAb?: string }[];
  const kennungen = feeds.map((f) => f.kennung).filter(Boolean);
  // Die IDs eines Feeds beginnen mit `kennung:`; nach Kennung geordnet ergibt das dieselbe Reihenfolge
  // (und damit dieselben Nummern für Linien und Laufwege) wie ein Durchlauf über alles.
  const bereiche: [von: string, bis: string][] = kennungen.length > 0 ? [...kennungen].sort().map((k) => [`${k}:`, `${k};`]) : [['', '\uffff']];

  {
    melde('  Suche doppelt gelieferte Fahrten …');
    const { gekuerzt, ganz } = kuerzeDoppelteFahrten(db, kennungen, stopBahnhof);
    if (gekuerzt + ganz > 0) melde(`  Doppelt gelieferte Fahrten: ${ganz} entfallen, ${gekuerzt} an einzelnen Tagen`);
  }
  // Fahrten, die ganz in einem kleineren Feed aufgehen, bilden keine Laufwege und keine Linien.
  const ohneTage = new Set(
    (db.prepare("SELECT service_id, bitmaske FROM dienste WHERE service_id LIKE '%~%'").all() as { service_id: string; bitmaske: Buffer }[])
      .filter((d) => !d.bitmaske.some(Boolean))
      .map((d) => d.service_id),
  );
  // Stichtag eines Feeds (`tabellenAb`): Was ab diesem Tag nicht mehr fährt, bildet ebenso keine Laufwege und Linien.
  const feedVon = db.prepare("SELECT wert FROM meta WHERE schluessel = 'feed_von'").pluck().get() as string | undefined;
  for (const f of feeds) {
    if (!f.tabellenAb || !feedVon) continue;
    const ab = tagIndex(feedVon, f.tabellenAb);
    if (ab <= 0) continue;
    // Die Dienste eines Feeds beginnen mit seiner Kennung, auch die gekürzten (`kennung:dienst~…`).
    const bereich = f.kennung ? `${f.kennung}:` : '';
    let entfallen = 0;
    for (const d of db.prepare('SELECT service_id, bitmaske FROM dienste').iterate() as Iterable<{ service_id: string; bitmaske: Buffer }>) {
      if (ohneTage.has(d.service_id) || !d.service_id.startsWith(bereich) || d.bitmaske.subarray(ab).some(Boolean)) continue;
      ohneTage.add(d.service_id);
      entfallen++;
    }
    melde(`  ${f.kennung ? `[${f.kennung}] ` : ''}Stichtag ${f.tabellenAb}: ${entfallen} Verkehrstage-Muster enden vorher, ihre Fahrten bilden keine Linien und Tabellen`);
  }

  let zeilen = 0;
  let korrigiert = 0;
  let linienBisher = 0;
  let laufwegeBisher = 0;
  for (const [von, bis] of bereiche) {
    berechneBereich(von, bis);
  }
  if (korrektur) melde(`  Verkehrsmittel von Hand vorgegeben: ${korrigiert} Routen`);
  if (kennungen.length > 1) {
    const verbunden = verbindeLinienUeberFeeds(db);
    if (verbunden > 0) melde(`  Linien über Feedgrenzen zusammengeführt: ${verbunden}`);
    linienBisher -= verbunden;
  }
  melde(`  Linien: ${linienBisher}, Laufwege: ${laufwegeBisher}`);

  /** Die Routen und Fahrten mit IDs in [von, bis): ein Feed, oder alles bei einem Feed ohne Kennung. */
  function berechneBereich(von: string, bis: string): void {
    const routen = db
      .prepare(
        `SELECT r.route_id, r.short_name, r.long_name, r.route_type, r.farbe, r.textfarbe, coalesce(a.name, '') AS unternehmen
         FROM routes r LEFT JOIN agency a ON a.agency_id = r.agency_id WHERE r.route_id >= ? AND r.route_id < ? ORDER BY r.route_id`,
      )
      .all(von, bis) as { route_id: string; short_name: string; long_name: string; route_type: number; farbe: string | null; textfarbe: string | null; unternehmen: string }[];
    const routeIndex = new Map(routen.map((r, i) => [r.route_id, i]));

    // 1. Laufwege je Fahrt
    const wege = new Map<string, VorlaeufigerLaufweg>();
    const wegListe: VorlaeufigerLaufweg[] = [];
    const fahrtRowids: number[] = [];
    const fahrtWeg: number[] = [];
    // Abfahrt am ersten und Ankunft am letzten Halt je Fahrt, für die Umlaufsuche (Durchbindungen)
    const fahrtStart: number[] = [];
    const fahrtEnde: number[] = [];
    let ersteAb = 0;
    let letzteAn = 0;

    let aktuelleFahrt = -1;
    let aktuelleRoute = -1;
    let aktuelleRichtung = 0;
    let folge: number[] = [];
    let letzterHalt = '';
    let folgeHalt: string[] = [];
    let folgeAn: number[] = [];
    let folgeAb: number[] = [];
    let folgeVerbot: number[] = [];
    // Nummer je Laufweg mitführen (indexOf wäre bei vielen Laufwegen zu langsam)
    const wegNr = new Map<VorlaeufigerLaufweg, number>();
    const schliesseAb = () => {
      if (aktuelleFahrt < 0 || aktuelleRoute < 0) return;
      // Mehrere Steige desselben Bahnhofs am Anfang oder Ende der Fahrt (Wendeschleife: Ankunfts- und Abfahrtssteig)
      // sind ein Halt mit längerer Standzeit. Mitten in der Fahrt bleiben sie eigene Halte (z. B. zwei Haltestellen
      // eines Platzes nacheinander).
      while (folge.length > 1 && folge[0] === folge[1]) {
        folgeAb[0] = folgeAb[1];
        // erlaubt ist, was an einem der Steige erlaubt ist
        folgeVerbot[0] &= folgeVerbot[1];
        folgeHalt.splice(0, 1); // die Abfahrt zählt
        for (const liste of [folge, folgeAn, folgeAb, folgeVerbot]) liste.splice(1, 1);
      }
      for (let n = folge.length; n > 1 && folge[n - 1] === folge[n - 2]; n = folge.length) {
        folgeAb[n - 2] = folgeAb[n - 1];
        folgeVerbot[n - 2] &= folgeVerbot[n - 1];
        folgeHalt.pop();
        for (const liste of [folge, folgeAn, folgeAb, folgeVerbot]) liste.pop();
      }
      // Der Laufweg bleibt ganz, damit Tabellen Betriebsfahrt-Stücke zeigen können; der Teil für Fahrgäste wird vermerkt (für Titel).
      let fahrgast = fahrgastTeil(folgeVerbot);
      if (fahrgast[1] <= fahrgast[0]) fahrgast = [0, folge.length - 1];
      const schluessel = `${aktuelleRoute}|${aktuelleRichtung}|${fahrgast.join('-')}|${folge.join(',')}`;
      let weg = wege.get(schluessel);
      if (!weg) {
        weg = { routeIndex: aktuelleRoute, richtung: aktuelleRichtung, bahnhoefe: folge, fahrten: 0, langeHalte: folge.map(() => 0), fahrgast, halte: folgeHalt, andere: null, endgueltig: -1 };
        wege.set(schluessel, weg);
        wegNr.set(weg, wegListe.length);
        wegListe.push(weg);
      }
      weg.fahrten++;
      if (weg.halte !== folgeHalt) for (let i = 0; i < folge.length; i++) zaehleHalt(weg, i, folgeHalt[i], 1);
      for (let i = 0; i < folge.length; i++) if (folgeAb[i] - folgeAn[i] >= LANGER_HALT) weg.langeHalte[i]++;
      fahrtRowids.push(aktuelleFahrt);
      fahrtWeg.push(wegNr.get(weg)!);
      fahrtStart.push(ersteAb);
      fahrtEnde.push(letzteAn);
    };

    const abfrage = db.prepare(
      `SELECT t.rowid AS fahrt, t.route_id, t.direction_id, t.service_id, st.stop_id, st.an, st.ab, st.verbot
       FROM trips t CROSS JOIN stop_times st ON st.trip_id = t.trip_id
       WHERE t.trip_id >= ? AND t.trip_id < ?
       ORDER BY t.trip_id, st.seq`,
    );
    for (const z of abfrage.iterate(von, bis) as Iterable<{ fahrt: number; route_id: string; direction_id: number; service_id: string; stop_id: string; an: number | null; ab: number | null; verbot: number }>) {
      if (z.fahrt !== aktuelleFahrt) {
        schliesseAb();
        aktuelleFahrt = z.fahrt;
        aktuelleRoute = ohneTage.has(z.service_id) ? -1 : (routeIndex.get(z.route_id) ?? -1);
        aktuelleRichtung = z.direction_id;
        folge = [];
        folgeHalt = [];
        letzterHalt = '';
        folgeAn = [];
        folgeAb = [];
        folgeVerbot = [];
      }
      const b = stopBahnhof.get(z.stop_id);
      if (b !== undefined) {
        const an = z.an ?? z.ab ?? 0;
        const ab = z.ab ?? z.an ?? 0;
        if (folge.length === 0) ersteAb = ab;
        letzteAn = an;
        if (z.stop_id === letzterHalt && folge.length > 0) {
          // Derselbe Halt zweimal hintereinander (geteilte Standzeit) ist ein Halt.
          folgeAb[folgeAb.length - 1] = ab;
          folgeVerbot[folgeVerbot.length - 1] &= z.verbot;
        } else {
          folge.push(b);
          folgeHalt.push(z.stop_id);
          folgeAn.push(an);
          folgeAb.push(ab);
          folgeVerbot.push(z.verbot);
        }
        letzterHalt = z.stop_id;
      }
      if (++zeilen % 5_000_000 === 0) melde(`  Laufwege: ${zeilen / 1_000_000} Mio. Haltezeiten`);
    }
    schliesseAb();

    // 2. Linien: gleiche (Verkehrsmittel, Name) + genug gemeinsame Bahnhöfe
    const eltern = routen.map((_, i) => i);
    const finde = (i: number): number => {
      while (eltern[i] !== i) {
        eltern[i] = eltern[eltern[i]];
        i = eltern[i];
      }
      return i;
    };
    const verkehrsmittel = routen.map((r) => {
      const ausFeed = verkehrsmittelVon(r.route_type, r.short_name ?? '');
      const vorgabe = korrektur?.(r.unternehmen, r.short_name || r.long_name || '', ausFeed) ?? null;
      if (vorgabe) korrigiert++;
      return vorgabe ?? ausFeed;
    });
    // Ohne Namen im Feed steht ein allgemeiner Text; die route_id gehört nicht in die Anzeige.
    const name = routen.map((r) => r.short_name || r.long_name || OHNE_LINIENNAME);
    const routeFahrten = routen.map(() => 0);
    // Bahnhöfe je Route, und je (Verkehrsmittel, Name, Bahnhof) die Routen, die dort halten.
    const bahnhoefeVon = routen.map(() => new Set<(typeof wegListe)[number]["bahnhoefe"][number]>());
    for (const weg of wegListe) {
      routeFahrten[weg.routeIndex] += weg.fahrten;
      for (const b of weg.bahnhoefe) bahnhoefeVon[weg.routeIndex].add(b);
    }
    const amBahnhof = new Map<string, number[]>();
    bahnhoefeVon.forEach((bahnhoefe, i) => {
      const gruppe = `${verkehrsmittel[i]}\u0001${name[i]}\u0001`;
      for (const b of bahnhoefe) {
        const liste = amBahnhof.get(gruppe + b);
        if (liste) liste.push(i);
        else amBahnhof.set(gruppe + b, [i]);
      }
    });
    // Zwei gleichnamige Routen sind eine Linie, wenn die kleinere mindestens die Hälfte ihrer Bahnhöfe (und wenigstens
    // zwei) mit der anderen teilt: Der Feed zerlegt eine Linie oft in mehrere Routen (je Unternehmen, je Abschnitt). Ein einzelner
    // gemeinsamer Bahnhof genügt nicht, sonst verketten sich fremde Linien gleichen Namens (RE4 Karlsruhe–Frankfurt
    // und RE4 Stuttgart–Konstanz über einen Zug Konstanz–Karlsruhe). Im Fernverkehr genügt er doch: Dort schneidet
    // der Feed internationale Züge am Grenzbahnhof je Bahn auf, und zufällig gleiche Namen sind selten.
    const geprueft = new Set<number>();
    for (const liste of amBahnhof.values()) {
      for (let x = 1; x < liste.length; x++) {
        for (let y = 0; y < x; y++) {
          const i = liste[x];
          const j = liste[y];
          if (finde(i) === finde(j)) continue;
          if (verkehrsmittel[i] !== 'fernverkehr') {
            const paar = Math.min(i, j) * routen.length + Math.max(i, j);
            if (geprueft.has(paar)) continue;
            geprueft.add(paar);
            const [klein, gross] = bahnhoefeVon[i].size <= bahnhoefeVon[j].size ? [bahnhoefeVon[i], bahnhoefeVon[j]] : [bahnhoefeVon[j], bahnhoefeVon[i]];
            let gemeinsam = 0;
            for (const b of klein) if (gross.has(b)) gemeinsam++;
            // Mindestens zwei, damit eine Route mit nur zwei Bahnhöfen nicht an jeder hängt, die einen davon berührt.
            if (gemeinsam < 2 || gemeinsam * 2 < klein.size) continue;
          }
          eltern[finde(i)] = finde(j);
        }
      }
    }

    const linieVonWurzel = new Map<number, number>();
    const linien: { routen: number[] }[] = [];
    routen.forEach((_, i) => {
      if (routeFahrten[i] === 0) return; // Routen ohne Fahrten bilden keine Linie
      const w = finde(i);
      let nr = linieVonWurzel.get(w);
      if (nr === undefined) {
        nr = linien.length;
        linieVonWurzel.set(w, nr);
        linien.push({ routen: [] });
      }
      linien[nr].routen.push(i);
    });

    // 3. Schreiben
    db.exec('BEGIN');
    const neueLinie = db.prepare('INSERT INTO linien VALUES (?, ?, ?, ?, ?, ?, ?)');
    const setzeLinie = db.prepare('UPDATE routes SET linie_id = ? WHERE route_id = ?');
    const linieVonRoute = new Map<number, number>();
    const hauptrouteVon = new Map<number, number>();
    linien.forEach((l, nr) => {
      const linieId = linienBisher + nr + 1;
      const haupt = l.routen.reduce((a, b) => (routeFahrten[b] > routeFahrten[a] ? b : a));
      hauptrouteVon.set(linieId, haupt);
      const mitFarbe = routen[haupt].farbe ? haupt : (l.routen.find((i) => routen[i].farbe) ?? haupt);
      neueLinie.run(
        linieId, verkehrsmittel[haupt], name[haupt], routen[haupt].unternehmen,
        routen[mitFarbe].farbe, routen[mitFarbe].textfarbe,
        l.routen.reduce((s, i) => s + routeFahrten[i], 0),
      );
      for (const i of l.routen) {
        setzeLinie.run(linieId, routen[i].route_id);
        linieVonRoute.set(i, linieId);
      }
    });

    // Feeds ohne direction_id: Richtung aus der Reihenfolge der Bahnhöfe ableiten
    const wegeJeLinie = new Map<number, VorlaeufigerLaufweg[]>();
    for (const weg of wegListe) {
      const linie = linieVonRoute.get(weg.routeIndex)!;
      const liste = wegeJeLinie.get(linie);
      if (liste) liste.push(weg);
      else wegeJeLinie.set(linie, [weg]);
    }
    for (const [linie, liste] of wegeJeLinie) {
      if (liste.length > 1 && liste.every((w) => w.richtung === 0)) leiteRichtungenAb(liste);
      else {
        // Der Feed nennt Richtungen: an der Reihenfolge der Bahnhöfe prüfen
        const haupt = hauptrouteVon.get(linie)!;
        if (liste.length > 1) gleicheRichtungenAn(liste, (i) => liste[i].routeIndex === haupt);
      }
    }

    // Laufwege gleicher Folge je (Linie, Richtung) zusammenlegen
    const endgueltig = new Map<string, { id: number; linie: number; richtung: number; bahnhoefe: number[]; fahrten: number; langeHalte: number[]; fahrgast: [number, number]; halte: string[]; andere: Map<string, number> | null }>();
    for (const weg of wegListe) {
      const linie = linieVonRoute.get(weg.routeIndex)!;
      const k = `${linie}|${weg.richtung}|${weg.fahrgast.join('-')}|${weg.bahnhoefe.join(',')}`;
      let e = endgueltig.get(k);
      if (!e) endgueltig.set(k, (e = { id: laufwegeBisher + endgueltig.size + 1, linie, richtung: weg.richtung, bahnhoefe: weg.bahnhoefe, fahrten: 0, langeHalte: weg.bahnhoefe.map(() => 0), fahrgast: weg.fahrgast, halte: weg.halte, andere: null }));
      e.fahrten += weg.fahrten;
      for (let i = 0; i < e.langeHalte.length; i++) e.langeHalte[i] += weg.langeHalte[i];
      // Die Fahrten dieses Laufwegs je Stelle auf die Halte verteilen: erst die abweichenden, der Rest hält am ersten.
      const abweichend = weg.andere ? weg.halte.map(() => 0) : null;
      if (weg.andere) {
        for (const [k, n] of weg.andere) {
          const t = k.indexOf('\u0001');
          const stelle = Number(k.slice(0, t));
          abweichend![stelle] += n;
          zaehleHalt(e, stelle, k.slice(t + 1), n);
        }
      }
      if (weg.halte !== e.halte) for (let i = 0; i < weg.halte.length; i++) zaehleHalt(e, i, weg.halte[i], weg.fahrten - (abweichend?.[i] ?? 0));
      weg.endgueltig = e.id;
    }
    const neuerWeg = db.prepare('INSERT INTO laufwege VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    const linieBahnhof = db.prepare('INSERT OR IGNORE INTO linie_bahnhof VALUES (?, ?)');
    for (const e of endgueltig.values()) {
      neuerWeg.run(e.id, e.linie, e.richtung, JSON.stringify(e.bahnhoefe.map((b) => bahnhofIds[b])), e.fahrten, JSON.stringify(e.langeHalte), JSON.stringify(e.fahrgast), JSON.stringify(meistgenutzteHalte(e)));
      for (const b of e.bahnhoefe) linieBahnhof.run(bahnhofIds[b], e.linie);
    }
    const setzeWeg = db.prepare('UPDATE trips SET laufweg_id = ?, erste_ab = ?, letzte_an = ? WHERE rowid = ?');
    for (let i = 0; i < fahrtRowids.length; i++) {
      setzeWeg.run(wegListe[fahrtWeg[i]].endgueltig, fahrtStart[i], fahrtEnde[i], fahrtRowids[i]);
      if (i > 0 && i % 100_000 === 0) db.exec('COMMIT; BEGIN');
    }
    db.exec('COMMIT');
    linienBisher += linien.length;
    laufwegeBisher += endgueltig.size;
  }
}

/** Feeds nach Größe, der kleinste (speziellste) zuerst. */
function feedsNachGroesse(db: Db, kennungen: string[]): string[] {
  const zaehle = db.prepare('SELECT count(*) FROM routes WHERE route_id >= ? AND route_id < ?').pluck();
  return kennungen
    .map((k) => [k, zaehle.get(`${k}:`, `${k};`) as number] as const)
    .sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1))
    .map(([k]) => k);
}

const TAG_SEKUNDEN = 86400;

/**
 * Dieselbe Fahrt in zwei Feeds (ein Verbund liefert selbst, der Sammelfeed des Landes enthält ihn noch einmal):
 * Die Fahrt des größeren Feeds verliert die Tage, an denen der kleinere sie auch führt. Was nur einer der Feeds
 * kennt, bleibt: andere Tage, andere Zeiten, Fahrten außerhalb des Verbunds. Dieselbe Fahrt heißt: gleicher
 * Linienname, gleich viele Halte mit denselben Zeiten, mindestens zwei davon am selben Bahnhof. Zeiten über
 * 24:00 zählen auch als Fahrt des Folgetags (25:43 am Vortag = 1:43). Die gekürzten Verkehrstage stehen als
 * eigener Dienst `alt~…` in `dienste`. Liefert die Zahl der gekürzten und der ganz entfallenen Fahrten.
 *
 * Dieselbe Fahrt zweimal im selben Feed (DELFI führt manche Linie unter zwei Routen mit denselben Fahrten): Die
 * spätere verliert die Tage der früheren. Hier gilt strenger: gleicher Linienname, verschiedene Routen, dieselben
 * Bahnhöfe und Zeiten an jedem Halt. Zwei gleiche Fahrten derselben Route bleiben (Verstärker, zweiter Wagen).
 */
function kuerzeDoppelteFahrten(db: Db, kennungen: string[], stopBahnhof: Map<string, number>): { gekuerzt: number; ganz: number } {
  // Ohne Kennungen ist die ganze Datenbank ein Feed.
  const feeds = kennungen.length > 0 ? feedsNachGroesse(db, kennungen).map((k) => [`${k}:`, `${k};`]) : [['', '\uffff']];
  const masken = new Map((db.prepare('SELECT service_id, bitmaske FROM dienste').all() as { service_id: string; bitmaske: Buffer }[]).map((d) => [d.service_id, d.bitmaske]));
  interface Eintrag { bahnhoefe: Int32Array; tage: Buffer }
  const bekannt = new Map<string, Eintrag[]>();
  const neueDienste = new Map<string, Buffer>();
  const wechsel: [fahrt: number, dienst: string][] = [];
  let ganz = 0;
  const namen = db.prepare("SELECT route_id, coalesce(nullif(short_name, ''), long_name, '') AS name FROM routes WHERE route_id >= ? AND route_id < ?");
  const abfrage = db.prepare(
    `SELECT t.rowid AS fahrt, t.route_id, t.service_id, st.stop_id, st.an, st.ab
     FROM trips t CROSS JOIN stop_times st ON st.trip_id = t.trip_id
     WHERE t.trip_id >= ? AND t.trip_id < ?
     ORDER BY t.trip_id, st.seq`,
  );
  feeds.forEach(([von, bis], nr) => {
    const pruefen = nr > 0;
    const merken = nr < feeds.length - 1;
    const nameVon = new Map((namen.all(von, bis) as { route_id: string; name: string }[]).map((r) => [r.route_id, r.name]));
    // Fahrten dieses Feeds: Schlüssel aus Linienname, Zeiten und Bahnhöfen; je Schlüssel Route und Tage (fast immer genau ein Eintrag).
    const imFeed = new Map<string, { route: string; tage: Buffer }[]>();
    const routen = new Map<string, string>();
    let bahnhofSumme = 0;
    let fahrt = -1;
    let route = '';
    let dienst = '';
    let bahnhoefe: number[] = [];
    // Zwei Prüfsummen über alle Zeiten, je für die Zeiten selbst, einen Tag früher und einen Tag später.
    const summe = [0, 0, 0, 0, 0, 0];
    let frueheste = 0;
    const schluessel = (versatz: number) => `${nameVon.get(route) ?? ''}\u0001${bahnhoefe.length}\u0001${summe[versatz * 2]}\u0001${summe[versatz * 2 + 1]}`;
    const schliesseAb = () => {
      if (fahrt < 0 || bahnhoefe.length < 2) return;
      const eigene = masken.get(dienst);
      if (!eigene) return;
      let rest = eigene;
      if (pruefen) {
        // versatz 0: dieselben Zeiten am selben Tag; 1: die andere Fassung zählt einen Tag später (Zeiten − 24 h); 2: einen Tag früher.
        for (const [versatz, tage] of [[0, 0], [1, 1], [2, -1]] as const) {
          if (versatz === 1 && frueheste < TAG_SEKUNDEN) continue;
          for (const e of bekannt.get(schluessel(versatz)) ?? []) {
            let gleich = 0;
            for (let i = 0; i < bahnhoefe.length; i++) if (bahnhoefe[i] >= 0 && bahnhoefe[i] === e.bahnhoefe[i]) gleich++;
            if (gleich < 2) continue;
            for (let t = 0; t < rest.length; t++) {
              if (!rest[t] || !e.tage[t + tage]) continue;
              if (rest === eigene) rest = Buffer.from(eigene);
              rest[t] = 0;
            }
          }
        }
      }
      if (rest.some(Boolean)) {
        const k = `${schluessel(0)}\u0001${bahnhofSumme}`;
        const liste = imFeed.get(k);
        if (liste) {
          for (const e of liste) {
            if (e.route === route) continue;
            for (let t = 0; t < rest.length; t++) {
              if (!rest[t] || !e.tage[t]) continue;
              if (rest === eigene) rest = Buffer.from(eigene);
              rest[t] = 0;
            }
          }
        }
        // Eine Zeichenkette je Route statt einer je Fahrt.
        let r = routen.get(route);
        if (r === undefined) routen.set(route, (r = route));
        if (liste) liste.push({ route: r, tage: rest });
        else imFeed.set(k, [{ route: r, tage: rest }]);
      }
      if (rest !== eigene) {
        const id = `${dienst}~${createHash('sha1').update(rest).digest('hex').slice(0, 12)}`;
        neueDienste.set(id, rest);
        masken.set(id, rest);
        wechsel.push([fahrt, id]);
        if (!rest.some(Boolean)) ganz++;
      }
      if (merken && rest.some(Boolean)) {
        const k = schluessel(0);
        const liste = bekannt.get(k);
        const e = { bahnhoefe: Int32Array.from(bahnhoefe), tage: rest };
        if (liste) liste.push(e);
        else bekannt.set(k, [e]);
      }
    };
    for (const z of abfrage.iterate(von, bis) as Iterable<{ fahrt: number; route_id: string; service_id: string; stop_id: string; an: number | null; ab: number | null }>) {
      if (z.fahrt !== fahrt) {
        schliesseAb();
        fahrt = z.fahrt;
        route = z.route_id;
        dienst = z.service_id;
        bahnhoefe = [];
        summe.fill(0);
        bahnhofSumme = 0;
        frueheste = Infinity;
      }
      const bahnhof = stopBahnhof.get(z.stop_id) ?? -1;
      bahnhoefe.push(bahnhof);
      bahnhofSumme = (Math.imul(bahnhofSumme, 31) + bahnhof) | 0;
      const an = z.an ?? z.ab ?? 0;
      const ab = z.ab ?? z.an ?? 0;
      frueheste = Math.min(frueheste, an, ab);
      [0, -TAG_SEKUNDEN, TAG_SEKUNDEN].forEach((um, v) => {
        summe[v * 2] = (Math.imul(summe[v * 2], 31) + an + um) | 0;
        summe[v * 2] = (Math.imul(summe[v * 2], 31) + ab + um) | 0;
        summe[v * 2 + 1] = (Math.imul(summe[v * 2 + 1] ^ (an + um), 16777619) + ab + um) | 0;
      });
    }
    schliesseAb();
  });
  if (wechsel.length === 0) return { gekuerzt: 0, ganz: 0 };
  db.exec('BEGIN');
  const neuerDienst = db.prepare('INSERT OR REPLACE INTO dienste VALUES (?, ?)');
  for (const [id, tage] of neueDienste) neuerDienst.run(id, tage);
  const setze = db.prepare('UPDATE trips SET service_id = ? WHERE rowid = ?');
  for (const [fahrt, id] of wechsel) setze.run(id, fahrt);
  db.exec('COMMIT');
  return { gekuerzt: wechsel.length - ganz, ganz };
}

/**
 * Die Laufwege mehrerer Linien, die eine werden sollen: Wessen Richtung der der Hauptlinie widerspricht, bekommt
 * die andere. Liefert die Laufwege, deren Richtung sich ändert.
 */
function angeglicheneRichtungen(sqlWege: ReturnType<Db['prepare']>, linien: number[], haupt: number): [laufweg: number, richtung: number][] {
  const nummer = new Map<string, number>();
  const wege = linien.flatMap((l) => (sqlWege.all(l) as { laufweg_id: number; linie_id: number; direction_id: number; bahnhoefe: string; fahrten: number }[]).map((w) => ({
    id: w.laufweg_id,
    linie: w.linie_id,
    vorher: w.direction_id,
    richtung: w.direction_id,
    fahrten: w.fahrten,
    bahnhoefe: (JSON.parse(w.bahnhoefe) as string[]).map((b) => nummer.get(b) ?? (nummer.set(b, nummer.size), nummer.size - 1)),
  })));
  gleicheRichtungenAn(wege, (i) => wege[i].linie === haupt);
  return wege.filter((w) => w.richtung !== w.vorher).map((w) => [w.id, w.richtung]);
}

/** Lässt Linien in anderen aufgehen (`ziel`: aufgehende → bleibende) und setzt die geänderten Richtungen der Laufwege. */
function schreibeVerbundene(db: Db, ziel: ReadonlyMap<number, number>, richtungen: [laufweg: number, richtung: number][]): void {
  db.exec('BEGIN; CREATE TEMP TABLE zu(alt INTEGER PRIMARY KEY, neu INTEGER)');
  const merke = db.prepare('INSERT INTO zu VALUES (?, ?)');
  for (const [alt, neu] of ziel) merke.run(alt, neu);
  const setzeRichtung = db.prepare('UPDATE laufwege SET direction_id = ? WHERE laufweg_id = ?');
  for (const [id, richtung] of richtungen) setzeRichtung.run(richtung, id);
  db.exec(`
    UPDATE linien SET fahrten = fahrten + (SELECT sum(a.fahrten) FROM linien a JOIN zu ON zu.alt = a.linie_id WHERE zu.neu = linien.linie_id)
      WHERE linie_id IN (SELECT neu FROM zu);
    UPDATE routes SET linie_id = (SELECT neu FROM zu WHERE alt = linie_id) WHERE linie_id IN (SELECT alt FROM zu);
    UPDATE laufwege SET linie_id = (SELECT neu FROM zu WHERE alt = linie_id) WHERE linie_id IN (SELECT alt FROM zu);
    INSERT OR IGNORE INTO linie_bahnhof SELECT lb.bahnhof_id, zu.neu FROM linie_bahnhof lb JOIN zu ON zu.alt = lb.linie_id;
    DELETE FROM linie_bahnhof WHERE linie_id IN (SELECT alt FROM zu);
    DELETE FROM linien WHERE linie_id IN (SELECT alt FROM zu);
    DROP TABLE zu;
    COMMIT;
  `);
}

/**
 * Von Hand aus der Verwaltung: Die Linien `andere` gehen in `bleibt` auf, mit Routen, Laufwegen und Bahnhöfen.
 * Name, Unternehmen, Verkehrsmittel und Farbe der bleibenden gelten weiter. Ein Import bildet die Linien neu.
 */
export function verbindeLinien(db: Db, bleibt: number, andere: number[]): void {
  const sqlWege = db.prepare('SELECT laufweg_id, linie_id, direction_id, bahnhoefe, fahrten FROM laufwege WHERE linie_id = ? ORDER BY laufweg_id');
  schreibeVerbundene(db, new Map(andere.map((l) => [l, bleibt])), angeglicheneRichtungen(sqlWege, [bleibt, ...andere], bleibt));
}

/**
 * Führt Linien über Feedgrenzen zusammen: Liefern zwei Feeds dieselbe Linie (gleiches Verkehrsmittel, gleicher
 * Name, die kleinere teilt mindestens die Hälfte ihrer Bahnhöfe und wenigstens zwei mit der anderen), wird daraus
 * eine. Sie trägt Unternehmen und Farbe der Fassung mit den meisten Fahrten; die Richtungen der übrigen Laufwege
 * folgen ihr. Liefert die Zahl der aufgegangenen Linien.
 */
function verbindeLinienUeberFeeds(db: Db): number {
  const bahnhoefe = new Map<number, Set<string>>();
  for (const z of db.prepare('SELECT linie_id, bahnhof_id FROM linie_bahnhof').iterate() as Iterable<{ linie_id: number; bahnhof_id: string }>) {
    const menge = bahnhoefe.get(z.linie_id);
    if (menge) menge.add(z.bahnhof_id);
    else bahnhoefe.set(z.linie_id, new Set([z.bahnhof_id]));
  }
  interface Linie { id: number; feed: string; fahrten: number }
  const gruppen = new Map<string, Linie[]>();
  const zeilen = db
    .prepare('SELECT l.linie_id AS id, l.verkehrsmittel, l.name, l.fahrten, (SELECT min(route_id) FROM routes r WHERE r.linie_id = l.linie_id) AS route FROM linien l ORDER BY l.linie_id')
    .all() as { id: number; verkehrsmittel: string; name: string; fahrten: number; route: string | null }[];
  for (const z of zeilen) {
    const k = `${z.verkehrsmittel}\u0001${z.name}`;
    const l = { id: z.id, feed: (z.route ?? '').split(':')[0], fahrten: z.fahrten };
    const liste = gruppen.get(k);
    if (liste) liste.push(l);
    else gruppen.set(k, [l]);
  }
  const ziel = new Map<number, number>(); // aufgehende Linie → bleibende
  const sqlWege = db.prepare('SELECT laufweg_id, linie_id, direction_id, bahnhoefe, fahrten FROM laufwege WHERE linie_id = ? ORDER BY laufweg_id');
  const richtungen: [laufweg: number, richtung: number][] = [];
  for (const liste of gruppen.values()) {
    if (liste.every((l) => l.feed === liste[0].feed)) continue;
    const eltern = liste.map((_, i) => i);
    const finde = (i: number): number => (eltern[i] === i ? i : (eltern[i] = finde(eltern[i])));
    for (let x = 1; x < liste.length; x++) {
      for (let y = 0; y < x; y++) {
        if (liste[x].feed === liste[y].feed || finde(x) === finde(y)) continue;
        const a = bahnhoefe.get(liste[x].id) ?? new Set<string>();
        const b = bahnhoefe.get(liste[y].id) ?? new Set<string>();
        const [klein, gross] = a.size <= b.size ? [a, b] : [b, a];
        let gemeinsam = 0;
        for (const h of klein) if (gross.has(h)) gemeinsam++;
        if (gemeinsam >= 2 && gemeinsam * 2 >= klein.size) eltern[finde(x)] = finde(y);
      }
    }
    const jeWurzel = new Map<number, Linie[]>();
    liste.forEach((l, i) => {
      const w = finde(i);
      const g = jeWurzel.get(w);
      if (g) g.push(l);
      else jeWurzel.set(w, [l]);
    });
    for (const g of jeWurzel.values()) {
      if (g.length < 2) continue;
      const haupt = g.reduce((a, b) => (b.fahrten > a.fahrten ? b : a));
      richtungen.push(...angeglicheneRichtungen(sqlWege, g.map((l) => l.id), haupt.id));
      for (const l of g) if (l !== haupt) ziel.set(l.id, haupt.id);
    }
  }
  if (ziel.size === 0) return 0;
  schreibeVerbundene(db, ziel, richtungen);
  return ziel.size;
}

/**
 * Teil einer Fahrt, der Fahrgästen dient: vom ersten Halt mit Einstieg bis zum letzten Halt mit Ausstieg
 * (Indizes, beide eingeschlossen). Davor kann niemand einsteigen, danach niemand mehr aussteigen:
 * Das sind Betriebsfahrt-Stücke; die Laufwege enthalten sie weiterhin, damit Tabellen sie zeigen können. Bleibt nichts übrig, ist `bis` kleiner oder gleich `von`.
 * `verbot` je Halt: 1 = kein Einstieg, 2 = kein Ausstieg.
 */
export function fahrgastTeil(verbot: number[]): [von: number, bis: number] {
  let von = 0;
  while (von < verbot.length && verbot[von] & 1) von++;
  let bis = verbot.length - 1;
  while (bis >= 0 && verbot[bis] & 2) bis--;
  return [von, bis];
}
