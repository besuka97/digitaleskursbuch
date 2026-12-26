import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Landwahl } from './Landwahl';
import { Suchfeld } from './Suchfeld';
import stil from './Kopf.module.css';

/**
 * Gelbes Band oben auf jeder Seite; `children` erscheinen darin unter dem Namen. `schlicht`: ohne Suche und Landwahl.
 * `ansicht`: Die Seite ist die Karte; der Verweis daneben führt dann zur Liste statt zur Karte.
 */
export function Kopf({ children, schlicht = false, ansicht }: { children?: ReactNode; schlicht?: boolean; ansicht?: 'karte' }) {
  return (
    <header className={stil.kopf}>
      <div className={stil.innen}>
        <Link to="/" className={stil.marke}>
          Digitales Kursbuch
        </Link>
        {!schlicht && <Suchfeld />}
        {!schlicht && (
          <Link to={ansicht === 'karte' ? '/' : '/karte'} className={stil.ansicht}>
            {ansicht === 'karte' ? 'Liste' : 'Karte'}
          </Link>
        )}
        {!schlicht && <Landwahl />}
        {children && <div className={stil.darunter}>{children}</div>}
      </div>
    </header>
  );
}
