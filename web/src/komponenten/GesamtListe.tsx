import { Link } from 'react-router';
import type { GesamtKurz } from '@kursbuch/shared';
import { Signete } from './Signete';
import stil from './GesamtListe.module.css';

/** Gesamttabellen als Liste: Signets der beteiligten Linien, Strecke, Art. */
export function GesamtListe({ eintraege }: { eintraege: GesamtKurz[] }) {
  return (
    <ul className={stil.liste}>
      {eintraege.map((g) => (
        <li key={g.id}>
          <Link to={`/tabelle/${encodeURIComponent(g.id)}`} className={stil.eintrag}>
            <span className={stil.strecke}>{g.titel.replace(' → ', ' – ')}</span>
            <span className={stil.zeile}>
              <span className={stil.art}>{g.art === 'familie' ? 'Linienfamilie' : 'Strecke'}</span>
              <Signete linien={g.linien} max={8} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
