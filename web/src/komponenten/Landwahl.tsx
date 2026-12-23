import { useNavigate } from 'react-router';
import { merkeLand } from '../land';
import { useLand } from '../landwahl';
import stil from './Kopf.module.css';

/** Auswahl des Landes rechts im gelben Band; die Wahl bleibt im Browser gemerkt. */
export function Landwahl() {
  const { land, laender, bereit } = useLand();
  const navigate = useNavigate();
  if (!bereit || laender.length < 2) return null;
  return (
    <select
      className={stil.land}
      aria-label="Land"
      value={land ?? ''}
      onChange={(e) => {
        merkeLand(e.target.value);
        navigate('/');
      }}
    >
      {land !== undefined && !laender.some((l) => l.land === land) && <option value={land}>{land.toUpperCase()}</option>}
      {laender.map((l) => (
        <option key={l.land} value={l.land}>
          {l.name}
        </option>
      ))}
    </select>
  );
}
