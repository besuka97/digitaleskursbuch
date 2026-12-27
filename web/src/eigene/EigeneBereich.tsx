import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router';
import { abgeleiteteGegenrichtung, gegenKennung, hatBeideRichtungen, titelEnden, type Uebersicht } from '@kursbuch/shared';
import { ApiFehler, ladeUebersicht } from '../api';
import type { AblageEintrag } from '../editor/ablage';
import { browserAblage } from '../editor/browserAblage';
import Editor from '../editor/Editor';
import { eigeneKennungen } from '../editor/eigeneKennungen';
import { JsonDialog } from '../editor/JsonDialog';
import { kopf, leereVorlage, setzeOrdner, type Roh } from '../editor/modell';
import { Hinweis } from '../komponenten/Hinweis';
import { Kopf } from '../komponenten/Kopf';
import { Signete } from '../komponenten/Signete';
import { TabellenAnsicht } from '../seiten/TabelleSeite';
import { useSeitentitel } from '../seitentitel';
import { freieQuelle, serverQuelle } from '../tabellenquelle';
import { liesEntwurf, verwirfEntwurf } from '../karte/entwurf';
import { liesDatei, packeSicherung, type Einleseergebnis } from './sicherung';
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
      <Route path="entwurf" element={<Entwurfsansicht />} />
      <Route path="entwurf/gegen" element={<Entwurfsansicht gegen />} />
      <Route path=":id" element={<Ansicht />} />
      <Route path=":id/gegen" element={<Ansicht gegen />} />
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

  const zipFeld = useRef<HTMLInputElement | null>(null);
  /** Über der Seite hängt gerade eine gezogene Datei. */
  const [zieht, setZieht] = useState(false);
  const [sicherung, setSicherung] = useState<{ text: string; fehler?: boolean } | null>(null);

  /** Alle Tabellen dieses Geräts als eine ZIP-Datei. */
  function sichere() {
    const adresse = URL.createObjectURL(new Blob([packeSicherung(ablage.alle()) as BlobPart], { type: 'application/zip' }));
    const verweis = document.createElement('a');
    verweis.href = adresse;
    verweis.download = `eigene-tabellen-${new Date().toISOString().slice(0, 10)}.zip`;
    verweis.click();
    URL.revokeObjectURL(adresse);
  }

  /** Liest gewählte oder hineingezogene Dateien ein: Sicherungen (ZIP) und einzelne Vorlagen (JSON). */
  async function liesEin(dateien: File[]) {
    if (dateien.length === 0) return;
    try {
      const e: Einleseergebnis = { neu: 0, ersetzt: 0, behalten: 0, unlesbar: [] };
      for (const datei of dateien) {
        const teil = await liesDatei(ablage, datei.name, new Uint8Array(await datei.arrayBuffer()));
        e.neu += teil.neu;
        e.ersetzt += teil.ersetzt;
        e.behalten += teil.behalten;
        e.unlesbar.push(...teil.unlesbar);
      }
      const teile = [
        e.neu > 0 ? `${e.neu} neu` : '',
        e.ersetzt > 0 ? `${e.ersetzt} durch den neueren Stand ersetzt` : '',
        e.behalten > 0 ? `${e.behalten} unverändert (hier gleich alt oder neuer)` : '',
        e.unlesbar.length > 0 ? `nicht lesbar: ${e.unlesbar.join(', ')}` : '',
      ].filter(Boolean);
      setSicherung({ text: `Eingelesen: ${teile.join(', ')}.`, ...(e.neu + e.ersetzt + e.behalten === 0 ? { fehler: true } : {}) });
    } catch (f) {
      setSicherung({ text: f instanceof ApiFehler ? f.meldung : f instanceof Error ? f.message : 'Die Datei konnte nicht gelesen werden.', fehler: true });
    }
    lies();
  }

  /** Legt die Tabelle in einen Ordner; der leere Name nimmt sie heraus. */
  async function verschiebe(e: AblageEintrag) {
    const ordner = window.prompt(`Ordner für „${e.titel}“ (leer: ohne Ordner)`, e.ordner ?? '');
    if (ordner === null) return;
    const g = await ablage.lade(e.id);
    await ablage.speichere(e.id, setzeOrdner(g.vorlage, ordner), g.stand);
    lies();
  }
  const [zu, setZu] = useState<string[]>(liesZugeklappt);
  const klappe = (ordner: string, offen: boolean) => {
    const neu = offen ? zu.filter((o) => o !== ordner) : [...new Set([...zu, ordner])];
    setZu(neu);
    try {
      window.localStorage.setItem(ZUGEKLAPPT, JSON.stringify(neu));
    } catch {
      // Speicher gesperrt: Der Zustand gilt nur bis zum Neuladen.
    }
  };
  const zeile = (z: Listenzeile) => {
    // Gilt die Tabelle für beide Richtungen, stehen ihre Enden mit Doppelpfeil da und jede Richtung hat ihren Verweis.
    const beide = z.eintrag.beideRichtungen === true;
    const enden = beide ? titelEnden(z.eintrag.titel) : null;
    const pfad = ablage.pfadTabelle(z.eintrag.id);
    return (
    <li key={z.eintrag.id}>
      <Link className={stil.titel} to={pfad}>
        {z.eintrag.linien && z.eintrag.linien.length > 0 && <Signete linien={z.eintrag.linien} max={8} />}{' '}
        {enden ? `${enden[0]} ⇄ ${enden[1]}` : beide ? `⇄ ${z.eintrag.titel}` : z.eintrag.titel}
      </Link>
      {beide && (
        <span className={stil.richtungen}>
          <Link to={pfad} aria-label={`${z.eintrag.titel}: Hinrichtung`} title="Diese Richtung öffnen">
            → {enden ? enden[1] : 'Hinrichtung'}
          </Link>
          <Link to={`${pfad}/gegen`} aria-label={`Gegenrichtung von ${z.eintrag.titel}`} title="Gegenrichtung öffnen">
            → {enden ? enden[0] : 'Gegenrichtung'}
          </Link>
        </span>
      )}
      <Link to={ablage.pfadEditor(z.eintrag.id)} aria-label={`${z.eintrag.titel} bearbeiten`}>
        Bearbeiten
      </Link>
      <button type="button" className={stil.textknopf} aria-label={`${z.eintrag.titel} in einen Ordner legen`} onClick={() => verschiebe(z.eintrag)}>
        Ordner
      </button>
      <button type="button" className={stil.textknopf} aria-label={`${z.eintrag.titel} löschen`} onClick={() => loesche(z.eintrag)}>
        Löschen
      </button>
      {z.gegen && (
        <span className={stil.gegen}>
          <Link to={ablage.pfadTabelle(z.gegen.id)}>⇄ {z.gegen.titel}</Link>
          <Link to={ablage.pfadEditor(z.gegen.id)} aria-label={`${z.gegen.titel} bearbeiten`}>
            Bearbeiten
          </Link>
          <button type="button" className={stil.textknopf} aria-label={`${z.gegen.titel} löschen`} onClick={() => loesche(z.gegen!)}>
            Löschen
          </button>
        </span>
      )}
    </li>
    );
  };
  const ordner = eintraege ? inOrdnern(eintraege) : [];

  async function loesche(e: AblageEintrag) {
    if (!window.confirm(`„${e.titel}“ löschen? Die Tabelle liegt nur auf diesem Gerät und lässt sich nicht wiederherstellen.`)) return;
    await ablage.loesche!(e.id);
    lies();
  }

  return (
    <>
      <Kopf schlicht />
      <main
        className={`${stil.inhalt} ${zieht ? stil.ziel : ''}`}
        // Dateien lassen sich auf die Seite ziehen: Sicherungen (ZIP) und einzelne Vorlagen (JSON).
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          setZieht(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setZieht(false);
        }}
        onDrop={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return;
          e.preventDefault();
          setZieht(false);
          void liesEin([...e.dataTransfer.files]);
        }}
      >
        <h1>Eigene Tabellen</h1>
        <p className={stil.leise}>
          Hier stellen Sie Fahrplantabellen selbst zusammen: welche Halte, welche Linien. Die Tabellen liegen nur im Speicher dieses Browsers; als ZIP-Datei
          lassen sich alle zusammen sichern und auf ein anderes Gerät übertragen. Dateien (ZIP oder JSON) können Sie auch auf diese Seite ziehen. Was der
          Editor kann, steht im <Link to="/handbuch">Handbuch</Link>.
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
          <button type="button" className={stil.knopf} disabled={!eintraege || eintraege.length === 0} onClick={sichere} title="Alle eigenen Tabellen in einer Datei, etwa zum Übertragen auf ein anderes Gerät">
            Alle als ZIP sichern
          </button>
          <button type="button" className={stil.knopf} onClick={() => zipFeld.current?.click()} title="Eine Sicherung einlesen; vorhandene Tabellen werden nur durch einen neueren Stand ersetzt">
            Dateien einlesen
          </button>
          <input
            ref={zipFeld}
            type="file"
            accept=".zip,.json,application/zip,application/json"
            multiple
            hidden
            aria-label="ZIP- oder JSON-Dateien mit eigenen Tabellen"
            onChange={(e) => {
              void liesEin([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
        </p>
        {sicherung && (
          <p role={sicherung.fehler ? 'alert' : 'status'} className={sicherung.fehler ? stil.warnung : undefined}>
            {sicherung.text}
          </p>
        )}
        {eintraege && eintraege.length === 0 && (
          <p>
            Noch keine eigene Tabelle. Am einfachsten beginnen Sie mit einer vorhandenen: Tabelle öffnen, unter „Erweitert“ den Verweis „Eigene Tabelle daraus
            machen“ wählen.
          </p>
        )}
        {eintraege &&
          eintraege.length > 0 &&
          ordner.map((o) =>
            o.name === '' ? (
              <ul key="" className={stil.liste}>
                {o.zeilen.map(zeile)}
              </ul>
            ) : (
              <details key={o.name} className={stil.ordner} open={!zu.includes(o.name)} onToggle={(e) => klappe(o.name, e.currentTarget.open)}>
                <summary>
                  {o.name} <span className={stil.leise}>({o.zeilen.length})</span>
                </summary>
                <ul className={stil.liste}>{o.zeilen.map(zeile)}</ul>
              </details>
            ),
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

/** Eine Zeile der Liste: eine Tabelle, bei einem Paar eigens gepflegter Richtungen mit ihrer Gegenrichtung. */
interface Listenzeile {
  eintrag: AblageEintrag;
  gegen?: AblageEintrag;
}

/** Zugeklappte Ordner; der Schlüssel liegt bewusst außerhalb des Präfixes der Tabellen. */
const ZUGEKLAPPT = 'kursbuch.eigeneOrdnerZu';
function liesZugeklappt(): string[] {
  try {
    const roh = JSON.parse(window.localStorage.getItem(ZUGEKLAPPT) ?? '[]') as unknown;
    return Array.isArray(roh) ? roh.filter((o): o is string => typeof o === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Die Liste nach Ordnern: zuerst die Tabellen ohne Ordner, dann die Ordner nach Namen. Zwei Tabellen, die sich
 * gegenseitig als Gegenrichtung nennen, bilden eine Zeile; sie steht im Ordner der zuerst genannten.
 */
export function inOrdnern(eintraege: AblageEintrag[]): { name: string; zeilen: Listenzeile[] }[] {
  const vonId = new Map(eintraege.map((e) => [e.id, e]));
  const vergeben = new Set<string>();
  const jeOrdner = new Map<string, Listenzeile[]>([['', []]]);
  for (const e of eintraege) {
    if (vergeben.has(e.id)) continue;
    const g = e.gegenrichtungId ? vonId.get(e.gegenrichtungId) : undefined;
    const gegen = g && g !== e && g.gegenrichtungId === e.id && !vergeben.has(g.id) ? g : undefined;
    vergeben.add(e.id);
    if (gegen) vergeben.add(gegen.id);
    const name = e.ordner ?? '';
    jeOrdner.set(name, [...(jeOrdner.get(name) ?? []), { eintrag: e, ...(gegen ? { gegen } : {}) }]);
  }
  return [...jeOrdner]
    .filter(([, zeilen]) => zeilen.length > 0)
    .sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b, 'de', { numeric: true })))
    .map(([name, zeilen]) => ({ name, zeilen }));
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

const ENTWURF = '/eigene/entwurf';

/** Eine auf der Karte zusammengestellte Tabelle: Sie liegt nur in diesem Tab, bis „Speichern“ sie ablegt. */
function Entwurfsansicht({ gegen = false }: { gegen?: boolean }) {
  const navigiere = useNavigate();
  const entwurf = useMemo(liesEntwurf, []);
  const quelle = useMemo(() => {
    if (!entwurf) return null;
    const speichern = () =>
      void ablage.legeAn(entwurf.vorlage, entwurf.linien).then((neu) => {
        verwirfEntwurf();
        navigiere(`${ablage.pfadTabelle(neu.id)}${gegen ? '/gegen' : ''}`, { replace: true });
      });
    const gemeinsam = { eltern: '/karte', bearbeiten: undefined, speichern };
    const hin = (): ReturnType<typeof freieQuelle> => ({ ...freieQuelle('entwurf', entwurf.vorlage, { gegenrichtung: `${ENTWURF}/gegen`, gegenQuelle: async () => zurueck() }), ...gemeinsam, pfad: ENTWURF });
    const zurueck = (): ReturnType<typeof freieQuelle> => ({
      ...freieQuelle(gegenKennung('entwurf'), abgeleiteteGegenrichtung(entwurf.vorlage, 'entwurf'), { gegenrichtung: ENTWURF, gegenQuelle: async () => hin() }),
      ...gemeinsam, pfad: `${ENTWURF}/gegen`,
    });
    return gegen ? zurueck() : hin();
  }, [entwurf, gegen, navigiere]);
  if (!quelle) {
    return (
      <>
        <Kopf schlicht />
        <Hinweis titel="Hier liegt kein Entwurf mehr.">
          <p>
            Eine Tabelle lässt sich auf der <Link to="/karte">Karte</Link> zusammenstellen.
          </p>
        </Hinweis>
      </>
    );
  }
  return <TabellenAnsicht quelle={quelle} />;
}

function Ansicht({ gegen: abgeleitet = false }: { gegen?: boolean }) {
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
    // Gilt die Tabelle für beide Richtungen, entsteht die Gegenrichtung aus ihr; bearbeitet wird immer die Tabelle selbst.
    if (hatBeideRichtungen(vorlage)) {
      const hin = (): ReturnType<typeof freieQuelle> => freieQuelle(id, vorlage, { gegenrichtung: `${ablage.pfadTabelle(id)}/gegen`, gegenQuelle: async () => zurueck() });
      const zurueck = (): ReturnType<typeof freieQuelle> => ({
        ...freieQuelle(gegenKennung(id), abgeleiteteGegenrichtung(vorlage, id), { gegenrichtung: ablage.pfadTabelle(id), gegenQuelle: async () => hin() }),
        pfad: `${ablage.pfadTabelle(id)}/gegen`,
        bearbeiten: ablage.pfadEditor(id),
      });
      return abgeleitet ? zurueck() : hin();
    }
    if (abgeleitet) return null;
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
  }, [id, vorlage, abgeleitet]);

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
