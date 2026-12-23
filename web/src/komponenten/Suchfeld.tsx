import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { landPfad } from '../land';
import stil from './Kopf.module.css';

/**
 * Suchfeld im gelben Band. Der Suchtext steht in der Adresse der Startseite (`?suche=`); wer auf einer anderen
 * Seite tippt, wechselt dorthin.
 */
export function Suchfeld() {
  const { land } = useParams();
  const ort = useLocation();
  const navigate = useNavigate();
  const [parameter] = useSearchParams();
  const start = landPfad(land) || '/';
  const aufStart = ort.pathname.replace(/\/$/, '') === start.replace(/\/$/, '');
  const ausAdresse = aufStart ? (parameter.get('suche') ?? '') : '';
  const [text, setText] = useState(ausAdresse);
  const feld = useRef<HTMLInputElement | null>(null);
  // Eigene, noch nicht in der Adresse angekommene Eingaben: Die Adresse folgt dem Tippen mit Verzug und darf es nicht überschreiben.
  const unterwegs = useRef<string[]>([]);

  useEffect(() => {
    const stelle = unterwegs.current.indexOf(ausAdresse);
    if (stelle >= 0) unterwegs.current.splice(0, stelle + 1);
    else {
      unterwegs.current = [];
      setText(ausAdresse);
    }
  }, [ausAdresse]);

  // Nach dem Wechsel von einer anderen Seite weiterschreiben können; eine bloß geöffnete Adresse mit Suchtext
  // zieht den Fokus nicht an sich (auf dem Handy klappte sonst die Tastatur über den Treffern auf).
  useEffect(() => {
    const e = feld.current;
    if (!e || !(ort.state as { suchen?: boolean } | null)?.suchen) return;
    e.focus();
    e.setSelectionRange(e.value.length, e.value.length);
    // nur beim Einhängen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const aendere = (wert: string) => {
    setText(wert);
    unterwegs.current.push(wert);
    navigate(wert === '' ? start : `${start}?suche=${encodeURIComponent(wert)}`, aufStart ? { replace: true } : { state: { suchen: true } });
  };

  return (
    <form className={stil.suche} role="search" onSubmit={(e) => e.preventDefault()}>
      <input
        ref={feld}
        id="suche"
        type="search"
        className={stil.feld}
        aria-label="Linie, Haltestelle oder Verkehrsunternehmen suchen"
        value={text}
        onChange={(e) => aendere(e.target.value)}
        placeholder="Linie, Haltestelle, Unternehmen"
        autoComplete="off"
        enterKeyHint="search"
      />
    </form>
  );
}
