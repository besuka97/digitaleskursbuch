import type { FastifyInstance, FastifyReply } from 'fastify';
import { VERKEHRSMITTEL } from '@kursbuch/shared';
import { BestandBelegt, DatenFehlerhaft, type DatenDienst } from './daten.js';

function lehneAb(antwort: FastifyReply, fehler: unknown) {
  if (fehler instanceof DatenFehlerhaft) return antwort.code(400).send({ meldung: fehler.message, ...(fehler.zeile === undefined ? {} : { zeile: fehler.zeile }) });
  if (fehler instanceof BestandBelegt) return antwort.code(409).send({ meldung: fehler.message });
  throw fehler;
}

/** Routen unter /api/admin/daten; der umgebende Bereich prüft Sitzung und Herkunft. */
export function datenRouten(admin: FastifyInstance, dienst: DatenDienst, melde: (t: string) => void): void {
  admin.get('/daten', async () => dienst.lies());

  admin.put('/daten/quellen', async (anfrage, antwort) => {
    try {
      const angaben = dienst.setzeQuellen(anfrage.body);
      melde(`Datenquellen gespeichert: ${angaben.quellen.length}`);
      return angaben;
    } catch (fehler) {
      return lehneAb(antwort, fehler);
    }
  });

  admin.put('/daten/linienfarben', async (anfrage, antwort) => {
    try {
      const linien = dienst.setzeLinienfarben(anfrage.body);
      melde(`Eigene Linienfarben gespeichert: ${linien.length}`);
      return { linien };
    } catch (fehler) {
      return lehneAb(antwort, fehler);
    }
  });

  admin.put('/daten/gattungen', async (anfrage, antwort) => {
    try {
      const regeln = dienst.setzeGattungen(anfrage.body);
      melde(`Gattungsregeln gespeichert: ${regeln.length}`);
      return { regeln };
    } catch (fehler) {
      return lehneAb(antwort, fehler);
    }
  });

  admin.post('/daten/gattungen/probe', async (anfrage, antwort) => {
    try {
      return dienst.gattungsProbe(anfrage.body);
    } catch (fehler) {
      return lehneAb(antwort, fehler);
    }
  });

  admin.put('/daten/systeme', async (anfrage, antwort) => {
    try {
      const systeme = dienst.setzeSysteme(anfrage.body);
      melde(`Systeme gespeichert: ${systeme.length}`);
      return systeme;
    } catch (fehler) {
      return lehneAb(antwort, fehler);
    }
  });

  admin.post('/daten/systeme/vorschau', async (anfrage, antwort) => {
    try {
      return dienst.systemVorschau(anfrage.body);
    } catch (fehler) {
      return lehneAb(antwort, fehler);
    }
  });

  admin.get<{ Querystring: { verkehrsmittel?: string; suche?: string } }>('/daten/systeme/vorschlaege', async (anfrage) => {
    const vm = VERKEHRSMITTEL.find((v) => v.id === anfrage.query.verkehrsmittel)?.id;
    return dienst.systemVorschlaege({ verkehrsmittel: vm, suche: anfrage.query.suche?.slice(0, 100) || undefined });
  });

  admin.get<{ Querystring: { suche?: string } }>('/daten/linien', async (anfrage) => dienst.sucheLinien((anfrage.query.suche ?? '').slice(0, 100)));

  admin.post('/daten/linien/umstufen', async (anfrage, antwort) => {
    try {
      const ergebnis = dienst.stufeLinienUm(anfrage.body);
      melde(`Linien von Hand umgestuft: ${ergebnis.linien} Linien, ${ergebnis.erzeugt} Vorlagen neu`);
      return ergebnis;
    } catch (fehler) {
      return lehneAb(antwort, fehler);
    }
  });

  admin.post('/daten/linien/zusammenfuehren', async (anfrage, antwort) => {
    try {
      const ergebnis = dienst.fuehreLinienZusammen(anfrage.body);
      melde(`Linien von Hand zusammengeführt: ${ergebnis.linien} aufgegangen, ${ergebnis.entfernt} Vorlagen entfernt, ${ergebnis.erzeugt} neu`);
      return ergebnis;
    } catch (fehler) {
      return lehneAb(antwort, fehler);
    }
  });

  admin.put('/daten/verkehrsmittel', async (anfrage, antwort) => {
    try {
      const ergebnis = dienst.setzeVerkehrsmittel(anfrage.body);
      melde(`Verkehrsmittel gespeichert: ${ergebnis.linien} Linien geändert, ${ergebnis.erzeugt} Vorlagen neu erzeugt`);
      return ergebnis;
    } catch (fehler) {
      return lehneAb(antwort, fehler);
    }
  });
}
