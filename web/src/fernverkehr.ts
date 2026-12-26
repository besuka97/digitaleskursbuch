const SCHLUESSEL = 'kursbuch.ohneFernverkehr';

/**
 * Nur Nahverkehr (etwa fürs Deutschlandticket): Die Wahl gilt auf dem Gerät für alle Tabellen. Jede Anfrage nach
 * einer Tabelle liest sie hier, damit der Server den Fernverkehr weglässt und Anschlüsse nachrücken.
 */
export function ohneFernverkehr(): boolean {
  try {
    return localStorage.getItem(SCHLUESSEL) === '1';
  } catch {
    return false;
  }
}

export function setzeOhneFernverkehr(ohne: boolean): void {
  try {
    localStorage.setItem(SCHLUESSEL, ohne ? '1' : '0');
  } catch {
    // ohne Speicher bleibt der Fernverkehr sichtbar
  }
}
