import type { VerkehrsmittelId } from '@kursbuch/shared';

/** Ordnet GTFS route_type (einfach und erweitert) einem Verkehrsmittel zu. */
export function verkehrsmittelVon(routeType: number, kurzname: string): VerkehrsmittelId {
  const t = routeType;
  if (t === 0 || (t >= 900 && t <= 906)) return 'tram';
  // 12 und 405: Einschienenbahn, als Stadtschnellbahn wie die U-Bahn geführt.
  if (t === 1 || t === 12 || (t >= 400 && t <= 405)) return 'ubahn';
  if (t === 109) return 'sbahn';
  if (t === 2) {
    const name = kurzname.trim();
    if (/^S\s?\d+/.test(name)) return 'sbahn';
    // Feeds ohne erweiterte Typen führen auch den Fernverkehr unter „Zug“.
    if (/^(ICE|IC|EC|ECE|EN|NJ|RJ|RJX|TGV|FLX|THA|EST)\b/.test(name)) return 'fernverkehr';
    return 'regionalverkehr';
  }
  if (t === 101 || t === 102 || t === 105) return 'fernverkehr';
  if (t >= 100 && t <= 117) return 'regionalverkehr';
  // 715: Bedarfsverkehr (Rufbus, Anruf-Sammel-Taxi), fährt nur nach Anmeldung und steht deshalb für sich.
  if (t === 715) return 'rufbus';
  // 11 und 800: Obus.
  if (t === 3 || t === 11 || (t >= 200 && t <= 209) || (t >= 700 && t <= 716) || t === 800) return 'bus';
  if (t === 4 || t === 1000 || t === 1200) return 'faehre';
  if (t === 5 || t === 6 || t === 7 || (t >= 1300 && t <= 1307) || t === 1400) return 'seilbahn';
  return 'sonstige';
}
