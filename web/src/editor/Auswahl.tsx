import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react';
import { ApiFehler } from '../api';
import stil from './Editor.module.css';

export interface Option<T> {
  schluessel: string;
  /** Was die Zeile zeigt. */
  inhalt: ReactNode;
  /** Name für Vorleseprogramme und Suche nach der Option. */
  name: string;
  wert: T;
}

interface Props<T> {
  name: string;
  platzhalter?: string;
  /** Liefert die Treffer zum Suchtext; überholte Anfragen werden abgebrochen. */
  suche: (text: string, signal: AbortSignal) => Promise<Option<T>[]>;
  onWahl: (wert: T) => void;
  /** Ab so vielen Zeichen wird gesucht. */
  abZeichen?: number;
  feldRef?: Ref<HTMLInputElement>;
}

/** Wartezeit nach der letzten Eingabe, bevor gesucht wird. */
const VERZOEGERUNG = 200;

/** Suchfeld mit Trefferliste: tippen, mit Pfeiltasten oder Zeiger wählen. Nach der Wahl ist das Feld wieder leer. */
export function Auswahl<T>({ name, platzhalter, suche, onWahl, abZeichen = 2, feldRef }: Props<T>) {
  const [text, setText] = useState('');
  const [treffer, setTreffer] = useState<Option<T>[] | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [aktiv, setAktiv] = useState(0);
  const listeId = useId();
  const sucheRef = useRef(suche);
  sucheRef.current = suche;

  useEffect(() => {
    const t = text.trim();
    if (t.length < abZeichen) {
      setTreffer(null);
      return;
    }
    const abbruch = new AbortController();
    const wecker = setTimeout(() => {
      sucheRef.current(t, abbruch.signal).then(
        (neu) => {
          if (abbruch.signal.aborted) return;
          setTreffer(neu);
          setAktiv(0);
          setFehler(null);
        },
        (f) => {
          if (!abbruch.signal.aborted) setFehler(f instanceof ApiFehler ? f.meldung : 'Die Suche ist fehlgeschlagen.');
        },
      );
    }, VERZOEGERUNG);
    return () => {
      clearTimeout(wecker);
      abbruch.abort();
    };
  }, [text, abZeichen]);

  const waehle = (o: Option<T>) => {
    onWahl(o.wert);
    setText('');
    setTreffer(null);
  };
  const offen = treffer !== null;

  return (
    <div className={stil.auswahl}>
      <input
        ref={feldRef}
        type="text"
        role="combobox"
        aria-label={name}
        aria-expanded={offen}
        aria-controls={listeId}
        aria-autocomplete="list"
        aria-activedescendant={offen && treffer[aktiv] ? `${listeId}-${aktiv}` : undefined}
        placeholder={platzhalter ?? name}
        autoComplete="off"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setText('');
            setTreffer(null);
          } else if (offen && treffer.length > 0) {
            if (e.key === 'ArrowDown') setAktiv((i) => (i + 1) % treffer.length);
            else if (e.key === 'ArrowUp') setAktiv((i) => (i - 1 + treffer.length) % treffer.length);
            else if (e.key === 'Enter') waehle(treffer[aktiv]!);
            else return;
            e.preventDefault();
          } else if (e.key === 'Enter') e.preventDefault();
        }}
      />
      {offen && (
        <ul id={listeId} role="listbox" aria-label={name} className={stil.treffer}>
          {treffer.map((o, i) => (
            // mousedown statt click: Das Feld soll den Fokus behalten.
            <li key={o.schluessel} id={`${listeId}-${i}`} role="option" aria-selected={i === aktiv} aria-label={o.name} onMouseDown={(e) => e.preventDefault()} onClick={() => waehle(o)}>
              {o.inhalt}
            </li>
          ))}
          {treffer.length === 0 && <li className={stil.leise}>Nichts gefunden.</li>}
        </ul>
      )}
      {fehler && (
        <p className={stil.fehler} role="alert">
          {fehler}
        </p>
      )}
    </div>
  );
}
