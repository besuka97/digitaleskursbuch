import type { VerkehrsmittelId } from '@kursbuch/shared';
import { createReadStream, createWriteStream, existsSync, rmSync, statSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { parse } from 'csv-parse';
import yauzl from 'yauzl';

export interface GtfsQuelle {
  hat(datei: string): boolean;
  /**
   * Liest eine Datei zeilenweise als Strom. `proZeile` bekommt die Werte der
   * gewünschten Spalten in der angegebenen Reihenfolge ('' wenn die Spalte fehlt).
   * Liefert die Anzahl der Zeilen.
   */
  lies(datei: string, spalten: string[], proZeile: (werte: string[]) => void): Promise<number>;
  schliessen(): Promise<void>;
}

async function liesStrom(strom: Readable, spalten: string[], proZeile: (werte: string[]) => void): Promise<number> {
  const parser = strom.pipe(
    parse({ bom: true, skip_empty_lines: true, relax_column_count: true, relax_quotes: true, trim: true }),
  );
  let positionen: number[] | null = null;
  let anzahl = 0;
  const werte: string[] = new Array(spalten.length);
  for await (const zeile of parser as AsyncIterable<string[]>) {
    if (!positionen) {
      positionen = spalten.map((s) => zeile.indexOf(s));
      continue;
    }
    for (let i = 0; i < positionen.length; i++) {
      const p = positionen[i];
      werte[i] = p >= 0 ? (zeile[p] ?? '') : '';
    }
    proZeile(werte);
    anzahl++;
  }
  return anzahl;
}

function ordnerQuelle(ordner: string): GtfsQuelle {
  return {
    hat: (datei) => existsSync(join(ordner, datei)),
    lies: (datei, spalten, proZeile) => liesStrom(createReadStream(join(ordner, datei)), spalten, proZeile),
    schliessen: async () => {},
  };
}

function zipQuelle(pfad: string): Promise<GtfsQuelle> {
  return new Promise((resolve, reject) => {
    yauzl.open(pfad, { lazyEntries: true, autoClose: false }, (fehler, zip) => {
      if (fehler || !zip) return reject(new Error(`ZIP-Datei nicht lesbar: ${pfad} (${fehler?.message ?? 'unbekannt'})`));
      const eintraege = new Map<string, yauzl.Entry>();
      zip.on('entry', (e: yauzl.Entry) => {
        // Manche Feeds liegen in einem Unterordner der ZIP-Datei.
        const name = e.fileName.split('/').pop() ?? e.fileName;
        if (name) eintraege.set(name, e);
        zip.readEntry();
      });
      zip.on('error', reject);
      zip.on('end', () =>
        resolve({
          hat: (datei) => eintraege.has(datei),
          lies: (datei, spalten, proZeile) =>
            new Promise<number>((ok, nichtOk) => {
              const eintrag = eintraege.get(datei);
              if (!eintrag) return nichtOk(new Error(`Datei fehlt im Feed: ${datei}`));
              zip.openReadStream(eintrag, (f, strom) => {
                if (f || !strom) return nichtOk(f ?? new Error(`Datei nicht lesbar: ${datei}`));
                liesStrom(strom, spalten, proZeile).then(ok, nichtOk);
              });
            }),
          schliessen: async () => zip.close(),
        }),
      );
      zip.readEntry();
    });
  });
}

export interface FeedAngabe {
  /** Kurzname des Feeds; steht als `kennung:` vor allen IDs. Leer bei einem einzelnen Feed ohne Kennung: IDs bleiben, wie sie sind. */
  kennung: string;
  /** Ordner, ZIP-Datei oder http(s)-Adresse. */
  quelle: string;
  /** Land des Feeds als ISO-Kürzel in Kleinbuchstaben (`de`); leer oder fehlend = aus der Kennung abgeleitet. */
  land?: string;
  /**
   * Woher eine lokal abgelegte Datei stammt (http(s)-Adresse). Der Import liest weiter `quelle`; die Adresse steht
   * nur dabei, damit sich die Datei später von dort erneuern lässt.
   */
  url?: string;
  /**
   * Verkehrsmittel, die der Import aus diesem Feed nicht übernimmt, weil ein anderer Feed sie liefert: Routen
   * dieser Art entfallen mit ihren Fahrten. Maßgeblich ist das Verkehrsmittel im Kursbuch, also nach `verkehrsmittel.json`.
   */
  ohneVerkehrsmittel?: VerkehrsmittelId[];
  /**
   * Stichtag (ISO-Datum), etwa der Fahrplanwechsel: Fahrten dieses Feeds, die ab diesem Tag nicht mehr verkehren,
   * bilden keine Linien und Laufwege, also auch keine Tabellen. Die Fahrten selbst bleiben in den Daten.
   */
  tabellenAb?: string;
  /** Nur für einen Importlauf, nie in der Liste: die schon heruntergeladene Datei, die statt `quelle` gelesen wird. */
  datei?: string;
}

/**
 * Land aus der Kennung eines Feeds: Die Dateien von Transitous beginnen mit dem Länderkürzel
 * (`de_KVV.gtfs.zip` → Kennung `de-kvv` → `de`). Ohne erkennbares Kürzel leer.
 */
export function landAusKennung(kennung: string): string {
  const m = /^([a-z]{2})[-_]/i.exec(kennung);
  return m ? m[1].toLowerCase() : '';
}

/** Das Land eines Feeds: die ausdrückliche Angabe, sonst aus der Kennung. */
export function landVon(feed: { kennung: string; land?: string }): string {
  return /^[a-z]{2}$/i.test(feed.land ?? '') ? feed.land!.toLowerCase() : landAusKennung(feed.kennung);
}

const MIT_KENNUNG = /^([a-z0-9][a-z0-9_-]{0,15})=(.+)$/i;
/** Erlaubte Kennung eines Feeds. */
export const KENNUNG = /^[a-z0-9][a-z0-9_-]{0,15}$/;

export function kennungAusName(quelle: string): string {
  let name = quelle;
  try {
    if (/^https?:\/\//i.test(quelle)) name = new URL(quelle).pathname;
  } catch {
    // bleibt der ganze Text
  }
  name = name.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '';
  return name.replace(/\.zip$/i, '').replace(/\.gtfs$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 16);
}

/**
 * Ordnet jeder Quelle eine Kennung zu. Schreibweise: `kennung=quelle` oder nur die Quelle; dann kommt die
 * Kennung aus dem Dateinamen (`de_KVV.gtfs.zip` → `de-kvv`). Eine einzelne Quelle ohne Kennung bleibt ohne.
 */
export function leseQuellen(angaben: string[]): FeedAngabe[] {
  if (angaben.length === 0) throw new Error('Keine Feed-Quelle angegeben.');
  const feeds = angaben.map((angabe, i): FeedAngabe => {
    const m = MIT_KENNUNG.exec(angabe);
    if (m) return { kennung: m[1].toLowerCase(), quelle: m[2] };
    if (angaben.length === 1) return { kennung: '', quelle: angabe };
    return { kennung: kennungAusName(angabe) || `feed${i + 1}`, quelle: angabe };
  });
  const gesehen = new Set<string>();
  for (const f of feeds) {
    if (gesehen.has(f.kennung)) throw new Error(`Die Kennung „${f.kennung}“ kommt mehrfach vor. Bitte Kennungen vergeben: kennung=quelle`);
    gesehen.add(f.kennung);
  }
  return feeds;
}

/** Zerlegt den Wert von GTFS_URL: mehrere Quellen durch Leerraum getrennt; ein vorhandener Pfad mit Leerzeichen bleibt ganz. */
export function teileQuellen(text: string): string[] {
  const t = text.trim();
  if (t === '') return [];
  return existsSync(t) ? [t] : t.split(/\s+/);
}

/** Die Feed-Adresse ohne Benutzername und Passwort; null, wenn keine gesetzt ist. */
export function ohneZugangsdaten(gtfsUrl: string | undefined): string | null {
  if (!gtfsUrl) return null;
  const teile = teileQuellen(gtfsUrl);
  if (teile.length > 1) return teile.map((t) => ohneZugangsdaten(t)).join(' ');
  const mitKennung = MIT_KENNUNG.exec(gtfsUrl);
  if (mitKennung) return `${mitKennung[1]}=${ohneZugangsdaten(mitKennung[2])}`;
  let url: URL;
  try {
    url = new URL(gtfsUrl);
  } catch {
    return gtfsUrl; // Dateipfad
  }
  if (!url.username && !url.password) return gtfsUrl;
  url.username = '';
  url.password = '';
  return url.toString();
}

/** Öffnet einen Feed: Ordner mit .txt-Dateien, ZIP-Datei oder http(s)-Adresse einer ZIP-Datei. */
export async function oeffneQuelle(pfadOderUrl: string, tempOrdner: string, kennung = ''): Promise<GtfsQuelle> {
  if (/^https?:\/\//i.test(pfadOderUrl)) {
    await mkdir(tempOrdner, { recursive: true });
    const ziel = join(tempOrdner, `feed-download${kennung ? `-${kennung}` : ''}.zip`);
    try {
      // Mit Kennung des Programms: Manche Server (etwa Transitous) weisen die Vorgabe von Node mit 403 ab.
      const antwort = await fetch(pfadOderUrl, { redirect: 'follow', headers: { 'User-Agent': 'gtfs-client' } });
      if (!antwort.ok || !antwort.body) {
        throw new Error(`Download fehlgeschlagen (${antwort.status}): ${ohneZugangsdaten(pfadOderUrl)}`);
      }
      await pipeline(Readable.fromWeb(antwort.body as never), createWriteStream(ziel));
      const zip = await zipQuelle(ziel);
      // Nur die selbst heruntergeladene Datei aufräumen, nie eine lokal abgelegte Quelle.
      return { ...zip, schliessen: async () => { await zip.schliessen(); rmSync(ziel, { force: true }); } };
    } catch (fehler) {
      rmSync(ziel, { force: true });
      throw fehler;
    }
  }
  if (!existsSync(pfadOderUrl)) throw new Error(`Feed nicht gefunden: ${pfadOderUrl}`);
  return statSync(pfadOderUrl).isDirectory() ? ordnerQuelle(pfadOderUrl) : zipQuelle(pfadOderUrl);
}
