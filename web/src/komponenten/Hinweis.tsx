import type { ReactNode } from 'react';
import { Link } from 'react-router';
import stil from './Hinweis.module.css';

/** Meldung für Leer- und Fehlerzustände. */
export function Hinweis({ titel, children, zurStartseite }: { titel: string; children?: ReactNode; zurStartseite?: boolean }) {
  return (
    <div className={stil.hinweis} role="status">
      <p className={stil.titel}>{titel}</p>
      {children}
      {zurStartseite && (
        <p>
          <Link to="/">Zur Startseite</Link>
        </p>
      )}
    </div>
  );
}
