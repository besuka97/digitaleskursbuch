export const SCHEMA = `
CREATE TABLE meta(schluessel TEXT PRIMARY KEY, wert TEXT);
CREATE TABLE agency(agency_id TEXT PRIMARY KEY, name TEXT);
CREATE TABLE routes(route_id TEXT PRIMARY KEY, agency_id TEXT, short_name TEXT, long_name TEXT, route_type INTEGER, farbe TEXT, textfarbe TEXT, linie_id INTEGER);
CREATE TABLE stops(stop_id TEXT PRIMARY KEY, name TEXT, parent_station TEXT, bahnhof_id TEXT, lat REAL, lon REAL, steig TEXT);
CREATE TABLE bahnhoefe(bahnhof_id TEXT PRIMARY KEY, name TEXT, lat REAL, lon REAL);
CREATE TABLE trips(trip_id TEXT PRIMARY KEY, route_id TEXT, service_id TEXT, headsign TEXT, direction_id INTEGER, laufweg_id INTEGER, short_name TEXT, block_id TEXT, erste_ab INTEGER, letzte_an INTEGER, hinweis TEXT);
CREATE TABLE hinweise(hinweis_id TEXT PRIMARY KEY, text TEXT);
CREATE TABLE stop_times(trip_id TEXT, seq INTEGER, stop_id TEXT, an INTEGER, ab INTEGER, verbot INTEGER NOT NULL DEFAULT 0, hinweis TEXT, PRIMARY KEY(trip_id, seq)) WITHOUT ROWID;
CREATE TABLE dienste(service_id TEXT PRIMARY KEY, bitmaske BLOB);
CREATE TABLE linien(linie_id INTEGER PRIMARY KEY, verkehrsmittel TEXT, name TEXT, unternehmen TEXT, farbe TEXT, textfarbe TEXT, fahrten INTEGER);
CREATE TABLE linie_bahnhof(bahnhof_id TEXT, linie_id INTEGER, PRIMARY KEY(bahnhof_id, linie_id)) WITHOUT ROWID;
CREATE TABLE laufwege(laufweg_id INTEGER PRIMARY KEY, linie_id INTEGER, direction_id INTEGER, bahnhoefe TEXT, fahrten INTEGER, lange_halte TEXT, fahrgast TEXT, steige TEXT);
`;

export const INDIZES = `
CREATE INDEX trips_route ON trips(route_id);
CREATE INDEX trips_block ON trips(block_id) WHERE block_id IS NOT NULL;
CREATE INDEX routes_linie ON routes(linie_id);
CREATE INDEX stops_bahnhof ON stops(bahnhof_id);
CREATE INDEX laufwege_linie ON laufwege(linie_id, direction_id);
`;

/**
 * Für die Suche nach der Weiterfahrt unter derselben Zugnummer: nur die Fahrten im passenden Zeitfenster,
 * vorwärts über die Abfahrt, rückwärts über die Ankunft. Datenbanken aus älteren Importen bekommen sie beim
 * Start nachgetragen (`ergaenzeIndizes`).
 */
export const NUMMER_INDIZES: { name: string; sql: string }[] = [
  { name: 'trips_nummer_ab', sql: 'CREATE INDEX IF NOT EXISTS trips_nummer_ab ON trips(short_name, erste_ab) WHERE short_name IS NOT NULL' },
  { name: 'trips_nummer_an', sql: 'CREATE INDEX IF NOT EXISTS trips_nummer_an ON trips(short_name, letzte_an) WHERE short_name IS NOT NULL' },
];
