import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { datumAusIndex } from './datum.js';
import { FEIERTAGS_GEBIETE, GEBIETS_NAME, feiertage, ostersonntag, type FeiertagsGebiet } from './feiertage.js';
import { imGebiet, leseGebiet, type Gebiet, type Punkt } from './geometrie.js';
import { leseSchulferien, type Schulferien } from './schulferien.js';

// ---- Regeln lesen ----

/** Tag einer Feiertagsregel: einmalig, jedes Jahr oder relativ zu Ostern. */
type TagAngabe = { art: 'datum'; datum: string } | { art: 'jaehrlich'; monatTag: string } | { art: 'ostern'; versatz: number };

export interface FeiertagsRegel {
  kennung: string;
  name: string;
  grundlage: FeiertagsGebiet | 'keine';
  zusaetzlich: TagAngabe[];
  ohne: TagAngabe[];
  gebiet: Gebiet | null;
}

export interface FerienRegel {
  kennung: string;
  name: string;
  tage: Set<string>;
  gebiet: Gebiet | null;
}

function objekt(text: string): Record<string, unknown> {
  let roh: unknown;
  try {
    roh = JSON.parse(text);
  } catch (fehler) {
    throw new Error(`kein gültiges JSON (${fehler instanceof Error ? fehler.message : fehler})`);
  }
  if (typeof roh !== 'object' || roh === null || Array.isArray(roh)) throw new Error('kein JSON-Objekt');
  return roh as Record<string, unknown>;
}

function leseTag(wert: unknown, feld: string): TagAngabe {
  const text = typeof wert === 'string' ? wert.trim() : '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return { art: 'datum', datum: text };
  if (/^\d{2}-\d{2}$/.test(text)) return { art: 'jaehrlich', monatTag: text };
  const ostern = /^ostern\s*([+-])\s*(\d{1,3})$/i.exec(text);
  if (ostern) return { art: 'ostern', versatz: (ostern[1] === '-' ? -1 : 1) * Number(ostern[2]) };
  if (/^ostern$/i.test(text)) return { art: 'ostern', versatz: 0 };
  throw new Error(`"${feld}": "${String(wert)}" ist kein Tag (erlaubt: JJJJ-MM-TT, MM-TT, ostern+N, ostern-N)`);
}

function leseTage(wert: unknown, feld: string): TagAngabe[] {
  if (wert === undefined || wert === null) return [];
  if (!Array.isArray(wert)) throw new Error(`"${feld}" ist keine Liste`);
  return wert.map((w) => leseTag(w, feld));
}

/** Liest eine Feiertagsregel (JSON). Wirft mit verständlicher Meldung. */
export function leseFeiertagsRegel(text: string, kennung: string): FeiertagsRegel {
  const roh = objekt(text);
  const grundlage = roh.grundlage === undefined || roh.grundlage === null ? 'DE' : String(roh.grundlage);
  const gebiet = grundlage.toLowerCase() === 'keine' ? 'keine' : (grundlage.toUpperCase() as FeiertagsGebiet);
  if (gebiet !== 'keine' && !FEIERTAGS_GEBIETE.includes(gebiet)) {
    throw new Error(`"grundlage": "${grundlage}" ist unbekannt (erlaubt: keine, ${FEIERTAGS_GEBIETE.join(', ')})`);
  }
  return {
    kennung,
    name: typeof roh.name === 'string' && roh.name.trim() ? roh.name.trim() : kennung,
    grundlage: gebiet,
    zusaetzlich: leseTage(roh.zusaetzlich, 'zusaetzlich'),
    ohne: leseTage(roh.ohne, 'ohne'),
    gebiet: roh.gebiet === undefined || roh.gebiet === null ? null : leseGebiet(roh.gebiet),
  };
}

/** Feiertage einer Regel im Zeitraum (JJJJ-MM-TT, beide Grenzen eingeschlossen). */
export function feiertageDerRegel(r: FeiertagsRegel, von: string, bis: string): Set<string> {
  const tage = r.grundlage === 'keine' ? new Set<string>() : feiertage(r.grundlage, von, bis);
  const jahre: number[] = [];
  for (let jahr = Number(von.slice(0, 4)); jahr <= Number(bis.slice(0, 4)); jahr++) jahre.push(jahr);
  const daten = (a: TagAngabe): string[] => {
    if (a.art === 'datum') return [a.datum];
    if (a.art === 'jaehrlich') return jahre.map((j) => `${j}-${a.monatTag}`);
    return jahre.map((j) => datumAusIndex(ostersonntag(j), a.versatz));
  };
  for (const a of r.zusaetzlich) for (const d of daten(a)) if (d >= von && d <= bis) tage.add(d);
  for (const a of r.ohne) for (const d of daten(a)) tage.delete(d);
  return tage;
}

/** Liest eine Schulferienregel: JSON mit Name, Zeiträumen und optionalem Gebiet, oder iCalendar. */
export function leseFerienRegel(text: string, format: 'json' | 'ics', kennung: string): FerienRegel {
  if (format === 'ics') return { kennung, name: kennung, tage: leseSchulferien(text, 'ics'), gebiet: null };
  const roh = objekt(text);
  return {
    kennung,
    name: typeof roh.name === 'string' && roh.name.trim() ? roh.name.trim() : kennung,
    tage: leseSchulferien(text, 'json'),
    gebiet: roh.gebiet === undefined || roh.gebiet === null ? null : leseGebiet(roh.gebiet),
  };
}

// ---- Zuordnung ----

export type RegelArt = 'feiertage' | 'schulferien';

interface Ausnahme {
  verkehrsmittel?: string;
  unternehmen?: string;
  linie?: string;
  feiertage?: string;
  schulferien?: string;
}

export interface Zuordnung {
  vorgabe: { feiertage?: string; schulferien?: string };
  ausnahmen: Ausnahme[];
}

/** Woran eine Ausnahme eine Tabelle erkennt. Bei Gesamttabellen sind es die Angaben der Trägerlinie. */
export interface Merkmale {
  verkehrsmittel: string;
  unternehmen: string;
  linienName: string;
  /** Linienschlüssel der Vorlagen. */
  linie: string;
}

export function leseZuordnung(text: string): Zuordnung {
  const roh = objekt(text);
  const feld = (o: Record<string, unknown>, name: string, wo: string): string | undefined => {
    const w = o[name];
    if (w === undefined || w === null || w === '') return undefined;
    if (typeof w !== 'string') throw new Error(`${wo}: "${name}" ist kein Text`);
    return w;
  };
  const vorgabeRoh = roh.vorgabe ?? {};
  if (typeof vorgabeRoh !== 'object' || vorgabeRoh === null || Array.isArray(vorgabeRoh)) throw new Error('"vorgabe" ist kein Objekt');
  const v = vorgabeRoh as Record<string, unknown>;
  const liste = roh.ausnahmen ?? [];
  if (!Array.isArray(liste)) throw new Error('"ausnahmen" ist keine Liste');
  const ausnahmen = liste.map((a: unknown, i): Ausnahme => {
    const wo = `Ausnahme ${i + 1}`;
    if (typeof a !== 'object' || a === null || Array.isArray(a)) throw new Error(`${wo} ist kein Objekt`);
    const o = a as Record<string, unknown>;
    const ausnahme: Ausnahme = {
      verkehrsmittel: feld(o, 'verkehrsmittel', wo), unternehmen: feld(o, 'unternehmen', wo), linie: feld(o, 'linie', wo),
      feiertage: feld(o, 'feiertage', wo), schulferien: feld(o, 'schulferien', wo),
    };
    if (!ausnahme.verkehrsmittel && !ausnahme.unternehmen && !ausnahme.linie) throw new Error(`${wo} nennt weder Linie noch Unternehmen noch Verkehrsmittel`);
    if (!ausnahme.feiertage && !ausnahme.schulferien) throw new Error(`${wo} nennt weder "feiertage" noch "schulferien"`);
    return ausnahme;
  });
  return { vorgabe: { feiertage: feld(v, 'feiertage', 'Vorgabe'), schulferien: feld(v, 'schulferien', 'Vorgabe') }, ausnahmen };
}

/**
 * Kennung aus der ranghöchsten treffenden Ausnahme, die diese Regelart nennt. Eine Ausnahme trifft,
 * wenn alle ihre Kriterien passen. Rang: mit Linie vor Unternehmen vor Verkehrsmittel; bei gleichem
 * Rang gewinnt die spätere.
 */
export function ausnahmeFuer(z: Zuordnung, m: Merkmale, art: RegelArt): string | undefined {
  let beste: { rang: number; kennung: string } | null = null;
  for (const a of z.ausnahmen) {
    const kennung = a[art];
    if (!kennung) continue;
    if (a.verkehrsmittel && a.verkehrsmittel !== m.verkehrsmittel) continue;
    if (a.unternehmen && a.unternehmen !== m.unternehmen) continue;
    if (a.linie && a.linie !== m.linienName && a.linie !== m.linie) continue;
    const rang = a.linie ? 3 : a.unternehmen ? 2 : 1;
    if (!beste || rang >= beste.rang) beste = { rang, kennung };
  }
  return beste?.kennung;
}

/**
 * Regel nach Lage: die, in deren Gebiet die meisten Punkte liegen (mindestens einer). Bei Gleichstand
 * gewinnt das kleinere Gebiet, damit ein Landkreis innerhalb eines Bundeslands für seine Linien gilt;
 * danach die alphabetisch kleinere Kennung.
 */
export function nachLage(regeln: { kennung: string; gebiet: Gebiet | null }[], punkte: Punkt[]): string | undefined {
  let beste: { kennung: string; zahl: number; flaeche: number } | null = null;
  for (const r of regeln) {
    if (!r.gebiet) continue;
    const gebiet = r.gebiet;
    const zahl = punkte.filter((p) => imGebiet(gebiet, p)).length;
    if (zahl === 0) continue;
    const besser =
      !beste || zahl > beste.zahl || (zahl === beste.zahl && (gebiet.flaeche < beste.flaeche || (gebiet.flaeche === beste.flaeche && r.kennung < beste.kennung)));
    if (besser) beste = { kennung: r.kennung, zahl, flaeche: gebiet.flaeche };
  }
  return beste?.kennung;
}

// ---- Regelordner ----

/** Über welchen Schritt eine Regel gefunden wurde; `fest` ist das Regime des ganzen Servers. */
/** `fernverkehr`: bundeseinheitliche Feiertage, weil der Fernverkehr nicht an einem Land hängt. */
export type Schritt = 'ausnahme' | 'fernverkehr' | 'lage' | 'vorgabe' | 'fest';

export interface Aufgeloest {
  /** Gleich für Tabellen mit denselben Regeln; daran hängen Zwischenspeicher. */
  schluessel: string;
  feiertage: Set<string>;
  feiertageName: string;
  schulferien: Set<string>;
  /** null, wenn keine Schulferien hinterlegt sind. */
  schulferienName: string | null;
  schritte: { feiertage: Schritt; schulferien: Schritt };
}

export interface Kalenderregeln {
  /** Ändert sich, sobald Regeln, Zuordnung oder die festen Schulferien neu eingelesen wurden. */
  stand(): number;
  /** Regeln einer Tabelle. `punkte` liefert die Koordinaten ihrer Halte und wird nur bei Bedarf gerufen. */
  fuer(m: Merkmale, punkte: () => Punkt[]): Aufgeloest;
  betriebsart(): string;
}

export interface RegelOptionen {
  /** Ordner mit `feiertage/`, `schulferien/` und `zuordnung.json`; null = festes Regime für alle Tabellen. */
  ordner: string | null;
  feiertagsGebiet: FeiertagsGebiet;
  /** Feste Schulferien (`schulferien.json` im Datenordner). */
  schulferien?: () => Schulferien;
  feedVon: string;
  feedBis: string;
  protokoll: (t: string) => void;
  jetzt?: () => number;
}

interface Bestand {
  feiertage: Map<string, FeiertagsRegel & { tage: Set<string> }>;
  ferien: Map<string, FerienRegel>;
  zuordnung: Zuordnung;
}

const LEER: Zuordnung = { vorgabe: {}, ausnahmen: [] };

function dateien(ordner: string, endungen: string[]): { kennung: string; pfad: string; endung: string }[] {
  if (!existsSync(ordner)) return [];
  return readdirSync(ordner)
    .sort()
    .flatMap((name) => {
      const endung = endungen.find((e) => name.toLowerCase().endsWith(e));
      return endung ? [{ kennung: name.slice(0, -endung.length), pfad: join(ordner, name), endung }] : [];
    });
}

/**
 * Feiertags- und Schulferienregeln aus dem Regelordner, je Tabelle aufgelöst. Ohne Ordner gilt für
 * alle Tabellen das feste Regime (ein Bundesland, eine Ferien-Datei) wie vor Einführung der Regeln.
 * Der Ordner wird im Betrieb gepflegt: Änderungen werden ohne Neustart bemerkt (Prüfung alle paar Sekunden).
 */
export function oeffneRegeln(o: RegelOptionen): Kalenderregeln {
  const jetzt = o.jetzt ?? Date.now;
  const festeFeiertage = feiertage(o.feiertagsGebiet, o.feedVon, o.feedBis);
  const bundesweit = feiertage('DE', o.feedVon, o.feedBis);
  let bestand: Bestand = { feiertage: new Map(), ferien: new Map(), zuordnung: LEER };
  let kennung = '';
  let eigenerStand = 0;
  let geprueft = -Infinity;
  const gemeldet = new Set<string>();
  let aufgeloest = new Map<string, Aufgeloest>();
  // Der Ordner darf auch im Betrieb angelegt oder entfernt werden.
  let aktiv = false;

  const pruefe = () => {
    if (o.ordner === null) return;
    const vorhanden = existsSync(o.ordner);
    if (!vorhanden) {
      if (aktiv) {
        aktiv = false;
        bestand = { feiertage: new Map(), ferien: new Map(), zuordnung: LEER };
        kennung = '';
        eigenerStand++;
        aufgeloest = new Map();
        o.protokoll('Kalenderregeln: Regelordner fehlt, es gilt das feste Regime.');
      }
      return;
    }
    const neuAktiv = !aktiv;
    aktiv = true;
    const fDateien = dateien(join(o.ordner, 'feiertage'), ['.json']);
    const sDateien = dateien(join(o.ordner, 'schulferien'), ['.json', '.ics']);
    const zPfad = join(o.ordner, 'zuordnung.json');
    const alle = [...fDateien.map((d) => d.pfad), ...sDateien.map((d) => d.pfad), ...(existsSync(zPfad) ? [zPfad] : [])];
    let neu = '';
    for (const pfad of alle) {
      try {
        neu += `${pfad}:${statSync(pfad).mtimeMs};`;
      } catch {
        // gerade gelöscht: zählt beim nächsten Durchlauf nicht mehr mit
      }
    }
    if (neu === kennung && !neuAktiv) return;
    kennung = neu;
    const meldung = (pfad: string, fehler: unknown) =>
      o.protokoll(`Regel nicht übernommen (${pfad}): ${fehler instanceof Error ? fehler.message : fehler}`);
    // Eine kaputte Datei lässt die zuletzt gültige Fassung derselben Regel in Kraft.
    const fNeu: Bestand['feiertage'] = new Map();
    for (const d of fDateien) {
      try {
        const regel = leseFeiertagsRegel(readFileSync(d.pfad, 'utf8'), d.kennung);
        fNeu.set(d.kennung, { ...regel, tage: feiertageDerRegel(regel, o.feedVon, o.feedBis) });
      } catch (fehler) {
        meldung(d.pfad, fehler);
        const alt = bestand.feiertage.get(d.kennung);
        if (alt) fNeu.set(d.kennung, alt);
      }
    }
    const sNeu: Bestand['ferien'] = new Map();
    for (const d of sDateien) {
      try {
        sNeu.set(d.kennung, leseFerienRegel(readFileSync(d.pfad, 'utf8'), d.endung === '.ics' ? 'ics' : 'json', d.kennung));
      } catch (fehler) {
        meldung(d.pfad, fehler);
        const alt = bestand.ferien.get(d.kennung);
        if (alt) sNeu.set(d.kennung, alt);
      }
    }
    let zuordnung = LEER;
    if (existsSync(zPfad)) {
      try {
        zuordnung = leseZuordnung(readFileSync(zPfad, 'utf8'));
      } catch (fehler) {
        meldung(zPfad, fehler);
        zuordnung = bestand.zuordnung;
      }
    }
    bestand = { feiertage: fNeu, ferien: sNeu, zuordnung };
    eigenerStand++;
    aufgeloest = new Map();
    gemeldet.clear();
    o.protokoll(`Kalenderregeln eingelesen: ${fNeu.size} Feiertagsregeln, ${sNeu.size} Schulferienregeln, ${zuordnung.ausnahmen.length} Ausnahmen`);
  };

  const aktuell = () => {
    if (jetzt() - geprueft >= 5_000) {
      geprueft = jetzt();
      pruefe();
    }
  };

  /** Kennung des ersten Schritts, zu dem es eine lesbare Regel gibt. */
  function waehle(art: RegelArt, vorhanden: Map<string, { gebiet: Gebiet | null }>, m: Merkmale, punkte: () => Punkt[]): { kennung: string; schritt: Schritt } | null {
    const pruefeKennung = (k: string | undefined, woher: string): string | null => {
      if (!k) return null;
      if (vorhanden.has(k)) return k;
      const text = `${art}:${k}`;
      if (!gemeldet.has(text)) {
        gemeldet.add(text);
        o.protokoll(`Kalenderregeln: ${woher} nennt die ${art === 'feiertage' ? 'Feiertagsregel' : 'Schulferienregel'} "${k}", die es nicht gibt.`);
      }
      return null;
    };
    const ausnahme = pruefeKennung(ausnahmeFuer(bestand.zuordnung, m, art), 'Eine Ausnahme');
    if (ausnahme) return { kennung: ausnahme, schritt: 'ausnahme' };
    const mitGebiet = [...vorhanden].filter(([, r]) => r.gebiet !== null).map(([k, r]) => ({ kennung: k, gebiet: r.gebiet }));
    if (mitGebiet.length > 0) {
      const lage = nachLage(mitGebiet, punkte());
      if (lage) return { kennung: lage, schritt: 'lage' };
    }
    const vorgabe = pruefeKennung(bestand.zuordnung.vorgabe[art], 'Die Vorgabe');
    return vorgabe ? { kennung: vorgabe, schritt: 'vorgabe' } : null;
  }

  let festStand = -1;
  return {
    stand: () => {
      aktuell();
      return eigenerStand * 1_000_000 + (o.schulferien?.().stand ?? 0);
    },
    fuer: (m, punkte) => {
      aktuell();
      const fest = o.schulferien?.();
      if (fest && fest.stand !== festStand) {
        festStand = fest.stand;
        aufgeloest = new Map();
      }
      let gemerkt: Punkt[] | null = null;
      const einmal = () => (gemerkt ??= punkte());
      const f = aktiv ? waehle('feiertage', bestand.feiertage, m, einmal) : null;
      const s = aktiv ? waehle('schulferien', bestand.ferien, m, einmal) : null;
      // Fernverkehr richtet sich nach den bundeseinheitlichen Feiertagen, solange keine Ausnahme etwas anderes sagt.
      // Mit abgeschalteten Kalenderregeln (ordner null) gilt das feste Regime ausnahmslos.
      const fern = o.ordner !== null && m.verkehrsmittel === 'fernverkehr' && f?.schritt !== 'ausnahme';
      const schluessel = `${eigenerStand}|${fern ? '\u0001' : (f?.kennung ?? '\u0000')}|${s?.kennung ?? '\u0000'}`;
      const schritte = { feiertage: fern ? ('fernverkehr' as Schritt) : (f?.schritt ?? ('fest' as Schritt)), schulferien: s?.schritt ?? ('fest' as Schritt) };
      const vorhanden = aufgeloest.get(schluessel);
      // Die Tage hängen nur am Regelpaar; der Weg dorthin kann je Tabelle verschieden sein.
      if (vorhanden) return { ...vorhanden, schritte };
      const fRegel = f && !fern ? bestand.feiertage.get(f.kennung)! : null;
      const sRegel = s ? bestand.ferien.get(s.kennung)! : null;
      const festeFerien = fest?.tage ?? new Set<string>();
      const ergebnis: Aufgeloest = {
        schluessel,
        feiertage: fern ? bundesweit : (fRegel?.tage ?? festeFeiertage),
        feiertageName: fern ? GEBIETS_NAME.DE : (fRegel?.name ?? GEBIETS_NAME[o.feiertagsGebiet]),
        schulferien: sRegel?.tage ?? festeFerien,
        schulferienName: sRegel ? sRegel.name : festeFerien.size > 0 ? 'hinterlegt' : null,
        schritte,
      };
      aufgeloest.set(schluessel, ergebnis);
      return ergebnis;
    },
    betriebsart: () => {
      aktuell();
      if (o.ordner === null) return `festes Regime (Feiertage: ${o.feiertagsGebiet}), Kalenderregeln abgeschaltet`;
      if (!aktiv) return `festes Regime (Feiertage: ${o.feiertagsGebiet}), kein Regelordner`;
      return `Kalenderregeln aus ${o.ordner}, sonst Feiertage: ${o.feiertagsGebiet}`;
    },
  };
}
