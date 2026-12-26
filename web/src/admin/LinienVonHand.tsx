import { useId, useState, type FormEvent } from 'react';
import { VERKEHRSMITTEL, type AdminLinie, type VerkehrsmittelId } from '@kursbuch/shared';
import type { ApiFehler } from '../api';
import { fuehreLinienZusammen, stufeLinienUm, sucheAdminLinien } from './adminApi';
import stil from './Admin.module.css';

const nameVon = (vm: VerkehrsmittelId) => VERKEHRSMITTEL.find((v) => v.id === vm)?.name ?? vm;

/**
 * Linien des Bestands von Hand umstufen und zusammenführen: suchen, ankreuzen, anwenden. Das gilt für den Bestand,
 * wie er ist; ein Import bildet die Linien neu, das Speichern der Vorgaben stuft wieder nach ihnen ein.
 */
export function LinienVonHand() {
  const kennung = useId();
  const [suche, setSuche] = useState('');
  /** Die Suche, zu der `linien` gehört: Nach einer Änderung wird sie wiederholt. */
  const [gesucht, setGesucht] = useState<string | null>(null);
  const [linien, setLinien] = useState<AdminLinie[]>([]);
  const [gewaehlt, setGewaehlt] = useState<number[]>([]);
  const [bleibt, setBleibt] = useState<number | null>(null);
  const [ziel, setZiel] = useState<VerkehrsmittelId>('ubahn');
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);

  const auswahl = linien.filter((l) => gewaehlt.includes(l.id));
  /** Ohne eigene Wahl bleibt die Linie mit den meisten Fahrten. */
  const haupt = auswahl.find((l) => l.id === bleibt) ?? [...auswahl].sort((a, b) => b.fahrten - a.fahrten)[0];

  async function lade(text: string) {
    const treffer = await sucheAdminLinien(text);
    setLinien(treffer);
    setGesucht(text);
    setGewaehlt((g) => g.filter((id) => treffer.some((l) => l.id === id)));
  }
  async function tue(aufgabe: () => Promise<string>) {
    setLaeuft(true);
    setMeldung(null);
    setFehler(null);
    try {
      const text = await aufgabe();
      await lade(gesucht ?? suche);
      setMeldung(text);
    } catch (f) {
      setFehler((f as ApiFehler).meldung ?? 'Das hat nicht geklappt.');
    }
    setLaeuft(false);
  }
  const finde = (e: FormEvent) => {
    e.preventDefault();
    setMeldung(null);
    setFehler(null);
    void lade(suche).catch((f) => setFehler((f as ApiFehler).meldung ?? 'Die Suche hat nicht geklappt.'));
  };

  return (
    <section className={stil.block} aria-labelledby={kennung}>
      <h2 id={kennung}>Linien von Hand</h2>
      <p className={stil.leise}>
        Einzelne Linien des Bestands umstufen oder zusammenführen, etwa wenn der Feed eine Linie in zwei Routen verschiedener Verkehrsmittel liefert. Das wirkt sofort, gilt aber nur bis zum nächsten Import; auch das Speichern der Vorgaben oben stuft
        wieder nach ihnen ein. Dauerhaft wird eine Einstufung erst als Vorgabe.
      </p>
      <form className={stil.datenFuss} onSubmit={finde}>
        <input aria-label="Linie suchen" placeholder="Linie und Unternehmen, z. B. 16 Köln" size={34} value={suche} onChange={(e) => setSuche(e.target.value)} />
        <button type="submit" className={stil.knopf} disabled={suche.trim() === ''}>
          Suchen
        </button>
      </form>
      {gesucht !== null && linien.length === 0 && <p className={stil.leise}>Keine Linie gefunden. Jedes Wort muss der Name der Linie sein oder im Unternehmen stehen.</p>}
      {linien.length > 0 && (
        <table className={stil.daten}>
          <thead>
            <tr>
              <th />
              <th>Linie</th>
              <th>Unternehmen</th>
              <th>Verkehrsmittel</th>
              <th>Laufweg</th>
              <th>Fahrten</th>
              <th>Routen</th>
            </tr>
          </thead>
          <tbody>
            {linien.map((l) => (
              <tr key={l.id}>
                <td>
                  <input
                    type="checkbox" checked={gewaehlt.includes(l.id)} aria-label={`${l.name}, ${l.unternehmen}, ${l.von} – ${l.nach} wählen`}
                    onChange={(e) => setGewaehlt(e.target.checked ? [...gewaehlt, l.id] : gewaehlt.filter((id) => id !== l.id))}
                  />
                </td>
                <td>{l.name}</td>
                <td>{l.unternehmen}</td>
                <td>{nameVon(l.verkehrsmittel)}</td>
                <td>
                  {l.von} – {l.nach}
                </td>
                <td>{l.fahrten}</td>
                <td>{l.routen}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {auswahl.length > 0 && (
        <>
          <div className={stil.datenFuss}>
            <select aria-label="Neues Verkehrsmittel" value={ziel} onChange={(e) => setZiel(e.target.value as VerkehrsmittelId)}>
              {VERKEHRSMITTEL.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
            <button
              type="button" className={stil.knopf} disabled={laeuft}
              onClick={() =>
                void tue(async () => {
                  const e = await stufeLinienUm(gewaehlt, ziel);
                  return e.linien === 0 ? 'Die gewählten Linien sind schon so eingestuft.' : `${e.linien} Linien umgestuft, ${e.erzeugt} Vorlagen neu.`;
                })
              }
            >
              {auswahl.length === 1 ? 'Linie umstufen' : `${auswahl.length} Linien umstufen`}
            </button>
          </div>
          {auswahl.length > 1 && haupt && (
            <div className={stil.datenFuss}>
              <label>
                Es bleibt{' '}
                <select aria-label="Diese Linie bleibt" value={haupt.id} onChange={(e) => setBleibt(Number(e.target.value))}>
                  {auswahl.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}, {l.unternehmen}, {nameVon(l.verkehrsmittel)}, {l.fahrten} Fahrten
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button" className={stil.knopf} disabled={laeuft}
                onClick={() => {
                  if (!window.confirm(`${auswahl.length} Linien zu einer zusammenführen? Die übrigen gehen in „${haupt.name}, ${haupt.unternehmen}“ auf; ihre erzeugten Vorlagen werden entfernt.`)) return;
                  void tue(async () => {
                    const e = await fuehreLinienZusammen(haupt.id, gewaehlt);
                    return `${e.linien} Linien aufgegangen, ${e.entfernt} Vorlagen entfernt, ${e.erzeugt} neu erzeugt.`;
                  });
                }}
              >
                {auswahl.length} Linien zusammenführen
              </button>
            </div>
          )}
        </>
      )}
      {laeuft && <p className={stil.leise}>Wird angewendet …</p>}
      {meldung && <p role="status">{meldung}</p>}
      {fehler && (
        <p className={stil.fehler} role="alert">
          {fehler}
        </p>
      )}
    </section>
  );
}
