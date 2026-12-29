import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gegenKennung, VERKEHRSMITTEL } from '@kursbuch/shared';
import type { VorlagenVerzeichnis } from './vorlagen/verzeichnis.js';

/**
 * Angaben einer Seite für Suchmaschinen und Link-Vorschauen. Die Oberfläche entsteht erst im Browser; wer nur das
 * HTML liest (Vorschau in Messengern, viele Suchmaschinen), sieht Titel und Beschreibung deshalb vom Server.
 */
export interface Seitenangaben {
  titel: string;
  beschreibung: string;
  /** false: nicht in Suchmaschinen (Verwaltung, eigene Tabellen, Unbekanntes). */
  index: boolean;
  /** false: Die Adresse gibt es nicht. Die Oberfläche sagt das selbst; der Server antwortet dazu mit 404. */
  vorhanden: boolean;
  /** Abfrageteil, der die Seite ausmacht (Station der Abfahrtstafel); alles Übrige wählt nur die Ansicht. */
  abfrage?: string;
}

/** Was die Vorschau einer Abfahrtstafel nennt. */
export interface StationsAngaben {
  name: string;
  /** Namen der Linien, die hier halten, in der Ordnung des Kursbuchs. */
  linien: string[];
}

export interface Seitenumfeld {
  /** Abfrageteil der Adresse. */
  abfrage?: URLSearchParams;
  /** Station zu Bahnhofskennungen; null: unbekannt. Ohne die Auskunft bleibt die Abfahrtstafel bei allgemeinen Angaben. */
  station?: (bahnhoefe: string[]) => StationsAngaben | null;
}

/** So viele Linien nennt die Vorschau einer Abfahrtstafel beim Namen. */
const LINIEN_IN_VORSCHAU = 12;

export const SEITENNAME = 'Digitales Kursbuch';
const BESCHREIBUNG =
  'Fahrpläne von Bahn, Bus und Tram als klassische Kursbuchtabelle: alle Fahrten einer Linie nebeneinander, fortlaufend oder nach Verkehrstagen.';
/** Datei im Datenordner mit den Angaben des Betreibers; sie gehört nicht ins Repository. */
export const IMPRESSUM_DATEI = 'impressum.md';

/** Liest das Impressum des Betreibers; null, wenn keines hinterlegt ist. */
export function leseImpressum(daten: string): string | null {
  try {
    const text = readFileSync(join(daten, IMPRESSUM_DATEI), 'utf8').trim();
    return text === '' ? null : text;
  } catch {
    return null;
  }
}

function teil(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * Frühere Adresse einer Rückrichtung: Gilt die Vorlage der Hinrichtung inzwischen für beide Richtungen, gibt es
 * `<stamm>-r` nicht mehr; die Tabelle steht unter der abgeleiteten Kennung. Liefert deren Pfad, sonst null.
 */
export function umgezogeneTabelle(pfad: string, verzeichnis: Pick<VorlagenVerzeichnis, 'eintrag' | 'umgezogen'>): string | null {
  // Umbenannte Vorlage: Die frühere Kennung leitet auf die heutige weiter.
  const tabelle = /^((?:\/l\/[a-z]{2,4})?\/tabelle\/)([^/]+)\/?$/.exec(pfad);
  if (tabelle && !verzeichnis.eintrag(teil(tabelle[2]!))) {
    const heute = verzeichnis.umgezogen(teil(tabelle[2]!));
    if (heute) return `${tabelle[1]}${encodeURIComponent(heute)}`;
  }
  const treffer = /^((?:\/l\/[a-z]{2,4})?\/tabelle\/)([^/]+)-r\/?$/.exec(pfad);
  if (!treffer) return null;
  const stamm = teil(treffer[2]!);
  if (verzeichnis.eintrag(`${stamm}-r`)) return null;
  const neu = gegenKennung(`${stamm}-h`);
  return verzeichnis.eintrag(neu) ? `${treffer[1]}${encodeURIComponent(neu)}` : null;
}

/** Titel und Beschreibung zu einem Pfad der Oberfläche (ohne Abfrageteil). */
export function seitenAngaben(pfad: string, verzeichnis: Pick<VorlagenVerzeichnis, 'eintrag'>, umfeld: Seitenumfeld = {}): Seitenangaben {
  const start: Seitenangaben = { titel: `${SEITENNAME} – Fahrpläne als Tabelle`, beschreibung: BESCHREIBUNG, index: true, vorhanden: true };
  const unbekannt: Seitenangaben = { ...start, titel: SEITENNAME, index: false, vorhanden: false };
  // Die Landwahl ändert den Ausschnitt, nicht die Art der Seite.
  const teile = pfad.replace(/^\/l\/[a-z]{2,4}(?=\/|$)/, '').split('/').filter(Boolean).map(teil);
  const [art, wert] = teile;
  if (art === undefined) return start;
  if (art === 'tabelle' && wert) {
    const e = verzeichnis.eintrag(wert);
    if (!e) return unbekannt;
    if (e.art !== 'linie') {
      return { ...start, titel: `Gesamtfahrplan ${e.titel} – ${SEITENNAME}`, beschreibung: `Alle Linien auf der Strecke ${e.titel} in einer Fahrplantabelle.` };
    }
    return {
      ...start,
      titel: `${e.linienName} ${e.titel} – Fahrplan – ${SEITENNAME}`,
      beschreibung: `Fahrplan der Linie ${e.linienName}${e.unternehmen ? ` (${e.unternehmen})` : ''}: ${e.titel}. Alle Fahrten als Kursbuchtabelle, fortlaufend oder nach Verkehrstagen.`,
    };
  }
  if (art === 'tafel') {
    const halte = (umfeld.abfrage?.get('halte') ?? '').split(',').filter((h) => h !== '');
    if (!umfeld.station) return { ...start, titel: `Abfahrtstafel – ${SEITENNAME}`, beschreibung: 'Abfahrten und Ankünfte einer Station, als Liste oder als Belegung der Steige.', index: false };
    const station = umfeld.station(halte);
    if (!station) return unbekannt;
    // Das Datum gehört zum geteilten Link, nicht zur Seite: Suchmaschinen kennen je Station eine Adresse.
    const datum = /^(\d{4})-(\d{2})-(\d{2})$/.exec(umfeld.abfrage?.get('datum') ?? '');
    const genannt = station.linien.slice(0, LINIEN_IN_VORSCHAU).join(', ');
    const linien = station.linien.length === 0 ? '' : `: ${station.linien.length === 1 ? 'Linie' : 'Linien'} ${genannt}${station.linien.length > LINIEN_IN_VORSCHAU ? ' und weitere' : ''}`;
    return {
      ...start,
      titel: `Abfahrten ${station.name}${datum ? ` am ${Number(datum[3])}.${Number(datum[2])}.${datum[1]}` : ''} – ${SEITENNAME}`,
      beschreibung: `Abfahrten und Ankünfte in ${station.name}${linien}. Nach Zeit oder Richtung geordnet, auch als Belegung der Steige im Bild.`,
      abfrage: `halte=${encodeURIComponent(halte.join(','))}`,
    };
  }
  if (art === 'v' && wert) {
    const vm = VERKEHRSMITTEL.find((v) => v.id === wert);
    return vm ? { ...start, titel: `${vm.name} – Linien und Fahrpläne – ${SEITENNAME}`, beschreibung: `Alle Linien im Bereich ${vm.name} mit ihren Fahrplantabellen.` } : unbekannt;
  }
  if (art === 'u' && wert) return { ...start, titel: `${wert} – Linien und Fahrpläne – ${SEITENNAME}`, beschreibung: `Alle Linien von ${wert} mit ihren Fahrplantabellen.` };
  if (art === 's' && wert) return { ...start, titel: `${wert} – Linien und Fahrpläne – ${SEITENNAME}`, beschreibung: `Alle Linien im System ${wert} mit ihren Fahrplantabellen.` };
  if (art === 'gesamt') return { ...start, titel: `Mehrere Linien in einer Tabelle – ${SEITENNAME}`, beschreibung: 'Gesamtfahrpläne: Linienfamilien und Strecken mit allen Linien in einer Tabelle.' };
  if (art === 'karte') return { ...start, titel: `Liniennetz auf der Karte – ${SEITENNAME}`, beschreibung: 'Alle Linien auf der Karte, von Station zu Station gezeichnet, mit Weg zur Fahrplantabelle und zur Abfahrtstafel.' };
  if (art === 'lizenzen') return { ...start, titel: `Datenquellen und Lizenzen – ${SEITENNAME}`, beschreibung: 'Woher die Fahrplandaten stammen und unter welchen Lizenzen sie stehen.' };
  if (art === 'impressum') return { ...start, titel: `Impressum und Datenschutz – ${SEITENNAME}`, beschreibung: 'Betreiber der Seite und Umgang mit Daten: keine Konten, keine Cookies für Besucher, eigene Tabellen nur im Browser.' };
  if (art === 'handbuch') return { ...start, titel: `Handbuch: Tabellen bearbeiten – ${SEITENNAME}`, beschreibung: 'Nachschlagewerk zum Tabelleneditor: jede Funktion und was sie in der fertigen Fahrplantabelle bewirkt.' };
  // Verwaltung und eigene Tabellen gibt es, aber nicht für Suchmaschinen.
  if (art === 'admin' || art === 'eigene') return { ...start, titel: SEITENNAME, index: false };
  return unbekannt;
}

function maskiere(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Die Tags, die der Server je Seite setzt; in der gebauten index.html stehen sie mit den Angaben der Startseite. */
const EIGENE_TAGS = [
  /<title>[\s\S]*?<\/title>\s*/gi,
  /<meta\s+name="(?:description|robots|twitter:[^"]*)"[^>]*>\s*/gi,
  /<meta\s+property="og:[^"]*"[^>]*>\s*/gi,
  /<link\s+rel="canonical"[^>]*>\s*/gi,
];

/** Setzt Titel, Beschreibung und Vorschau-Angaben in die index.html. `adresse`: vollständige Adresse der Seite. */
export function fuelleSeite(html: string, a: Seitenangaben, adresse: URL): string {
  const bild = new URL('/vorschau.png', adresse).href;
  const kopf = [
    `<title>${maskiere(a.titel)}</title>`,
    `<meta name="description" content="${maskiere(a.beschreibung)}" />`,
    `<meta name="robots" content="${a.index ? 'index, follow' : 'noindex, nofollow'}" />`,
    `<link rel="canonical" href="${maskiere(adresse.href)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${SEITENNAME}" />`,
    `<meta property="og:locale" content="de_DE" />`,
    `<meta property="og:title" content="${maskiere(a.titel)}" />`,
    `<meta property="og:description" content="${maskiere(a.beschreibung)}" />`,
    `<meta property="og:url" content="${maskiere(adresse.href)}" />`,
    `<meta property="og:image" content="${maskiere(bild)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].join('\n    ');
  const ohne = EIGENE_TAGS.reduce((text, muster) => text.replace(muster, ''), html);
  return ohne.replace(/<\/head>/i, `  ${kopf}\n  </head>`);
}

/** Liest die gebaute index.html und liest neu, wenn sie sich geändert hat (neuer Build ohne Neustart). */
export function indexLeser(webOrdner: string): () => string {
  const pfad = join(webOrdner, 'index.html');
  let stand = -1;
  let inhalt = '';
  return () => {
    const jetzt = statSync(pfad).mtimeMs;
    if (jetzt !== stand) {
      inhalt = readFileSync(pfad, 'utf8');
      stand = jetzt;
    }
    return inhalt;
  };
}

export function robotsTxt(wurzel: URL): string {
  return ['User-agent: *', 'Disallow: /api/', 'Disallow: /admin', 'Disallow: /eigene', '', `Sitemap: ${new URL('/sitemap.xml', wurzel).href}`, ''].join('\n');
}

/** Übersichtsseiten der Sitemap; die einzelnen Tabellen finden Suchmaschinen über deren Links. */
export function sitemapXml(wurzel: URL, verkehrsmittel: string[]): string {
  const pfade = ['/', ...verkehrsmittel.map((v) => `/v/${v}`), '/gesamt', '/lizenzen', '/impressum'];
  const eintraege = pfade.map((p) => `  <url><loc>${maskiere(new URL(p, wurzel).href)}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${eintraege}\n</urlset>\n`;
}
