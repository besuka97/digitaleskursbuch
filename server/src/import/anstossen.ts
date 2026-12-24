import type { AdminImport, ImportOptionen } from '@kursbuch/shared';

/** Der Import ließ sich nicht anstoßen oder schlug fehl; `code` wird der Rückgabewert des Befehls. */
export class AnstossFehler extends Error {
  constructor(
    meldung: string,
    readonly code: number,
  ) {
    super(meldung);
  }
}

export interface AnstossOptionen {
  /** Adresse des laufenden Servers, ohne Schrägstrich am Ende. */
  adresse: string;
  passwort: string;
  import: ImportOptionen;
  /** Auf das Ende warten und einen Fehlschlag melden; sonst kehrt der Aufruf gleich nach dem Start zurück. */
  warten: boolean;
  melde: (text: string) => void;
  /** Pause zwischen zwei Nachfragen nach dem Stand. */
  abstandMs?: number;
  hole?: typeof fetch;
}

/**
 * Stößt am laufenden Server den Import an, wie der Knopf unter /admin/import: Die Feeds der Liste werden im
 * Hintergrund neu geladen, die bisherigen Daten bleiben bis zum Ende in Betrieb, ein Neustart ist nicht nötig.
 * Gedacht für den Aufruf nach Zeitplan (cron). Wirft AnstossFehler: 2 = Server nicht erreichbar oder Anmeldung
 * abgelehnt, 3 = es läuft schon ein Import, 1 = der Import ist fehlgeschlagen.
 */
export async function stosseImportAn(o: AnstossOptionen): Promise<void> {
  const hole = o.hole ?? fetch;
  const frage = async (pfad: string, init: RequestInit = {}): Promise<Response> => {
    try {
      return await hole(`${o.adresse}${pfad}`, init);
    } catch (fehler) {
      throw new AnstossFehler(`Der Server unter ${o.adresse} ist nicht erreichbar (${fehler instanceof Error ? fehler.message : fehler}).`, 2);
    }
  };
  const meldung = async (antwort: Response) => ((await antwort.json().catch(() => null)) as { meldung?: string } | null)?.meldung ?? `Status ${antwort.status}`;
  const json = { 'content-type': 'application/json' };

  const anmeldung = await frage('/api/admin/anmeldung', { method: 'POST', headers: json, body: JSON.stringify({ passwort: o.passwort }) });
  if (!anmeldung.ok) throw new AnstossFehler(`Anmeldung an der Verwaltung abgelehnt: ${await meldung(anmeldung)}`, 2);
  const cookie = (anmeldung.headers.get('set-cookie') ?? '').split(';')[0]!;
  const kopf = { ...json, cookie };
  try {
    const start = await frage('/api/admin/import/start', { method: 'POST', headers: kopf, body: JSON.stringify(o.import) });
    if (start.status === 409) throw new AnstossFehler(`Nicht gestartet: ${await meldung(start)}`, 3);
    if (!start.ok) throw new AnstossFehler(`Der Import ließ sich nicht starten: ${await meldung(start)}`, 2);
    o.melde('Import gestartet.');
    if (!o.warten) return;

    // Die Verwaltung hält nur die jüngsten Zeilen vor: Gezeigt wird, was seit der letzten Nachfrage dazukam.
    let letzte: string | undefined;
    for (;;) {
      await new Promise((weiter) => setTimeout(weiter, o.abstandMs ?? 10_000));
      const antwort = await frage('/api/admin/import', { headers: kopf });
      if (!antwort.ok) throw new AnstossFehler(`Der Stand des Imports ist nicht zu lesen: ${await meldung(antwort)}`, 2);
      const auftrag = ((await antwort.json()) as AdminImport).auftrag;
      // Ohne Auftrag wurde der Server inzwischen neu gestartet; der Import ist damit abgebrochen.
      if (!auftrag) throw new AnstossFehler('Der Server wurde während des Imports neu gestartet.', 1);
      const zeilen = auftrag.meldungen;
      const bekannt = letzte === undefined ? -1 : zeilen.lastIndexOf(letzte);
      for (const zeile of zeilen.slice(bekannt + 1)) o.melde(zeile);
      letzte = zeilen.at(-1) ?? letzte;
      if (auftrag.laeuft) continue;
      if (auftrag.fehler) throw new AnstossFehler(`Import fehlgeschlagen: ${auftrag.fehler} Die bisherigen Daten gelten weiter.`, 1);
      o.melde('Import beendet; die neuen Daten sind in Betrieb.');
      return;
    }
  } finally {
    // Die Sitzung nicht bis zu ihrem Ablauf offen lassen.
    await hole(`${o.adresse}/api/admin/abmeldung`, { method: 'POST', headers: { cookie } }).catch(() => {});
  }
}
