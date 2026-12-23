export interface Punkt {
  lon: number;
  lat: number;
}

type Ring = [number, number][];

/** Gebiet aus GeoJSON: Polygone mit Außenring und Löchern, dazu Umrechteck und Fläche (in Quadratgrad, nur zum Vergleichen). */
export interface Gebiet {
  polygone: { aussen: Ring; loecher: Ring[] }[];
  rahmen: { west: number; sued: number; ost: number; nord: number };
  flaeche: number;
}

function leseRing(roh: unknown): Ring {
  if (!Array.isArray(roh) || roh.length < 3) throw new Error('"gebiet": ein Ring braucht mindestens drei Punkte');
  return roh.map((p) => {
    if (!Array.isArray(p) || typeof p[0] !== 'number' || typeof p[1] !== 'number') throw new Error('"gebiet": Punkt ist kein Zahlenpaar [Länge, Breite]');
    if (Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90) throw new Error('"gebiet": Koordinaten liegen nicht in Länge/Breite (WGS 84)');
    return [p[0], p[1]];
  });
}

function ringFlaeche(ring: Ring): number {
  let summe = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) summe += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return Math.abs(summe) / 2;
}

/** Liest ein GeoJSON-Polygon oder -MultiPolygon. Wirft mit verständlicher Meldung. */
export function leseGebiet(roh: unknown): Gebiet {
  const g = roh as { type?: unknown; coordinates?: unknown } | null;
  if (typeof g !== 'object' || g === null) throw new Error('"gebiet" ist kein Objekt');
  if (g.type !== 'Polygon' && g.type !== 'MultiPolygon') throw new Error('"gebiet": nur Polygon und MultiPolygon werden unterstützt');
  const liste = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  if (!Array.isArray(liste) || liste.length === 0) throw new Error('"gebiet": "coordinates" fehlt');
  const polygone = liste.map((ringe) => {
    if (!Array.isArray(ringe) || ringe.length === 0) throw new Error('"gebiet": Polygon ohne Ring');
    const [aussen, ...loecher] = ringe.map(leseRing);
    return { aussen, loecher };
  });
  const rahmen = { west: Infinity, sued: Infinity, ost: -Infinity, nord: -Infinity };
  let flaeche = 0;
  for (const p of polygone) {
    flaeche += ringFlaeche(p.aussen) - p.loecher.reduce((s, l) => s + ringFlaeche(l), 0);
    for (const [lon, lat] of p.aussen) {
      rahmen.west = Math.min(rahmen.west, lon);
      rahmen.ost = Math.max(rahmen.ost, lon);
      rahmen.sued = Math.min(rahmen.sued, lat);
      rahmen.nord = Math.max(rahmen.nord, lat);
    }
  }
  return { polygone, rahmen, flaeche };
}

/** Strahlverfahren: Ein Punkt liegt im Ring, wenn ein Strahl nach Osten die Kanten ungerade oft schneidet. */
function imRing(ring: Ring, p: Punkt): boolean {
  let innen = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > p.lat !== yj > p.lat && p.lon < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) innen = !innen;
  }
  return innen;
}

export function imGebiet(g: Gebiet, p: Punkt): boolean {
  const r = g.rahmen;
  if (p.lon < r.west || p.lon > r.ost || p.lat < r.sued || p.lat > r.nord) return false;
  return g.polygone.some((poly) => imRing(poly.aussen, p) && !poly.loecher.some((l) => imRing(l, p)));
}
