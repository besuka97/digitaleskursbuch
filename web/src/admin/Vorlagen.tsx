import { useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { gegenKennung } from '@kursbuch/shared';
import type { AdminVorlagenBaum, AdminVorlagenLinie, AdminVorlagenZeile, ErzeugeAuftrag, ErzeugeErgebnis, GesamtArt, VerkehrsmittelId, VorlagenArt } from '@kursbuch/shared';
import type { ApiFehler } from '../api';
import { Kennzeichen } from '../komponenten/Kennzeichen';
import { nachLand } from '../land';
import { blendeAus, blendeEin, erzeugeVorlagen, ladeBaum, loescheVorlagen, setzeErstNachFreigabe } from './adminApi';
import stil from './Admin.module.css';

const ARTEN: Record<VorlagenArt, string> = { linie: 'Linie', familie: 'Familie', strecke: 'Strecke' };

const FREIGABE_ARTEN: { art: GesamtArt; name: string }[] = [
  { art: 'familie', name: 'Familien' },
  { art: 'strecke', name: 'Strecken' },
];

/** Namen der Verweise: erst die Hinrichtung, dann die Rückrichtung. */
const RICHTUNGEN = [
  { zeichen: '→', name: 'Hinrichtung öffnen' },
  { zeichen: '←', name: 'Rückrichtung öffnen' },
];

const BEARBEITEN = ['Hinrichtung bearbeiten', 'Rückrichtung bearbeiten'];

type Aendern = (aendern: typeof blendeAus, ids: string[]) => void;

function umgeschaltet(menge: ReadonlySet<string>, wert: string): ReadonlySet<string> {
  const neu = new Set(menge);
  if (!neu.delete(wert)) neu.add(wert);
  return neu;
}

type Land = AdminVorlagenBaum['laender'][number] & { name: string };

/** Was die Liste zeigt: alle Linien oder nur die mit Vorlagen eines Merkmals. */
interface Merkmale {
  ausgeblendet: boolean;
  bearbeitet: boolean;
  verwaist: boolean;
}

/** Rückfrage vor einer Aktion, die Dateien überschreibt oder löscht. */
type Frage = { art: 'loeschen' | 'erzeugen'; ids: string[] } | { art: 'alle' };

const anzahl = (n: number, eine: string, mehrere: string) => (n === 1 ? `1 ${eine}` : `${n} ${mehrere}`);

/** Was der Generator getan hat, in einem Satz. */
function bericht(e: ErzeugeErgebnis): string {
  const teile = [`${anzahl(e.geschrieben, 'Vorlage', 'Vorlagen')} geschrieben`];
  if (e.bearbeitet > 0) teile.push(`${anzahl(e.bearbeitet, 'bearbeitete', 'bearbeitete')} belassen`);
  if (e.uebersprungen - e.bearbeitet > 0) teile.push(`${anzahl(e.uebersprungen - e.bearbeitet, 'vorhandene', 'vorhandene')} belassen`);
  if (e.fehlend?.length) teile.push(`${anzahl(e.fehlend.length, 'lässt', 'lassen')} sich aus den Fahrplandaten nicht erzeugen`);
  return `${teile.join(', ')}.`;
}

const idsVon = (linien: AdminVorlagenLinie[]) => [...new Set(linien.flatMap((l) => l.vorlagen.flatMap((z) => z.ids)))];

/**
 * Linien, die zur Suche und zum Kästchen passen; Unternehmen, Verkehrsmittel und Länder ohne solche Linien entfallen.
 * Länder nach Namen, die Linien ohne bekanntes Land zuletzt – wie auf den Seiten für Fahrgäste.
 */
function gefiltert(baum: AdminVorlagenBaum, suche: string, nur: Merkmale): Land[] {
  // Bearbeitete und verwaiste: Von der Linie bleiben nur diese Vorlagen, damit „alle wählen“ genau sie trifft.
  const zeilen = (l: AdminVorlagenLinie) => l.vorlagen.filter((z) => (!nur.bearbeitet || z.bearbeitet) && (!nur.verwaist || z.verwaist));
  const passt = (l: AdminVorlagenLinie) =>
    l.vorlagen.length > 0 &&
    (!nur.ausgeblendet || l.vorlagen.some((z) => z.ausgeblendet)) &&
    [l.name, l.unternehmen, ...l.vorlagen.map((z) => z.titel)].some((t) => t.toLowerCase().includes(suche));
  const laender = baum.laender.map((land) => ({
    ...land,
    verkehrsmittel: land.verkehrsmittel
      .map((v) => ({
        ...v,
        unternehmen: v.unternehmen
          .map((u) => ({ ...u, linien: (nur.bearbeitet || nur.verwaist ? u.linien.map((l) => ({ ...l, vorlagen: zeilen(l) })) : u.linien).filter(passt) }))
          .filter((u) => u.linien.length > 0),
      }))
      .filter((v) => v.unternehmen.length > 0),
  }));
  return nachLand(laender.filter((l) => l.verkehrsmittel.length > 0), (l) => l.land).map((g) => ({ ...g.eintraege[0]!, name: g.name }));
}

const linienZahl = (unternehmen: { linien: unknown[] }[]) => unternehmen.reduce((n, u) => n + u.linien.length, 0);

export function Vorlagen() {
  const [baum, setBaum] = useState<AdminVorlagenBaum | null>(null);
  // `?suche=…` kommt von der Seite „Daten“.
  const [parameter] = useSearchParams();
  const [eingabe, setEingabe] = useState(() => parameter.get('suche') ?? '');
  const [nur, setNur] = useState<Merkmale>({ ausgeblendet: false, bearbeitet: false, verwaist: false });
  /** Gewählte Vorlagen (Kennungen), für die Aktionen der Auswahlleiste. */
  const [gewaehlt, setGewaehlt] = useState<ReadonlySet<string>>(new Set());
  const [frage, setFrage] = useState<Frage | null>(null);
  const [auchBearbeitete, setAuchBearbeitete] = useState(false);
  const [auchGesamt, setAuchGesamt] = useState(false);
  /** Ohne Suche ist alles zu und `aufgeklappt` zählt; mit Suche sind die Treffer offen und `zugeklappt` zählt. */
  const [aufgeklappt, setAufgeklappt] = useState<ReadonlySet<string>>(new Set());
  const [zugeklappt, setZugeklappt] = useState<ReadonlySet<string>>(new Set());
  const [laeuft, setLaeuft] = useState(false);
  const [ladeFehler, setLadeFehler] = useState<string | null>(null);
  const [aktionsFehler, setAktionsFehler] = useState<string | null>(null);
  const [meldung, setMeldung] = useState<string | null>(null);

  /** Der bisherige Baum bleibt stehen, bis der neue da ist: So bleibt auch die Bildlaufposition. */
  async function lade(signal?: AbortSignal) {
    try {
      const neu = await ladeBaum(signal);
      setBaum(neu);
      setLadeFehler(null);
    } catch (f) {
      if (!signal?.aborted) setLadeFehler((f as ApiFehler).meldung);
    }
  }

  useEffect(() => {
    const abbruch = new AbortController();
    void lade(abbruch.signal);
    return () => abbruch.abort();
  }, []);

  /** Führt eine Änderung am Bestand aus und lädt den Baum danach neu. */
  async function fuehreAus(aktion: () => Promise<void>) {
    setLaeuft(true);
    setAktionsFehler(null);
    setMeldung(null);
    try {
      await aktion();
    } catch (f) {
      setAktionsFehler((f as ApiFehler).meldung);
    }
    await lade();
    setLaeuft(false);
  }

  const aendere: Aendern = (aendern, ids) =>
    void fuehreAus(async () => {
      await aendern(ids);
    });

  const schalteFreigabe = (arten: GesamtArt[], art: GesamtArt) =>
    void fuehreAus(async () => {
      await setzeErstNachFreigabe(arten.includes(art) ? arten.filter((a) => a !== art) : [...arten, art]);
    });

  const erzeuge = (auftrag: ErzeugeAuftrag = {}) =>
    fuehreAus(async () => {
      setFrage(null);
      setMeldung(bericht(await erzeugeVorlagen(auftrag)));
    });

  const loesche = (ids: string[]) =>
    fuehreAus(async () => {
      setFrage(null);
      const { geloescht } = await loescheVorlagen(ids);
      setGewaehlt(new Set());
      setMeldung(`${anzahl(geloescht, 'Vorlage', 'Vorlagen')} gelöscht.`);
    });

  /** Wählt alle genannten Vorlagen, oder hebt ihre Wahl auf, wenn schon alle gewählt sind. */
  const waehle = (ids: string[]) =>
    setGewaehlt((alt) => {
      const neu = new Set(alt);
      if (ids.every((id) => neu.has(id))) for (const id of ids) neu.delete(id);
      else for (const id of ids) neu.add(id);
      return neu;
    });

  const suche = eingabe.trim().toLowerCase();
  const offen = (knoten: string) => (suche ? !zugeklappt.has(knoten) : aufgeklappt.has(knoten));
  const klappe = (knoten: string) => (suche ? setZugeklappt : setAufgeklappt)((m) => umgeschaltet(m, knoten));
  const sichtbarerBaum = baum ? gefiltert(baum, suche, nur) : [];
  // Was es nicht mehr gibt (gelöscht, neu eingelesen), zählt nicht zur Auswahl.
  const vorhanden = baum ? new Set(idsVon(baum.laender.flatMap((l) => l.verkehrsmittel.flatMap((v) => v.unternehmen.flatMap((u) => u.linien))))) : new Set<string>();
  const auswahl = [...gewaehlt].filter((id) => vorhanden.has(id));
  const auswahlKaestchen = (name: string, linien: AdminVorlagenLinie[]) => <Auswahl name={name} ids={idsVon(linien)} gewaehlt={gewaehlt} onWahl={waehle} />;
  const fehler = aktionsFehler ?? ladeFehler;

  return (
    <>
      <div className={stil.titelzeile}>
        <h1>Vorlagen</h1>
        <p>{baum && `${baum.zahlen.sichtbar} sichtbar · ${baum.zahlen.ausgeblendet} ausgeblendet`}</p>
        <Link className={stil.knopf} to="/admin/vorlagen/neu">
          Neue Vorlage
        </Link>
        <button type="button" className={stil.knopf} disabled={laeuft} onClick={() => void erzeuge()}>
          Fehlende erzeugen
        </button>
        <button type="button" className={stil.knopf} disabled={laeuft} onClick={() => setFrage({ art: 'alle' })}>
          Alle neu erzeugen …
        </button>
      </div>
      {meldung && <p role="status">{meldung}</p>}
      {frage && (
        <div role="alertdialog" aria-label="Rückfrage" className={stil.frage}>
          {frage.art === 'loeschen' && <p>{anzahl(frage.ids.length, 'Vorlage', 'Vorlagen')} löschen? Die Dateien werden entfernt; die Tabellen verschwinden für Fahrgäste sofort.</p>}
          {frage.art === 'erzeugen' && (
            <p>
              {anzahl(frage.ids.length, 'Vorlage', 'Vorlagen')} neu erzeugen? Der bisherige Inhalt wird überschrieben
              {auchBearbeitete ? ', auch der in der Verwaltung bearbeitete.' : '; in der Verwaltung bearbeitete bleiben stehen.'}
            </p>
          )}
          {frage.art === 'alle' && (
            <>
              <p>Alle Vorlagen aus den Fahrplandaten neu erzeugen? Vorhandene werden überschrieben. Bei großen Datenbeständen dauert das einige Minuten.</p>
              <label>
                <input type="checkbox" checked={auchGesamt} onChange={(e) => setAuchGesamt(e.target.checked)} />
                auch Familien und Strecken anlegen
              </label>
            </>
          )}
          {frage.art !== 'loeschen' && (
            <label>
              <input type="checkbox" checked={auchBearbeitete} onChange={(e) => setAuchBearbeitete(e.target.checked)} />
              auch bearbeitete überschreiben
            </label>
          )}
          <div className={stil.frageKnoepfe}>
            <button
              type="button"
              className={stil.knopf}
              disabled={laeuft}
              onClick={() => {
                if (frage.art === 'loeschen') void loesche(frage.ids);
                else void erzeuge({ ...(frage.art === 'erzeugen' ? { ids: frage.ids } : { gesamt: auchGesamt }), ueberschreiben: true, auchBearbeitete });
              }}
            >
              {frage.art === 'loeschen' ? 'Ja, löschen' : 'Ja, neu erzeugen'}
            </button>
            <button type="button" className={stil.knopf} onClick={() => setFrage(null)}>
              Abbrechen
            </button>
          </div>
        </div>
      )}
      {auswahl.length > 0 && (
        <div role="region" aria-label="Auswahl" className={stil.auswahlLeiste}>
          <strong>{anzahl(auswahl.length, 'Vorlage', 'Vorlagen')} gewählt</strong>
          <button type="button" className={stil.knopf} disabled={laeuft} onClick={() => setFrage({ art: 'erzeugen', ids: auswahl })}>
            Neu erzeugen …
          </button>
          <button type="button" className={stil.knopf} disabled={laeuft} onClick={() => void erzeuge({ ids: auswahl })}>
            Fehlende erzeugen
          </button>
          <button type="button" className={stil.knopf} disabled={laeuft} onClick={() => aendere(blendeAus, auswahl)}>
            Ausblenden
          </button>
          <button type="button" className={stil.knopf} disabled={laeuft} onClick={() => aendere(blendeEin, auswahl)}>
            Einblenden
          </button>
          <button type="button" className={stil.knopf} disabled={laeuft} onClick={() => setFrage({ art: 'loeschen', ids: auswahl })}>
            Löschen …
          </button>
          <button type="button" className={stil.textknopf} onClick={() => setGewaehlt(new Set())}>
            Auswahl aufheben
          </button>
        </div>
      )}
      <div className={stil.filter}>
        <input
          type="search"
          aria-label="Suche"
          placeholder="Suche …"
          autoComplete="off"
          value={eingabe}
          onChange={(e) => {
            setEingabe(e.target.value);
            setZugeklappt(new Set());
            setMeldung(null);
          }}
        />
        <label>
          <input type="checkbox" checked={nur.ausgeblendet} onChange={(e) => setNur({ ...nur, ausgeblendet: e.target.checked })} />
          nur Linien mit ausgeblendeten Vorlagen
        </label>
        <label>
          <input type="checkbox" checked={nur.bearbeitet} onChange={(e) => setNur({ ...nur, bearbeitet: e.target.checked })} />
          nur bearbeitete
        </label>
        <label>
          <input type="checkbox" checked={nur.verwaist} onChange={(e) => setNur({ ...nur, verwaist: e.target.checked })} />
          nur verwaiste
        </label>
      </div>
      {baum && (
        <div className={`${stil.filter} ${stil.freigabe}`} role="group" aria-label="Erst nach Freigabe zeigen">
          <span aria-hidden="true">Erst nach Freigabe zeigen:</span>
          {FREIGABE_ARTEN.map(({ art, name }) => (
            <label key={art}>
              <input type="checkbox" checked={baum.erstNachFreigabe.includes(art)} disabled={laeuft} onChange={() => schalteFreigabe(baum.erstNachFreigabe, art)} />
              {name}
            </label>
          ))}
        </div>
      )}
      {fehler && (
        <p className={stil.fehler} role="alert">
          {fehler}
        </p>
      )}
      {baum && sichtbarerBaum.length === 0 && <p>Für diese Auswahl gibt es keine Vorlagen.</p>}
      <ul className={stil.baum}>
        {sichtbarerBaum.map((land) => {
          const landKnoten = `land\u0001${land.land}`;
          return (
            <li key={landKnoten}>
              <div className={stil.knoten}>
                <Schalter offen={offen(landKnoten)} onClick={() => klappe(landKnoten)}>
                  <strong>{land.name}</strong> <span className={stil.leise}>({land.verkehrsmittel.reduce((n, v) => n + linienZahl(v.unternehmen), 0)})</span>
                </Schalter>
                {auswahlKaestchen(land.name, land.verkehrsmittel.flatMap((v) => v.unternehmen.flatMap((u) => u.linien)))}
              </div>
              {offen(landKnoten) && (
                <ul>
                  {land.verkehrsmittel.map((v) => {
                    const vmKnoten = `${landKnoten}\u0001${v.id}`;
                    return (
                      <li key={vmKnoten}>
                        <div className={stil.knoten}>
                          <Schalter offen={offen(vmKnoten)} onClick={() => klappe(vmKnoten)}>
                            <strong>{v.name}</strong> <span className={stil.leise}>({linienZahl(v.unternehmen)})</span>
                          </Schalter>
                          {auswahlKaestchen(`${land.name}, ${v.name}`, v.unternehmen.flatMap((u) => u.linien))}
                        </div>
                        {offen(vmKnoten) && (
                          <ul>
                            {v.unternehmen.map((u) => {
                              const uKnoten = `${vmKnoten}\u0001${u.name}`;
                              return (
                                <li key={uKnoten}>
                                  <div className={stil.knoten}>
                                    <Schalter offen={offen(uKnoten)} onClick={() => klappe(uKnoten)}>
                                      <span>{u.name || 'Ohne Unternehmen'}</span> <span className={stil.leise}>({u.linien.length})</span>
                                    </Schalter>
                                    {auswahlKaestchen(u.name || 'Ohne Unternehmen', u.linien)}
                                  </div>
                                  {offen(uKnoten) && (
                                    <ul>
                                      {u.linien.map((l) => {
                                        const knoten = `${uKnoten}\u0001${l.schluessel}`;
                                        return <Linie key={knoten} linie={l} verkehrsmittel={v.id} offen={offen(knoten)} gesperrt={laeuft} onKlappen={() => klappe(knoten)} onAendern={aendere} gewaehlt={gewaehlt} onWahl={waehle} />;
                                      })}
                                    </ul>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Schalter(p: { offen: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={stil.schalter} aria-expanded={p.offen} onClick={p.onClick}>
      <span className={stil.pfeil} aria-hidden="true">
        {p.offen ? '▾' : '▸'}
      </span>
      {p.children}
    </button>
  );
}

/** Kästchen, das alle Vorlagen unter einem Knoten wählt; halb gesetzt, wenn nur ein Teil gewählt ist. */
function Auswahl(p: { name: string; ids: string[]; gewaehlt: ReadonlySet<string>; onWahl: (ids: string[]) => void }) {
  const zahl = p.ids.filter((id) => p.gewaehlt.has(id)).length;
  return (
    <input
      type="checkbox"
      className={stil.auswahl}
      aria-label={`${p.name}: alle Vorlagen wählen`}
      checked={zahl > 0 && zahl === p.ids.length}
      ref={(el) => {
        if (el) el.indeterminate = zahl > 0 && zahl < p.ids.length;
      }}
      onChange={() => p.onWahl(p.ids)}
    />
  );
}

function Linie(p: { linie: AdminVorlagenLinie; verkehrsmittel: VerkehrsmittelId; offen: boolean; gesperrt: boolean; onKlappen: () => void; onAendern: Aendern; gewaehlt: ReadonlySet<string>; onWahl: (ids: string[]) => void }) {
  const l = p.linie;
  const alleAusgeblendet = l.vorlagen.every((z) => z.ausgeblendet);
  const versteckt = l.vorlagen.reduce((n, z) => n + (z.ausgeblendet ? z.ids.length : 0), 0);
  return (
    <li>
      <div className={stil.knoten}>
        <Schalter offen={p.offen} onClick={p.onKlappen}>
          <Kennzeichen name={l.name} farbe={l.farbe} textfarbe={l.textfarbe} form={l.form} rand={l.rand} verkehrsmittel={p.verkehrsmittel} klein />{' '}
          {!p.offen && versteckt > 0 && <span className={stil.leise}>{versteckt} ausgeblendet</span>}
        </Schalter>
        {p.offen && (
          <button
            type="button"
            className={stil.textknopf}
            disabled={p.gesperrt}
            onClick={() => p.onAendern(alleAusgeblendet ? blendeEin : blendeAus, l.vorlagen.flatMap((z) => z.ids))}
          >
            {alleAusgeblendet ? 'alle einblenden' : 'alle ausblenden'}
          </button>
        )}
        {p.offen && (
          <Link className={stil.textknopf} to={`/admin/daten/linienfarben?${new URLSearchParams({ unternehmen: l.unternehmen, linie: l.name, farbe: l.farbe ?? '' })}`}>
            Farbe ändern
          </Link>
        )}
        {p.offen && (
          <Link className={stil.textknopf} to={`/admin/daten/verkehrsmittel?${new URLSearchParams({ unternehmen: l.unternehmen, linie: l.name, statt: p.verkehrsmittel })}`} title="Die Linie einem anderen Verkehrsmittel zuordnen">
            Verkehrsmittel ändern
          </Link>
        )}
        {p.offen && (
          <Link className={stil.textknopf} to={`/admin/daten/systeme?${new URLSearchParams({ suche: l.unternehmen })}`} title="Die Systeme, die dieses Unternehmen nennen">
            Systeme
          </Link>
        )}
        <Auswahl name={`Linie ${l.name}`} ids={idsVon([l])} gewaehlt={p.gewaehlt} onWahl={p.onWahl} />
      </div>
      {p.offen && (
        <ul>
          {l.vorlagen.map((z) => (
            <Zeile key={z.ids[0]} zeile={z} gesperrt={p.gesperrt} onAendern={p.onAendern} gewaehlt={p.gewaehlt} onWahl={p.onWahl} />
          ))}
        </ul>
      )}
    </li>
  );
}

function Zeile(p: { zeile: AdminVorlagenZeile; gesperrt: boolean; onAendern: Aendern; gewaehlt: ReadonlySet<string>; onWahl: (ids: string[]) => void }) {
  const z = p.zeile;
  return (
    <li className={stil.zeile} data-ausgeblendet={z.ausgeblendet || undefined} data-bearbeitet={z.bearbeitet || undefined} data-verwaist={z.verwaist || undefined}>
      <input type="checkbox" className={stil.auswahl} aria-label={`${z.titel} wählen`} checked={z.ids.every((id) => p.gewaehlt.has(id))} onChange={() => p.onWahl(z.ids)} />
      <span className={stil.art}>{ARTEN[z.art]}</span>
      <span className={stil.titel}>
        {z.titel}
        {z.bearbeitet && <span className={stil.merkmal}>bearbeitet</span>}
        {z.verwaist && <span className={`${stil.merkmal} ${stil.verwaist}`}>verwaist</span>}
      </span>
      <span className={stil.verweise}>
        {!z.ausgeblendet &&
          z.ids.map((id, i) => (
            <Link key={id} to={`/tabelle/${encodeURIComponent(id)}`} target="_blank" aria-label={RICHTUNGEN[i]!.name}>
              {RICHTUNGEN[i]!.zeichen}
            </Link>
          ))}
        {!z.ausgeblendet && z.beideRichtungen && (
          <Link to={`/tabelle/${encodeURIComponent(gegenKennung(z.ids[0]!))}`} target="_blank" aria-label={RICHTUNGEN[1]!.name} title="Aus dieser Vorlage abgeleitet">
            {RICHTUNGEN[1]!.zeichen}
          </Link>
        )}
      </span>
      <span className={stil.verweise}>
        {z.ids.map((id, i) => (
          <Link key={id} to={`/admin/vorlagen/${encodeURIComponent(id)}/bearbeiten`} aria-label={BEARBEITEN[i]!} title={BEARBEITEN[i]!}>
            ✎{z.ids.length > 1 ? RICHTUNGEN[i]!.zeichen : ''}
          </Link>
        ))}
      </span>
      <button type="button" className={stil.textknopf} disabled={p.gesperrt} onClick={() => p.onAendern(z.ausgeblendet ? blendeEin : blendeAus, z.ids)}>
        {z.ausgeblendet ? 'Einblenden' : 'Ausblenden'}
      </button>
    </li>
  );
}
