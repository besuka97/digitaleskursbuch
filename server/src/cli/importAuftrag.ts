/**
 * Importprozess der Verwaltung: bekommt den Auftrag als Nachricht vom Server, importiert die Feeds (oder berechnet nur neu),
 * erzeugt die Vorlagen und meldet den Fortschritt zurück. Nicht für den Aufruf von Hand; dafür gibt es `npm run import`.
 */
import { dirname } from 'node:path';
import { oeffneDb } from '../gtfs/db.js';
import { bereiteFeeds } from '../import/ablage.js';
import { berechneBestandNeu, importiereGtfs } from '../gtfs/importieren.js';
import type { ImportAuftrag, ImportNachricht } from '../import/auftrag.js';
import { erzeugeVorlagen } from '../vorlagen/generator.js';

const sende = (n: ImportNachricht, danach?: () => void) => process.send!(n, undefined, undefined, () => danach?.());

if (!process.send) {
  console.error('Dieses Skript startet der Server selbst. Von Hand: npm run import -- <Quelle>');
  process.exit(1);
}

process.once('message', (auftrag: ImportAuftrag) => {
  const melde = (t: string) => sende({ melde: t });
  (async () => {
    if (auftrag.optionen.ohneEinlesen) berechneBestandNeu({ zielDb: auftrag.dbPfad, fortschritt: melde, feeds: auftrag.feeds.length > 0 ? auftrag.feeds : undefined });
    else {
      const { herunterladen, nurFeed } = auftrag.optionen;
      const feeds = await bereiteFeeds(auftrag.feeds, dirname(auftrag.dbPfad), { holen: herunterladen ? 'alle' : 'fehlende', nurFeed: herunterladen === 'nur' ? nurFeed : undefined, melde });
      if (herunterladen === 'nur') return;
      await importiereGtfs({ quelle: [], feeds, zielDb: auftrag.dbPfad, fortschritt: melde });
    }
    sende({ phase: 'vorlagen' });
    melde(auftrag.optionen.vorlagen === 'alle' ? 'Erzeuge alle Vorlagen neu …' : 'Erzeuge fehlende Vorlagen …');
    const db = oeffneDb(auftrag.dbPfad);
    try {
      const e = erzeugeVorlagen(db, auftrag.vorlagenOrdner, { force: auftrag.optionen.vorlagen === 'alle', nurLinien: auftrag.optionen.nurLinien, fortschritt: melde });
      melde(
        `Vorlagen geschrieben: ${e.geschrieben}, vorhandene belassen: ${e.uebersprungen}` +
          (e.bearbeitet > 0 ? ` (davon ${e.bearbeitet} in der Verwaltung bearbeitet und deshalb nicht überschrieben)` : ''),
      );
    } finally {
      db.close();
    }
  })().then(
    () => sende({ fertig: true }, () => process.exit(0)),
    (fehler: unknown) => sende({ fehler: fehler instanceof Error ? fehler.message : String(fehler) }, () => process.exit(1)),
  );
});
