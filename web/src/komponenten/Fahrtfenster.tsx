import { useEffect, useRef, useState } from 'react';
import type { FahrtDetail, FahrtGlied, FahrtHalt, FahrtKette, TabellenSpalte } from '@kursbuch/shared';
import { Link } from 'react-router';
import { ladeFahrt } from '../api';
import { tafelPfad } from '../tafelPfad';
import { formatDatum, formatZeit } from '../zeit';
import stil from './Fahrtfenster.module.css';

interface Props {
  spalte: Pick<TabellenSpalte, 'linie' | 'zugnummer' | 'fahrten' | 'durchVon' | 'durchNach'>;
  /** Tag, an dem die Abfahrtstafeln der Halte aufgehen; ohne Angabe heute. */
  tafelDatum?: string | null;
  /** Namen der Zeilen der Tabelle: Diese Halte sind im Laufweg hervorgehoben. */
  inTabelle: Set<string>;
  onZu: () => void;
}

type Stand = { art: 'laedt' } | { art: 'fehler'; meldung: string } | { art: 'da'; fahrten: FahrtDetail[] };

const VERBOT = ['', 'nur Ausstieg', 'nur Einstieg', 'kein Ein- und Ausstieg'];

const zeit = (t: number | null) => (t === null ? '' : formatZeit(t));
const name = (f: { linie: string; zugnummer: string | null }) => `${f.linie}${f.zugnummer ? ` ${f.zugnummer}` : ''}`.trim() || 'Fahrt';

/** Wohin die Haltenamen führen: zur Abfahrtstafel an diesem Tag; das Fenster schließt sich dabei. */
interface Tafelziel { datum?: string | null; onZu: () => void }

/** Laufweg einer Fahrt: Halt, Ankunft (nur bei Aufenthalt), Abfahrt, Steig. */
function Haltetabelle({ halte, inTabelle, tafel }: { halte: FahrtHalt[]; inTabelle: Set<string>; tafel: Tafelziel }) {
  const mitSteig = halte.some((h) => h.steig);
  return (
    <table className={stil.halte}>
      <tbody>
        {halte.map((h, hi) => (
          <tr key={hi} className={inTabelle.has(h.name) ? stil.inTabelle : undefined}>
            <th scope="row">
              {h.bahnhof ? (
                <Link to={tafelPfad([h.bahnhof], tafel.datum)} onClick={tafel.onZu} title={`Abfahrtstafel ${h.name}`}>
                  {h.name}
                </Link>
              ) : (
                h.name
              )}
              {h.verbot > 0 && <span className={stil.verbot}> {VERBOT[h.verbot]}</span>}
            </th>
            <td>{hi > 0 && h.an !== h.ab ? zeit(h.an) : ''}</td>
            <td>{zeit(hi === halte.length - 1 ? (h.an ?? h.ab) : (h.ab ?? h.an))}</td>
            {mitSteig && <td className={stil.steig}>{h.steig ?? ''}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Eine durchgebundene Fahrt davor oder danach: Hinweis, woher oder wohin, und ihr Laufweg. */
function Glied({ glied, kopf, tage, inTabelle, tafel }: { glied: FahrtGlied; kopf: string; tage: string | null; inTabelle: Set<string>; tafel: Tafelziel }) {
  return (
    <div role="group" aria-label={kopf} className={stil.glied}>
      <p className={stil.gliedKopf}>
        {kopf}
        {tage && <span className={stil.gliedTage}> ({tage})</span>}
      </p>
      <Haltetabelle halte={glied.halte} inTabelle={inTabelle} tafel={tafel} />
    </div>
  );
}

/**
 * Einzelheiten zu einer Spalte: Unternehmen und ganzer Laufweg der Fahrt, auch vor und hinter dem Ausschnitt der
 * Tabelle, dazu die Fahrten, als die das Fahrzeug vorher unterwegs war und danach weiterfährt (Durchbindung, auch
 * über mehrere Fahrten). Stehen hinter der Spalte mehrere Fahrten, die sich außerhalb der Tabelle unterscheiden, stehen sie nebeneinander.
 */
export function Fahrtfenster({ spalte, inTabelle, onZu, tafelDatum }: Props) {
  const tafel: Tafelziel = { datum: tafelDatum, onZu };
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
              const tage = spalte.fahrten[i]?.tage;
              const ketten = f.ketten ?? [];
              // Die Tage stehen nur dabei, wenn die Fahrt nicht immer oder nicht immer gleich durchgebunden ist.
              const tageDer = (k: FahrtKette) => (ketten.length > 1 || !k.immer ? (k.anzahl === 1 ? `nur am ${formatDatum(k.erster)}` : `an ${k.anzahl} Tagen, erstmals ${formatDatum(k.erster)}`) : null);
              return (
                <section key={f.id} role="group" aria-label={tage || f.unternehmen || 'Fahrt'} className={stil.fahrt}>
                  {stand.fahrten.length > 1 && <p className={stil.tage}>{tage || 'an allen übrigen Tagen'}</p>}
                  <p className={stil.unternehmen}>{f.unternehmen || 'Unternehmen nicht genannt'}</p>
                  {ketten.map((k, ki) =>
                    k.davor.map((g) => (
                      <Glied key={`v${ki}|${g.id}`} glied={g} kopf={`kommt als ${name(g)} von ${g.halte[0]?.name ?? ''}`} tage={tageDer(k)} inTabelle={inTabelle} tafel={tafel} />
                    )),
                  )}
                  {ketten.length > 0 && <p className={stil.gliedKopf}>{name(f)}</p>}
                  <Haltetabelle halte={f.halte} inTabelle={inTabelle} tafel={tafel} />
                  {ketten.map((k, ki) =>
                    k.danach.map((g) => (
                      <Glied key={`n${ki}|${g.id}`} glied={g} kopf={`fährt weiter als ${name(g)} nach ${g.halte[g.halte.length - 1]?.name ?? ''}`} tage={tageDer(k)} inTabelle={inTabelle} tafel={tafel} />
                    )),
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
