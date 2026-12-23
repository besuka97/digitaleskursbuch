import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { AdminVorlagenBaum, AdminVorlagenLinie, AdminVorlagenZeile, GesamtArt, VerkehrsmittelId, VorlagenArt } from '@kursbuch/shared';
import type { ApiFehler } from '../api';
import { Kennzeichen } from '../komponenten/Kennzeichen';
import { nachLand } from '../land';
import { blendeAus, blendeEin, erzeugeFehlende, ladeBaum, setzeErstNachFreigabe } from './adminApi';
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

/**
 * Linien, die zur Suche und zum Kästchen passen; Unternehmen, Verkehrsmittel und Länder ohne solche Linien entfallen.
 * Länder nach Namen, die Linien ohne bekanntes Land zuletzt – wie auf den Seiten für Fahrgäste.
 */
function gefiltert(baum: AdminVorlagenBaum, suche: string, nurAusgeblendete: boolean): Land[] {
  const passt = (l: AdminVorlagenLinie) =>
    (!nurAusgeblendete || l.vorlagen.some((z) => z.ausgeblendet)) &&
    [l.name, l.unternehmen, ...l.vorlagen.map((z) => z.titel)].some((t) => t.toLowerCase().includes(suche));
  const laender = baum.laender.map((land) => ({
    ...land,
    verkehrsmittel: land.verkehrsmittel
      .map((v) => ({ ...v, unternehmen: v.unternehmen.map((u) => ({ ...u, linien: u.linien.filter(passt) })).filter((u) => u.linien.length > 0) }))
      .filter((v) => v.unternehmen.length > 0),
  }));
  return nachLand(laender.filter((l) => l.verkehrsmittel.length > 0), (l) => l.land).map((g) => ({ ...g.eintraege[0]!, name: g.name }));
}

const linienZahl = (unternehmen: { linien: unknown[] }[]) => unternehmen.reduce((n, u) => n + u.linien.length, 0);

export function Vorlagen() {
  const [baum, setBaum] = useState<AdminVorlagenBaum | null>(null);
  const [eingabe, setEingabe] = useState('');
  const [nurAusgeblendete, setNurAusgeblendete] = useState(false);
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

  const erzeuge = () =>
    fuehreAus(async () => {
      const { geschrieben } = await erzeugeFehlende();
      setMeldung(geschrieben === 1 ? '1 Vorlage geschrieben.' : `${geschrieben} Vorlagen geschrieben.`);
    });

  const suche = eingabe.trim().toLowerCase();
  const offen = (knoten: string) => (suche ? !zugeklappt.has(knoten) : aufgeklappt.has(knoten));
  const klappe = (knoten: string) => (suche ? setZugeklappt : setAufgeklappt)((m) => umgeschaltet(m, knoten));
  const sichtbarerBaum = baum ? gefiltert(baum, suche, nurAusgeblendete) : [];
  const fehler = aktionsFehler ?? ladeFehler;

  return (
    <>
      <div className={stil.titelzeile}>
        <h1>Vorlagen</h1>
        <p>{baum && `${baum.zahlen.sichtbar} sichtbar · ${baum.zahlen.ausgeblendet} ausgeblendet`}</p>
        <Link className={stil.knopf} to="/admin/vorlagen/neu">
          Neue Vorlage
        </Link>
        <button type="button" className={stil.knopf} disabled={laeuft} onClick={erzeuge}>
          Fehlende erzeugen
        </button>
      </div>
      {meldung && <p role="status">{meldung}</p>}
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
          <input type="checkbox" checked={nurAusgeblendete} onChange={(e) => setNurAusgeblendete(e.target.checked)} />
          nur Linien mit ausgeblendeten Vorlagen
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
                                  </div>
                                  {offen(uKnoten) && (
                                    <ul>
                                      {u.linien.map((l) => {
                                        const knoten = `${uKnoten}\u0001${l.schluessel}`;
                                        return <Linie key={knoten} linie={l} verkehrsmittel={v.id} offen={offen(knoten)} gesperrt={laeuft} onKlappen={() => klappe(knoten)} onAendern={aendere} />;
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

function Linie(p: { linie: AdminVorlagenLinie; verkehrsmittel: VerkehrsmittelId; offen: boolean; gesperrt: boolean; onKlappen: () => void; onAendern: Aendern }) {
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
          <Link className={stil.textknopf} to={`/admin/daten?${new URLSearchParams({ unternehmen: l.unternehmen, linie: l.name, farbe: l.farbe ?? '' })}`}>
            Farbe ändern
          </Link>
        )}
      </div>
      {p.offen && (
        <ul>
          {l.vorlagen.map((z) => (
            <Zeile key={z.ids[0]} zeile={z} gesperrt={p.gesperrt} onAendern={p.onAendern} />
          ))}
        </ul>
      )}
    </li>
  );
}

function Zeile(p: { zeile: AdminVorlagenZeile; gesperrt: boolean; onAendern: Aendern }) {
  const z = p.zeile;
  return (
    <li className={stil.zeile} data-ausgeblendet={z.ausgeblendet || undefined}>
      <span className={stil.art}>{ARTEN[z.art]}</span>
      <span className={stil.titel}>{z.titel}</span>
      <span className={stil.verweise}>
        {!z.ausgeblendet &&
          z.ids.map((id, i) => (
            <Link key={id} to={`/tabelle/${encodeURIComponent(id)}`} target="_blank" aria-label={RICHTUNGEN[i]!.name}>
              {RICHTUNGEN[i]!.zeichen}
            </Link>
          ))}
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
