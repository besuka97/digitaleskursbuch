import type { FastifyInstance, FastifyReply } from 'fastify';
import type { GesamtArt } from '@kursbuch/shared';
import { istGesamtArt } from '../vorlagen/sperrliste.js';
import { VORLAGE_HOECHSTENS } from '../vorlagen/datei.js';
import { StandVeraltet, VorlageFehlerhaft } from '../vorlagen/schreiben.js';
import { SperrlisteFehlerhaft, UnbekannteVorlage } from '../vorlagen/verzeichnis.js';
import type { AdminOptionen } from './routen.js';

const HOECHSTENS_KENNUNGEN = 500;

function kennungen(koerper: unknown): string[] | null {
  const ids = (koerper as { ids?: unknown } | null | undefined)?.ids;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > HOECHSTENS_KENNUNGEN) return null;
  return ids.every((id) => typeof id === 'string') ? (ids as string[]) : null;
}

function arten(koerper: unknown): GesamtArt[] | null {
  const liste = (koerper as { erstNachFreigabe?: unknown } | null | undefined)?.erstNachFreigabe;
  return Array.isArray(liste) && liste.every(istGesamtArt) ? liste : null;
}

/** Antworten für die erwarteten Fehler einer Änderung; alles andere wird weitergeworfen. */
function lehneAb(antwort: FastifyReply, fehler: unknown) {
  if (fehler instanceof UnbekannteVorlage) return antwort.code(400).send({ meldung: `Diese Vorlage gibt es nicht: ${fehler.id}` });
  if (fehler instanceof VorlageFehlerhaft) return antwort.code(400).send({ meldung: fehler.message });
  if (fehler instanceof StandVeraltet) return antwort.code(409).send({ meldung: fehler.message });
  if (fehler instanceof SperrlisteFehlerhaft) return antwort.code(409).send({ meldung: fehler.message });
  throw fehler;
}

/** Routen unter /api/admin/vorlagen; der umgebende Bereich prüft Sitzung und Herkunft. */
export function vorlagenRouten(admin: FastifyInstance, o: Pick<AdminOptionen, 'verzeichnis' | 'erzeuge' | 'melde'>): void {
  admin.get('/vorlagen', async () => o.verzeichnis.baum());

  for (const [aktion, ausgeblendet] of [['ausblenden', true], ['einblenden', false]] as const) {
    admin.post(`/vorlagen/${aktion}`, async (anfrage, antwort) => {
      const ids = kennungen(anfrage.body);
      if (!ids) return antwort.code(400).send({ meldung: `Bitte 1 bis ${HOECHSTENS_KENNUNGEN} Vorlagen angeben.` });
      try {
        const geaendert = o.verzeichnis.setzeAusgeblendet(ids, ausgeblendet);
        if (geaendert > 0) o.melde(`Vorlagen ${ausgeblendet ? 'ausgeblendet' : 'eingeblendet'}: ${geaendert}`);
        return { geaendert };
      } catch (fehler) {
        return lehneAb(antwort, fehler);
      }
    });
  }

  admin.post('/vorlagen/einstellungen', async (anfrage, antwort) => {
    const gewaehlt = arten(anfrage.body);
    if (!gewaehlt) return antwort.code(400).send({ meldung: 'Erst nach Freigabe zeigen lassen sich nur „familie“ und „strecke“.' });
    try {
      const geaendert = o.verzeichnis.setzeErstNachFreigabe(gewaehlt);
      const namen = [...new Set(gewaehlt)].map((a) => (a === 'familie' ? 'Familien' : 'Strecken'));
      o.melde(`Erst nach Freigabe zeigen: ${namen.join(', ') || 'nichts'}`);
      return { geaendert };
    } catch (fehler) {
      return lehneAb(antwort, fehler);
    }
  });

  admin.post('/vorlagen/erzeugen', async () => {
    const ergebnis = o.erzeuge();
    o.melde(`Vorlagen erzeugt: ${ergebnis.geschrieben}`);
    return ergebnis;
  });

  // Etwas Luft über der Grenze der Vorlage für den Umschlag der Anfrage.
  const koerper = { bodyLimit: VORLAGE_HOECHSTENS.bytes + 1024 };

  admin.get<{ Params: { id: string } }>('/vorlagen/:id', async (anfrage, antwort) => {
    const gelesen = o.verzeichnis.ladeVerwaltet(anfrage.params.id);
    if (!gelesen) return antwort.code(404).send({ meldung: 'Diese Vorlage gibt es nicht.' });
    return { vorlage: gelesen.roh, stand: gelesen.stand };
  });

  admin.put<{ Params: { id: string } }>('/vorlagen/:id', koerper, async (anfrage, antwort) => {
    const k = anfrage.body as { vorlage?: unknown; stand?: unknown } | null;
    if (typeof k?.stand !== 'string') return antwort.code(400).send({ meldung: 'Der Stand der Vorlage fehlt.' });
    try {
      const ergebnis = o.verzeichnis.speichere(anfrage.params.id, k.vorlage, k.stand);
      o.melde(`Vorlage gespeichert: ${ergebnis.titel}`);
      return { stand: ergebnis.stand };
    } catch (fehler) {
      if (fehler instanceof UnbekannteVorlage) return antwort.code(404).send({ meldung: 'Diese Vorlage gibt es nicht.' });
      return lehneAb(antwort, fehler);
    }
  });

  admin.post('/vorlagen', koerper, async (anfrage, antwort) => {
    try {
      const ergebnis = o.verzeichnis.legeAn((anfrage.body as { vorlage?: unknown } | null)?.vorlage);
      o.melde(`Vorlage angelegt: ${ergebnis.titel}`);
      return { id: ergebnis.id, stand: ergebnis.stand };
    } catch (fehler) {
      return lehneAb(antwort, fehler);
    }
  });
}
