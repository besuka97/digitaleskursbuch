import { VERKEHRSMITTEL, type VerkehrsmittelId } from '@kursbuch/shared';
import stil from './Editor.module.css';

/** Namen aus einem Textfeld: mit Komma getrennt, ohne Leeres. */
export const ausText = (t: string) => t.split(',').map((s) => s.trim()).filter(Boolean);

/**
 * Was „alle Linien“ ausnimmt. Gespeichert ist diese Wahl als Filter „alle außer“: Dessen Namensliste und der
 * feste Ausschluss wirken dort gleich und stehen deshalb in einem Feld.
 */
export const ausgenommenText = (namen: string, ausschluss: string) => [...new Set([...ausText(namen), ...ausText(ausschluss)])].join(', ');

/**
 * Die Felder eines Linienfilters: bei „alle Linien“ Verkehrsmittel und Ausnahmen, bei „nach Liniennamen“ davor
 * die Namen. `fuer` unterscheidet mehrere Filter auf einer Seite (Anschlussleisten).
 */
export function Linienfilter(p: {
  alle: boolean;
  namen: string;
  ausgenommen: string;
  arten: VerkehrsmittelId[];
  fuer?: string;
  platzhalter?: string;
  onNamen: (text: string) => void;
  onAusgenommen: (text: string) => void;
  onArten: (arten: VerkehrsmittelId[]) => void;
}) {
  const zusatz = p.fuer ? ` für ${p.fuer}` : '';
  return (
    <>
      {!p.alle && (
        <label className={stil.feld}>
          <span>Liniennamen, mit Komma getrennt</span>
          <input type="text" value={p.namen} placeholder={p.platzhalter ?? 'z. B. S1, S11'} onChange={(e) => p.onNamen(e.target.value)} />
        </label>
      )}
      <div className={stil.feld} role="group" aria-label={`Verkehrsmittel${zusatz}`}>
        <span>Verkehrsmittel</span>
        <p className={stil.wahlzeile}>
          <label>
            <input type="checkbox" checked={p.arten.length === 0} onChange={() => p.onArten([])} /> alle
          </label>
          {VERKEHRSMITTEL.map(({ id, name }) => (
            <label key={id}>
              <input type="checkbox" checked={p.arten.includes(id)} onChange={(e) => p.onArten(e.target.checked ? [...p.arten, id] : p.arten.filter((t) => t !== id))} /> {name}
            </label>
          ))}
        </p>
      </div>
      <label className={stil.feld}>
        <span>Ausgenommen (Liniennamen, mit Komma getrennt)</span>
        <input type="text" value={p.ausgenommen} placeholder="z. B. SEV" onChange={(e) => p.onAusgenommen(e.target.value)} />
      </label>
    </>
  );
}
