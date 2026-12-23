import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Landwahl } from './Landwahl';
import { Suchfeld } from './Suchfeld';
import stil from './Kopf.module.css';

/** Gelbes Band oben auf jeder Seite; `children` erscheinen darin unter dem Namen. `schlicht`: ohne Suche und Landwahl. */
export function Kopf({ children, schlicht = false }: { children?: ReactNode; schlicht?: boolean }) {
  return (
    <header className={stil.kopf}>
      <div className={stil.innen}>
        <Link to="/" className={stil.marke}>
          Digitales Kursbuch
        </Link>
        {!schlicht && <Suchfeld />}
        {!schlicht && <Landwahl />}
        {children && <div className={stil.darunter}>{children}</div>}
      </div>
    </header>
  );
}
