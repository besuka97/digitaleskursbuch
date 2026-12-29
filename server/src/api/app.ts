import { erstelleTafel, stationsAuskunft } from '../tafel/tafel.js';
import { existsSync } from 'node:fs';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import { fuelleSeite, indexLeser, robotsTxt, seitenAngaben, sitemapXml, umgezogeneTabelle } from '../seite.js';
import { parseTagesauswahl, VERKEHRSMITTEL, type GesamtKurz, type KartenAusschnitt, type KartenWeg, type Quellenangaben, type Uebersicht, type VerkehrsmittelId } from '@kursbuch/shared';
import { adminRouten, istAdmin, type AdminOptionen } from '../admin/routen.js';
import { freieRouten, type EigeneTabellen } from './freieRouten.js';
import { feedMeta, type Db } from '../gtfs/db.js';
import type { Kartennetz } from '../karte/netz.js';
import { ladeKartennetz } from '../karte/netzAblage.js';
import { heuteIso } from '../kalender/datum.js';
import type { TabellenDienst } from '../tabelle/tabelleBauen.js';
import { erstelleAuskunft, type Auskunft } from '../vorlagen/auskunft.js';
import type { VorlagenVerzeichnis } from '../vorlagen/verzeichnis.js';

export interface AppOptionen {
  /** Die Datenbank; als Funktion, wenn sie im Betrieb wechseln kann (Import aus der Verwaltung). */
  db: Db | (() => Db);
  verzeichnis: VorlagenVerzeichnis;
  dienst: TabellenDienst;
  /** Ordner mit dem gebauten Frontend. */
  webOrdner?: string;
  protokoll?: boolean;
  /** Ohne diese Angabe gibt es keine Verwaltung. */
  admin?: AdminOptionen;
  /** Der Server steht hinter einem Proxy: Protokoll und Name der Seite (Host) aus X-Forwarded-* lesen. */
  proxyVertrauen?: boolean;
  /** Eigene Tabellen der Fahrgäste; Vorgabe: an. */
  eigeneTabellen?: EigeneTabellen;
  /** Vorgabe: eine Auskunft über `db`; anzugeben, wenn die Datenbank im Betrieb wechseln kann. */
  auskunft?: Auskunft;
  /** Datenquellen und Lizenzen für die öffentliche Seite; Vorgabe: keine. */
  quellen?: () => Quellenangaben;
  /** Impressum des Betreibers als Text; null oder fehlend: keines hinterlegt. */
  impressum?: () => string | null;
  /** Datei, in der das gebaute Liniennetz der Karte liegen bleibt; ohne Angabe wird es bei jedem Start neu gebaut. */
  kartenAblage?: string;
  /** Heutiges Datum (ISO) für die üblichen Tage der Karte; nur für Tests abweichend. */
  heute?: () => string;
  /** Linien und Gesamttabellen je Abruf der Listen; Vorgabe: 60. */
  seitenGroesse?: number;
}

/**
 * Vorgabe der Fahrtengrenze. Die größte erzeugte Gesamttabelle im KVV-Feed (Strecke S5) sieht etwa 58 000
 * Fahrten an; die Vorgabe liegt beim Doppelten, damit sich jede erzeugte Tabelle als eigene anpassen lässt.
 */
export const FAHRTENGRENZE_VORGABE = 120_000;

const SEITEN_GROESSE_VORGABE = 60;

/**
 * Fertige Abfahrtstafeln bleiben als JSON-Text liegen, bis zusammen so viele Zeichen erreicht sind; dann gehen die
 * am längsten nicht gefragten. Eine Tafel zu rechnen kostet bis zu Sekunden, und ein geteilter Link fragt sie oft.
 */
const TAFEL_SPEICHER_ZEICHEN = 32 * 1024 * 1024;

/**
 * Der Parameter `land`: ein ISO-Kürzel, `ohne` für Linien ohne bekanntes Land (leerer Text), fehlend = alle
 * (undefined). Alles andere ist ungültig (null).
 */
function landAus(wert: string | undefined): string | undefined | null {
  if (wert === undefined || wert === '') return undefined;
  if (wert === 'ohne') return '';
  return /^[a-z]{2}$/.test(wert) ? wert : null;
}

export function baueApp(o: AppOptionen): FastifyInstance {
  const app = Fastify({
    logger: o.protokoll ? { level: 'warn' } : false,
    // Genau dem unmittelbaren Gegenüber vertrauen: Sonst gälte der vorderste Eintrag in X-Forwarded-For,
    // den der Aufrufer selbst setzen kann.
    trustProxy: o.proxyVertrauen ? (_adresse: string, sprung: number) => sprung === 0 : false,
  });
  const db = (): Db => (typeof o.db === 'function' ? o.db() : o.db);
  // Die Angaben zum Feed je Datenbank einmal lesen.
  const metaJeDb = new WeakMap<Db, ReturnType<typeof feedMeta>>();
  const meta = () => {
    const d = db();
    let m = metaJeDb.get(d);
    if (!m) metaJeDb.set(d, (m = feedMeta(d)));
    return m;
  };
  const eigeneTabellen = o.eigeneTabellen ?? { an: true, fahrtenGrenze: FAHRTENGRENZE_VORGABE };

  app.addHook('onSend', async (anfrage, antwort) => {
    if (anfrage.url.startsWith('/api')) antwort.header('Cache-Control', anfrage.url.startsWith('/api/admin') ? 'no-store' : 'no-cache');
    // Die Dateien unter /assets tragen ihren Inhalt im Namen: Sie dürfen beliebig lange im Browser liegen bleiben.
    else if (anfrage.url.startsWith('/assets/') && antwort.statusCode === 200) antwort.header('Cache-Control', 'public, max-age=31536000, immutable');
  });

  // Doppelt angegebene Parameter liefert Fastify als Liste; alle Abfragen der API erwarten einfache Werte.
  // Die Seiten der Oberfläche führen dagegen Listen so in der Adresse (abgewählte Steige der Abfahrtstafel).
  app.addHook('preValidation', async (anfrage, antwort) => {
    if (!anfrage.url.startsWith('/api')) return;
    const q = anfrage.query as Record<string, unknown> | undefined;
    if (q && Object.values(q).some((w) => typeof w !== 'string')) {
      return antwort.code(400).send({ meldung: 'Ungültige Anfrage: Parameter mehrfach angegeben.' });
    }
  });

  app.get<{ Querystring: { land?: string } }>('/api/uebersicht', async (anfrage, antwort): Promise<Uebersicht> => {
    const land = landAus(anfrage.query.land);
    if (land === null) return antwort.code(400).send({ meldung: 'Unbekanntes Land.' });
    const m = meta();
    return {
      feed: { von: m.von, bis: m.bis, version: m.version, herausgeber: m.herausgeber },
      ...o.verzeichnis.uebersicht(land),
      eigeneTabellen: eigeneTabellen.an,
      impressum: (o.impressum?.() ?? null) !== null,
    };
  });

  app.get('/api/impressum', async (_anfrage, antwort) => {
    const text = o.impressum?.() ?? null;
    return text === null ? antwort.code(404).send({ meldung: 'Kein Impressum hinterlegt.' }) : { text };
  });

  app.get('/api/quellen', async (): Promise<Quellenangaben> => o.quellen?.() ?? { quellen: [], hinweise: [] });

  app.get<{ Querystring: { verkehrsmittel?: string; unternehmen?: string; system?: string; land?: string; suche?: string; gruppe?: string; seite?: string } }>(
    '/api/linien',
    async (anfrage, antwort) => {
      const q = anfrage.query;
      if (q.verkehrsmittel && !VERKEHRSMITTEL.some((v) => v.id === q.verkehrsmittel)) {
        return antwort.code(400).send({ meldung: 'Unbekanntes Verkehrsmittel.' });
      }
      const land = landAus(q.land);
      if (land === null) return antwort.code(400).send({ meldung: 'Unbekanntes Land.' });
      return o.verzeichnis.linien({
        land,
        verkehrsmittel: (q.verkehrsmittel || undefined) as VerkehrsmittelId | undefined,
        unternehmen: q.unternehmen || undefined,
        suche: q.suche?.slice(0, 100) || undefined,
        system: q.system?.slice(0, 200) || undefined,
        gruppe: q.gruppe === 'unternehmen' || q.gruppe === 'system' ? q.gruppe : undefined,
        seite: Number(q.seite) || 1,
        seitenGroesse: o.seitenGroesse ?? SEITEN_GROESSE_VORGABE,
      });
    },
  );

  app.get<{ Querystring: { art?: string; verkehrsmittel?: string; land?: string; suche?: string; seite?: string } }>('/api/gesamt', async (anfrage, antwort) => {
    const q = anfrage.query;
    if (q.verkehrsmittel && !VERKEHRSMITTEL.some((v) => v.id === q.verkehrsmittel)) {
      return antwort.code(400).send({ meldung: 'Unbekanntes Verkehrsmittel.' });
    }
    if (q.art && q.art !== 'familie' && q.art !== 'strecke') return antwort.code(400).send({ meldung: 'Unbekannte Art.' });
    const land = landAus(q.land);
    if (land === null) return antwort.code(400).send({ meldung: 'Unbekanntes Land.' });
    return o.verzeichnis.gesamt({
      land,
      art: (q.art || undefined) as 'familie' | 'strecke' | undefined,
      verkehrsmittel: (q.verkehrsmittel || undefined) as VerkehrsmittelId | undefined,
      suche: q.suche?.slice(0, 100) || undefined,
      seite: Number(q.seite) || 1,
      seitenGroesse: o.seitenGroesse ?? SEITEN_GROESSE_VORGABE,
    });
  });

  app.get<{ Params: { vorlageId: string }; Querystring: { tage?: string; betrieb?: string; vergangen?: string; zeilen?: string; fern?: string } }>('/api/tabelle/:vorlageId', async (anfrage, antwort) => {
    const auswahl = parseTagesauswahl(anfrage.query.tage);
    if (!auswahl) return antwort.code(400).send({ meldung: 'Unbekannte Tagesauswahl.' });
    const ergebnis = o.dienst.tabelle(anfrage.params.vorlageId, auswahl, anfrage.query.betrieb === '1', anfrage.query.vergangen === '1', anfrage.query.zeilen === 'alle', anfrage.query.fern === '0');
    if ('fehler' in ergebnis) {
      return antwort.code(404).send({
        meldung: ergebnis.fehler === 'gruppe-unbekannt' ? 'Diese Tagesgruppe gibt es nicht mehr.' : 'Diese Fahrplantabelle gibt es nicht.',
      });
    }
    return ergebnis;
  });

  // Die Tabellendefinition zu einer Seitenadresse: `/json` vor den Pfad der Tabellenseite gesetzt, liefert die Vorlage,
  // wie sie abgelegt ist. Der Umschlag passt zu `POST /admin/vorlagen`: So lässt sich eine Tabelle auf einem anderen
  // Server nachstellen. Angaben zu den Tagen in der Adresse spielen keine Rolle.
  app.get<{ Params: { vorlageId: string } }>('/json/tabelle/:vorlageId', async (anfrage, antwort) => {
    const gelesen = o.verzeichnis.ladeVerwaltet(anfrage.params.vorlageId);
    if (!gelesen) return antwort.code(404).send({ meldung: 'Diese Fahrplantabelle gibt es nicht.' });
    antwort.header('X-Robots-Tag', 'noindex');
    return { vorlage: gelesen.roh };
  });

  // Abfahrtstafel einer Station: `halte` sind Bahnhofskennungen, durch Komma getrennt (dieselbe Station in mehreren Feeds).
  // Je Datenbank: Nach einem Import ist sie eine andere, und der Speicher beginnt leer.
  const tafelJeDb = new WeakMap<Db, { rechne: ReturnType<typeof erstelleTafel>; fertig: Map<string, string>; zeichen: number }>();
  // Das Liniennetz der Karte je Datenbank und Stand des Verzeichnisses einmal lesen, erst wenn die Karte danach fragt.
  const netzJeDb = new WeakMap<Db, { stand: number; netz: Promise<Kartennetz> }>();
  const kartennetz = (): Promise<Kartennetz> => {
    const d = db();
    // Die Linien folgen ihren Tabellen: Mit dem Verzeichnis ändert sich auch das Netz.
    const stand = o.verzeichnis.stand();
    let g = netzJeDb.get(d);
    if (!g || g.stand !== stand) {
      const neu = { stand, netz: ladeKartennetz(d, o.verzeichnis.linientabellen(), (o.heute ?? heuteIso)(), o.kartenAblage, (t) => app.log.warn(t)) };
      netzJeDb.set(d, (g = neu));
      // Ein gescheiterter Aufbau soll beim nächsten Abruf neu versucht werden.
      neu.netz.catch(() => netzJeDb.get(d) === neu && netzJeDb.delete(d));
    }
    return g.netz;
  };
  app.get('/api/karte/rahmen', async () => ({ rahmen: (await kartennetz()).rahmen }));
  app.get<{ Querystring: { west?: string; sued?: string; ost?: string; nord?: string; zoom?: string; linie?: string; ab?: string } }>('/api/karte', async (anfrage, antwort): Promise<KartenAusschnitt> => {
    const q = anfrage.query;
    const [west, sued, ost, nord, zoom] = [q.west, q.sued, q.ost, q.nord, q.zoom].map((w) => (w === undefined || w.trim() === '' ? NaN : Number(w)));
    if (![west, sued, ost, nord, zoom].every(Number.isFinite) || west > ost || sued > nord) {
      return antwort.code(400).send({ meldung: 'Ungültiger Kartenausschnitt.' });
    }
    // Eine gewählte Linie bleibt auf der Karte, auch wenn ihr Verkehrsmittel bei dieser Zoomstufe noch nicht erscheint.
    const immer = q.linie !== undefined && /^\d+$/.test(q.linie) ? Number(q.linie) : undefined;
    // Eigene Zoomstufen je Verkehrsmittel: `ab=bus:11,fernverkehr:99` (99 schaltet ab); Unbekanntes bleibt unbeachtet.
    const ab: Partial<Record<VerkehrsmittelId, number>> = {};
    for (const teil of (q.ab ?? '').split(',')) {
      const [name, stufe] = teil.split(':');
      const vm = VERKEHRSMITTEL.find((v) => v.id === name)?.id;
      if (vm && stufe !== undefined && /^\d{1,2}$/.test(stufe)) ab[vm] = Number(stufe);
    }
    const roh = (await kartennetz()).ausschnitt(west, sued, ost, nord, Math.floor(zoom), immer, Object.keys(ab).length > 0 ? ab : undefined);
    // Linien, die ab heute nicht mehr fahren (ihre Tabellen blendet das Verzeichnis aus), zeigt auch die Karte nicht.
    const vorbei = new Set(roh.linien.filter((l) => l.routen.length > 0 && l.routen.every((r) => o.verzeichnis.routeAbgelaufen(r))).map((l) => l.id));
    const strecken = vorbei.size === 0 ? roh.strecken : roh.strecken.map((s) => ({ ...s, linien: s.linien.filter((id) => !vorbei.has(id)) })).filter((s) => s.linien.length > 0);
    // Gesamttabellen (Linienfamilien, Strecken) der Linien, jede einmal genannt.
    const gesamt: GesamtKurz[] = [];
    const stelle = new Map<string, number>();
    const linien = roh.linien.filter((l) => !vorbei.has(l.id)).map(({ routen, ...l }) => {
      let tabelle: string | null = null;
      for (const r of routen) if ((tabelle = o.verzeichnis.tabelleDerRoute(r)) !== null) break;
      // Die Farbe wie in den Listen: aus der Linienfarben-Sammlung, wo der Feed keine nennt.
      const signet = o.verzeichnis.signet(l.unternehmen, l.name, l.farbe, l.textfarbe);
      const beteiligt = (tabelle === null ? [] : o.verzeichnis.gesamtFuer(tabelle)).map((g) => {
        let nr = stelle.get(g.id);
        if (nr === undefined) stelle.set(g.id, (nr = gesamt.push(g) - 1));
        return nr;
      });
      return { ...l, farbe: signet.farbe, textfarbe: signet.textfarbe, form: signet.form, rand: signet.rand, tabelle, ...(beteiligt.length > 0 ? { gesamt: beteiligt } : {}) };
    });
    return { stationen: roh.stationen, strecken, linien, ...(gesamt.length > 0 ? { gesamt } : {}) };
  });

  // Der Weg für eine Tabelle, die sich jemand auf der Karte zusammenstellt: über die genannten Stationen.
  app.get<{ Querystring: { ueber?: string } }>('/api/karte/weg', async (anfrage, antwort): Promise<KartenWeg> => {
    const ueber = (anfrage.query.ueber ?? '').split(',').filter(Boolean);
    if (ueber.length < 2 || ueber.length > 20) return antwort.code(400).send({ meldung: 'Ein Weg braucht zwei bis zwanzig Stationen.' });
    const w = (await kartennetz()).weg(ueber);
    if ('fehlt' in w) return antwort.code(404).send({ meldung: `Zwischen ${w.fehlt[0]} und ${w.fehlt[1]} führt auf der Karte kein Weg.` });
    return {
      stationen: w.stationen,
      linien: w.linien.filter((l) => !(l.routen.length > 0 && l.routen.every((r) => o.verzeichnis.routeAbgelaufen(r)))).map(({ routen, ...l }) => {
        let tabelle: string | null = null;
        for (const r of routen) if ((tabelle = o.verzeichnis.tabelleDerRoute(r)) !== null) break;
        const signet = o.verzeichnis.signet(l.unternehmen, l.name, l.farbe, l.textfarbe);
        return { ...l, farbe: signet.farbe, textfarbe: signet.textfarbe, form: signet.form, rand: signet.rand, tabelle, routeIds: routen };
      }),
    };
  });

  app.get<{ Querystring: { halte?: string; datum?: string } }>('/api/tafel', async (anfrage, antwort) => {
    const halte = (anfrage.query.halte ?? '').split(',').filter((h) => h !== '').slice(0, 12);
    const datum = anfrage.query.datum ?? '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datum) || Number.isNaN(Date.parse(datum))) return antwort.code(400).send({ meldung: 'Ungültiges Datum.' });
    const d = db();
    let tafel = tafelJeDb.get(d);
    if (!tafel) tafelJeDb.set(d, (tafel = { rechne: erstelleTafel({ db: d, feedVon: meta().von, signet: o.verzeichnis.signet }), fertig: new Map(), zeichen: 0 }));
    const schluessel = `${halte.join(',')}|${datum}`;
    let text = tafel.fertig.get(schluessel);
    if (text === undefined) {
      const ergebnis = tafel.rechne(halte, datum);
      if (!ergebnis) return antwort.code(404).send({ meldung: 'Diese Station gibt es nicht.' });
      text = JSON.stringify(ergebnis);
      tafel.zeichen += text.length;
    } else {
      // Wieder ans Ende: Die Map hält die Reihenfolge der letzten Nutzung.
      tafel.fertig.delete(schluessel);
    }
    tafel.fertig.set(schluessel, text);
    for (const [alt, inhalt] of tafel.fertig) {
      if (tafel.zeichen <= TAFEL_SPEICHER_ZEICHEN || alt === schluessel) break;
      tafel.fertig.delete(alt);
      tafel.zeichen -= inhalt.length;
    }
    return antwort.type('application/json; charset=utf-8').send(text);
  });

  app.get<{ Querystring: { id?: string; tag?: string; betrieb?: string } }>('/api/fahrt', async (anfrage, antwort) => {
    const tag = anfrage.query.tag && /^\d{4}-\d{2}-\d{2}$/.test(anfrage.query.tag) ? anfrage.query.tag : undefined;
    const fahrt = anfrage.query.id ? o.dienst.fahrt(anfrage.query.id, tag, anfrage.query.betrieb === '1') : null;
    if (!fahrt) return antwort.code(404).send({ meldung: 'Diese Fahrt gibt es nicht.' });
    return fahrt;
  });

  app.get<{ Params: { vorlageId: string }; Querystring: { vergangen?: string } }>('/api/tagesgruppen/:vorlageId', async (anfrage, antwort) => {
    const ergebnis = o.dienst.tagesgruppen(anfrage.params.vorlageId, anfrage.query.vergangen === '1');
    if ('fehler' in ergebnis) return antwort.code(404).send({ meldung: 'Diese Fahrplantabelle gibt es nicht.' });
    return ergebnis;
  });

  freieRouten(app, { verzeichnis: o.verzeichnis, dienst: o.dienst, auskunft: o.auskunft ?? erstelleAuskunft(db(), o.verzeichnis), eigeneTabellen, istAdmin: (anfrage) => istAdmin(o.admin, anfrage) });

  if (o.admin) adminRouten(app, o.admin);

  const mitWeb = o.webOrdner !== undefined && existsSync(o.webOrdner);
  /** Adresse der Anfrage, wie sie der Besucher sieht (hinter einem Proxy nur mit PROXY_VERTRAUEN richtig). */
  const adresseVon = (anfrage: FastifyRequest, pfad: string) => new URL(pfad, `${anfrage.protocol}://${anfrage.host}`);
  if (mitWeb) {
    // Ohne `index`: Auch die Startseite geht durch die Seitenangaben unten.
    app.register(fastifyStatic, { root: o.webOrdner!, wildcard: false, index: false });
    app.get('/robots.txt', async (anfrage, antwort) => antwort.type('text/plain; charset=utf-8').send(robotsTxt(adresseVon(anfrage, '/'))));
    app.get('/sitemap.xml', async (anfrage, antwort) =>
      antwort.type('application/xml; charset=utf-8').send(sitemapXml(adresseVon(anfrage, '/'), o.verzeichnis.uebersicht(undefined).verkehrsmittel.map((v) => v.id))),
    );
  }
  const index = mitWeb ? indexLeser(o.webOrdner!) : null;
  const stationJeDb = new WeakMap<Db, ReturnType<typeof stationsAuskunft>>();
  const station = (bahnhoefe: string[]) => {
    const d = db();
    let auskunft = stationJeDb.get(d);
    if (!auskunft) stationJeDb.set(d, (auskunft = stationsAuskunft(d)));
    return auskunft(bahnhoefe.slice(0, 12));
  };
  app.setNotFoundHandler((anfrage, antwort) => {
    // Auch HEAD: So fragen Verfügbarkeitsprüfer und manche Link-Vorschauen, ehe sie die Seite holen.
    if (anfrage.url.startsWith('/api') || !index || (anfrage.method !== 'GET' && anfrage.method !== 'HEAD')) {
      return antwort.code(404).send({ meldung: 'Nicht gefunden.' });
    }
    // Die Oberfläche übernimmt jeden Pfad; Titel, Beschreibung und Vorschau setzt der Server schon ins HTML.
    // Was es nicht gibt, sagt sie selbst – der Status dazu ist 404, damit es keine Suchmaschine für eine Seite hält.
    const [pfad, abfrage = ''] = anfrage.url.split('?') as [string, string?];
    // Eine Rückrichtung, die inzwischen aus der Vorlage der Hinrichtung entsteht, hat eine neue Adresse.
    const umgezogen = umgezogeneTabelle(pfad, o.verzeichnis);
    if (umgezogen) return antwort.redirect(abfrage ? `${umgezogen}?${abfrage}` : umgezogen, 301);
    const angaben = seitenAngaben(pfad, o.verzeichnis, { abfrage: new URLSearchParams(abfrage), station });
    const html = fuelleSeite(index(), angaben, adresseVon(anfrage, angaben.abfrage ? `${pfad}?${angaben.abfrage}` : pfad));
    return antwort
      .code(angaben.vorhanden ? 200 : 404)
      .type('text/html; charset=utf-8')
      .header('cache-control', 'no-cache')
      .send(html);
  });

  app.setErrorHandler((fehler, _anfrage, antwort) => {
    app.log.error(fehler);
    const status = (fehler as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) return antwort.code(status).send({ meldung: 'Ungültige Anfrage.' });
    return antwort.code(500).send({ meldung: 'Interner Fehler.' });
  });

  return app;
}
