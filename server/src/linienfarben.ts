import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SIGNET_FORMEN, type EigeneLinienfarbe, type SignetForm } from '@kursbuch/shared';
import { jeZeile } from './zeilenFehler.js';

/**
 * Farben und Formen der Liniensignets aus der Sammlung von Träwelling (github.com/Traewelling/line-colors, CC0).
 * Die Dateien liegen unverändert in `<daten>/linienfarben/`; `npm run linienfarben` holt sie.
 */
export const LINIENFARBEN_ORDNER = 'linienfarben';
/** Eigene Farben je Linie, in der Verwaltung gepflegt; sie gehen Feed und Sammlung vor. */
export const EIGENE_FARBEN_DATEI = 'linienfarben.json';

export interface Signetangabe {
  /** Sechs Hex-Ziffern ohne `#`, wie die Farben aus dem Feed. */
  farbe: string;
  textfarbe: string | null;
  rand: string | null;
  form: SignetForm | null;
  /** Eigene Angabe aus `linienfarben.json`: gilt auch gegen die Farbe des Feeds. */
  vorrang?: boolean;
}

/** Angabe der Sammlung zu einer Linie eines Unternehmens, null ohne Eintrag. */
export type Linienfarben = (unternehmen: string, linie: string) => Signetangabe | null;

export const KEINE_LINIENFARBEN: Linienfarben = () => null;

const FORMEN: Record<string, SignetForm> = {
  rectangle: 'rechteck',
  'rectangle-rounded-corner': 'abgerundet',
  pill: 'pille',
  circle: 'kreis',
  hexagon: 'sechseck',
  trapezoid: 'trapez',
};

/** Vergleichsform: „S 4“ und „s4“, „DB  Regio“ und „db regio“ sind dasselbe. */
const gleich = (text: string) => text.toLowerCase().replace(/\s+/g, '');
const schluessel = (unternehmen: string, linie: string) => `${gleich(unternehmen)}\n${gleich(linie)}`;

function hex(wert: string | undefined): string | null {
  const f = (wert ?? '').trim().replace(/^#/, '');
  return /^[0-9a-fA-F]{6}$/.test(f) ? f.toLowerCase() : null;
}

/** Zerlegt eine CSV-Zeile; Felder in Anführungszeichen dürfen Kommas enthalten. */
function felder(zeile: string): string[] {
  const aus: string[] = [];
  let feld = '';
  let inAnf = false;
  for (let i = 0; i < zeile.length; i++) {
    const z = zeile[i];
    if (inAnf) {
      if (z === '"' && zeile[i + 1] === '"') {
        feld += '"';
        i++;
      } else if (z === '"') inAnf = false;
      else feld += z;
    } else if (z === '"') inAnf = true;
    else if (z === ',') {
      aus.push(feld);
      feld = '';
    } else feld += z;
  }
  aus.push(feld);
  return aus;
}

/**
 * Liest alle CSV-Dateien der Sammlung. Fehlerhafte Dateien und Zeilen werden gemeldet oder übergangen, nie
 * geworfen: Fehlende Farben sind kein Grund, den Server nicht zu starten.
 */
export function leseLinienfarben(daten: string, melde: (t: string) => void): Linienfarben {
  const ordner = join(daten, LINIENFARBEN_ORDNER);
  const angaben = new Map<string, Signetangabe>();
  for (const datei of !existsSync(ordner) ? [] : readdirSync(ordner).filter((d) => d.toLowerCase().endsWith('.csv')).sort()) {
    try {
      const zeilen = readFileSync(join(ordner, datei), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/);
      const kopf = felder(zeilen[0] ?? '');
      const spalte = (name: string | RegExp) => kopf.findIndex((k) => (typeof name === 'string' ? k === name : name.test(k)));
      const s = { linie: spalte('lineName'), farbe: spalte('backgroundColor'), text: spalte('textColor'), rand: spalte('borderColor'), form: spalte('shape'), firma: spalte(/AgencyName$/) };
      if (s.linie < 0 || s.farbe < 0 || s.firma < 0) {
        melde(`Linienfarben: ${datei} hat nicht die erwarteten Spalten und bleibt unberücksichtigt.`);
        continue;
      }
      let gelesen = 0;
      for (const zeile of zeilen.slice(1)) {
        if (zeile.trim() === '') continue;
        const w = felder(zeile);
        const farbe = hex(w[s.farbe]);
        const firma = (w[s.firma] ?? '').trim();
        const linie = (w[s.linie] ?? '').trim();
        if (!farbe || !firma || !linie) continue;
        // Bei doppelten Einträgen gilt die Datei, die im Alphabet zuerst kommt.
        const k = schluessel(firma, linie);
        if (angaben.has(k)) continue;
        angaben.set(k, { farbe, textfarbe: hex(w[s.text]), rand: hex(w[s.rand]), form: FORMEN[(w[s.form] ?? '').trim()] ?? null });
        gelesen++;
      }
      melde(`Linienfarben: ${gelesen} Linien aus ${datei}`);
    } catch (fehler) {
      melde(`Linienfarben: ${datei} ist nicht lesbar (${fehler instanceof Error ? fehler.message : fehler}).`);
    }
  }
  try {
    for (const e of leseEigeneFarben(daten)) {
      const k = schluessel(e.unternehmen, e.linie);
      angaben.set(k, { farbe: e.farbe, textfarbe: e.textfarbe ?? null, rand: e.rand ?? null, form: e.form ?? angaben.get(k)?.form ?? null, vorrang: true });
    }
  } catch (fehler) {
    melde(`Linienfarben: ${fehler instanceof Error ? fehler.message : fehler}`);
  }
  if (angaben.size === 0) return KEINE_LINIENFARBEN;
  return (unternehmen, linie) => angaben.get(schluessel(unternehmen, linie)) ?? null;
}

/** Kürzel der Sammlung (`shortOperatorName`, etwa `vrn-sbahn-rn`) zu einer Linie eines Unternehmens, null ohne Eintrag. */
export type LinienKuerzel = (unternehmen: string, linie: string) => string | null;

/** Liest die Kürzel aus allen CSV-Dateien der Sammlung; unlesbare Dateien und Zeilen werden übergangen. */
export function leseLinienKuerzel(daten: string): LinienKuerzel {
  const ordner = join(daten, LINIENFARBEN_ORDNER);
  const kuerzel = new Map<string, string>();
  for (const datei of !existsSync(ordner) ? [] : readdirSync(ordner).filter((d) => d.toLowerCase().endsWith('.csv')).sort()) {
    try {
      const zeilen = readFileSync(join(ordner, datei), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/);
      const kopf = felder(zeilen[0] ?? '');
      const s = { kuerzel: kopf.indexOf('shortOperatorName'), linie: kopf.indexOf('lineName'), firma: kopf.findIndex((k) => /AgencyName$/.test(k)) };
      if (s.kuerzel < 0 || s.linie < 0 || s.firma < 0) continue;
      for (const zeile of zeilen.slice(1)) {
        const w = felder(zeile);
        const wert = (w[s.kuerzel] ?? '').trim();
        const firma = (w[s.firma] ?? '').trim();
        const linie = (w[s.linie] ?? '').trim();
        if (!wert || !firma || !linie) continue;
        const k = schluessel(firma, linie);
        if (!kuerzel.has(k)) kuerzel.set(k, wert);
      }
    } catch {
      // wie bei den Farben: Eine unlesbare Datei hält nichts auf.
    }
  }
  return (unternehmen, linie) => kuerzel.get(schluessel(unternehmen, linie)) ?? null;
}

/** Prüft den Inhalt von `linienfarben.json` und liefert die Einträge in fester Form. Wirft mit verständlicher Meldung. */
export function pruefeEigeneFarben(roh: unknown): EigeneLinienfarbe[] {
  const liste = (roh as { linien?: unknown } | null)?.linien;
  if (!Array.isArray(liste)) throw new Error('"linien" fehlt oder ist keine Liste');
  return jeZeile(liste, (eintrag, i) => {
    const e = (typeof eintrag === 'object' && eintrag !== null ? eintrag : {}) as Record<string, unknown>;
    const wo = `Eintrag ${i + 1}`;
    const text = (w: unknown) => (typeof w === 'string' ? w.trim() : '');
    if (!text(e.unternehmen)) throw new Error(`${wo}: "unternehmen" fehlt`);
    if (!text(e.linie)) throw new Error(`${wo}: "linie" fehlt`);
    const farbe = hex(text(e.farbe));
    if (!farbe) throw new Error(`${wo}: "farbe" braucht sechs Hex-Ziffern, etwa a765a2`);
    const wahlfrei = (name: 'textfarbe' | 'rand'): string | null => {
      if (!text(e[name])) return null;
      const f = hex(text(e[name]));
      if (!f) throw new Error(`${wo}: "${name}" braucht sechs Hex-Ziffern`);
      return f;
    };
    const form = text(e.form) ? SIGNET_FORMEN.find((f) => f.id === e.form)?.id : null;
    if (form === undefined) throw new Error(`${wo}: "form" ist unbekannt (erlaubt: ${SIGNET_FORMEN.map((f) => f.id).join(', ')})`);
    return { unternehmen: text(e.unternehmen), linie: text(e.linie), farbe, textfarbe: wahlfrei('textfarbe'), rand: wahlfrei('rand'), form };
  });
}

/** Die eigenen Farben aus `linienfarben.json`, leer ohne Datei. Wirft bei einer fehlerhaften Datei. */
export function leseEigeneFarben(daten: string): EigeneLinienfarbe[] {
  const pfad = join(daten, EIGENE_FARBEN_DATEI);
  if (!existsSync(pfad)) return [];
  try {
    return pruefeEigeneFarben(JSON.parse(readFileSync(pfad, 'utf8')));
  } catch (fehler) {
    throw new Error(`${pfad}: ${fehler instanceof Error ? fehler.message : fehler}`);
  }
}

/**
 * Was ein Signet zeigt: Eine eigene Angabe aus `linienfarben.json` gilt immer. Sonst geht die Farbe des Feeds vor,
 * die Sammlung füllt Lücken; der Rand gehört zur Farbe der Sammlung, die Form gilt immer.
 */
export function mitSignet(
  farben: Linienfarben, unternehmen: string, linie: string, farbe: string | null, textfarbe: string | null,
): { farbe: string | null; textfarbe: string | null; rand: string | null; form: SignetForm | null } {
  const angabe = farben(unternehmen, linie);
  if (!angabe) return { farbe, textfarbe, rand: null, form: null };
  if (farbe && !angabe.vorrang) return { farbe, textfarbe, rand: null, form: angabe.form };
  return { farbe: angabe.farbe, textfarbe: angabe.textfarbe, rand: angabe.rand, form: angabe.form };
}
