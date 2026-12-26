import type { KartenWeg, KartenWegLinie, LinienSignet } from '@kursbuch/shared';
import { fuegeHaltEin, inUmschlag, leereVorlage, setzeKopf, setzeLinien, setzeZuordnung, type Roh } from '../editor/modell';

/** Eine Tabelle, die auf der Karte zusammengestellt, aber noch nicht gespeichert ist. */
export interface Entwurf {
  vorlage: Roh;
  /** Signets der Linien, für die Liste der eigenen Tabellen. */
  linien: LinienSignet[];
}

const SCHLUESSEL = 'kursbuch.entwurf';

/**
 * Die Vorlage zu einem Weg der Karte: je Station eine Zeile, dazu die gewählten Linien. Sie gilt für beide
 * Richtungen, die Gegenrichtung entsteht aus ihr.
 */
export function entwurfAus(weg: KartenWeg, linien: KartenWegLinie[]): Entwurf {
  let vorlage = leereVorlage();
  for (const s of weg.stationen) vorlage = fuegeHaltEin(vorlage, 0, null, { ref: s.id }).vorlage;
  vorlage = setzeLinien(vorlage, linien.map((l) => ({ ...l, schluessel: '' })));
  const [erste, letzte] = [weg.stationen[0], weg.stationen[weg.stationen.length - 1]];
  vorlage = setzeKopf(vorlage, { title: `${erste?.name ?? ''} – ${letzte?.name ?? ''}` });
  // Eine Linie allein ergibt ihre Linientabelle, mehrere eine Streckentabelle mit allen Signets im Kopf.
  const eine = linien.length === 1 ? linien[0]! : null;
  vorlage = eine
    ? setzeZuordnung(setzeKopf(vorlage, { identifier: eine.name }), { art: 'linie', verkehrsmittel: eine.verkehrsmittel, unternehmen: eine.unternehmen, linienFarbe: eine.farbe, linienTextfarbe: eine.textfarbe })
    : setzeZuordnung(vorlage, { art: 'strecke', verkehrsmittel: linien[0]?.verkehrsmittel ?? '' });
  return {
    vorlage,
    linien: linien.map(({ name, verkehrsmittel, farbe, textfarbe, form, rand }) => ({ name, verkehrsmittel, farbe, textfarbe, ...(form ? { form } : {}), ...(rand ? { rand } : {}) })),
  };
}

/** Der Entwurf lebt nur in diesem Tab, bis er gespeichert oder durch einen neuen ersetzt wird. */
export function merkeEntwurf(e: Entwurf): void {
  try {
    sessionStorage.setItem(SCHLUESSEL, JSON.stringify(e));
  } catch {
    // Ohne Speicher gibt es keinen Entwurf; die Seite sagt das beim Öffnen.
  }
}

export function liesEntwurf(): Entwurf | null {
  try {
    const roh = JSON.parse(sessionStorage.getItem(SCHLUESSEL) ?? 'null') as Partial<Entwurf> | null;
    return roh?.vorlage ? { vorlage: inUmschlag(roh.vorlage), linien: Array.isArray(roh.linien) ? roh.linien : [] } : null;
  } catch {
    return null;
  }
}

export function verwirfEntwurf(): void {
  try {
    sessionStorage.removeItem(SCHLUESSEL);
  } catch {
    // nichts zu verwerfen
  }
}
