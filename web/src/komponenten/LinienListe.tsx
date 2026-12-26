import { Link } from 'react-router';
import type { LinieKurz } from '@kursbuch/shared';
import { Kennzeichen } from './Kennzeichen';
import { Signete } from './Signete';
import stil from './LinienListe.module.css';

interface Props {
  linien: LinieKurz[];
  mitUnternehmen: boolean;
  /**
   * Je Gruppe eine Überschrift; die Linien müssen dafür nach Gruppe geordnet ankommen. Die Gruppe eines Eintrags
   * ist sein System (`system`), sonst sein Unternehmen.
   */
  gruppiert?: boolean;
  /** Einzeilige, niedrige Einträge und kleine Überschriften, für die Startseite. */
  dicht?: boolean;
  /** Macht die Überschrift eines Unternehmens zum Link auf dessen Seite. */
  firmaLink?: (unternehmen: string) => string;
  /** Macht die Überschrift eines Systems zum Link auf dessen Seite. */
  systemLink?: (system: string) => string;
}

/** Linien als Liste: Kennzeichen, Strecke der ersten Tabelle, Unternehmen. */
export function LinienListe({ linien, mitUnternehmen, gruppiert = false, dicht = false, firmaLink, systemLink }: Props) {
  if (!gruppiert) return <Liste linien={linien} mitUnternehmen={mitUnternehmen} dicht={dicht} />;
  // Ein System und ein Unternehmen gleichen Namens bleiben zwei Gruppen.
  const gruppen: { system: boolean; titel: string; linien: LinieKurz[] }[] = [];
  for (const l of linien) {
    const system = l.system !== undefined;
    const titel = l.system ?? l.unternehmen;
    const letzte = gruppen[gruppen.length - 1];
    if (letzte && letzte.system === system && letzte.titel === titel) letzte.linien.push(l);
    else gruppen.push({ system, titel, linien: [l] });
  }
  const Titel = dicht ? 'h3' : 'h2';
  return (
    <>
      {gruppen.map((g) => {
        const name = g.titel || 'Ohne Unternehmen';
        const ziel = !g.titel ? undefined : g.system ? systemLink?.(g.titel) : firmaLink?.(g.titel);
        return (
          <section key={`${g.system ? 's' : 'u'}|${g.titel}`} aria-label={name}>
            <Titel className={dicht ? stil.gruppeDicht : stil.gruppe}>{ziel ? <Link to={ziel}>{name}</Link> : name}</Titel>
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
        <li key={`${l.verkehrsmittel}|${l.name}|${l.unternehmen}|${l.system ?? ''}|${l.vorlagen[0].id}`}>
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
