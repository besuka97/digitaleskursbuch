import type { EditorLinie, LinienSignet, SignetWahl, VorlagenAuskunft } from '@kursbuch/shared';
import { gleicheLinie, linienwahl, signetwahl, type Roh } from './modell';

const alsSignet = (l: EditorLinie): LinienSignet => ({ name: l.name, verkehrsmittel: l.verkehrsmittel, farbe: l.farbe, textfarbe: l.textfarbe, form: l.form, rand: l.rand });

function ohneDoppelte(linien: EditorLinie[]): EditorLinie[] {
  const ergebnis: EditorLinie[] = [];
  for (const l of linien) if (!ergebnis.some((e) => gleicheLinie(e, l))) ergebnis.push(l);
  return ergebnis;
}

/**
 * Die Linien, die eine Vorlage zeigt: die gewählten Routen, bei der Wahl nach Namen die genannten Linien am Weg.
 * Jede Linie einmal, in der Reihenfolge der Auskunft.
 */
export function linienDer(vorlage: Roh, auskunft: VorlagenAuskunft | null): EditorLinie[] {
  if (!auskunft) return [];
  const wahl = linienwahl(vorlage);
  const routen = new Set(wahl.routeIds);
  const namen = new Set(wahl.filter.primary);
  return ohneDoppelte(
    wahl.modus === 'bestimmte'
      ? [...auskunft.gewaehlt.linien, ...auskunft.amWeg].filter((l) => l.routeIds.some((r) => routen.has(r)))
      : wahl.filter.mode === 'positive'
        ? auskunft.amWeg.filter((l) => namen.has(l.name))
        : [],
  );
}

/** Linien, deren Signet sich für die Vorlage wählen lässt: zuerst ihre eigenen, dann die übrigen an ihren Halten. */
export function waehlbareLinien(vorlage: Roh, auskunft: VorlagenAuskunft | null): EditorLinie[] {
  return auskunft ? ohneDoppelte([...linienDer(vorlage, auskunft), ...auskunft.gewaehlt.linien, ...auskunft.amWeg]) : [];
}

/** Ein selbst gewähltes Signet mit Farbe und Form, soweit die Auskunft die Linie kennt. */
export function signetVon(wahl: SignetWahl, bekannt: EditorLinie[]): LinienSignet {
  const l = bekannt.find((b) => gleicheLinie(b, wahl));
  return l ? alsSignet(l) : { name: wahl.name, verkehrsmittel: wahl.verkehrsmittel, farbe: null, textfarbe: null };
}

/** Signets, die eine Vorlage zeigt: die selbst gewählten in ihrer Reihenfolge, sonst die ihrer Linien. */
export function signeteDer(vorlage: Roh, auskunft: VorlagenAuskunft | null): LinienSignet[] {
  const wahl = signetwahl(vorlage);
  if (!wahl) return linienDer(vorlage, auskunft).map(alsSignet);
  const bekannt = waehlbareLinien(vorlage, auskunft);
  // Wie der Server: Nennt die Wahl Hauptlinien, stehen die übrigen Signets kleiner.
  const mitHaupt = wahl.some((w) => w.haupt);
  return wahl.map((w) => ({ ...signetVon(w, bekannt), ...(mitHaupt && !w.haupt ? { neben: true as const } : {}) }));
}
