/** Merkt für die ganze Verwaltung, ob auf der Seite „Daten“ etwas ungespeichert ist: Verweise, die wegführen, fragen dann nach. */
let offen = false;

export function merkeUngespeichert(wert: boolean): void {
  offen = wert;
}

export function darfVerlassen(): boolean {
  return !offen || window.confirm('Die Änderungen sind nicht gespeichert. Seite trotzdem verlassen?');
}

/** Für `onClick` eines Verweises. */
export function verlasse(e: { preventDefault(): void }): void {
  if (!darfVerlassen()) e.preventDefault();
}
