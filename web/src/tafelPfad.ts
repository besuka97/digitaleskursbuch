/** Adresse der Abfahrtstafel einer Station; `bahnhoefe` sind die Kennungen aus der Tabellenzeile oder dem Laufweg. */
export function tafelPfad(bahnhoefe: string[], datum?: string | null): string {
  const p = new URLSearchParams({ halte: bahnhoefe.join(',') });
  if (datum) p.set('datum', datum);
  return `/tafel?${p}`;
}
