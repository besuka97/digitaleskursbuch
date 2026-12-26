import { createWriteStream, mkdirSync, openSync, readSync, closeSync, renameSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance } from 'fastify';
import type { ImportOptionen } from '@kursbuch/shared';
import { KENNUNG } from '../gtfs/quelle.js';
import { ImportLaeuft } from '../import/auftrag.js';
import type { ImportDienst } from '../import/dienst.js';
import { FeedlisteFehlerhaft, uploadPfad } from '../import/feedliste.js';

class ZuGross extends Error {}

function istZip(pfad: string): boolean {
  const kopf = Buffer.alloc(4);
  const d = openSync(pfad, 'r');
  try {
    readSync(d, kopf, 0, 4, 0);
  } finally {
    closeSync(d);
  }
  return kopf[0] === 0x50 && kopf[1] === 0x4b;
}

/** Routen unter /api/admin/import; der umgebende Bereich prüft Sitzung und Herkunft. */
export function importRouten(admin: FastifyInstance, dienst: ImportDienst): void {
  // Hochgeladene Feeds gehen als Strom auf die Platte, nicht in den Arbeitsspeicher.
  admin.addContentTypeParser(['application/zip', 'application/octet-stream'], (_anfrage, koerper, fertig) => fertig(null, koerper));

  admin.get('/import', async () => dienst.zustand());

  admin.put('/import/feeds', async (anfrage, antwort) => {
    try {
      return { feeds: dienst.setzeFeeds((anfrage.body as { feeds?: unknown } | null)?.feeds) };
    } catch (fehler) {
      if (fehler instanceof FeedlisteFehlerhaft) return antwort.code(400).send({ meldung: fehler.message });
      throw fehler;
    }
  });

  admin.post('/import/start', async (anfrage, antwort) => {
    const k = (anfrage.body ?? {}) as Partial<ImportOptionen>;
    try {
      dienst.starte({
        vorlagen: k.vorlagen === 'alle' ? 'alle' : 'fehlende', nurLinien: k.nurLinien !== false, ohneEinlesen: k.ohneEinlesen === true,
        ...(k.herunterladen === 'nur' || k.herunterladen === 'vorher' ? { herunterladen: k.herunterladen } : {}),
        ...(typeof k.nurFeed === 'string' ? { nurFeed: k.nurFeed.slice(0, 16) } : {}),
      });
    } catch (fehler) {
      if (fehler instanceof ImportLaeuft) return antwort.code(409).send({ meldung: fehler.message });
      if (fehler instanceof FeedlisteFehlerhaft) return antwort.code(400).send({ meldung: fehler.message });
      throw fehler;
    }
    return antwort.code(202).send(dienst.zustand());
  });

  admin.get('/import/katalog', async (_anfrage, antwort) => {
    try {
      return { feeds: await dienst.katalog() };
    } catch (fehler) {
      return antwort.code(502).send({ meldung: `Der Katalog von Transitous ist nicht erreichbar (${fehler instanceof Error ? fehler.message : fehler}).` });
    }
  });

  admin.post<{ Params: { kennung: string } }>('/import/upload/:kennung', { bodyLimit: dienst.uploadHoechstensBytes }, async (anfrage, antwort) => {
    const kennung = anfrage.params.kennung;
    if (!KENNUNG.test(kennung)) return antwort.code(400).send({ meldung: 'Ungültige Kennung: höchstens 16 Zeichen aus Kleinbuchstaben, Ziffern, - und _.' });
    if (dienst.laeuft()) return antwort.code(409).send({ meldung: 'Während eines Imports lässt sich nichts hochladen.' });
    const koerper = anfrage.body as Readable | undefined;
    if (!koerper || typeof koerper.pipe !== 'function') return antwort.code(400).send({ meldung: 'Bitte eine ZIP-Datei hochladen.' });

    const ziel = uploadPfad(dienst.datenOrdner, kennung);
    const teil = `${ziel}.teil`;
    mkdirSync(dirname(ziel), { recursive: true });
    let bytes = 0;
    const zaehler = new Transform({
      transform(stueck: Buffer, _kodierung, weiter) {
        bytes += stueck.length;
        if (bytes > dienst.uploadHoechstensBytes) weiter(new ZuGross());
        else weiter(null, stueck);
      },
    });
    try {
      await pipeline(koerper, zaehler, createWriteStream(teil));
      if (!istZip(teil)) {
        rmSync(teil, { force: true });
        return antwort.code(400).send({ meldung: 'Die hochgeladene Datei ist keine ZIP-Datei.' });
      }
      renameSync(teil, ziel);
    } catch (fehler) {
      rmSync(teil, { force: true });
      if (fehler instanceof ZuGross) return antwort.code(413).send({ meldung: 'Die Datei ist zu groß.' });
      throw fehler;
    }
    return { quelle: ziel, bytes };
  });
}
