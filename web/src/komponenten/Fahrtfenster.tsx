import { useEffect, useRef, useState } from 'react';
import type { FahrtDetail, TabellenSpalte } from '@kursbuch/shared';
import { ladeFahrt } from '../api';
import { formatZeit } from '../zeit';
import stil from './Fahrtfenster.module.css';

interface Props {
  spalte: TabellenSpalte;
  /** Namen der Zeilen der Tabelle: Diese Halte sind im Laufweg hervorgehoben. */
  inTabelle: Set<string>;
  onZu: () => void;
}

type Stand = { art: 'laedt' } | { art: 'fehler'; meldung: string } | { art: 'da'; fahrten: FahrtDetail[] };

const VERBOT = ['', 'nur Ausstieg', 'nur Einstieg', 'kein Ein- und Ausstieg'];

/**
 * Einzelheiten zu einer Spalte: Unternehmen und ganzer Laufweg der Fahrt, auch vor und hinter dem Ausschnitt der
 * Tabelle. Stehen hinter der Spalte mehrere Fahrten, die sich außerhalb der Tabelle unterscheiden, stehen sie nebeneinander.
 */
export function Fahrtfenster({ spalte, inTabelle, onZu }: Props) {
  const [stand, setStand] = useState<Stand>({ art: 'laedt' });
  const zu = useRef<HTMLButtonElement | null>(null);
  const ids = spalte.fahrten.map((f) => f.id).join('\u0001');

  useEffect(() => {
    const abbruch = new AbortController();
    setStand({ art: 'laedt' });
    Promise.all(ids.split('\u0001').map((id) => ladeFahrt(id, abbruch.signal))).then(
      (fahrten) => setStand({ art: 'da', fahrten }),
      (fehler: unknown) => {
        if (!abbruch.signal.aborted) setStand({ art: 'fehler', meldung: fehler instanceof Error ? fehler.message : 'Die Fahrt konnte nicht geladen werden.' });
      },
    );
    return () => abbruch.abort();
  }, [ids]);

  useEffect(() => zu.current?.focus(), []);

  const zeit = (t: number | null) => (t === null ? '' : formatZeit(t));
  const durch = [
    spalte.durchVon && `kommt als ${spalte.durchVon.linie}${spalte.durchVon.ort ? ` von ${spalte.durchVon.ort}` : ''} (Wechsel in ${spalte.durchVon.wechsel})`,
    spalte.durchNach && `weiter als ${spalte.durchNach.linie}${spalte.durchNach.ort ? ` nach ${spalte.durchNach.ort}` : ''} (Wechsel in ${spalte.durchNach.wechsel})`,
  ].filter(Boolean);

  return (
    <div className={stil.schleier} onClick={(e) => e.target === e.currentTarget && onZu()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Fahrt ${spalte.linie}${spalte.zugnummer ? ` ${spalte.zugnummer}` : ''}`}
        className={stil.fenster}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onZu();
          }
        }}
      >
        <div className={stil.kopf}>
          <h2>
            {spalte.linie}
            {spalte.zugnummer && <span className={stil.nummer}> {spalte.zugnummer}</span>}
          </h2>
          <button ref={zu} type="button" onClick={onZu} aria-label="Schließen" className={stil.zu}>
            ×
          </button>
        </div>
        {durch.map((d) => (
          <p key={d} className={stil.durch}>
            {d}
          </p>
        ))}
        {stand.art === 'laedt' && <p role="status">Lädt …</p>}
        {stand.art === 'fehler' && <p role="alert">{stand.meldung}</p>}
        {stand.art === 'da' && (
          <div className={stil.fahrten}>
            {stand.fahrten.map((f, i) => {
              const mitSteig = f.halte.some((h) => h.steig);
              const tage = spalte.fahrten[i]?.tage;
              return (
                <section key={f.id} role="group" aria-label={tage || f.unternehmen || 'Fahrt'} className={stil.fahrt}>
                  {stand.fahrten.length > 1 && <p className={stil.tage}>{tage || 'an allen übrigen Tagen'}</p>}
                  <p className={stil.unternehmen}>{f.unternehmen || 'Unternehmen nicht genannt'}</p>
                  <table className={stil.halte}>
                    <tbody>
                      {f.halte.map((h, hi) => (
                        <tr key={hi} className={inTabelle.has(h.name) ? stil.inTabelle : undefined}>
                          <th scope="row">
                            {h.name}
                            {h.verbot > 0 && <span className={stil.verbot}> {VERBOT[h.verbot]}</span>}
                          </th>
                          <td>{hi > 0 && h.an !== h.ab ? zeit(h.an) : ''}</td>
                          <td>{zeit(hi === f.halte.length - 1 ? (h.an ?? h.ab) : (h.ab ?? h.an))}</td>
                          {mitSteig && <td className={stil.steig}>{h.steig ?? ''}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
