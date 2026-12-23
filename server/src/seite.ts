import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { VERKEHRSMITTEL } from '@kursbuch/shared';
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
}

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

/** Titel und Beschreibung zu einem Pfad der Oberfläche (ohne Abfrageteil). */
export function seitenAngaben(pfad: string, verzeichnis: Pick<VorlagenVerzeichnis, 'eintrag'>): Seitenangaben {
  const start: Seitenangaben = { titel: `${SEITENNAME} – Fahrpläne als Tabelle`, beschreibung: BESCHREIBUNG, index: true };
  // Die Landwahl ändert den Ausschnitt, nicht die Art der Seite.
  const teile = pfad.replace(/^\/l\/[a-z]{2,4}(?=\/|$)/, '').split('/').filter(Boolean).map(teil);
  const [art, wert] = teile;
  if (art === undefined) return start;
  if (art === 'tabelle' && wert) {
    const e = verzeichnis.eintrag(wert);
    if (!e) return { ...start, titel: SEITENNAME, index: false };
    if (e.art !== 'linie') {
      return { titel: `Gesamtfahrplan ${e.titel} – ${SEITENNAME}`, beschreibung: `Alle Linien auf der Strecke ${e.titel} in einer Fahrplantabelle.`, index: true };
    }
    return {
      titel: `${e.linienName} ${e.titel} – Fahrplan – ${SEITENNAME}`,
      beschreibung: `Fahrplan der Linie ${e.linienName}${e.unternehmen ? ` (${e.unternehmen})` : ''}: ${e.titel}. Alle Fahrten als Kursbuchtabelle, fortlaufend oder nach Verkehrstagen.`,
      index: true,
    };
  }
  if (art === 'v' && wert) {
    const vm = VERKEHRSMITTEL.find((v) => v.id === wert);
    if (vm) return { titel: `${vm.name} – Linien und Fahrpläne – ${SEITENNAME}`, beschreibung: `Alle Linien im Bereich ${vm.name} mit ihren Fahrplantabellen.`, index: true };
  }
  if (art === 'u' && wert) return { titel: `${wert} – Linien und Fahrpläne – ${SEITENNAME}`, beschreibung: `Alle Linien von ${wert} mit ihren Fahrplantabellen.`, index: true };
  if (art === 'gesamt') return { titel: `Mehrere Linien in einer Tabelle – ${SEITENNAME}`, beschreibung: 'Gesamtfahrpläne: Linienfamilien und Strecken mit allen Linien in einer Tabelle.', index: true };
  if (art === 'lizenzen') return { titel: `Datenquellen und Lizenzen – ${SEITENNAME}`, beschreibung: 'Woher die Fahrplandaten stammen und unter welchen Lizenzen sie stehen.', index: true };
  if (art === 'impressum') return { titel: `Impressum und Datenschutz – ${SEITENNAME}`, beschreibung: 'Betreiber der Seite und Umgang mit Daten: keine Konten, keine Cookies für Besucher, eigene Tabellen nur im Browser.', index: true };
  return { ...start, titel: SEITENNAME, index: false };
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
