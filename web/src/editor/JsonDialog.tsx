import { useRef, useState } from 'react';
import { FEHLER_ZU_WENIG_HALTE } from '@kursbuch/shared';
import { ApiFehler } from '../api';
import { ladeAuskunft } from './editorApi';
import { inUmschlag, kopf, type Roh } from './modell';
import stil from './Editor.module.css';

/** Liest eingefügtes JSON und prüft es beim Server. Wirft mit einer Meldung für den Nutzer. */
export async function pruefeJson(text: string): Promise<Roh> {
  let vorlage: Roh;
  try {
    vorlage = inUmschlag(JSON.parse(text));
  } catch (fehler) {
    throw new Error(fehler instanceof SyntaxError ? 'Das ist kein gültiges JSON.' : fehler instanceof Error ? fehler.message : 'Das ist keine Vorlage.');
  }
  let auskunft;
  try {
    auskunft = await ladeAuskunft(vorlage);
  } catch (fehler) {
    throw new Error(fehler instanceof ApiFehler ? fehler.meldung : 'Die Vorlage konnte nicht geprüft werden.');
  }
  // Zu wenige Halte hindern nur das Speichern, nicht das Übernehmen in den Editor.
  const ernst = auskunft.fehler.filter((f) => f !== FEHLER_ZU_WENIG_HALTE);
  if (ernst.length > 0) throw new Error(ernst.join(' '));
  return vorlage;
}

/** Die Vorlage als Text: zum Kopieren, Einfügen und als Datei, für Austausch und Fehlersuche. */
export function JsonDialog(p: { vorlage: Roh; onUebernehmen: (vorlage: Roh) => void; onSchliessen: () => void }) {
  const [text, setText] = useState(() => JSON.stringify(p.vorlage, null, 1));
  const [fehler, setFehler] = useState<string | null>(null);
  const [meldung, setMeldung] = useState<string | null>(null);
  const [prueft, setPrueft] = useState(false);
  const dateifeld = useRef<HTMLInputElement | null>(null);

  async function uebernimm() {
    setPrueft(true);
    setFehler(null);
    setMeldung(null);
    try {
      p.onUebernehmen(await pruefeJson(text));
      p.onSchliessen();
    } catch (f) {
      setFehler((f as Error).message);
      setPrueft(false);
    }
  }

  async function kopiere() {
    try {
      await navigator.clipboard.writeText(text);
      setMeldung('In die Zwischenablage kopiert.');
    } catch {
      setMeldung('Kopieren ist hier nicht möglich; bitte den Text markieren und von Hand kopieren.');
    }
  }

  function alsDatei() {
    const adresse = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const verweis = document.createElement('a');
    verweis.href = adresse;
    verweis.download = `${(kopf(p.vorlage).titel || 'vorlage').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'vorlage'}.json`;
    verweis.click();
    URL.revokeObjectURL(adresse);
  }

  return (
    <div className={stil.schleier} onKeyDown={(e) => e.key === 'Escape' && p.onSchliessen()}>
      <div className={stil.dialog} role="dialog" aria-modal="true" aria-label="Vorlage als JSON">
        <h2>Vorlage als JSON</h2>
        <p className={stil.leise}>Zum Weitergeben und zur Fehlersuche. Eingefügter Text ersetzt die Vorlage im Editor; gespeichert ist er damit noch nicht.</p>
        <textarea aria-label="JSON der Vorlage" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        {fehler && (
          <p className={stil.fehler} role="alert">
            {fehler}
          </p>
        )}
        {meldung && <p role="status">{meldung}</p>}
        <div className={stil.knopfzeile}>
          <button type="button" className={stil.knopf} onClick={kopiere}>
            Kopieren
          </button>
          <button type="button" className={stil.knopf} onClick={alsDatei}>
            Als Datei speichern
          </button>
          <button type="button" className={stil.knopf} onClick={() => dateifeld.current?.click()}>
            Datei laden
          </button>
          <input
            ref={dateifeld}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={async (e) => {
              const datei = e.target.files?.[0];
              if (datei) setText(await datei.text());
              e.target.value = '';
            }}
          />
          <span className={stil.fuell} />
          <button type="button" className={stil.knopf} onClick={p.onSchliessen}>
            Schließen
          </button>
          <button type="button" className={`${stil.knopf} ${stil.haupt}`} disabled={prueft} onClick={uebernimm}>
            Übernehmen
          </button>
        </div>
      </div>
    </div>
  );
}
