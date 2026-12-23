import { useEffect, useMemo, useState } from 'react';
import { Link, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router';
import type { Uebersicht } from '@kursbuch/shared';
import { ladeUebersicht } from '../api';
import type { AblageEintrag } from '../editor/ablage';
import { browserAblage } from '../editor/browserAblage';
import Editor from '../editor/Editor';
import { eigeneKennungen } from '../editor/eigeneKennungen';
import { JsonDialog } from '../editor/JsonDialog';
import { kopf, leereVorlage, type Roh } from '../editor/modell';
import { Hinweis } from '../komponenten/Hinweis';
import { Kopf } from '../komponenten/Kopf';
import { Signete } from '../komponenten/Signete';
import { TabellenAnsicht } from '../seiten/TabelleSeite';
import { useSeitentitel } from '../seitentitel';
import { freieQuelle, serverQuelle } from '../tabellenquelle';
import stil from './Eigene.module.css';

const ablage = browserAblage();

/** Eigene Tabellen eines Fahrgasts: Liste, Editor und Ansicht. Die Vorlagen liegen nur in diesem Browser. */
export default function EigeneBereich() {
  const [uebersicht, setUebersicht] = useState<Uebersicht | null>(null);
  const [unerreichbar, setUnerreichbar] = useState(false);
  useEffect(() => {
    ladeUebersicht().then(setUebersicht, () => setUnerreichbar(true));
  }, []);

  if (unerreichbar) {
    return (
      <>
        <Kopf schlicht />
        <Hinweis titel="Die Daten konnten nicht geladen werden." zurStartseite />
      </>
    );
  }
  if (!uebersicht) return null;
  if (!uebersicht.eigeneTabellen) {
    return (
      <>
        <Kopf schlicht />
        <Hinweis titel="Eigene Tabellen sind auf dieser Seite abgeschaltet." zurStartseite />
      </>
    );
  }
  return (
    <Routes>
      <Route index element={<Liste />} />
      <Route path="neu" element={<Bearbeiten />} />
      <Route path=":id" element={<Ansicht />} />
      <Route path=":id/bearbeiten" element={<Bearbeiten />} />
      <Route
        path="*"
        element={
          <>
            <Kopf schlicht />
            <Hinweis titel="Diese Seite gibt es nicht." zurStartseite />
          </>
        }
      />
    </Routes>
  );
}

function Liste() {
  useSeitentitel('Eigene Tabellen');
  const navigiere = useNavigate();
  const [eintraege, setEintraege] = useState<AblageEintrag[] | null>(null);
  const [json, setJson] = useState(false);
  const lies = () => void ablage.liste().then(setEintraege);
  useEffect(lies, []);

  async function loesche(e: AblageEintrag) {
    if (!window.confirm(`„${e.titel}“ löschen? Die Tabelle liegt nur auf diesem Gerät und lässt sich nicht wiederherstellen.`)) return;
    await ablage.loesche!(e.id);
    lies();
  }

  return (
    <>
      <Kopf schlicht />
      <main className={stil.inhalt}>
        <h1>Eigene Tabellen</h1>
        <p className={stil.leise}>
          Hier stellen Sie Fahrplantabellen selbst zusammen: welche Halte, welche Linien. Die Tabellen liegen nur im Speicher dieses Browsers; über die
          JSON-Ansicht des Editors lassen sie sich sichern und weitergeben.
        </p>
        {!ablage.benutzbar() && (
          <p className={stil.warnung} role="alert">
            Dieser Browser lässt das Speichern nicht zu (etwa im privaten Modus). Tabellen lassen sich bearbeiten, bleiben aber nur über die JSON-Ansicht
            erhalten.
          </p>
        )}
        <p className={stil.knopfzeile}>
          <Link className={stil.knopf} to="/eigene/neu">
            Neue Tabelle
          </Link>
          <button type="button" className={stil.knopf} onClick={() => setJson(true)}>
            Aus JSON einfügen
          </button>
        </p>
        {eintraege && eintraege.length === 0 && (
          <p>
            Noch keine eigene Tabelle. Am einfachsten beginnen Sie mit einer vorhandenen: Tabelle öffnen, unter „Erweitert“ den Verweis „Eigene Tabelle daraus
            machen“ wählen.
          </p>
        )}
        {eintraege && eintraege.length > 0 && (
          <ul className={stil.liste}>
            {eintraege.map((e) => (
              <li key={e.id}>
                <Link className={stil.titel} to={ablage.pfadTabelle(e.id)}>
                  {e.linien && e.linien.length > 0 && <Signete linien={e.linien} max={8} />} {e.titel}
                </Link>
                <Link to={ablage.pfadEditor(e.id)} aria-label={`${e.titel} bearbeiten`}>
                  Bearbeiten
                </Link>
                <button type="button" className={stil.textknopf} aria-label={`${e.titel} löschen`} onClick={() => loesche(e)}>
                  Löschen
                </button>
              </li>
            ))}
          </ul>
        )}
        {eintraege && ablage.unlesbar() > 0 && (
          <>
            <p className={stil.leise}>
              {ablage.unlesbar() === 1 ? 'Ein Eintrag im Speicher ist' : `${ablage.unlesbar()} Einträge im Speicher sind`} nicht lesbar und fehlen in dieser Liste.
            </p>
            <ul className={stil.liste}>
              {ablage.unlesbare().map((u, i) => (
                <li key={u.id}>
                  <details className={stil.titel}>
                    <summary>Unlesbarer Eintrag {i + 1}</summary>
                    <textarea readOnly rows={6} value={u.text} aria-label={`Inhalt des unlesbaren Eintrags ${i + 1}`} />
                  </details>
                  <button
                    type="button"
                    className={stil.textknopf}
                    aria-label={`Unlesbaren Eintrag ${i + 1} löschen`}
                    onClick={() => loesche({ id: u.id, titel: `Unlesbarer Eintrag ${i + 1}` })}
                  >
                    Löschen
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
      {json && (
        <JsonDialog
          vorlage={leereVorlage()}
          // Gespeichert wird erst im Editor: Dort ist zu sehen, was eingefügt wurde.
          onUebernehmen={(vorlage) => navigiere('/eigene/neu', { state: { vorlage } })}
          onSchliessen={() => setJson(false)}
        />
      )}
    </>
  );
}

function Bearbeiten() {
  const { id } = useParams();
  const [parameter] = useSearchParams();
  useSeitentitel(id ? 'Eigene Tabelle bearbeiten' : 'Neue eigene Tabelle');
  return (
    <>
      <Kopf schlicht />
      <main className={stil.editor}>
        {/* Der Schlüssel sorgt für einen frischen Editor, wenn die Tabelle wechselt. */}
        <Editor key={id ?? 'neu'} ablage={ablage} id={id ?? null} von={parameter.get('von')} />
      </main>
    </>
  );
}

function Ansicht() {
  const { id = '' } = useParams();
  const [vorlage, setVorlage] = useState<Roh | null | undefined>(undefined);
  useEffect(() => {
    setVorlage(undefined);
    ablage.lade(id).then(
      (g) => setVorlage(g.vorlage),
      () => setVorlage(null),
    );
  }, [id]);
  const quelle = useMemo(() => {
    if (!vorlage) return null;
    // Die Gegenrichtung einer eigenen Tabelle ist wieder eine eigene Tabelle dieses Geräts.
    const gegen = kopf(vorlage).gegenrichtungId;
    const eigen = !!gegen && eigeneKennungen().includes(gegen);
    return freieQuelle(id, vorlage, {
      gegenrichtung: eigen ? ablage.pfadTabelle(gegen!) : undefined,
      // Für den Bildfahrplan: die eigene Gegenrichtung, sonst die des Servers.
      gegenQuelle: async () => {
        if (!gegen) return null;
        if (!eigen) return serverQuelle(gegen);
        return ablage.lade(gegen).then(
          (g) => freieQuelle(gegen, g.vorlage),
          () => null,
        );
      },
    });
  }, [id, vorlage]);

  if (vorlage === undefined) return null;
  if (!quelle) {
    return (
      <>
        <Kopf schlicht />
        <Hinweis titel="Diese Tabelle gibt es auf diesem Gerät nicht.">
          <p>
            Eigene Tabellen liegen nur im Browser, in dem sie angelegt wurden. <Link to="/eigene">Zu den eigenen Tabellen</Link>
          </p>
        </Hinweis>
      </>
    );
  }
  return <TabellenAnsicht quelle={quelle} />;
}
