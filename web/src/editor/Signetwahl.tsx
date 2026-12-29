import type { SignetWahl } from '@kursbuch/shared';
import { Kennzeichen } from '../komponenten/Kennzeichen';
import type { EditorKontext } from './kontext';
import { mehrdeutig, verkehrsmittelName } from './Kopfdaten';
import { gleicheLinie, setzeSignete, signetwahl } from './modell';
import { linienDer, signetVon, waehlbareLinien } from './signete';
import stil from './Editor.module.css';
import { HandbuchLink } from '../handbuch/HandbuchLink';

/** So viele Linien stehen höchstens zum Hinzufügen bereit. */
const VORSCHLAEGE_HOECHSTENS = 40;

/** Welche Signets die Tabelle in Titelleiste und Listen zeigt: die ihrer Linien oder eine eigene Auswahl mit Reihenfolge. */
export function Signetwahl({ k }: { k: EditorKontext }) {
  const wahl = signetwahl(k.vorlage);
  const eigene = linienDer(k.vorlage, k.auskunft);
  const bekannt = waehlbareLinien(k.vorlage, k.auskunft);
  const doppelt = mehrdeutig(bekannt);
  const zusatz = (s: SignetWahl) => {
    const l = bekannt.find((b) => gleicheLinie(b, s));
    return [s.unternehmen, l && doppelt(l) ? verkehrsmittelName(l) : ''].filter(Boolean).join(' · ');
  };
  const setze = (signete: SignetWahl[] | null) => k.aendere(setzeSignete(k.vorlage, signete));
  const tausche = (i: number, j: number) => {
    const neu = [...wahl!];
    [neu[i], neu[j]] = [neu[j]!, neu[i]!];
    setze(neu);
  };
  const weitere = wahl ? bekannt.filter((l) => !wahl.some((s) => gleicheLinie(s, l))) : [];

  return (
    <fieldset className={stil.gruppe}>
      <legend>
        Signets
        <HandbuchLink kapitel="signets" />
      </legend>
      <div className={stil.wahlzeile} role="radiogroup" aria-label="Wahl der Signets">
        <label>
          <input type="radio" name="signetmodus" checked={!wahl} onChange={() => setze(null)} /> wie die Linien der Tabelle
        </label>
        <label>
          <input type="radio" name="signetmodus" checked={!!wahl} onChange={() => !wahl && setze(eigene)} /> selbst wählen
        </label>
      </div>
      {wahl ? (
        <>
          <ol className={stil.marken} aria-label="Gewählte Signets">
            {wahl.map((s, i) => {
              const g = signetVon(s, bekannt);
              const name = `${s.name}${zusatz(s) ? ` (${zusatz(s)})` : ''}`;
              return (
                <li key={`${s.verkehrsmittel}|${s.name}|${s.unternehmen}`} className={stil.marke}>
                  <Kennzeichen name={g.name} farbe={g.farbe} textfarbe={g.textfarbe} form={g.form} rand={g.rand} verkehrsmittel={g.verkehrsmittel} klein />
                  {zusatz(s) && <span className={stil.leise}>{zusatz(s)}</span>}
                  <button
                    type="button"
                    className={stil.schalter}
                    aria-pressed={s.haupt === true}
                    aria-label={`Signet ${name} als Hauptlinie`}
                    title="Hauptlinie der Tabelle: Die Signets der übrigen Linien stehen kleiner. Bei genau einer Hauptlinie nennt die Zeile „Linie“ im Tabellenkopf nur die abweichenden Linien."
                    onClick={() => setze(wahl.map((w, j) => (j !== i ? w : s.haupt ? { name: w.name, verkehrsmittel: w.verkehrsmittel, unternehmen: w.unternehmen } : { ...w, haupt: true as const })))}
                  >
                    Hauptlinie
                  </button>
                  <button type="button" aria-label={`Signet ${name} nach vorn`} title="Nach vorn" disabled={i === 0} onClick={() => tausche(i, i - 1)}>
                    ◀
                  </button>
                  <button type="button" aria-label={`Signet ${name} nach hinten`} title="Nach hinten" disabled={i === wahl.length - 1} onClick={() => tausche(i, i + 1)}>
                    ▶
                  </button>
                  <button type="button" aria-label={`Signet ${name} entfernen`} onClick={() => setze(wahl.filter((_, j) => j !== i))}>
                    ×
                  </button>
                </li>
              );
            })}
            {wahl.length === 0 && <li className={stil.leise}>Kein Signet gewählt.</li>}
          </ol>
          {weitere.length > 0 && (
            <div className={stil.feld}>
              <span>Weitere Linien</span>
              <p className={stil.marken}>
                {weitere.slice(0, VORSCHLAEGE_HOECHSTENS).map((l) => (
                  <button
                    key={`${l.verkehrsmittel}|${l.name}|${l.unternehmen}`}
                    type="button"
                    className={stil.vorschlag}
                    aria-label={`Signet ${l.name}${zusatz(l) ? ` (${zusatz(l)})` : ''} hinzufügen`}
                    onClick={() => setze([...wahl, l])}
                  >
                    + <Kennzeichen name={l.name} farbe={l.farbe} textfarbe={l.textfarbe} form={l.form} rand={l.rand} verkehrsmittel={l.verkehrsmittel} klein />
                    {doppelt(l) && <span className={stil.leise}> {verkehrsmittelName(l)}</span>}
                  </button>
                ))}
              </p>
            </div>
          )}
          <p className={stil.leise}>Diese Signets stehen in der Titelleiste der Tabelle und in den Listen, in dieser Reihenfolge. Die Legende nennt weiterhin alle Linien, die fahren. Mit „Hauptlinie“ markierte Signets stehen groß, die übrigen kleiner; bei genau einer Hauptlinie nennt die Zeile „Linie“ im Tabellenkopf nur die abweichenden Linien.</p>
        </>
      ) : (
        <p className={stil.leise}>Die Tabelle einer Linie zeigt deren Signet, eine Familie oder Strecke die Signets aller ihrer Linien.</p>
      )}
    </fieldset>
  );
}
