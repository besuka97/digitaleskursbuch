import { Link } from 'react-router';
import { KAPITEL, handbuchPfad, type Kapitel } from './kapitel';
import stil from './HandbuchLink.module.css';

/**
 * Verweis ins Handbuch, in einem neuen Tab: Der Editor bleibt mit seinen ungespeicherten Änderungen stehen.
 * Mit `kapitel` ein kleines „?“ zu diesem Kapitel, ohne ein beschrifteter Verweis auf das ganze Handbuch.
 */
export function HandbuchLink({ kapitel, className }: { kapitel?: Kapitel; className?: string }) {
  if (!kapitel)
    return (
      <Link to={handbuchPfad()} target="_blank" className={className}>
        Handbuch
      </Link>
    );
  const text = `Handbuch: ${KAPITEL[kapitel]}`;
  return (
    <Link to={handbuchPfad(kapitel)} target="_blank" className={stil.frage} aria-label={text} title={text}>
      ?
    </Link>
  );
}
