import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { parseTagesauswahl, type VorlagenDatei } from '@kursbuch/shared';
import { ZuVieleFahrten, type TabellenDienst } from '../tabelle/tabelleBauen.js';
import { pruefeGroesse, pruefeVorlage, VORLAGE_HOECHSTENS } from '../vorlagen/datei.js';
import type { Auskunft } from '../vorlagen/auskunft.js';
import type { VorlagenVerzeichnis } from '../vorlagen/verzeichnis.js';
import { erstelleReihe, NichtMehrGefragt, ReiheVoll } from './reihe.js';

export interface EigeneTabellen {
  /** false = die Routen dieses Moduls gibt es nur für die Verwaltung. */
  an: boolean;
  /** So viele Fahrten darf eine Rechnung ohne Admin-Sitzung ansehen. */
  fahrtenGrenze: number;
  /** So lange darf sie am Stück rechnen (Millisekunden); Vorgabe RECHENZEIT_VORGABE. */
  zeitGrenzeMs?: number;
}

/**
 * Die Rechnung blockiert den Server. Die größten erzeugten Tabellen des KVV-Feeds brauchen unter zwei Sekunden;
 * was deutlich länger rechnet, ist zu breit gewählt oder Absicht.
 */
export const RECHENZEIT_VORGABE = 4000;

export interface FreieOptionen {
  verzeichnis: VorlagenVerzeichnis;
  dienst: TabellenDienst;
  auskunft: Auskunft;
  eigeneTabellen: EigeneTabellen;
  istAdmin: (anfrage: FastifyRequest) => boolean;
}

/** So viele Rechnungen dürfen auf die laufende warten, und so viele davon von derselben Adresse. */
const WARTENDE = 8;
const WARTENDE_JE_ADRESSE = 2;

type Grenzen = { fahrtenGrenze?: number; zeitGrenzeMs?: number };

/** Antwort, wenn die mitgeschickte Vorlage unbrauchbar ist; sonst die geprüfte Vorlage. */
export function leseKoerperVorlage(koerper: unknown, antwort: FastifyReply): VorlagenDatei | null {
  let datei: VorlagenDatei;
  try {
    datei = pruefeVorlage((koerper as { vorlage?: unknown } | null | undefined)?.vorlage);
  } catch (fehler) {
    antwort.code(400).send({ meldung: `Die Vorlage ist fehlerhaft: ${fehler instanceof Error ? fehler.message : fehler}` });
    return null;
  }
  const zuGross = pruefeGroesse(datei);
  if (zuGross) {
    antwort.code(422).send({ meldung: zuGross });
    return null;
  }
  return datei;
}

/**
 * Routen für Vorlagen, die nicht auf dem Server liegen: Vorschau im Editor und eigene Tabellen der Fahrgäste.
 * Sie stehen jedem offen und sind deshalb begrenzt; mit dem Schalter aus gibt es sie nur für die Verwaltung.
 */
export function freieRouten(app: FastifyInstance, o: FreieOptionen): void {
  const reihe = erstelleReihe({ laenge: WARTENDE, jeAnfragendem: WARTENDE_JE_ADRESSE });
  const koerper = { bodyLimit: VORLAGE_HOECHSTENS.bytes };

  app.register(async (frei) => {
    frei.addHook('preHandler', async (anfrage, antwort) => {
      if (!o.eigeneTabellen.an && !o.istAdmin(anfrage)) return antwort.code(404).send({ meldung: 'Nicht gefunden.' });
    });

    /** Rechnet in der Reihe und übersetzt die erwarteten Fehler. */
    async function rechne<T>(anfrage: FastifyRequest, antwort: FastifyReply, tun: (grenzen: Grenzen) => T) {
      const grenzen: Grenzen = o.istAdmin(anfrage)
        ? {}
        : { fahrtenGrenze: o.eigeneTabellen.fahrtenGrenze, zeitGrenzeMs: o.eigeneTabellen.zeitGrenzeMs ?? RECHENZEIT_VORGABE };
      try {
        // Wer die Verbindung schon geschlossen hat (überholte Vorschau), wird nicht mehr gerechnet.
        return await reihe.anstellen(() => tun(grenzen), { wer: anfrage.ip, wartetNoch: () => anfrage.raw.socket?.destroyed !== true });
      } catch (fehler) {
        if (fehler instanceof NichtMehrGefragt) return antwort.code(408).send({ meldung: 'Die Anfrage wurde abgebrochen.' });
        if (fehler instanceof ZuVieleFahrten) return antwort.code(422).send({ meldung: fehler.message });
        if (fehler instanceof ReiheVoll) return antwort.code(429).send({ meldung: 'Zu viele Anfragen. Bitte gleich noch einmal versuchen.' });
        throw fehler;
      }
    }

    frei.get<{ Params: { id: string } }>('/api/vorlage/:id', async (anfrage, antwort) => {
      const roh = o.verzeichnis.ladeRoh(anfrage.params.id);
      if (roh === undefined) return antwort.code(404).send({ meldung: 'Diese Fahrplantabelle gibt es nicht.' });
      return roh;
    });

    frei.post('/api/tabelle', koerper, async (anfrage, antwort) => {
      const k = anfrage.body as { tage?: unknown; betrieb?: unknown; vergangen?: unknown; zeilen?: unknown; fern?: unknown } | null;
      const datei = leseKoerperVorlage(k, antwort);
      if (!datei) return antwort;
      const auswahl = k?.tage === undefined || typeof k.tage === 'string' ? parseTagesauswahl(k?.tage as string | undefined) : null;
      if (!auswahl) return antwort.code(400).send({ meldung: 'Unbekannte Tagesauswahl.' });
      const ergebnis = await rechne(anfrage, antwort, (grenzen) =>
        o.dienst.tabelleAus(datei, auswahl, { betrieb: k?.betrieb === true, vergangen: k?.vergangen === true, alleZeilen: k?.zeilen === 'alle', ohneFern: k?.fern === false, ...grenzen }),
      );
      if (ergebnis && typeof ergebnis === 'object' && 'fehler' in ergebnis) {
        return antwort.code(404).send({ meldung: 'Diese Tagesgruppe gibt es nicht mehr.' });
      }
      return ergebnis;
    });

    frei.post('/api/tagesgruppen', koerper, async (anfrage, antwort) => {
      const k = anfrage.body as { vergangen?: unknown } | null;
      const datei = leseKoerperVorlage(k, antwort);
      if (!datei) return antwort;
      return rechne(anfrage, antwort, (grenzen) => o.dienst.tagesgruppenAus(datei, { vergangen: k?.vergangen === true, ...grenzen }));
    });

    // Antwortet auch auf unbrauchbare Vorlagen: Der Editor zeigt die Fehler an.
    frei.post('/api/vorlage/auskunft', koerper, async (anfrage) => o.auskunft.fuer((anfrage.body as { vorlage?: unknown } | null)?.vorlage));

    frei.get<{ Querystring: { suche?: string; nahe?: string } }>('/api/editor/halte', async (anfrage) =>
      o.auskunft.halte((anfrage.query.suche ?? '').slice(0, 100), anfrage.query.nahe || undefined),
    );

    frei.get<{ Querystring: { suche?: string } }>('/api/editor/linien', async (anfrage) => o.auskunft.linien((anfrage.query.suche ?? '').slice(0, 100)));
  });
}
