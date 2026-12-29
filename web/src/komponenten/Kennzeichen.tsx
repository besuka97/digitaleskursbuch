import type { SignetForm, VerkehrsmittelId } from '@kursbuch/shared';
import { linienStil } from '../farben';
import stil from './Kennzeichen.module.css';

/** Liniennummer im farbigen Feld; Form und Rand kommen, wo bekannt, aus der Linienfarben-Sammlung. */
export function Kennzeichen({ name, farbe, textfarbe, verkehrsmittel, klein, winzig, form, rand }: {
  name: string; farbe: string | null; textfarbe: string | null; verkehrsmittel: VerkehrsmittelId; klein?: boolean;
  /** Noch kleiner als `klein`: die Linie neben einer Hauptlinie. */
  winzig?: boolean;
  form?: SignetForm | null; rand?: string | null;
}) {
  const klassen = [stil.kennzeichen, klein || winzig ? stil.klein : '', winzig ? stil.winzig : '', form ? stil[form] : ''].filter(Boolean).join(' ');
  return (
    <span className={klassen} style={linienStil(farbe, textfarbe, verkehrsmittel, rand)}>
      {name}
    </span>
  );
}
