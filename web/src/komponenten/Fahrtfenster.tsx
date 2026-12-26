import { useEffect, useRef, useState } from 'react';
import type { FahrtDetail, FahrtGueltigkeit, FahrtHalt, FahrtKette, TabellenSpalte } from '@kursbuch/shared';
import { Link } from 'react-router';
import { ladeFahrt } from '../api';
import { tafelPfad } from '../tafelPfad';
import { formatDatum, formatZeit } from '../zeit';
import stil from './Fahrtfenster.module.css';

interface Props {
  spalte: Pick<TabellenSpalte, 'linie' | 'zugnummer' | 'fahrten' | 'durchVon' | 'durchNach'>;
  /** Tag, an dem die Abfahrtstafeln der Halte aufgehen; ohne Angabe heute. */
  tafelDatum?: string | null;
  /** Tag, an dem die Fahrt angesehen wird (JJJJ-MM-TT): Durchbindungen stehen dann nur da, wenn sie an ihm gelten. */
  datum?: string | null;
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

const dauer = (sekunden: number) => `${Math.floor(sekunden / 3600)}:${String(Math.floor((sekunden % 3600) / 60)).padStart(2, '0')} h`;

/** „Mo-Fr; nicht 24.12. · 14.12.2026 bis 11.6.2027 · 98 Tage“; bei einem einzigen Verkehrstag nur dieser. */
function gueltigkeitText(g: FahrtGueltigkeit): string {
  if (g.anzahl === 1) return `nur am ${formatDatum(g.von)}`;
  return `${g.text} · ${formatDatum(g.von, false)} bis ${formatDatum(g.bis, false)} · ${g.anzahl} Tage`;
}

/** Angaben zur Fahrt als Ganzes: Unternehmen, Gültigkeit genau dieser Fahrt, Laufweg und Fahrzeit. */
function Angaben({ fahrt }: { fahrt: FahrtDetail }) {
  const erster = fahrt.halte[0];
  const letzter = fahrt.halte[fahrt.halte.length - 1];
  const start = erster ? (erster.ab ?? erster.an) : null;
  const ende = letzter ? (letzter.an ?? letzter.ab) : null;
  const zeilen: [string, string][] = [['Unternehmen', fahrt.unternehmen || 'nicht genannt']];
  if (fahrt.gattung) zeilen.push(['Gattung', fahrt.gattung]);
  if (fahrt.zugnummer) zeilen.push(['Zugnummer', fahrt.zugnummer]);
  if (fahrt.gueltigkeit) zeilen.push(['Verkehrt', gueltigkeitText(fahrt.gueltigkeit)]);
  if (erster && letzter && fahrt.halte.length > 1) {
    zeilen.push(['Laufweg', `${erster.name} – ${letzter.name}`]);
    if (start !== null && ende !== null) zeilen.push(['Fahrzeit', `${dauer(ende - start)} · ${fahrt.halte.length} Halte`]);
  }
  return (
    <table className={stil.angaben} aria-label="Angaben zur Fahrt">
      <tbody>
        {zeilen.map(([was, wert]) => (
          <tr key={was}>
            <th scope="row">{was}</th>
            <td>{wert}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Die Halte einer Fahrt als Zeilen: Halt, Ankunft, Abfahrt, Steig. Die Ankunft steht nur, wo sie etwas
 * sagt: bei Aufenthalt und am Ziel. `kopf` setzt eine durchgebundene Fahrt mit einer Zwischenüberschrift ab.
 */
function Halte({ halte, inTabelle, tafel, mitSteig, kopf, leise }: { halte: FahrtHalt[]; inTabelle: Set<string>; tafel: Tafelziel; mitSteig: boolean; kopf?: React.ReactNode; leise?: boolean }) {
  return (
    <tbody className={leise ? stil.glied : undefined}>
      {kopf && (
        <tr className={stil.gliedKopf}>
          <th colSpan={mitSteig ? 4 : 3} scope="rowgroup">
            {kopf}
          </th>
        </tr>
      )}
      {halte.map((h, hi) => {
        const letzter = hi === halte.length - 1;
        const halt = h.an !== null && h.ab !== null && hi > 0 && !letzter ? h.ab - h.an : 0;
        return (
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
            <td>{letzter && hi > 0 ? zeit(h.an ?? h.ab) : halt > 0 ? zeit(h.an) : ''}</td>
            <td>{letzter && hi > 0 ? '' : zeit(h.ab ?? h.an)}</td>
            {mitSteig && <td className={stil.neben}>{h.steig ?? ''}</td>}
          </tr>
        );
      })}
    </tbody>
  );
}

/**
 * Einzelheiten zu einer Spalte: Unternehmen und ganzer Laufweg der Fahrt, auch vor und hinter dem Ausschnitt der
 * Tabelle, dazu die Fahrten, als die das Fahrzeug vorher unterwegs war und danach weiterfährt (Durchbindung, auch
 * über mehrere Fahrten). Stehen hinter der Spalte mehrere Fahrten, die sich außerhalb der Tabelle unterscheiden, stehen sie nebeneinander.
 */
export function Fahrtfenster({ spalte, inTabelle, onZu, tafelDatum, datum }: Props) {
  const tafel: Tafelziel = { datum: tafelDatum, onZu };
  const [stand, setStand] = useState<Stand>({ art: 'laedt' });
  const zu = useRef<HTMLButtonElement | null>(null);
  const ids = spalte.fahrten.map((f) => f.id).join('\u0001');
  // Wie in der Tabelle: Halte ohne Ein- und Ausstieg stehen nur da, wenn dort „Betriebsfahrten anzeigen“ gewählt ist.
  // Aus der Adresse gelesen, nicht über den Router: Das Fenster steht auch dort, wo es keinen gibt.
  const betrieb = new URLSearchParams(window.location.search).get('betrieb') === '1';

  useEffect(() => {
    const abbruch = new AbortController();
    setStand({ art: 'laedt' });
    Promise.all(ids.split('\u0001').map((id) => ladeFahrt(id, abbruch.signal, datum, betrieb))).then(
      (fahrten) => setStand({ art: 'da', fahrten }),
      (fehler: unknown) => {
        if (!abbruch.signal.aborted) setStand({ art: 'fehler', meldung: fehler instanceof Error ? fehler.message : 'Die Fahrt konnte nicht geladen werden.' });
      },
    );
    return () => abbruch.abort();
  }, [ids, datum, betrieb]);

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
              const mitSteig = [f, ...ketten.flatMap((k) => [...k.davor, ...k.danach])].some((x) => x.halte.some((h) => h.steig));
              // Die Tage stehen nur dabei, wenn die Fahrt nicht immer oder nicht immer gleich durchgebunden ist.
              const tageDer = (k: FahrtKette) => (ketten.length > 1 || !k.immer ? (k.anzahl === 1 ? `nur am ${formatDatum(k.erster)}` : `an ${k.anzahl} Tagen, erstmals ${formatDatum(k.erster)}`) : null);
              const gliedKopf = (text: string, wann: string | null) => (
                <>
                  {text}
                  {wann && <span className={stil.gliedTage}> ({wann})</span>}
                </>
              );
              return (
                <section key={f.id} role="group" aria-label={tage || f.unternehmen || 'Fahrt'} className={stil.fahrt}>
                  {stand.fahrten.length > 1 && <p className={stil.tage}>{tage || 'an allen übrigen Tagen'}</p>}
                  <Angaben fahrt={f} />
                  <table className={stil.halte} aria-label="Laufweg">
                    <thead>
                      <tr>
                        <th scope="col">Halt</th>
                        <th scope="col">an</th>
                        <th scope="col">ab</th>
                        {mitSteig && <th scope="col">Steig</th>}
                      </tr>
                    </thead>
                    {ketten.map((k, ki) =>
                      k.davor.map((g) => (
                        <Halte key={`v${ki}|${g.id}`} halte={g.halte} kopf={gliedKopf(`kommt als ${name(g)} von ${g.halte[0]?.name ?? ''}`, tageDer(k))} leise inTabelle={inTabelle} tafel={tafel} mitSteig={mitSteig} />
                      )),
                    )}
                    <Halte halte={f.halte} kopf={ketten.length > 0 ? name(f) : undefined} inTabelle={inTabelle} tafel={tafel} mitSteig={mitSteig} />
                    {ketten.map((k, ki) =>
                      k.danach.map((g) => (
                        <Halte key={`n${ki}|${g.id}`} halte={g.halte} kopf={gliedKopf(`fährt weiter als ${name(g)} nach ${g.halte[g.halte.length - 1]?.name ?? ''}`, tageDer(k))} leise inTabelle={inTabelle} tafel={tafel} mitSteig={mitSteig} />
                      )),
                    )}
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
