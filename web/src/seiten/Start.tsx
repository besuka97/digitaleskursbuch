import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { GesamtSeite, LinienSeite, Uebersicht } from '@kursbuch/shared';
import { ApiFehler, ladeGesamt, ladeLinien, ladeUebersicht } from '../api';
import { Signete } from '../komponenten/Signete';
import { eigeneTitel } from '../editor/eigeneKennungen';
import { liesGruppierung, merkeGruppierung, type Gruppierung } from '../gruppierung';
import { GesamtListe } from '../komponenten/GesamtListe';
import { Hinweis } from '../komponenten/Hinweis';
import { Kopf } from '../komponenten/Kopf';
import { LinienListe } from '../komponenten/LinienListe';
import { landName, landPfad } from '../land';
import { useLand } from '../landwahl';
import { useSeitentitel } from '../seitentitel';
import { formatDatum } from '../zeit';
import stil from './Start.module.css';
import { VerkehrsmittelAbschnitt } from './VerkehrsmittelAbschnitt';

/** So viele Gesamttabellen zeigt die Suche der Startseite, der Rest steht auf der eigenen Seite. */
const GESAMT_IN_SUCHE = 6;
/** So viele eigene Tabellen nennt die Startseite, der Rest steht in deren Liste. */
const EIGENE_AUF_START = 12;
const EINGEKLAPPT_SCHLUESSEL = 'kursbuch.eingeklappt';
/** Der Abschnitt der eigenen Tabellen in der Liste der eingeklappten; daneben stehen dort die Verkehrsmittel. */
const EIGENE_ABSCHNITT = 'eigene';
/** So viele Streckentabellen nennt die Startseite, der Rest steht in deren Liste. */
const STRECKEN_AUF_START = 12;
const STRECKEN_ABSCHNITT = 'strecken';

function liesEingeklappt(): string[] {
  try {
    const wert: unknown = JSON.parse(localStorage.getItem(EINGEKLAPPT_SCHLUESSEL) ?? '[]');
    return Array.isArray(wert) ? wert.filter((w): w is string => typeof w === 'string') : [];
  } catch {
    return [];
  }
}

export function Start() {
  // Zahlen, Listen und Suche gelten für ein Land: das der Adresse (/l/<land>), sonst das gemerkte.
  const { land, bereit } = useLand();
  const wurzel = landPfad(land);
  useSeitentitel(land === undefined ? null : landName(land));
  // Der Suchtext kommt aus dem Suchfeld im gelben Band und steht in der Adresse.
  const [parameter] = useSearchParams();
  const suche = parameter.get('suche') ?? '';
  const [uebersicht, setUebersicht] = useState<Uebersicht | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [treffer, setTreffer] = useState<LinienSeite | null>(null);
  const [gesamtTreffer, setGesamtTreffer] = useState<GesamtSeite | null>(null);
  const [sucheLaeuft, setSucheLaeuft] = useState(false);
  // Eigene Tabellen dieses Geräts; gelesen wird nur der Speicher, der Editor bleibt ungeladen.
  const [eigene] = useState(() => eigeneTitel());

  useEffect(() => {
    setUebersicht(null);
    if (!bereit) return;
    ladeUebersicht(land).then(setUebersicht, (f) => setFehler(f instanceof ApiFehler ? f.meldung : 'Die Daten konnten nicht geladen werden.'));
  }, [land, bereit]);

  // Gegliedert wird nach System, auf Wunsch nach Unternehmen; die Wahl bleibt beim nächsten Besuch.
  const [gruppe, setGruppe] = useState<Gruppierung>(liesGruppierung);

  useEffect(() => {
    const text = suche.trim();
    if (text === '' || !bereit) {
      setTreffer(null);
      setGesamtTreffer(null);
      setSucheLaeuft(false);
      return;
    }
    setSucheLaeuft(true);
    const abbruch = new AbortController();
    const wecker = setTimeout(() => {
      Promise.all([ladeLinien({ land, suche: text, gruppe }, abbruch.signal), ladeGesamt({ land, art: 'strecke', suche: text }, abbruch.signal)]).then(
        ([s, g]) => {
          setTreffer(s);
          setGesamtTreffer(g);
          setSucheLaeuft(false);
        },
        (f) => {
          if (f instanceof ApiFehler) {
            setFehler(f.meldung);
            setSucheLaeuft(false);
          }
        },
      );
    }, 250);
    return () => {
      clearTimeout(wecker);
      abbruch.abort();
    };
  }, [suche, land, bereit, gruppe]);

  // Eingeklappte Verkehrsmittel bleiben es beim nächsten Besuch.
  const [eingeklappt, setEingeklappt] = useState<string[]>(liesEingeklappt);
  const eigeneOffen = !eingeklappt.includes(EIGENE_ABSCHNITT);
  // Streckentabellen: mehrere Linien vieler Systeme und Unternehmen, deshalb ein eigener Abschnitt vor den Linien.
  const streckenOffen = !eingeklappt.includes(STRECKEN_ABSCHNITT);
  const streckenAnzahl = uebersicht?.gesamt.strecken ?? 0;
  const [strecken, setStrecken] = useState<GesamtSeite | null>(null);
  useEffect(() => {
    if (streckenAnzahl === 0 || !streckenOffen) return;
    const abbruch = new AbortController();
    ladeGesamt({ land, art: 'strecke' }, abbruch.signal).then(setStrecken, () => {});
    return () => abbruch.abort();
  }, [land, streckenAnzahl, streckenOffen]);
  const waehleGruppe = (g: Gruppierung) => {
    setGruppe(g);
    merkeGruppierung(g);
  };
  const hatSysteme = (uebersicht?.systeme.length ?? 0) > 0;
  const schalte = (id: string) => {
    const neu = eingeklappt.includes(id) ? eingeklappt.filter((e) => e !== id) : [...eingeklappt, id];
    setEingeklappt(neu);
    try {
      localStorage.setItem(EINGEKLAPPT_SCHLUESSEL, JSON.stringify(neu));
    } catch {
      // ohne Speicher gilt es bis zum Neuladen
    }
  };

  const gliederung = hatSysteme && (
    <div className={stil.gliederung} role="group" aria-label="Gliederung der Linien">
      <span className={stil.zeilenTitel}>Linien</span>
      <button type="button" aria-pressed={gruppe === 'system'} onClick={() => waehleGruppe('system')}>
        nach System
      </button>
      <button type="button" aria-pressed={gruppe === 'unternehmen'} onClick={() => waehleGruppe('unternehmen')}>
        nach Unternehmen
      </button>
    </div>
  );

  return (
    <>
      <Kopf />
      <main className={stil.inhalt}>
        <h1 className={stil.unsichtbar}>Digitales Kursbuch{land === undefined ? '' : `, ${landName(land)}`}</h1>
        {fehler && <Hinweis titel={fehler} />}
        {suche.trim() !== '' ? (
          <section aria-live="polite">
            {gesamtTreffer && gesamtTreffer.eintraege.length > 0 && (
              <>
                <h2 className={stil.zwischen}>Strecken</h2>
                <GesamtListe eintraege={gesamtTreffer.eintraege.slice(0, GESAMT_IN_SUCHE)} />
                {gesamtTreffer.gesamt > GESAMT_IN_SUCHE && (
                  <p className={stil.alle}>
                    <Link to={`${wurzel}/gesamt?art=strecke&suche=${encodeURIComponent(suche.trim())}`}>Alle {gesamtTreffer.gesamt} Strecken anzeigen</Link>
                  </p>
                )}
              </>
            )}
            {treffer && treffer.linien.length > 0 && (
              <>
                <p className={stil.anzahl}>
                  {treffer.verschieden === 1 ? '1 Linie' : `${treffer.verschieden} Linien`}
                  {treffer.gesamt > treffer.linien.length && `, die ersten ${treffer.linien.length} Einträge werden angezeigt`}
                </p>
                {gliederung}
                <LinienListe linien={treffer.linien} mitUnternehmen={false} gruppiert firmaLink={(u) => `${wurzel}/u/${encodeURIComponent(u)}`} systemLink={(s) => `${wurzel}/s/${encodeURIComponent(s)}`} />
              </>
            )}
            {treffer && treffer.linien.length === 0 && (gesamtTreffer?.eintraege.length ?? 0) === 0 && !sucheLaeuft && (
              <Hinweis titel={`Keine Linie zu „${suche.trim()}“ gefunden.`}>
                <p>Prüfen Sie die Schreibweise oder suchen Sie nach einer Haltestelle an der Strecke.</p>
              </Hinweis>
            )}
          </section>
        ) : uebersicht && uebersicht.verkehrsmittel.length === 0 && uebersicht.gesamt.familien + uebersicht.gesamt.strecken === 0 ? (
          <Hinweis titel="Es sind noch keine Fahrplandaten geladen.">
            <p>
              Feeds lassen sich in der <Link to="/admin/import">Verwaltung unter „Import“</Link> laden.
            </p>
          </Hinweis>
        ) : (
          uebersicht && (
            <>
              {uebersicht.eigeneTabellen && (
                <section className={stil.abschnitt} aria-label="Eigene Tabellen">
                  <h2 className={stil.abschnittKopf}>
                    <Link to="/eigene" className={stil.vmLink}>
                      <span className={`${stil.vmFarbe} ${stil.eigeneFarbe}`} aria-hidden="true" />
                      <span className={stil.vmName}>Eigene Tabellen</span>
                    </Link>
                    <button type="button" aria-expanded={eigeneOffen} aria-label={`Eigene Tabellen ${eigeneOffen ? 'einklappen' : 'ausklappen'}`} onClick={() => schalte(EIGENE_ABSCHNITT)}>
                      <span className={stil.vmAnzahl}>{eigene.length === 0 ? 'nur auf diesem Gerät' : eigene.length === 1 ? '1 Tabelle' : `${eigene.length} Tabellen`}</span>
                      <span className={stil.pfeil} aria-hidden="true" />
                    </button>
                  </h2>
                  {eigeneOffen && (
                  <div className={stil.abschnittInhalt}>
                    {eigene.length === 0 ? (
                      <p className={stil.meldung}>Stellen Sie Halte und Linien selbst zu einer Tabelle zusammen; sie liegt nur in diesem Browser.</p>
                    ) : (
                      <ul className={stil.eigene}>
                        {eigene.slice(0, EIGENE_AUF_START).map((e) => (
                          <li key={e.id}>
                            <Link to={`/eigene/${encodeURIComponent(e.id)}`}>
                              {e.linien.length > 0 && <Signete linien={e.linien} max={5} />}
                              <span className={stil.eigeneTitel}>{e.titel}</span>
                              {e.ordner && <span className={stil.eigeneOrdner}>{e.ordner}</span>}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className={stil.eigeneFuss}>
                      <Link to="/eigene/neu">Neue Tabelle</Link>
                      {eigene.length > 0 && <Link to="/eigene">{eigene.length > EIGENE_AUF_START ? `Alle ${eigene.length} anzeigen` : 'Verwalten'}</Link>}
                    </p>
                  </div>
                  )}
                </section>
              )}
              {streckenAnzahl > 0 && (
                <section className={stil.abschnitt} aria-label="Strecken">
                  <h2 className={stil.abschnittKopf}>
                    <Link to={`${wurzel}/gesamt?art=strecke`} className={stil.vmLink}>
                      <span className={`${stil.vmFarbe} ${stil.eigeneFarbe}`} aria-hidden="true" />
                      <span className={stil.vmName}>Strecken</span>
                    </Link>
                    <button type="button" aria-expanded={streckenOffen} aria-label={`Strecken ${streckenOffen ? 'einklappen' : 'ausklappen'}`} onClick={() => schalte(STRECKEN_ABSCHNITT)}>
                      <span className={stil.vmAnzahl}>{streckenAnzahl === 1 ? '1 Tabelle' : `${streckenAnzahl} Tabellen`}</span>
                      <span className={stil.pfeil} aria-hidden="true" />
                    </button>
                  </h2>
                  {streckenOffen && strecken && (
                    <div className={stil.abschnittInhalt}>
                      <ul className={stil.eigene}>
                        {[...strecken.eintraege]
                          .sort((a, b) => a.titel.localeCompare(b.titel, 'de'))
                          .slice(0, STRECKEN_AUF_START)
                          .map((g) => (
                            <li key={g.id}>
                              <Link to={`/tabelle/${encodeURIComponent(g.id)}`}>
                                <Signete linien={g.linien} max={5} />
                                <span className={stil.eigeneTitel}>{g.titel.replace(' → ', ' – ')}</span>
                              </Link>
                            </li>
                          ))}
                      </ul>
                      {strecken.gesamt > STRECKEN_AUF_START && (
                        <p className={stil.eigeneFuss}>
                          <Link to={`${wurzel}/gesamt?art=strecke`}>Alle {strecken.gesamt} anzeigen</Link>
                        </p>
                      )}
                    </div>
                  )}
                </section>
              )}
              {gliederung}
              {uebersicht.verkehrsmittel.map((v) => (
                <VerkehrsmittelAbschnitt key={`${land ?? ''}|${v.id}|${gruppe}`} land={land} vm={v} gruppe={gruppe} offen={!eingeklappt.includes(v.id)} onUmschalten={() => schalte(v.id)} />
              ))}
              {uebersicht.verkehrsmittel.length === 0 && (
                <Hinweis titel="Es sind noch keine Fahrplantabellen eingerichtet." />
              )}
              <p className={stil.stand}>
                Fahrplandaten gültig vom {formatDatum(uebersicht.feed.von, false)} bis {formatDatum(uebersicht.feed.bis, false)}.{' '}
                <Link to="/lizenzen">Datenquellen und Lizenzen</Link> · <Link to="/impressum">Impressum und Datenschutz</Link>
              </p>
            </>
          )
        )}
      </main>
    </>
  );
}
