import stil from './KuerzelLegende.module.css';

/** Erklärt die Kürzel der Verkehrstage-Angaben. */
export function KuerzelLegende() {
  return (
    <p className={stil.legende}>
      S = Sonn- und Feiertag, vS = Tag vor einem Sonn- oder Feiertag, nS = Tag danach. Angaben in eckigen Klammern sind ausgenommen:
      „Mo-Fr[S]“ heißt Montag bis Freitag, außer an Feiertagen.
    </p>
  );
}
