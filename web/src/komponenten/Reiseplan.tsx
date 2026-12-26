import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { entferneAbschnitt, leereReiseplan, umstieg, useReiseplan, type Abschnitt, type Planhalt } from '../reiseplan';
import { tafelPfad } from '../tafelPfad';
import { formatDatum, formatZeit } from '../zeit';
import { Fahrtfenster } from './Fahrtfenster';
import stil from './Reiseplan.module.css';

const zugName = (a: Abschnitt) => `${a.linie}${a.zugnummer ? ` ${a.zugnummer}` : ''}`.trim() || 'Fahrt';

function dauer(sekunden: number): string {
  const min = Math.round(sekunden / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}

/**
 * Der Reiseplan: die in den Fahrplantabellen gewählten Mitfahrten, nach Zeit geordnet, mit der Umsteigezeit dazwischen.
 * Ein Griff am rechten Rand holt ihn herein; ohne Mitfahrt gibt es beides nicht.
 */
export function Reiseplan() {
  const plan = useReiseplan();
  const [offen, setOffen] = useState(false);
  const [fahrt, setFahrt] = useState<Abschnitt | null>(null);
  const leer = plan.length === 0;
  useEffect(() => {
    if (leer) setOffen(false);
  }, [leer]);
  if (leer) return null;

  const halt = (a: Abschnitt, h: Planhalt) => (
    <>
      <span className={stil.zeit}>{formatZeit(h.zeit)}</span>
      <span className={stil.ort}>
        {h.bahnhoefe.length > 0 ? (
          <Link to={tafelPfad(h.bahnhoefe, a.datum)} onClick={() => setOffen(false)}>
            {h.name}
          </Link>
        ) : (
          h.name
        )}
        {h.steig && <span className={stil.steig}> Steig {h.steig}</span>}
      </span>
    </>
  );

  return (
    <>
      {fahrt && (
        <Fahrtfenster
          spalte={{ linie: fahrt.linie, zugnummer: fahrt.zugnummer, fahrten: fahrt.fahrten.map((id) => ({ id, tage: '' })), durchVon: null, durchNach: null }}
          inTabelle={new Set([fahrt.von.name, fahrt.nach.name])}
          tafelDatum={fahrt.datum}
          datum={fahrt.datum}
          onZu={() => setFahrt(null)}
        />
      )}
      <button type="button" className={offen ? `${stil.griff} ${stil.griffOffen}` : stil.griff} aria-expanded={offen} aria-controls="reiseplan" onClick={() => setOffen(!offen)}>
        Reiseplan <span className={stil.anzahl}>{plan.length}</span>
      </button>
      <aside id="reiseplan" aria-label="Reiseplan" className={offen ? `${stil.fenster} ${stil.offen}` : stil.fenster} hidden={!offen}>
        <div className={stil.kopf}>
          <h2>Reiseplan</h2>
          <button type="button" className={stil.zu} aria-label="Reiseplan schließen" onClick={() => setOffen(false)}>
            ×
          </button>
        </div>
        <ol className={stil.liste}>
          {plan.map((a, i) => {
            const davor = plan[i - 1];
            const wechsel = davor ? umstieg(davor, a) : null;
            const neuerTag = a.datum !== (davor ? davor.datum : undefined);
            return (
              <li key={`${a.datum}|${a.fahrten.join()}|${a.von.name}|${a.von.zeit}|${a.nach.name}`} data-abschnitt>
                {neuerTag && <p className={stil.tag}>{a.datum ? formatDatum(a.datum) : 'Ohne Datum'}</p>}
                {!neuerTag && wechsel !== null && (
                  <p className={wechsel < 0 ? `${stil.umstieg} ${stil.verpasst}` : stil.umstieg} data-umstieg>
                    {wechsel < 0 ? `Anschluss fährt ${dauer(-wechsel)} vor der Ankunft` : `Umstieg ${dauer(wechsel)}`}
                    {davor && davor.nach.name !== a.von.name && `, von ${davor.nach.name} nach ${a.von.name}`}
                  </p>
                )}
                <div className={stil.abschnitt}>
                  <div className={stil.zug}>
                    {a.fahrten.length > 0 ? (
                      <button type="button" className={stil.zugKnopf} aria-haspopup="dialog" aria-label={`Fahrt ${zugName(a)}, Einzelheiten`} onClick={() => setFahrt(a)}>
                        {zugName(a)}
                      </button>
                    ) : (
                      <span>{zugName(a)}</span>
                    )}
                    <span className={stil.dauer}>{dauer(a.nach.zeit - a.von.zeit)}</span>
                    <button type="button" className={stil.weg} aria-label={`${zugName(a)} ab ${a.von.name} entfernen`} onClick={() => entferneAbschnitt(a)}>
                      ×
                    </button>
                  </div>
                  <div className={stil.halte}>
                    {halt(a, a.von)}
                    {halt(a, a.nach)}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
        <button type="button" className={stil.leeren} onClick={leereReiseplan}>
          Reiseplan leeren
        </button>
      </aside>
    </>
  );
}
