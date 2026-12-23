import type { LinienSignet } from '@kursbuch/shared';
import { Kennzeichen } from './Kennzeichen';
import stil from './Signete.module.css';

/** Mehrere Liniensignets nebeneinander; über `max` hinaus steht „+ n“. */
export function Signete({ linien, max }: { linien: LinienSignet[]; max: number }) {
  const gezeigt = linien.length > max ? linien.slice(0, max - 1) : linien;
  const rest = linien.length - gezeigt.length;
  return (
    <span className={stil.signete}>
      {gezeigt.map((l, i) => (
        <Kennzeichen key={i} name={l.name} farbe={l.farbe} textfarbe={l.textfarbe} form={l.form} rand={l.rand} verkehrsmittel={l.verkehrsmittel} klein />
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
