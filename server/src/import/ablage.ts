import { createWriteStream, existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ohneZugangsdaten, type FeedAngabe } from '../gtfs/quelle.js';
import { UPLOAD_ORDNER } from './feedliste.js';

/**
 * Heruntergeladene Feeds bleiben im Datenordner liegen: Ein Import liest die Datei, die da ist, und holt nur,
 * was fehlt. Neu geholt wird auf ausdrücklichen Wunsch (Knopf der Verwaltung, Aufruf nach Zeitplan).
 */
const istAdresse = (text: string | undefined): text is string => /^https?:\/\//i.test(text ?? '');

/** Wo die Datei eines Feeds liegt und von welcher Adresse sie sich holen lässt (null: hochgeladen oder von Hand abgelegt). */
export function ablageVon(feed: FeedAngabe, datenOrdner: string): { datei: string; adresse: string | null } {
  if (istAdresse(feed.quelle)) return { datei: join(datenOrdner, UPLOAD_ORDNER, `${feed.kennung || 'feed'}.download.zip`), adresse: feed.quelle };
  return { datei: feed.quelle, adresse: istAdresse(feed.url) ? feed.url : null };
}

/** Merkt neben der Datei, woher sie stammt: Nach einer geänderten Adresse gilt sie nicht mehr. */
const herkunftPfad = (datei: string) => `${datei}.herkunft`;

function vorhanden(feed: FeedAngabe, datenOrdner: string): boolean {
  const { datei, adresse } = ablageVon(feed, datenOrdner);
  if (!existsSync(datei)) return false;
  if (!istAdresse(feed.quelle)) return true;
  return existsSync(herkunftPfad(datei)) && readFileSync(herkunftPfad(datei), 'utf8').trim() === ohneZugangsdaten(adresse!);
}

/** Wann die Datei eines Feeds mit Adresse geholt wurde (ISO); null, wenn sie fehlt; undefined bei Feeds ohne Adresse. */
export function heruntergeladenAm(feed: FeedAngabe, datenOrdner: string): string | null | undefined {
  const { datei, adresse } = ablageVon(feed, datenOrdner);
  if (!adresse) return undefined;
  return vorhanden(feed, datenOrdner) ? statSync(datei).mtime.toISOString() : null;
}

async function ladeHerunter(adresse: string, ziel: string, hole: typeof fetch): Promise<void> {
  await mkdir(dirname(ziel), { recursive: true });
  const teil = `${ziel}.teil`;
  try {
    // Mit Kennung des Programms: Manche Server (etwa Transitous) weisen die Vorgabe von Node mit 403 ab.
    const antwort = await hole(adresse, { redirect: 'follow', headers: { 'User-Agent': 'gtfs-client' } });
    if (!antwort.ok || !antwort.body) throw new Error(`Download fehlgeschlagen (${antwort.status}): ${ohneZugangsdaten(adresse)}`);
    await pipeline(Readable.fromWeb(antwort.body as never), createWriteStream(teil));
    // Erst die fertige Datei ersetzt die bisherige: Ein abgebrochener Download lässt sie stehen.
    renameSync(teil, ziel);
    writeFileSync(herkunftPfad(ziel), `${ohneZugangsdaten(adresse)}\n`);
  } catch (fehler) {
    rmSync(teil, { force: true });
    throw fehler;
  }
}

/**
 * Sorgt dafür, dass die Dateien der Feeds da sind, und nennt sie dem Import (`datei`). `alle` holt jeden Feed mit
 * Adresse neu, `fehlende` nur, was noch nicht da ist. `nurFeed` beschränkt das Holen auf einen Feed.
 */
export async function bereiteFeeds(
  feeds: FeedAngabe[], datenOrdner: string, o: { holen: 'alle' | 'fehlende'; nurFeed?: string; melde: (t: string) => void; hole?: typeof fetch },
): Promise<FeedAngabe[]> {
  const fertig: FeedAngabe[] = [];
  for (const feed of feeds) {
    const { datei, adresse } = ablageVon(feed, datenOrdner);
    const name = feed.kennung || 'Feed';
    const gemeint = o.nurFeed === undefined || o.nurFeed === feed.kennung;
    if (adresse && gemeint && (o.holen === 'alle' || !vorhanden(feed, datenOrdner))) {
      o.melde(`[${name}] Lade herunter: ${ohneZugangsdaten(adresse)}`);
      await ladeHerunter(adresse, datei, o.hole ?? fetch);
      o.melde(`[${name}] Heruntergeladen: ${(statSync(datei).size / 1024 ** 2).toFixed(1).replace('.', ',')} MB`);
    } else if (adresse && gemeint) {
      o.melde(`[${name}] Verwende die Datei vom ${statSync(datei).mtime.toISOString().slice(0, 10)} (nicht neu heruntergeladen)`);
    }
    fertig.push({ ...feed, datei });
  }
  return fertig;
}
