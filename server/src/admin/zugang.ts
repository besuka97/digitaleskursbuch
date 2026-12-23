import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const PASSWORT_MINDESTLAENGE = 12;

const MINUTE = 60_000;
/** Mindestabstand zwischen zwei Passwortprüfungen. */
const DROSSEL_MS = 1000;
/** Höchstzahl der Anmeldungen, die hinter der gerade anstehenden warten. */
const WARTENDE_HOECHSTENS = 20;
const SITZUNG_UNTAETIG_MS = 12 * 60 * MINUTE;
const SITZUNG_HOECHSTENS_MS = 7 * 24 * 60 * MINUTE;

/** Liefert das Passwort, undefined wenn keins gesetzt ist; wirft bei weniger als 12 Zeichen. */
export function lesePasswort(wert: string | undefined): string | undefined {
  if (!wert) return undefined;
  if (wert.length < PASSWORT_MINDESTLAENGE) {
    throw new Error(`ADMIN_PASSWORT muss mindestens ${PASSWORT_MINDESTLAENGE} Zeichen haben.`);
  }
  return wert;
}

export type AnmeldeErgebnis = { ok: true; token: string } | { ok: false; grund: 'falsch' | 'ueberlastet' };

export interface Zugang {
  /** Prüft einzeln nacheinander, frühestens 1 s nach der vorigen Prüfung. */
  anmelden(passwort: string): Promise<AnmeldeErgebnis>;
  /** Prüft das Token und verlängert die Sitzung. */
  angemeldet(token: string | undefined): boolean;
  abmelden(token: string | undefined): void;
  /**
   * Entwicklung (`ADMIN_OFFEN=1`): Anfragen vom eigenen Rechner gelten ohne Anmeldung als angemeldet, ohne Ablauf.
   * Alle anderen brauchen weiter Passwort und Sitzung.
   */
  offenFuerLokal: boolean;
}

interface Sitzung {
  begonnen: number;
  zuletzt: number;
}

const hash = (text: string) => createHash('sha256').update(text).digest();
const schlafe = (ms: number) => new Promise<void>((fertig) => setTimeout(fertig, ms));

export function erstelleZugang(o: { passwort: string; offenFuerLokal?: boolean; jetzt?: () => number; warte?: (ms: number) => Promise<void> }): Zugang {
  const jetzt = o.jetzt ?? Date.now;
  const warte = o.warte ?? schlafe;
  const soll = hash(o.passwort);
  const sitzungen = new Map<string, Sitzung>();
  /** Ende der zuletzt eingereihten Prüfung; die nächste hängt sich daran. */
  let schlange: Promise<unknown> = Promise.resolve();
  /** Angenommene, noch nicht beantwortete Anmeldungen. */
  let offen = 0;
  let letztePruefung = -Infinity;

  const abgelaufen = (s: Sitzung) =>
    jetzt() - s.zuletzt >= SITZUNG_UNTAETIG_MS || jetzt() - s.begonnen >= SITZUNG_HOECHSTENS_MS;

  async function pruefe(passwort: string): Promise<AnmeldeErgebnis> {
    const seitLetzter = jetzt() - letztePruefung;
    // Gedeckelt, damit eine zurückgestellte Uhr die Schlange nicht anhält.
    if (seitLetzter < DROSSEL_MS) await warte(Math.min(DROSSEL_MS, DROSSEL_MS - seitLetzter));
    letztePruefung = jetzt();

    for (const [token, sitzung] of sitzungen) {
      if (abgelaufen(sitzung)) sitzungen.delete(token);
    }
    if (!timingSafeEqual(hash(passwort), soll)) return { ok: false, grund: 'falsch' };

    const token = randomBytes(32).toString('base64url');
    sitzungen.set(token, { begonnen: jetzt(), zuletzt: jetzt() });
    return { ok: true, token };
  }

  return {
    offenFuerLokal: o.offenFuerLokal ?? false,
    anmelden(passwort) {
      // Eine steht vorn an, dahinter die Wartenden.
      if (offen > WARTENDE_HOECHSTENS) return Promise.resolve({ ok: false, grund: 'ueberlastet' });
      offen++;
      const ergebnis = schlange.then(() => pruefe(passwort)).finally(() => offen--);
      // Ein Fehler darf die folgenden Anmeldungen nicht mitreißen.
      schlange = ergebnis.catch(() => {});
      return ergebnis;
    },

    angemeldet(token) {
      const sitzung = token === undefined ? undefined : sitzungen.get(token);
      if (!sitzung) return false;
      if (abgelaufen(sitzung)) {
        sitzungen.delete(token!);
        return false;
      }
      sitzung.zuletzt = jetzt();
      return true;
    },

    abmelden(token) {
      if (token !== undefined) sitzungen.delete(token);
    },
  };
}
