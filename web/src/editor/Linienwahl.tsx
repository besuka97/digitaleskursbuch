import { useEffect, useState } from 'react';
import type { EditorLinie } from '@kursbuch/shared';
import { Kennzeichen } from '../komponenten/Kennzeichen';
import { Auswahl } from './Auswahl';
import { sucheLinien } from './editorApi';
import type { EditorKontext } from './kontext';
import { linienOption, linienOptionen, mehrdeutig, verkehrsmittelName } from './Kopfdaten';
import { istNurSchneller, linienwahl, nurSchnellerRouten, schnellerToleranz, setzeFilter, setzeLinien, setzeNurSchneller, setzeSchnellerToleranz } from './modell';
import stil from './Editor.module.css';

/** Verkehrsmittel-Typen des GTFS, die der Filter nach Namen einschränken kann. */
export const TYPEN: [string, string][] = [
  ['0', 'Straßenbahn'], ['1', 'U-Bahn'], ['2', 'Eisenbahn'], ['3', 'Bus'], ['4', 'Fähre'], ['5', 'Kabelbahn'], ['6', 'Seilbahn'], ['7', 'Standseilbahn'], ['11', 'Obus'],
];

const gleicheLinie = (a: EditorLinie, b: EditorLinie) => a.name === b.name && a.verkehrsmittel === b.verkehrsmittel && a.unternehmen === b.unternehmen;
export const ausText = (t: string) => t.split(',').map((s) => s.trim()).filter(Boolean);

/** Welche Linien in die Tabelle gehören: bestimmte Linien oder ein Filter nach Liniennamen. */
export function Linienwahl({ k }: { k: EditorKontext }) {
  const wahl = linienwahl(k.vorlage);
  // Die gewählten Linien kommen aus der Auskunft; zwischen zwei Auskünften gilt, was hier zuletzt gewählt wurde.
  const [gewaehlt, setGewaehlt] = useState<EditorLinie[]>([]);
  useEffect(() => {
    if (k.auskunft) setGewaehlt(k.auskunft.gewaehlt.linien);
  }, [k.auskunft]);
  // Textfelder behalten, was getippt wird (auch ein Komma am Ende), bis die Vorlage von außen wechselt.
  const [nur, setNur] = useState(wahl.filter.primary.join(', '));
  const [ausschluss, setAusschluss] = useState(wahl.filter.exclude.join(', '));
  const vonAussen = `${wahl.filter.primary.join(',')}|${wahl.filter.exclude.join(',')}`;
  useEffect(() => {
    if (ausText(nur).join(',') !== wahl.filter.primary.join(',')) setNur(wahl.filter.primary.join(', '));
    if (ausText(ausschluss).join(',') !== wahl.filter.exclude.join(',')) setAusschluss(wahl.filter.exclude.join(', '));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vonAussen]);

  /** `ohneFehlende`: auch die Routen und Namen streichen, die der Fahrplan nicht kennt. */
  const setze = (linien: EditorLinie[], ohneFehlende = false) => {
    setGewaehlt(linien);
    k.aendere(setzeLinien(k.vorlage, linien, ohneFehlende ? undefined : gewaehlt));
  };
  const fuegeZu = (l: EditorLinie) => !gewaehlt.some((g) => gleicheLinie(g, l)) && setze([...gewaehlt, l]);
  const amWeg = (k.auskunft?.amWeg ?? []).filter((l) => !gewaehlt.some((g) => gleicheLinie(g, l)));
  const fehlend = k.auskunft?.gewaehlt.fehlend ?? 0;
  // Gewählte und vorgeschlagene Linien stehen nebeneinander: Über beide hinweg zählt, was sich deckt.
  const doppelt = mehrdeutig([...gewaehlt, ...amWeg]);
  const zusatz = (l: EditorLinie) => [l.unternehmen, doppelt(l) ? verkehrsmittelName(l) : ''].filter(Boolean).join(' · ');
  const filter = (teil: Partial<typeof wahl.filter>, gruppe?: string) => k.aendere(setzeFilter(k.vorlage, { ...wahl.filter, ...teil }), gruppe);
  const weitereTypen = wahl.filter.routeTypes.filter((t) => !TYPEN.some(([nr]) => nr === t));

  return (
    <fieldset className={stil.gruppe}>
      <legend>Linien</legend>
      <div className={stil.wahlzeile} role="radiogroup" aria-label="Art der Linienwahl">
        <label>
          <input type="radio" name="linienmodus" checked={wahl.modus === 'bestimmte'} onChange={() => setze(gewaehlt)} /> bestimmte Linien
        </label>
        <label>
          <input type="radio" name="linienmodus" checked={wahl.modus === 'namen'} onChange={() => filter({})} /> nach Liniennamen
        </label>
      </div>

      {wahl.modus === 'bestimmte' ? (
        <>
          <p className={stil.marken}>
            {gewaehlt.map((l) => (
              <span key={linienOption(l).schluessel} className={stil.marke}>
                <Kennzeichen name={l.name} farbe={l.farbe} textfarbe={l.textfarbe} form={l.form} rand={l.rand} verkehrsmittel={l.verkehrsmittel} klein />
                {zusatz(l) && <span className={stil.leise}>{zusatz(l)}</span>}
                <button
                  type="button"
                  className={stil.schalter}
                  aria-pressed={istNurSchneller(k.vorlage, l)}
                  aria-label={`Linie ${l.name}${doppelt(l) ? ` (${verkehrsmittelName(l)})` : ''} nur zeigen, wo sie schneller ist`}
                  title="Nur dort zeigen, wo sie schneller ist als die anderen Linien der Tabelle"
                  onClick={() => k.aendere(setzeNurSchneller(k.vorlage, l, !istNurSchneller(k.vorlage, l)))}
                >
                  nur wo schneller
                </button>
                <button type="button" aria-label={`Linie ${l.name}${doppelt(l) ? ` (${verkehrsmittelName(l)})` : ''} entfernen`} onClick={() => setze(gewaehlt.filter((g) => g !== l))}>
                  ×
                </button>
              </span>
            ))}
            {gewaehlt.length === 0 && <span className={stil.leise}>Noch keine Linie gewählt.</span>}
          </p>
          {nurSchnellerRouten(k.vorlage).length > 0 && (
            <label className={stil.feld}>
              <span>Toleranz für „nur wo schneller“ in Minuten: So viel früher darf ein anderer Zug abfahren und so viel später ankommen und gilt doch als gleich schnell</span>
              <input
                type="number"
                min={0}
                max={120}
                value={schnellerToleranz(k.vorlage)}
                onChange={(e) => e.target.value !== '' && k.aendere(setzeSchnellerToleranz(k.vorlage, Number(e.target.value)), 'schnellertoleranz')}
              />
            </label>
          )}
          {fehlend > 0 && (
            <p className={stil.warnung}>
              {fehlend === 1 ? 'Eine gewählte Route' : `${fehlend} gewählte Routen`} gibt es im Fahrplan nicht mehr.{' '}
              <button
                type="button"
                className={stil.textknopf}
                onClick={() => {
                  // Gleichnamige Linien am Weg treten an die Stelle der alten Routen.
                  const namen = new Set(wahl.filter.primary);
                  setze([...gewaehlt, ...amWeg.filter((l) => namen.has(l.name))], true);
                }}
              >
                Linien neu zuordnen
              </button>
            </p>
          )}
          {amWeg.length > 0 && (
            <div className={stil.feld}>
              <span>Linien an den Halten der Vorlage</span>
              <p className={stil.marken}>
                {amWeg.slice(0, 40).map((l) => (
                  <button key={linienOption(l).schluessel} type="button" className={stil.vorschlag} aria-label={`Linie ${l.name} ${zusatz(l)} hinzufügen`} onClick={() => fuegeZu(l)}>
                    + <Kennzeichen name={l.name} farbe={l.farbe} textfarbe={l.textfarbe} form={l.form} rand={l.rand} verkehrsmittel={l.verkehrsmittel} klein />
                    {doppelt(l) && <span className={stil.leise}> {verkehrsmittelName(l)}</span>}
                  </button>
                ))}
              </p>
            </div>
          )}
          <Auswahl
            name="Andere Linie hinzufügen"
            platzhalter="Andere Linie suchen …"
            abZeichen={1}
            suche={async (text, signal) => linienOptionen(await sucheLinien(text, signal))}
            onWahl={fuegeZu}
          />
        </>
      ) : (
        <>
          <div className={stil.wahlzeile} role="radiogroup" aria-label="Wirkung des Filters">
            <label>
              <input type="radio" name="filtermodus" checked={wahl.filter.mode === 'positive'} onChange={() => filter({ mode: 'positive' })} /> nur diese Linien
            </label>
            <label>
              <input type="radio" name="filtermodus" checked={wahl.filter.mode === 'negative'} onChange={() => filter({ mode: 'negative' })} /> alle außer diesen
            </label>
          </div>
          <label className={stil.feld}>
            <span>Liniennamen, mit Komma getrennt</span>
            <input
              type="text"
              value={nur}
              placeholder="z. B. S1, S11"
              onChange={(e) => {
                setNur(e.target.value);
                filter({ primary: ausText(e.target.value) }, 'liniennamen');
              }}
            />
          </label>
          <label className={stil.feld}>
            <span>Immer ausschließen</span>
            <input
              type="text"
              value={ausschluss}
              placeholder="z. B. SEV"
              onChange={(e) => {
                setAusschluss(e.target.value);
                filter({ exclude: ausText(e.target.value) }, 'ausschluss');
              }}
            />
          </label>
          <div className={stil.feld} role="group" aria-label="Verkehrsmittel">
            <span>Nur diese Verkehrsmittel (nichts gewählt = alle)</span>
            <p className={stil.wahlzeile}>
              {[...TYPEN, ...weitereTypen.map((t): [string, string] => [t, `Typ ${t}`])].map(([nr, name]) => (
                <label key={nr}>
                  <input
                    type="checkbox"
                    checked={wahl.filter.routeTypes.includes(nr)}
                    onChange={(e) => filter({ routeTypes: e.target.checked ? [...wahl.filter.routeTypes, nr] : wahl.filter.routeTypes.filter((t) => t !== nr) })}
                  />{' '}
                  {name}
                </label>
              ))}
            </p>
          </div>
          <p className={stil.leise}>In die Tabelle kommen nur Linien, die mindestens einen Halt der Vorlage bedienen.</p>
        </>
      )}
    </fieldset>
  );
}
