import { ohneFernverkehr, setzeOhneFernverkehr } from '../fernverkehr';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { VERKEHRSMITTEL, type Abfahrtstafel, type TafelFahrt } from '@kursbuch/shared';
import { ladeTafel } from '../api';
import { Belegung, BELEGUNG_NORMAL, BELEGUNG_STUFEN, rasterSchritt } from '../komponenten/Belegung';
import { FehlerMelden } from '../komponenten/FehlerMelden';
import { Fahrtfenster } from '../komponenten/Fahrtfenster';
import { Kennzeichen } from '../komponenten/Kennzeichen';
import { Kopf } from '../komponenten/Kopf';
import { useSeitentitel } from '../seitentitel';
import { formatZeit, jetztSekunden } from '../zeit';
import stil from './Tafel.module.css';

function heute(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function verschoben(datum: string, tage: number): string {
  const d = new Date(`${datum}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
}

const tagLang = (datum: string) => new Date(`${datum}T12:00:00Z`).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** Abstand der Rasterlinien in Worten. */
const rasterText = (sekunden: number) => (sekunden < 60 ? `${sekunden} s` : sekunden < 3600 ? `${sekunden / 60} min` : '1 h');
const steigName = (steig: string) => (steig === '' ? 'ohne Angabe' : steig);

/**
 * Abfahrtstafel einer Station. In der Mitte der Steig; rechts davon Abfahrt, Linie und Ziel, links gespiegelt
 * Ankunft, Linie und Herkunft. Fahrten, die hier enden, haben nur die linke Seite, beginnende nur die rechte.
 */
export function Tafel() {
  const [parameter, setParameter] = useSearchParams();
  const halte = parameter.get('halte') ?? '';
  const datum = /^\d{4}-\d{2}-\d{2}$/.test(parameter.get('datum') ?? '') ? parameter.get('datum')! : heute();
  const nachRichtung = parameter.get('ordnung') === 'richtung';
  /** Belegung der Steige als Bild statt der Liste; Zeitachse und Maßstab stehen mit in der Adresse. */
  const belegung = parameter.get('ansicht') === 'belegung';
  const waagrecht = parameter.get('achse') === 'rechts';
  const stufeRoh = Number(parameter.get('stufe') ?? BELEGUNG_NORMAL);
  const stufe = Number.isInteger(stufeRoh) && stufeRoh >= 0 && stufeRoh < BELEGUNG_STUFEN.length ? stufeRoh : BELEGUNG_NORMAL;
  // Abgewählte Steige stehen in der Adresse; ohne Angabe sind alle dabei.
  const ohne = useMemo(() => new Set(parameter.getAll('ohne')), [parameter]);
  /** Abgewählte Kategorien (Verkehrsmittel). */
  // Nur Nahverkehr gilt auf dem Gerät überall (`ohneFernverkehr`): Die Kategorie Fernverkehr schaltet hier dieselbe Wahl.
  const [ohneFern, setOhneFern] = useState(ohneFernverkehr);
  const ohneArt = useMemo(() => new Set([...parameter.getAll('ohneart'), ...(ohneFern ? ['fernverkehr'] : [])]), [parameter, ohneFern]);

  const [stand, setStand] = useState<{ schluessel: string; tafel?: Abfahrtstafel; fehler?: string } | null>(null);
  const schluessel = `${halte}|${datum}`;
  useEffect(() => {
    const abbruch = new AbortController();
    ladeTafel(halte, datum, abbruch.signal).then(
      (tafel) => setStand({ schluessel, tafel }),
      (e: unknown) => !abbruch.signal.aborted && setStand({ schluessel, fehler: e instanceof Error ? e.message : 'Die Abfahrtstafel ließ sich nicht laden.' }),
    );
    return () => abbruch.abort();
  }, [halte, datum, schluessel]);
  const tafel = stand?.tafel;
  /** Geöffnete Einzelheiten einer Fahrt. */
  const [offen, setOffen] = useState<TafelFahrt | null>(null);
  const eigeneNamen = useMemo(() => new Set(tafel ? [tafel.name] : []), [tafel]);
  const laedt = stand?.schluessel !== schluessel;
  useSeitentitel(tafel ? `Abfahrten ${tafel.name}` : 'Abfahrten');

  const setze = (aendere: (p: URLSearchParams) => void) => {
    const p = new URLSearchParams(parameter);
    aendere(p);
    setParameter(p, { replace: true });
  };
  const setzeDatum = (neu: string) => setze((p) => p.set('datum', neu));
  const schalte = (name: 'ohne' | 'ohneart', wert: string, an: boolean) =>
    setze((p) => {
      const rest = p.getAll(name).filter((s) => s !== wert);
      p.delete(name);
      for (const s of an ? rest : [...rest, wert]) p.append(name, s);
    });
  const setzeStufe = (neu: number) => setze((p) => (neu === BELEGUNG_NORMAL ? p.delete('stufe') : p.set('stufe', String(neu))));
  const mitArt = useCallback((f: TafelFahrt) => !ohneArt.has(tafel!.linien[f.linieNr]!.verkehrsmittel), [tafel, ohneArt]);
  const gezeigteSteige = useMemo(() => (tafel ? tafel.steige.filter((s) => !ohne.has(s)) : []), [tafel, ohne]);
  /** Die Kategorien der Fahrten dieses Tags, in der Reihenfolge des Kursbuchs. */
  const arten = useMemo(() => {
    if (!tafel) return [];
    const da = new Set(tafel.fahrten.map((f) => tafel.linien[f.linieNr]!.verkehrsmittel));
    return VERKEHRSMITTEL.filter((v) => da.has(v.id));
  }, [tafel]);

  const gruppen = useMemo(() => {
    if (!tafel) return [];
    const sichtbar = tafel.fahrten.filter((f) => !ohne.has(f.steig ?? '') && !ohneArt.has(tafel.linien[f.linieNr]!.verkehrsmittel));
    if (!nachRichtung) return [{ titel: null as string | null, fahrten: sichtbar }];
    const liste = tafel.richtungen.map((name, nr) => ({ titel: `Richtung ${name}`, fahrten: sichtbar.filter((f) => f.richtung === nr) }));
    liste.push({ titel: 'Endet hier', fahrten: sichtbar.filter((f) => f.richtung === null) });
    return liste.filter((g) => g.fahrten.length > 0);
  }, [tafel, ohne, ohneArt, nachRichtung]);

  /** Links steht die Zugnummer vor dem Signet: Beide Hälften laufen gespiegelt auf den Steig zu. */
  const linie = (f: TafelFahrt, links = false) => {
    const l = tafel!.linien[f.linieNr]!;
    return (
      <button type="button" className={stil.linie} aria-haspopup="dialog" aria-label={`Fahrt ${l.name}${f.zugnummer ? ` ${f.zugnummer}` : ''}, Einzelheiten`} onClick={() => setOffen(f)}>
        {links && f.zugnummer && <span className={stil.zugnummer}>{f.zugnummer}</span>}
        <Kennzeichen name={l.name} farbe={l.farbe} textfarbe={l.textfarbe} verkehrsmittel={l.verkehrsmittel} form={l.form} rand={l.rand} klein />
        {!links && f.zugnummer && <span className={stil.zugnummer}>{f.zugnummer}</span>}
      </button>
    );
  };

  return (
    <>
      <Kopf />
      {offen && tafel && (
        <Fahrtfenster
          spalte={{ linie: tafel.linien[offen.linieNr]!.name, zugnummer: offen.zugnummer, fahrten: [{ id: offen.id, tage: '' }], durchVon: null, durchNach: null }}
          inTabelle={eigeneNamen}
          tafelDatum={datum}
          onZu={() => setOffen(null)}
        />
      )}
      <main className={belegung ? `${stil.inhalt} ${stil.breit}` : stil.inhalt}>
        <h1 className={stil.titel}>{tafel ? tafel.name : 'Abfahrtstafel'}</h1>
        <div className={stil.steuerung}>
          <div className={stil.tag}>
            <button type="button" onClick={() => setzeDatum(verschoben(datum, -1))} aria-label="Tag davor">
              ‹
            </button>
            <label>
              <span className={stil.unsichtbar}>Datum</span>
              <input type="date" value={datum} onChange={(e) => e.target.value && setzeDatum(e.target.value)} />
            </label>
            <button type="button" onClick={() => setzeDatum(verschoben(datum, 1))} aria-label="Tag danach">
              ›
            </button>
            <span className={stil.tagText}>{tagLang(datum)}</span>
          </div>
          <div className={stil.ordnung} role="group" aria-label="Ansicht">
            <button type="button" aria-pressed={!belegung} onClick={() => setze((p) => p.delete('ansicht'))}>
              Liste
            </button>
            <button type="button" aria-pressed={belegung} onClick={() => setze((p) => p.set('ansicht', 'belegung'))}>
              Belegung
            </button>
          </div>
          {belegung ? (
            <>
              <div className={stil.ordnung} role="group" aria-label="Lauf der Zeit">
                <button type="button" aria-pressed={!waagrecht} onClick={() => setze((p) => p.delete('achse'))}>
                  Zeit nach unten
                </button>
                <button type="button" aria-pressed={waagrecht} onClick={() => setze((p) => p.set('achse', 'rechts'))}>
                  Zeit nach rechts
                </button>
              </div>
              <div className={stil.ordnung} role="group" aria-label="Maßstab der Zeit">
                <button type="button" onClick={() => setzeStufe(stufe - 1)} disabled={stufe === 0} aria-label="Zeit kleiner">
                  −
                </button>
                <button type="button" onClick={() => setzeStufe(BELEGUNG_NORMAL)} disabled={stufe === BELEGUNG_NORMAL} aria-label="Zeit auf normale Größe">
                  Raster {rasterText(rasterSchritt(BELEGUNG_STUFEN[stufe]!))}
                </button>
                <button type="button" onClick={() => setzeStufe(stufe + 1)} disabled={stufe === BELEGUNG_STUFEN.length - 1} aria-label="Zeit größer">
                  +
                </button>
              </div>
            </>
          ) : (
            <div className={stil.ordnung} role="group" aria-label="Ordnung der Fahrten">
              <button type="button" aria-pressed={!nachRichtung} onClick={() => setze((p) => p.delete('ordnung'))}>
                Nach Zeit
              </button>
              <button type="button" aria-pressed={nachRichtung} onClick={() => setze((p) => p.set('ordnung', 'richtung'))}>
                Nach Richtung
              </button>
            </div>
          )}
          {arten.length > 1 && (
            <fieldset className={stil.steige}>
              <legend>Kategorien</legend>
              {arten.map((v) => (
                <label key={v.id}>
                  <input type="checkbox" checked={!ohneArt.has(v.id)} onChange={(e) => {
                      if (v.id === 'fernverkehr') {
                        setzeOhneFernverkehr(!e.target.checked);
                        setOhneFern(!e.target.checked);
                      }
                      schalte('ohneart', v.id, e.target.checked || v.id === 'fernverkehr');
                    }}
                  />
                  {v.name}
                </label>
              ))}
            </fieldset>
          )}
          {tafel && tafel.steige.length > 1 && (
            <fieldset className={stil.steige}>
              <legend>Steige</legend>
              {tafel.steige.map((s) => (
                <label key={s}>
                  <input type="checkbox" checked={!ohne.has(s)} onChange={(e) => schalte('ohne', s, e.target.checked)} />
                  {steigName(s)}
                </label>
              ))}
            </fieldset>
          )}
        </div>

        {stand?.fehler && !laedt && <p className={stil.meldung}>{stand.fehler}</p>}
        {!stand && <p className={stil.meldung}>Die Abfahrtstafel wird geladen …</p>}
        {tafel && gruppen.length === 0 && <p className={stil.meldung}>{tafel.fahrten.length === 0 ? 'An diesem Tag hält hier keine Fahrt.' : 'Zu dieser Auswahl hält hier keine Fahrt.'}</p>}
        {tafel && belegung && gruppen.length > 0 && (
          <div className={laedt ? stil.alt : undefined}>
            <Belegung
              key={tafel.datum}
              tafel={tafel}
              sichtbar={mitArt}
              steige={gezeigteSteige}
              zeitachse={waagrecht ? 'waagrecht' : 'senkrecht'}
              pixelJeMinute={BELEGUNG_STUFEN[stufe]!}
              startZeit={tafel.datum === heute() ? jetztSekunden() : null}
              onFahrt={setOffen}
            />
          </div>
        )}
        {tafel &&
          !belegung &&
          gruppen.map((g) => (
            <section key={g.titel ?? 'alle'} className={laedt ? stil.alt : undefined} aria-label={g.titel ?? 'Alle Fahrten'}>
              {g.titel && <h2 className={stil.richtung}>{g.titel}</h2>}
              <table className={stil.tafel}>
                <thead>
                  <tr>
                    <th scope="col" className={stil.ort}>
                      von
                    </th>
                    <th scope="col">Linie</th>
                    <th scope="col">an</th>
                    <th scope="col" className={stil.steig}>
                      Steig
                    </th>
                    <th scope="col">ab</th>
                    <th scope="col">Linie</th>
                    <th scope="col" className={stil.ort}>
                      nach
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {g.fahrten.map((f, i) => (
                    <tr key={`${f.id}|${f.an}|${f.ab}|${i}`} data-fahrt={f.id}>
                      <td className={`${stil.ort} ${stil.links}`}>{f.an !== null && f.von}</td>
                      <td className={stil.links}>{f.an !== null && linie(f, true)}</td>
                      <td className={`${stil.zeit} ${stil.links}`} data-an>
                        {f.an !== null && formatZeit(f.an)}
                      </td>
                      <td className={stil.steig}>{f.steig}</td>
                      <td className={stil.zeit} data-ab>
                        {f.ab !== null && formatZeit(f.ab)}
                      </td>
                      <td>{f.ab !== null && linie(f)}</td>
                      <td className={stil.ort}>{f.ab !== null && f.nach}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
        <p className={stil.zurueck}>
          <Link to="/">← Startseite</Link> <FehlerMelden className={stil.melden} />
        </p>
      </main>
    </>
  );
}
