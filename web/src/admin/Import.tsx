import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { VERKEHRSMITTEL, type AdminFeed, type AdminImport, type KatalogFeed } from '@kursbuch/shared';
import type { ApiFehler } from '../api';
import { landName, nachLand } from '../land';
import { ladeFeedHoch, ladeImport, ladeKatalog, setzeFeeds, starteImport } from './adminApi';
import stil from './Admin.module.css';

const KENNUNG = /^[a-z0-9][a-z0-9_-]{0,15}$/;
/** So oft wird der Fortschritt eines laufenden Imports geholt. */
const TAKT_MS = 1500;

const zwei = (n: number) => String(n).padStart(2, '0');
const kurzDatum = (iso: string) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(2, 4)}` : '–');
function zeitpunkt(iso: string): string {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '–';
  return `${zwei(d.getDate())}.${zwei(d.getMonth() + 1)}.${zwei(d.getFullYear() % 100)} ${zwei(d.getHours())}:${zwei(d.getMinutes())}`;
}
function groesse(bytes: number): string {
  const mb = bytes / 1024 ** 2;
  return mb < 1 ? '< 1 MB' : `${mb.toLocaleString('de-DE', { maximumFractionDigits: mb < 10 ? 1 : 0 })} MB`;
}

/** Kennung aus einem Dateinamen, wie sie der Import selbst bildet (`de_KVV.gtfs.zip` → `de-kvv`). */
function kennungAus(name: string): string {
  return name.replace(/\.zip$/i, '').replace(/\.gtfs$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 16);
}

/** Eine noch nicht vergebene Kennung: der Wunsch selbst, sonst mit angehängter Nummer. */
function freieKennung(wunsch: string, vergeben: ReadonlySet<string>): string {
  if (!vergeben.has(wunsch)) return wunsch;
  for (let n = 2; ; n++) {
    const k = `${wunsch.slice(0, 16 - String(n).length - 1)}-${n}`;
    if (!vergeben.has(k)) return k;
  }
}

/** Import in der Verwaltung: Feeds zusammenstellen, laden und den Fortschritt verfolgen. */
export function Import() {
  const [zustand, setZustand] = useState<AdminImport | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [vorlagenNeu, setVorlagenNeu] = useState(false);
  // Vorgabe: nur Tabellen je Linie; Linienfamilien und Strecken auf Wunsch.
  const [gesamt, setGesamt] = useState(false);
  const [beschaeftigt, setBeschaeftigt] = useState(false);

  const laeuft = zustand?.auftrag?.laeuft ?? false;
  useEffect(() => {
    const abbruch = new AbortController();
    let wecker: ReturnType<typeof setTimeout> | undefined;
    const hole = () =>
      ladeImport(abbruch.signal).then(
        (z) => {
          setZustand(z);
          if (z.auftrag?.laeuft) wecker = setTimeout(hole, TAKT_MS);
        },
        (f: ApiFehler) => {
          if (!abbruch.signal.aborted) setFehler(f.meldung);
        },
      );
    void hole();
    return () => {
      clearTimeout(wecker);
      abbruch.abort();
    };
    // Neu ansetzen, sobald ein Import startet; das Ende bemerkt die Schleife selbst.
  }, [laeuft]);

  const feeds = zustand?.feeds ?? [];
  const vergeben = useMemo(() => new Set(feeds.map((f) => f.kennung)), [feeds]);

  /** Speichert die geänderte Liste; bei einem Fehler bleibt die bisherige stehen. */
  async function speichere(neu: AdminFeed[]): Promise<boolean> {
    setBeschaeftigt(true);
    setFehler(null);
    try {
      const gespeichert = await setzeFeeds(neu);
      setZustand((z) => (z ? { ...z, feeds: gespeichert } : z));
      return true;
    } catch (f) {
      setFehler((f as ApiFehler).meldung);
      return false;
    } finally {
      setBeschaeftigt(false);
    }
  }

  async function starte(ohneEinlesen = false, laden: { herunterladen?: 'nur'; nurFeed?: string } = {}) {
    setBeschaeftigt(true);
    setFehler(null);
    try {
      setZustand(await starteImport({ vorlagen: vorlagenNeu ? 'alle' : 'fehlende', nurLinien: !gesamt, ohneEinlesen, ...laden }));
    } catch (f) {
      setFehler((f as ApiFehler).meldung);
    } finally {
      setBeschaeftigt(false);
    }
  }

  if (!zustand) {
    return (
      <>
        <div className={stil.titelzeile}>
          <h1>Import</h1>
        </div>
        {fehler && (
          <p className={stil.fehler} role="alert">
            {fehler}
          </p>
        )}
      </>
    );
  }

  const gesperrt = laeuft || beschaeftigt;
  const auftrag = zustand.auftrag;
  return (
    <>
      <div className={stil.titelzeile}>
        <h1>Import</h1>
      </div>
      {fehler && (
        <p className={stil.fehler} role="alert">
          {fehler}
        </p>
      )}

      <div className={stil.stapel}>
      <section className={stil.block} aria-labelledby="import-betrieb">
        <h2 id="import-betrieb">In Betrieb</h2>
        {zustand.geladen.length === 0 ? (
          <p>Es sind noch keine Fahrplandaten geladen.</p>
        ) : (
          <>
            <p className={stil.leise}>Importiert am {zeitpunkt(zustand.importiertAm)}</p>
            {nachLand(zustand.geladen, (f) => f.land).map((g) => (
              <div key={g.land} className={stil.landgruppe}>
                <h3>{g.name}</h3>
                <ul className={stil.feedliste}>
                  {g.eintraege.map((f) => (
                    <li key={f.kennung}>
                      <span className={stil.feedname}>{f.kennung || 'Feed ohne Kennung'}</span>
                      <span className={stil.leise}>
                        gültig {kurzDatum(f.von)}–{kurzDatum(f.bis)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </>
        )}
      </section>

      <section className={stil.block} aria-labelledby="import-feeds">
        <h2 id="import-feeds">Feeds für den nächsten Import</h2>
        <p className={stil.leise}>
          Ein Import liest alle Feeds dieser Liste ein und ersetzt die bisherigen Fahrplandaten. Heruntergeladene Dateien bleiben auf dem Server liegen: Der Import
          holt nur, was noch fehlt. Neu geholt wird hier auf Knopfdruck; in Betrieb geht das erst mit dem nächsten Import.
        </p>
        {feeds.length === 0 ? (
          <p>Die Liste ist leer.</p>
        ) : (
          nachLand(feeds, (f) => f.land).map((g) => (
            <div key={g.land} className={stil.landgruppe}>
              <h3>{g.name}</h3>
              <ul className={stil.feedliste}>
                {g.eintraege.map((f) => (
                  <li key={f.kennung}>
                    <span className={stil.feedname}>{f.kennung || 'Feed ohne Kennung'}</span>
                    <span className={`${stil.leise} ${stil.feedquelle}`}>{f.quelle}</span>
                    {f.heruntergeladenAm !== undefined && (
                      <>
                        <span className={stil.leise}>{f.heruntergeladenAm ? `heruntergeladen am ${zeitpunkt(f.heruntergeladenAm)}` : 'noch nicht heruntergeladen'}</span>
                        <button
                          type="button"
                          className={stil.textknopf}
                          disabled={gesperrt}
                          aria-label={`${f.kennung || 'Feed'} herunterladen`}
                          onClick={() => void starte(false, { herunterladen: 'nur', nurFeed: f.kennung })}
                        >
                          {f.heruntergeladenAm ? 'Neu herunterladen' : 'Herunterladen'}
                        </button>
                      </>
                    )}
                    <label className={stil.leise} title="Fahrten, die ab diesem Tag nicht mehr verkehren, bilden keine Linien und Tabellen. Gilt ab dem nächsten Import oder der nächsten Neuberechnung.">
                      Tabellen ab{' '}
                      <input
                        type="date"
                        value={f.tabellenAb ?? ''}
                        disabled={gesperrt}
                        aria-label={`${f.kennung || 'Feed'}: Tabellen ab Stichtag`}
                        onChange={(e) => void speichere(feeds.map((x) => (x.kennung === f.kennung ? { ...x, tabellenAb: e.target.value } : x)))}
                      />
                    </label>
                    <details className={stil.leise}>
                      <summary title="Diese Verkehrsmittel liest der Import aus diesem Feed nicht ein, etwa weil ein anderer Feed sie besser liefert. Gilt ab dem nächsten Import.">
                        Auslassen{f.ohneVerkehrsmittel?.length ? `: ${f.ohneVerkehrsmittel.map((id) => VERKEHRSMITTEL.find((v) => v.id === id)?.name ?? id).join(', ')}` : ''}
                      </summary>
                      {VERKEHRSMITTEL.map((v) => (
                        <label key={v.id} className={stil.auslassen}>
                          <input
                            type="checkbox"
                            checked={f.ohneVerkehrsmittel?.includes(v.id) ?? false}
                            disabled={gesperrt}
                            aria-label={`${f.kennung || 'Feed'}: ${v.name} auslassen`}
                            onChange={(e) => {
                              const ohne = VERKEHRSMITTEL.map((x) => x.id).filter((id) => (id === v.id ? e.target.checked : f.ohneVerkehrsmittel?.includes(id)));
                              void speichere(feeds.map((x) => (x.kennung === f.kennung ? { ...x, ohneVerkehrsmittel: ohne } : x)));
                            }}
                          />{' '}
                          {v.name}
                        </label>
                      ))}
                    </details>
                    <button
                      type="button"
                      className={stil.textknopf}
                      disabled={gesperrt}
                      aria-label={`${f.kennung || 'Feed'} entfernen`}
                      onClick={() => void speichere(feeds.filter((x) => x.kennung !== f.kennung))}
                    >
                      Entfernen
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
        {feeds.some((f) => f.heruntergeladenAm !== undefined) && (
          <button type="button" className={stil.knopf} disabled={gesperrt} onClick={() => void starte(false, { herunterladen: 'nur' })}>
            Alle neu herunterladen
          </button>
        )}
      </section>

      <section className={stil.block} aria-labelledby="import-neu">
        <h2 id="import-neu">Feed hinzufügen</h2>
        <Katalog vergeben={vergeben} gesperrt={gesperrt} onWahl={(k) => speichere([...feeds, { kennung: freieKennung(k.kennung, vergeben), quelle: k.adresse, land: k.land }])} />
        <Adresse vergeben={vergeben} gesperrt={gesperrt} onWahl={(f) => speichere([...feeds, f])} />
        <Hochladen
          vergeben={vergeben}
          gesperrt={gesperrt}
          onFehler={setFehler}
          onWahl={(f) => speichere([...feeds.filter((x) => x.kennung !== f.kennung), f])}
        />
      </section>

      <section className={stil.block} aria-labelledby="import-start">
        <h2 id="import-start">Import starten</h2>
        <p className={stil.leise}>
          Der Import liest die heruntergeladenen Feeds ein, ohne sie neu zu holen. Er läuft im Hintergrund und dauert je nach Feed Sekunden bis viele Minuten. Bis er fertig ist, bleiben die bisherigen Daten in Betrieb; danach
          stellt der Server von selbst um.
        </p>
        <div className={stil.optionen}>
          <label>
            <input type="checkbox" checked={vorlagenNeu} disabled={gesperrt} onChange={(e) => setVorlagenNeu(e.target.checked)} /> Vorhandene Vorlagen neu
            erzeugen (in der Verwaltung bearbeitete bleiben)
          </label>
          <label>
            <input type="checkbox" checked={gesamt} disabled={gesperrt} onChange={(e) => setGesamt(e.target.checked)} /> Auch Linienfamilien und Strecken
            erzeugen (dauert bei sehr großen Feeds lange)
          </label>
        </div>
        <button type="button" className={stil.knopf} disabled={gesperrt || feeds.length === 0} onClick={() => void starte()}>
          {laeuft ? 'Läuft …' : 'Import starten'}
        </button>
        <p className={stil.leise}>
          Ohne die Feeds neu zu laden: Linien, Laufwege und doppelt gelieferte Fahrten der Daten in Betrieb neu berechnen, etwa nach einer neuen Fassung des
          Servers. Die Optionen zu den Vorlagen gelten auch hier.
        </p>
        <button type="button" className={stil.knopf} disabled={gesperrt || zustand.geladen.length === 0} onClick={() => void starte(true)}>
          Nur neu berechnen
        </button>
        {auftrag && (
          <div className={stil.auftrag}>
            <p role="status">
              {auftrag.laeuft
                ? `Läuft seit ${zeitpunkt(auftrag.gestartetAm)}.`
                : auftrag.fehler
                  ? `Fehlgeschlagen am ${zeitpunkt(auftrag.beendetAm ?? '')}: ${auftrag.fehler}`
                  : `Abgeschlossen am ${zeitpunkt(auftrag.beendetAm ?? '')}.`}
            </p>
            <Protokoll zeilen={auftrag.meldungen} />
          </div>
        )}
      </section>
      </div>
    </>
  );
}

/** Fortschritt des Imports; bleibt am Ende, solange man nicht selbst zurückgerollt hat. */
function Protokoll({ zeilen }: { zeilen: string[] }) {
  const kasten = useRef<HTMLPreElement>(null);
  const amEnde = useRef(true);
  useEffect(() => {
    const k = kasten.current;
    if (k && amEnde.current) k.scrollTop = k.scrollHeight;
  }, [zeilen]);
  if (zeilen.length === 0) return null;
  return (
    <pre
      ref={kasten}
      className={stil.protokoll}
      role="log"
      aria-label="Fortschritt des Imports"
      tabIndex={0}
      onScroll={(e) => {
        const k = e.currentTarget;
        amEnde.current = k.scrollHeight - k.scrollTop - k.clientHeight < 24;
      }}
    >
      {zeilen.join('\n')}
    </pre>
  );
}

interface WahlProps<T> {
  vergeben: ReadonlySet<string>;
  gesperrt: boolean;
  onWahl(wahl: T): Promise<boolean>;
}

/** Feeds von Transitous, nach Land geordnet; die Liste kommt erst auf Wunsch. */
function Katalog({ vergeben, gesperrt, onWahl }: WahlProps<KatalogFeed>) {
  const [katalog, setKatalog] = useState<KatalogFeed[] | null>(null);
  const [laedt, setLaedt] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [suche, setSuche] = useState('');

  function lade() {
    setLaedt(true);
    setFehler(null);
    ladeKatalog()
      .then(setKatalog, (f: ApiFehler) => setFehler(f.meldung))
      .finally(() => setLaedt(false));
  }

  const gruppen = useMemo(() => {
    const s = suche.trim().toLowerCase();
    const treffer = (katalog ?? []).filter((f) => s === '' || f.name.toLowerCase().includes(s) || landName(f.land).toLowerCase().includes(s) || f.land === s);
    return nachLand(treffer, (f) => f.land);
  }, [katalog, suche]);
  const sucht = suche.trim() !== '';

  return (
    <div className={stil.quelle}>
      <h3>Aus dem Katalog von Transitous</h3>
      <p className={stil.leise}>
        <a href="https://transitous.org/sources/" target="_blank" rel="noreferrer">
          Transitous
        </a>{' '}
        sammelt offene Feeds aus aller Welt. Es gilt die Lizenz der jeweiligen Quelle; die Dateien bitte nicht öfter abrufen als nötig.
      </p>
      {katalog === null ? (
        <button type="button" className={stil.knopf} disabled={laedt} onClick={lade}>
          {laedt ? 'Lädt …' : 'Katalog laden'}
        </button>
      ) : (
        <>
          <div className={stil.filter}>
            <input type="search" value={suche} onChange={(e) => setSuche(e.target.value)} placeholder="Land oder Feed suchen" aria-label="Im Katalog suchen" />
            <span className={stil.leise}>
              {gruppen.reduce((n, g) => n + g.eintraege.length, 0)} Feeds in {gruppen.length} Ländern
            </span>
          </div>
          <div className={stil.katalog}>
            {gruppen.map((g) => (
              // Bei einer Suche sind die Treffer gleich zu sehen.
              <details key={g.land} open={sucht && gruppen.length <= 5}>
                <summary>
                  {g.name} <span className={stil.leise}>({g.eintraege.length})</span>
                </summary>
                <ul className={stil.feedliste}>
                  {g.eintraege.map((f) => {
                    const dabei = vergeben.has(f.kennung);
                    return (
                      <li key={f.name}>
                        <span className={stil.feedname}>{f.name}</span>
                        <span className={stil.leise}>
                          {groesse(f.bytes)}
                          {f.geaendert && `, Stand ${kurzDatum(f.geaendert.slice(0, 10))}`}
                        </span>
                        <button type="button" className={stil.textknopf} disabled={gesperrt || dabei} aria-label={`${f.name} hinzufügen`} onClick={() => void onWahl(f)}>
                          {dabei ? 'In der Liste' : 'Hinzufügen'}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </details>
            ))}
          </div>
        </>
      )}
      {fehler && (
        <p className={stil.fehler} role="alert">
          {fehler}
        </p>
      )}
    </div>
  );
}

/** Kennung und Land, wie sie Adresse und Hochladen gemeinsam abfragen. */
function KennungUndLand({ kennung, land, onKennung, onLand }: { kennung: string; land: string; onKennung(k: string): void; onLand(l: string): void }) {
  return (
    <>
      <label>
        Kennung
        <input
          value={kennung}
          onChange={(e) => onKennung(e.target.value.toLowerCase())}
          required
          maxLength={16}
          pattern="[a-z0-9][a-z0-9_\-]{0,15}"
          placeholder="z. B. de-kvv"
          title="Höchstens 16 Zeichen aus Kleinbuchstaben, Ziffern, - und _. Sie steht vor allen IDs des Feeds."
        />
      </label>
      <label>
        Land
        <input
          value={land}
          onChange={(e) => onLand(e.target.value.toLowerCase())}
          maxLength={2}
          pattern="[a-z]{2}"
          placeholder="de"
          size={3}
          title="Zwei Buchstaben (ISO-Kürzel), z. B. de, fr, ch. Leer: aus der Kennung, wenn sie mit dem Kürzel beginnt."
        />
        {/^[a-z]{2}$/.test(land) && <span className={stil.leise}>{landName(land)}</span>}
      </label>
    </>
  );
}

function Adresse({ vergeben, gesperrt, onWahl }: WahlProps<AdminFeed>) {
  const [adresse, setAdresse] = useState('');
  const [kennung, setKennung] = useState('');
  const [land, setLand] = useState('');
  const doppelt = vergeben.has(kennung);

  async function sende(e: FormEvent) {
    e.preventDefault();
    if (await onWahl({ kennung, quelle: adresse.trim(), land })) {
      setAdresse('');
      setKennung('');
      setLand('');
    }
  }

  return (
    <form className={stil.quelle} onSubmit={(e) => void sende(e)}>
      <h3>Von einer Adresse</h3>
      <div className={stil.formzeile}>
        <label className={stil.breit}>
          Adresse der GTFS-ZIP-Datei
          <input
            type="url"
            value={adresse}
            required
            placeholder="https://…"
            onChange={(e) => {
              setAdresse(e.target.value);
              // Vorschlag aus dem Dateinamen, solange nichts eingetragen ist.
              if (kennung === '') {
                try {
                  setKennung(kennungAus(new URL(e.target.value).pathname.split('/').pop() ?? ''));
                } catch {
                  // noch keine vollständige Adresse
                }
              }
            }}
          />
        </label>
        <KennungUndLand kennung={kennung} land={land} onKennung={setKennung} onLand={setLand} />
        <button type="submit" className={stil.knopf} disabled={gesperrt || doppelt || !KENNUNG.test(kennung)}>
          Hinzufügen
        </button>
      </div>
      {doppelt && <p className={stil.fehler}>Diese Kennung ist schon vergeben.</p>}
    </form>
  );
}

function Hochladen({ vergeben, gesperrt, onWahl, onFehler }: WahlProps<AdminFeed> & { onFehler(meldung: string | null): void }) {
  const [datei, setDatei] = useState<File | null>(null);
  const [kennung, setKennung] = useState('');
  const [land, setLand] = useState('');
  const [laedt, setLaedt] = useState(false);
  const feld = useRef<HTMLInputElement>(null);
  const ersetzt = vergeben.has(kennung);

  async function sende(e: FormEvent) {
    e.preventDefault();
    if (!datei) return;
    setLaedt(true);
    onFehler(null);
    try {
      const quelle = await ladeFeedHoch(kennung, datei);
      if (await onWahl({ kennung, quelle, land })) {
        setDatei(null);
        setKennung('');
        setLand('');
        if (feld.current) feld.current.value = '';
      }
    } catch (f) {
      onFehler((f as ApiFehler).meldung);
    } finally {
      setLaedt(false);
    }
  }

  return (
    <form className={stil.quelle} onSubmit={(e) => void sende(e)}>
      <h3>Datei hochladen</h3>
      <div className={stil.formzeile}>
        <label className={stil.breit}>
          GTFS-ZIP-Datei
          <input
            ref={feld}
            type="file"
            accept=".zip,application/zip"
            required
            onChange={(e) => {
              const d = e.target.files?.[0] ?? null;
              setDatei(d);
              if (d && kennung === '') setKennung(kennungAus(d.name));
            }}
          />
        </label>
        <KennungUndLand kennung={kennung} land={land} onKennung={setKennung} onLand={setLand} />
        <button type="submit" className={stil.knopf} disabled={gesperrt || laedt || !datei || !KENNUNG.test(kennung)}>
          {laedt ? 'Lädt hoch …' : 'Hochladen'}
        </button>
      </div>
      {ersetzt && <p className={stil.leise}>Diese Kennung gibt es schon: Die hochgeladene Datei ersetzt die bisherige Quelle dieses Feeds.</p>}
    </form>
  );
}
