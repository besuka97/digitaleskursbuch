import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { GesamtSeite, LinienSeite, Uebersicht } from '@kursbuch/shared';
import { ApiFehler, ladeGesamt, ladeLinien, ladeUebersicht } from '../api';
import { eigeneTitel } from '../editor/eigeneKennungen';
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
const EIGENE_AUF_START = 5;
const EINGEKLAPPT_SCHLUESSEL = 'kursbuch.eingeklappt';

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
      Promise.all([ladeLinien({ land, suche: text }, abbruch.signal), ladeGesamt({ land, suche: text }, abbruch.signal)]).then(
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
  }, [suche, land, bereit]);

  const mehrereUnternehmen = (uebersicht?.unternehmen.length ?? 0) > 1;
  // Eingeklappte Verkehrsmittel bleiben es beim nächsten Besuch.
  const [eingeklappt, setEingeklappt] = useState<string[]>(liesEingeklappt);
  const schalte = (id: string) => {
    const neu = eingeklappt.includes(id) ? eingeklappt.filter((e) => e !== id) : [...eingeklappt, id];
    setEingeklappt(neu);
    try {
      localStorage.setItem(EINGEKLAPPT_SCHLUESSEL, JSON.stringify(neu));
    } catch {
      // ohne Speicher gilt es bis zum Neuladen
    }
  };

  return (
    <>
      <Kopf />
      <main className={stil.inhalt}>
        <h1 className={stil.unsichtbar}>Digitales Kursbuch{land === undefined ? '' : `, ${landName(land)}`}</h1>
        {fehler && <Hinweis titel={fehler} />}
        {suche.trim() !== '' ? (
          <section aria-live="polite">
            {treffer && treffer.linien.length > 0 && (
              <>
                <p className={stil.anzahl}>
                  {treffer.gesamt === 1 ? '1 Linie' : `${treffer.gesamt} Linien`}
                  {treffer.gesamt > treffer.linien.length && `, die ersten ${treffer.linien.length} werden angezeigt`}
                </p>
                <LinienListe linien={treffer.linien} mitUnternehmen={mehrereUnternehmen} />
              </>
            )}
            {gesamtTreffer && gesamtTreffer.eintraege.length > 0 && (
              <>
                <h2 className={stil.zwischen}>Mehrere Linien in einer Tabelle</h2>
                <GesamtListe eintraege={gesamtTreffer.eintraege.slice(0, GESAMT_IN_SUCHE)} />
                {gesamtTreffer.gesamt > GESAMT_IN_SUCHE && (
                  <p className={stil.alle}>
                    <Link to={`${wurzel}/gesamt?suche=${encodeURIComponent(suche.trim())}`}>Alle {gesamtTreffer.gesamt} Gesamttabellen anzeigen</Link>
                  </p>
                )}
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
                <p className={stil.zeile}>
                  <span className={stil.zeilenTitel}>Eigene Tabellen</span>
                  {eigene.slice(0, EIGENE_AUF_START).map((e) => (
                    <Link key={e.id} to={`/eigene/${encodeURIComponent(e.id)}`}>
                      {e.titel}
                    </Link>
                  ))}
                  <Link to="/eigene">
                    {eigene.length === 0 ? 'Eigene Tabelle zusammenstellen' : eigene.length > EIGENE_AUF_START ? `Alle ${eigene.length} anzeigen` : 'Verwalten'}
                  </Link>
                </p>
              )}
              {uebersicht.verkehrsmittel.map((v) => (
                <VerkehrsmittelAbschnitt key={`${land ?? ''}|${v.id}`} land={land} vm={v} offen={!eingeklappt.includes(v.id)} onUmschalten={() => schalte(v.id)} />
              ))}
              {uebersicht.gesamt.familien + uebersicht.gesamt.strecken > 0 && (
                <p className={stil.zeile}>
                  <span className={stil.zeilenTitel}>Mehrere Linien in einer Tabelle</span>
                  {uebersicht.gesamt.familien > 0 && (
                    <Link to={`${wurzel}/gesamt?art=familie`} title="Linien mit fast gleichem Weg, etwa S1 und S11">
                      Linienfamilien ({uebersicht.gesamt.familien.toLocaleString('de')})
                    </Link>
                  )}
                  {uebersicht.gesamt.strecken > 0 && (
                    <Link to={`${wurzel}/gesamt?art=strecke`} title="Alle Linien entlang eines Weges">
                      Strecken ({uebersicht.gesamt.strecken.toLocaleString('de')})
                    </Link>
                  )}
                </p>
              )}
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
