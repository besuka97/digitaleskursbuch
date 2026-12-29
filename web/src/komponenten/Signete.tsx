import type { LinienSignet } from '@kursbuch/shared';
import { Kennzeichen } from './Kennzeichen';
import stil from './Signete.module.css';

/**
 * Mehrere Liniensignets nebeneinander, mit `gross` in voller Größe; über `max` hinaus steht „+ n“. Linien neben
 * einer Hauptlinie (`neben`) stehen eine Stufe kleiner.
 */
export function Signete({ linien, max, gross = false }: { linien: LinienSignet[]; max: number; gross?: boolean }) {
  const gezeigt = linien.length > max ? linien.slice(0, max - 1) : linien;
  const rest = linien.length - gezeigt.length;
  return (
    <span className={stil.signete}>
      {gezeigt.map((l, i) => (
        <Kennzeichen key={i} name={l.name} farbe={l.farbe} textfarbe={l.textfarbe} form={l.form} rand={l.rand} verkehrsmittel={l.verkehrsmittel} klein={!gross || l.neben} winzig={!gross && l.neben} />
      ))}
      {rest > 0 && (
        <span className={stil.rest}>
          + {rest}
          <span className={stil.unsichtbar}> weitere Linien</span>
        </span>
      )}
    </span>
  );
}
