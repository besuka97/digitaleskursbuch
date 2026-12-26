/**
 * Die Gegenrichtung einer Tabelle aus ihrer Vorlage: Eine Vorlage mit `kursbuch.beideRichtungen` steht für beide
 * Richtungen, gespeichert ist nur die eine. Gerechnet wird auf dem JSON der Vorlage, Unbekanntes bleibt erhalten.
 */

type Objekt = Record<string, unknown>;
const istObjekt = (x: unknown): x is Objekt => typeof x === 'object' && x !== null && !Array.isArray(x);
const text = (x: unknown): string => (typeof x === 'string' ? x : '');

/** Kennung der abgeleiteten Gegenrichtung einer Vorlage. */
export const GEGEN_ENDUNG = '-gegen';
export const gegenKennung = (id: string): string => `${id}${GEGEN_ENDUNG}`;

export const istHaltzeile = (z: Objekt): boolean => z.kind === 'station';

/** Bilden diese zwei Zeilen einen Halt mit getrennter Ankunft und Abfahrt? */
export function istZeilenpaar(a: Objekt | undefined, b: Objekt | undefined): boolean {
  return (
    !!a && !!b && istHaltzeile(a) && istHaltzeile(b) && a.stationRowMode === 'ARRIVAL' && b.stationRowMode === 'DEPARTURE' &&
    text(a.stationId) !== '' && a.stationId === b.stationId
  );
}

/** Zeilen eines Abschnitts, gebündelt zu Einträgen: ein Halt mit Ankunfts- und Abfahrtszeile ist einer. */
export function buendleZeilen<Z extends Objekt>(rows: Z[]): Z[][] {
  const ergebnis: Z[][] = [];
  for (let i = 0; i < rows.length; i++) {
    if (istZeilenpaar(rows[i], rows[i + 1])) ergebnis.push([rows[i]!, rows[++i]!]);
    else ergebnis.push([rows[i]!]);
  }
  return ergebnis;
}

const tauscheAnAb = <Z extends Objekt>(z: Z): Z =>
  !istHaltzeile(z) || z.stationRowMode === 'BOTH' || z.stationRowMode === undefined
    ? z
    : { ...z, stationRowMode: z.stationRowMode === 'ARRIVAL' ? 'DEPARTURE' : 'ARRIVAL' };

/** Einträge in umgekehrter Reihenfolge: Ankunft und Abfahrt getauscht, Trennlinien zwischen denselben Nachbarn. */
export function kehreZeilenUm<Z extends Objekt>(b: Z[][]): Z[][] {
  // Trennlinie unter Eintrag i liegt zwischen i und i+1; umgekehrt gehört sie unter den früheren Nachfolger.
  const linieUnter = b.map((e) => e[e.length - 1]!.separatorAfter === true);
  return b
    .map((e, i) => {
      const zeilen = e.length === 2 ? e : e.map(tauscheAnAb);
      const trennlinie = i > 0 && linieUnter[i - 1]!;
      return zeilen.map((z, j): Z => ({ ...z, separatorAfter: j === zeilen.length - 1 ? trennlinie : false }));
    })
    .reverse();
}

/** Trenner, an denen ein Titel seine Enden nennt („A → B“, „A – B“). */
const TITEL_TRENNER = /( → | ↔ | – | — | - | -> )/;

/** Der Titel in Gegenrichtung: die Enden getauscht. Ohne erkennbaren Trenner bleibt er, wie er ist. */
export function titelDerGegenrichtung(titel: string): string {
  const teile = titel.split(TITEL_TRENNER);
  return teile.length < 3 ? titel : teile.reverse().join('');
}

/** Die beiden Enden eines Titels der Form „A → B“; null, wenn er sie nicht eindeutig nennt. */
export function titelEnden(titel: string): [string, string] | null {
  const teile = titel.split(TITEL_TRENNER);
  return teile.length === 3 && teile[0]!.trim() && teile[2]!.trim() ? [teile[0]!.trim(), teile[2]!.trim()] : null;
}

/** Gilt die Vorlage für beide Richtungen? */
export function hatBeideRichtungen(vorlage: unknown): boolean {
  return istObjekt(vorlage) && istObjekt(vorlage.kursbuch) && vorlage.kursbuch.beideRichtungen === true;
}

/**
 * Die Vorlage der Gegenrichtung: Abschnitte und Einträge in umgekehrter Reihenfolge, Ankunft und Abfahrt getauscht,
 * die Anschlussleisten gespiegelt (wer in der einen Richtung weiterfährt, kommt in der anderen von dort an). Die
 * Kennungen der Zeilen bleiben. Titel und Richtung nennt die Vorlage selbst (`gegenTitel`, `gegenRichtung`), sonst
 * entstehen sie aus dem Titel. `ausgangId`: Kennung der Vorlage, die als Gegenrichtung der abgeleiteten gilt.
 */
export function abgeleiteteGegenrichtung<V extends object>(vorlage: V, ausgangId: string): V {
  const v = vorlage as Objekt;
  const t = istObjekt(v.timetable) ? v.timetable : {};
  const { beideRichtungen: _, gegenTitel, gegenRichtung, ...k } = istObjekt(v.kursbuch) ? v.kursbuch : {};
  const abschnitte = (Array.isArray(t.routeSections) ? (t.routeSections as Objekt[]) : []).map((a) => ({
    ...a,
    rows: kehreZeilenUm(buendleZeilen(Array.isArray(a.rows) ? (a.rows as Objekt[]) : [])).flat(),
  }));
  const titel = text(t.title);
  const teile = titel.split(TITEL_TRENNER);
  const leisten = Array.isArray(k.anschluesse)
    ? (k.anschluesse as Objekt[]).map((a) => ({ ...a, richtung: a.richtung === 'von' ? 'nach' : 'von', halte: Array.isArray(a.halte) ? [...a.halte].reverse() : a.halte }))
    : undefined;
  return {
    ...v,
    timetable: {
      ...t,
      title: text(gegenTitel) || titelDerGegenrichtung(titel),
      // Das Ziel der Gegenrichtung ist der Anfang dieser.
      direction: text(gegenRichtung) || (teile.length >= 3 ? teile[0]! : ''),
      routeSections: abschnitte.reverse(),
    },
    kursbuch: { ...k, gegenrichtungId: ausgangId, ...(leisten ? { anschluesse: leisten } : {}) },
  } as unknown as V;
}
