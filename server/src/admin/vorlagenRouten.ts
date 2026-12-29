import { gzipSync } from 'node:zlib';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ErzeugeAuftrag, GesamtArt } from '@kursbuch/shared';
import { istGesamtArt } from '../vorlagen/sperrliste.js';
import { VORLAGE_HOECHSTENS } from '../vorlagen/datei.js';
import { StandVeraltet, VorlageFehlerhaft } from '../vorlagen/schreiben.js';
import { SperrlisteFehlerhaft, UnbekannteVorlage } from '../vorlagen/verzeichnis.js';
import type { AdminOptionen } from './routen.js';

const HOECHSTENS_KENNUNGEN = 5000;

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
export function vorlagenRouten(admin: FastifyInstance, o: Pick<AdminOptionen, 'verzeichnis' | 'erzeuge' | 'erzeugbar' | 'melde'>): void {
  // Der Baum ist groß (bei Zehntausenden Vorlagen über 10 MB): Er wird nur neu gebaut, wenn sich an den Vorlagen
  // oder den Fahrplandaten etwas getan hat, und geht gepackt hinaus.
  let gemerkt: { stand: number; erzeugbar: ReadonlySet<string> | undefined; json: string; gepackt: Buffer | null } | null = null;
  admin.get('/vorlagen', async (anfrage, antwort) => {
    const stand = o.verzeichnis.stand();
    const erzeugbar = o.erzeugbar?.();
    if (!gemerkt || gemerkt.stand !== stand || gemerkt.erzeugbar !== erzeugbar) {
      gemerkt = { stand, erzeugbar, json: JSON.stringify(o.verzeichnis.baum(erzeugbar)), gepackt: null };
    }
    antwort.type('application/json; charset=utf-8').header('vary', 'accept-encoding');
    if (!/\bgzip\b/.test(String(anfrage.headers['accept-encoding'] ?? ''))) return antwort.send(gemerkt.json);
    gemerkt.gepackt ??= gzipSync(gemerkt.json, { level: 4 });
    return antwort.header('content-encoding', 'gzip').send(gemerkt.gepackt);
  });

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

  admin.post('/vorlagen/erzeugen', async (anfrage, antwort) => {
    const k = (anfrage.body ?? {}) as Record<string, unknown>;
    const auftrag: ErzeugeAuftrag = { ueberschreiben: k.ueberschreiben === true, auchBearbeitete: k.auchBearbeitete === true, gesamt: k.gesamt === true };
    if (k.ids !== undefined) {
      const ids = kennungen(k);
      if (!ids) return antwort.code(400).send({ meldung: `Bitte 1 bis ${HOECHSTENS_KENNUNGEN} Vorlagen angeben.` });
      auftrag.ids = ids;
    }
    const ergebnis = o.erzeuge(auftrag);
    o.melde(`Vorlagen erzeugt: ${ergebnis.geschrieben}${auftrag.ueberschreiben ? ' (überschrieben)' : ''}`);
    return ergebnis;
  });

  admin.post('/vorlagen/loeschen', async (anfrage, antwort) => {
    const ids = kennungen(anfrage.body);
    if (!ids) return antwort.code(400).send({ meldung: `Bitte 1 bis ${HOECHSTENS_KENNUNGEN} Vorlagen angeben.` });
    try {
      const geloescht = o.verzeichnis.loesche(ids);
      o.melde(`Vorlagen gelöscht: ${geloescht}`);
      return { geloescht };
    } catch (fehler) {
      return lehneAb(antwort, fehler);
    }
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

  // Neue Adresse: `adresse` wie gewünscht, ohne Angabe neu aus dem Titel. Die alte Adresse leitet weiter.
  admin.post<{ Params: { id: string } }>('/vorlagen/:id/adresse', async (anfrage, antwort) => {
    const wunsch = (anfrage.body as { adresse?: unknown } | null)?.adresse;
    if (wunsch !== undefined && wunsch !== null && typeof wunsch !== 'string') return antwort.code(400).send({ meldung: 'Die Adresse muss ein Text sein.' });
    try {
      const ergebnis = o.verzeichnis.benenneUm(anfrage.params.id, typeof wunsch === 'string' && wunsch.trim() !== '' ? wunsch : null);
      if (ergebnis.id !== anfrage.params.id) o.melde(`Vorlage umbenannt: ${anfrage.params.id} → ${ergebnis.id}`);
      return ergebnis;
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
