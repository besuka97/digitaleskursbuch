import type { TabellenSpalte } from '@kursbuch/shared';

/** Erklärung zum Rahmen eines Flügelzugs: auf welchem Abschnitt die Fahrt mit welcher anderen vereint ist. */
export function fluegelText(liste: NonNullable<TabellenSpalte['fluegel']>): string {
  return liste
    .map((f) => `Flügelzug: ${f.von === f.bis ? `in ${f.von}` : `${f.von} – ${f.bis}`} vereint mit ${f.mit ? `Zug ${f.mit}` : 'einer anderen Fahrt'}`)
    .join('; ');
}
