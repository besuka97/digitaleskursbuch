import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useParams } from 'react-router';
import type { Uebersicht } from '@kursbuch/shared';
import { ladeUebersicht } from './api';
import { beiLandwahl, gemerktesLand, landName, OHNE_LAND, startLand } from './land';

export interface Landwahl {
  /** Das Land, das die Seite zeigt, in Adressform; undefined, wenn der Bestand nur eines kennt. */
  land: string | undefined;
  laender: { land: string; name: string; linien: number }[];
  /** false, solange das Land noch nicht feststeht. */
  bereit: boolean;
}

/** Das Land der Seite: aus der Adresse (`/l/<land>`), sonst das gemerkte, sonst die Vorgabe. */
export function useLand(): Landwahl {
  const ausAdresse = useParams().land;
  const gemerkt = useSyncExternalStore(beiLandwahl, gemerktesLand);
  const [roh, setRoh] = useState<Uebersicht['laender'] | null>(null);
  useEffect(() => {
    let aktuell = true;
    ladeUebersicht().then(
      (u) => aktuell && setRoh(u.laender),
      () => aktuell && setRoh([]),
    );
    return () => {
      aktuell = false;
    };
  }, []);
  const laender = useMemo(
    () =>
      (roh ?? [])
        .map((l) => ({ land: l.land || OHNE_LAND, name: landName(l.land), linien: l.linien }))
        .sort((a, b) => Number(a.land === OHNE_LAND) - Number(b.land === OHNE_LAND) || a.name.localeCompare(b.name, 'de')),
    [roh],
  );
  if (ausAdresse !== undefined) return { land: ausAdresse, laender, bereit: true };
  if (roh === null) return { land: undefined, laender, bereit: false };
  return { land: startLand(roh, gemerkt, typeof navigator === 'undefined' ? [] : navigator.languages), laender, bereit: true };
}
