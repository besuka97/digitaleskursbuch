import { Link } from 'react-router';
import type { LinieKurz } from '@kursbuch/shared';
import { Kennzeichen } from './Kennzeichen';
import { Signete } from './Signete';
import stil from './LinienListe.module.css';

interface Props {
  linien: LinieKurz[];
  mitUnternehmen: boolean;
  /** Je Unternehmen eine Überschrift; die Linien müssen dafür nach Unternehmen geordnet ankommen. */
  gruppiert?: boolean;
  /** Einzeilige, niedrige Einträge und kleine Überschriften, für die Startseite. */
  dicht?: boolean;
  /** Macht die Überschrift eines Unternehmens zum Link auf dessen Seite. */
  firmaLink?: (unternehmen: string) => string;
}

/** Linien als Liste: Kennzeichen, Strecke der ersten Tabelle, Unternehmen. */
export function LinienListe({ linien, mitUnternehmen, gruppiert = false, dicht = false, firmaLink }: Props) {
  if (!gruppiert) return <Liste linien={linien} mitUnternehmen={mitUnternehmen} dicht={dicht} />;
  const gruppen: { unternehmen: string; linien: LinieKurz[] }[] = [];
  for (const l of linien) {
    const letzte = gruppen[gruppen.length - 1];
    if (letzte && letzte.unternehmen === l.unternehmen) letzte.linien.push(l);
    else gruppen.push({ unternehmen: l.unternehmen, linien: [l] });
  }
  const Titel = dicht ? 'h3' : 'h2';
  return (
    <>
      {gruppen.map((g) => {
        const name = g.unternehmen || 'Ohne Unternehmen';
        return (
          <section key={g.unternehmen} aria-label={name}>
            <Titel className={dicht ? stil.gruppeDicht : stil.gruppe}>{firmaLink && g.unternehmen ? <Link to={firmaLink(g.unternehmen)}>{name}</Link> : name}</Titel>
            <Liste linien={g.linien} mitUnternehmen={false} dicht={dicht} />
          </section>
        );
      })}
    </>
  );
}

function Liste({ linien, mitUnternehmen, dicht }: { linien: LinieKurz[]; mitUnternehmen: boolean; dicht: boolean }) {
  return (
    <ul className={dicht ? `${stil.liste} ${stil.dicht}` : stil.liste}>
      {linien.map((l) => (
        <li key={`${l.verkehrsmittel}|${l.name}|${l.unternehmen}|${l.familie ? l.vorlagen[0].id : ''}`}>
          <Link to={`/tabelle/${encodeURIComponent(l.vorlagen[0].id)}`} className={l.familie ? `${stil.eintrag} ${stil.mitFamilie}` : stil.eintrag}>
            {l.familie ? (
              <span className={stil.familie}>
                <Signete linien={l.familie} max={8} gross />
              </span>
            ) : (
              <Kennzeichen name={l.name} farbe={l.farbe} textfarbe={l.textfarbe} form={l.form} rand={l.rand} verkehrsmittel={l.verkehrsmittel} />
            )}
            <span className={stil.text}>
              <span className={stil.strecke}>{l.vorlagen[0].titel.replace(' → ', ' – ')}</span>
              {mitUnternehmen && l.unternehmen && <span className={stil.unternehmen}>{l.unternehmen}</span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
