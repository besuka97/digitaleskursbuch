import type { Durchbindung, GattungsSignet, Zelle } from '@kursbuch/shared';
import type { RohFluegel } from './fluegel.js';
import type { SortierZeile } from './spaltenSortierung.js';

export interface ZeitZelle {
  an: number | null;
  ab: number | null;
  /** Hinweistext zu diesem Halt (z. B. „nur zum Einstieg“). */
  hinweis?: string | null;
  /** Steig, wenn die Fahrt hier nicht am Regelhalt der Zeile hält. */
  steig?: string | null;
  /** Der Halt des Feeds (stop_id), an dem die Fahrt hier steht: Flügelzüge halten am selben (`markiereFluegel`). */
  halt?: string;
  /** Verbot am Halt (1 = kein Einstieg, 2 = kein Ausstieg), für die Anschlüsse. */
  verbot?: number;
  /**
   * Schlüssel der Linie (wie `RohSpalte.linieSchluessel`), unter der die Fahrt hier fährt. Nur an Spalten, die eine
   * Durchbindung über mehrere Linien zeigen: Jeder Abschnitt gehört dann zu seiner Linie.
   */
  linie?: string;
}

/** Eine Fahrt (oder mehrere gleiche) als Spalte, noch ohne Darstellung. */
export interface RohSpalte {
  linie: string;
  /** Unterscheidet gleichnamige Linien (z. B. Bus 1 und Tram 1 in einer Streckentabelle). */
  linieSchluessel: string;
  zugnummer: string | null;
  /** Zuggattung nach den Gattungsregeln. */
  gattung?: string | null;
  gattungSignet?: GattungsSignet;
  von: string | null;
  nach: string | null;
  durchVon: Durchbindung | null;
  durchNach: Durchbindung | null;
  /** Ein Byte (0/1) je Tag ab Feed-Beginn. */
  tage: Uint8Array;
  /** Je Tabellenzeile die Zeiten oder null. */
  zeiten: (ZeitZelle | null)[];
  /** Hinweistext zur ganzen Fahrt (z. B. Voranmeldung). */
  hinweis?: string | null;
  /** Die Linie soll nur dort stehen, wo sie die schnellste Verbindung ist, siehe `nurWoSchneller`. */
  nurSchneller?: boolean;
  /** Die Fahrten des Feeds hinter der Spalte, je mit ihren Tagen. */
  fahrten?: RohFahrt[];
  /** Vermutete Flügelungen (`markiereFluegel`): gemeinsame Läufe mit anderen Fahrten. */
  fluegel?: RohFluegel[];
}

export interface RohFahrt {
  id: string;
  /** Gleich bei Fahrten, die auf ganzer Länge gleich sind (Halte, Zeiten, Unternehmen): Von ihnen bleibt eine. */
  gleich: string;
  /**
   * Weitere Fahrten desselben Umlaufs davor und danach (Durchbindung), je mit ihrem Kennzeichen (`gleich`):
   * Sie sind kein Anschluss dieser Fahrt.
   */
  kette?: string[];
  /** Ein Byte (0/1) je Tag ab Feed-Beginn. */
  tage: Uint8Array;
}

const TAG = 86_400;

/**
 * Ordnet eine Spalte dem Kalendertag zu: GTFS zählt Fahrten nach Mitternacht zum Betriebstag
 * davor (24:30 am Freitag). Beginnt die Spalte um 24:00 oder später, werden die Zeiten auf
 * die Uhrzeit des Folgetags gesetzt und die Verkehrstage um einen Tag verschoben. So steht
 * die Fahrt in der Tabelle des Tages, an dem sie wirklich fährt, und dort vorn.
 * Fahrten, die vor Mitternacht beginnen, bleiben mit Zeiten über 24 h am Ende ihres Tages.
 */
export function aufKalendertag(s: RohSpalte): RohSpalte {
  const erste = s.zeiten.find((z) => z !== null && (z.ab ?? z.an) !== null);
  const beginn = erste ? (erste.ab ?? erste.an)! : 0;
  const tage = Math.floor(beginn / TAG);
  if (tage < 1) return s;
  const verschoben = new Uint8Array(s.tage.length);
  for (let i = 0; i + tage < verschoben.length; i++) verschoben[i + tage] = s.tage[i];
  const minus = (t: number | null) => (t === null ? null : t - tage * TAG);
  return { ...s, tage: verschoben, fahrten: s.fahrten?.map((f) => ({ ...f, tage: verschoben })), zeiten: s.zeiten.map((z) => (z ? { ...z, an: minus(z.an), ab: minus(z.ab) } : null)) };
}

/**
 * Was die Tabelle von einer Spalte zeigt: je Zeile die Ankunft oder die Abfahrt, 'h' für einen Halt
 * ohne Zeit, '|' für eine Durchfahrt zwischen erstem und letztem Halt, sonst null.
 */
export function sichtbareZellen(s: RohSpalte, zeilen: SortierZeile[]): Zelle[] {
  let erste = -1;
  let letzte = -1;
  s.zeiten.forEach((z, i) => {
    if (!z) return;
    if (erste < 0) erste = zeilen[i].platz;
    letzte = zeilen[i].platz;
  });
  return s.zeiten.map((z, i) => {
    const { art, platz } = zeilen[i];
    if (!z) return platz > erste && platz < letzte ? '|' : null;
    // Am ersten Halt der Spalte steht keine Ankunft, am letzten keine Abfahrt: Auch wenn die Fahrt von außerhalb
    // kommt oder dorthin weiterfährt, stünde die Zeit allein, ohne Abfahrt davor bzw. Ankunft danach in dieser Tabelle.
    // Die Fahrt hält hier; fehlt die Zeit im Feed, steht 'h' statt einer Durchfahrt.
    if (art === 'an') return platz === erste ? null : (z.an ?? 'h');
    if (art === 'ab') return platz === letzte ? null : (z.ab ?? 'h');
    // In der letzten Zeile einer Fahrt steht ihre Ankunft, auch wenn sie außerhalb der Tabelle weiterfährt.
    return (platz === letzte ? (z.an ?? z.ab) : (z.ab ?? z.an)) ?? 'h';
  });
}

/**
 * Die Zeiten, die `sichtbareZellen` am Rand einer Fahrt weglässt, obwohl sie etwas sagen: die Ankunft am ersten Halt
 * einer Fahrt, die von außerhalb der Tabelle kommt (sie schert hier ein), und die Abfahrt am letzten Halt einer
 * Fahrt, die außerhalb weiterfährt (sie schert hier aus). Sie gehören in die leere Ankunfts- bzw. Abfahrtszeile
 * des Halts; ein Halt mit nur einer Zeile hat dafür keinen Platz. undefined, wenn die Spalte keine hat.
 */
export function randzeiten(s: RohSpalte, zeilen: SortierZeile[]): (number | null)[] | undefined {
  if (s.von === null && s.nach === null) return undefined;
  const bediente = s.zeiten.flatMap((z, i) => (z ? [zeilen[i].platz] : []));
  const erste = bediente[0];
  const letzte = bediente[bediente.length - 1];
  const rand = s.zeiten.map((z, i) => {
    if (!z) return null;
    const { art, platz } = zeilen[i];
    if (art === 'an' && platz === erste && s.von !== null) return z.an;
    if (art === 'ab' && platz === letzte && s.nach !== null) return z.ab;
    return null;
  });
  return rand.some((t) => t !== null) ? rand : undefined;
}

/**
 * Je sichtbarer Zeit die andere Zeit desselben Halts (Ankunft neben Abfahrt oder umgekehrt), wenn sie abweicht;
 * undefined, wenn die Spalte keine solche hat.
 */
export function gegenzeiten(s: RohSpalte, zellen: Zelle[]): (number | null)[] | undefined {
  const gegen = zellen.map((z, i) => {
    const t = s.zeiten[i];
    if (typeof z !== 'number' || !t) return null;
    const andere = z === t.ab ? t.an : t.ab;
    return andere !== null && andere !== undefined && andere !== z ? andere : null;
  });
  return gegen.some((g) => g !== null) ? gegen : undefined;
}

/**
 * Fahrten mit gleicher Linie, gleichem Start/Ziel und gleichen sichtbaren Zeiten werden eine Spalte; die Tage
 * werden vereinigt. Verglichen wird, was die Tabelle zeigt oder auf Wunsch zeigt (`randzeiten`): Weicht nur eine Zeit ab, die in keiner Zeile steht
 * (etwa die Ankunft an einem Halt, der nur die Abfahrt nennt), sähen zwei Spalten sonst gleich aus.
 */
export function fasseZusammen(spalten: RohSpalte[], zeilen: SortierZeile[]): RohSpalte[] {
  const jeSchluessel = new Map<string, RohSpalte>();
  for (const s of spalten) {
    const durch = (d: Durchbindung | null) => (d ? `${d.linie}\u0002${d.ort}\u0002${d.wechsel}` : '');
    let schluessel = `${s.linieSchluessel}\u0001${s.linie}\u0001${s.zugnummer ?? ''}\u0001${s.gattung ?? ''}${s.gattungSignet ? JSON.stringify(s.gattungSignet) : ''}\u0001${s.von ?? ''}\u0001${s.nach ?? ''}\u0001${durch(s.durchVon)}\u0001${durch(s.durchNach)}\u0001${s.hinweis ?? ''}`;
    const zellen = sichtbareZellen(s, zeilen);
    // Auch die Randzeiten zählen: Die Tabelle zeigt sie auf Wunsch, dann müssen sie für alle Tage der Spalte gelten.
    const rand = randzeiten(s, zeilen);
    s.zeiten.forEach((z, i) => {
      schluessel += z ? `|${zellen[i] ?? ''},${z.hinweis ?? ''},${z.steig ?? ''},${rand?.[i] ?? ''}${z.linie ? `,${z.linie}` : ''}` : `|${zellen[i] ?? ''}`;
    });
    const vorhanden = jeSchluessel.get(schluessel);
    if (!vorhanden) {
      jeSchluessel.set(schluessel, { ...s, tage: Uint8Array.from(s.tage), fahrten: s.fahrten?.map((f) => ({ ...f, tage: Uint8Array.from(f.tage) })), ...(s.fluegel ? { fluegel: s.fluegel.map((f) => ({ ...f, tage: Uint8Array.from(f.tage) })) } : {}) });
    } else {
      // Flügelungen gelten je Fahrt und Tag: Gleiche Abschnitte mit demselben Partner vereinen ihre Tage, andere kommen dazu.
      for (const f of s.fluegel ?? []) {
        const gleiche = (vorhanden.fluegel ??= []).find((x) => x.von === f.von && x.bis === f.bis && x.mit === f.mit);
        if (!gleiche) vorhanden.fluegel.push({ ...f, tage: Uint8Array.from(f.tage) });
        else for (let i = 0; i < f.tage.length; i++) if (f.tage[i]) gleiche.tage[i] = 1;
      }
      const t = vorhanden.tage;
      for (let i = 0; i < t.length; i++) if (s.tage[i]) t[i] = 1;
      for (const f of s.fahrten ?? []) {
        const gleiche = (vorhanden.fahrten ??= []).find((x) => x.gleich === f.gleich);
        if (!gleiche) vorhanden.fahrten.push({ ...f, tage: Uint8Array.from(f.tage) });
        else {
          for (let i = 0; i < f.tage.length; i++) if (f.tage[i]) gleiche.tage[i] = 1;
          // Dieselbe Fahrt kann an anderen Tagen mit anderen weiterfahren: Die Ketten kommen zusammen.
          if (f.kette) gleiche.kette = [...new Set([...(gleiche.kette ?? []), ...f.kette])];
        }
      }
    }
  }
  return [...jeSchluessel.values()];
}
