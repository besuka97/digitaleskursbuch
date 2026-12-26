import type { KartenAusschnitt, KartenLinie, VerkehrsmittelId } from '@kursbuch/shared';

/** So viele Linien liegen voll nebeneinander; darüber rücken sie zusammen, damit das Bündel nicht breiter wird. */
export const SPUREN_HOECHSTENS = 8;

export interface StreckenMerkmal {
  type: 'Feature';
  geometry: { type: 'LineString'; coordinates: [number, number][] };
  /** `strecke`: Stelle der Strecke im Ausschnitt, für den Klick auf eine Kante. */
  properties: { strecke: number; linie: number; farbe: string; versatz: number; vereinzelt: boolean };
}

/**
 * Je Strecke und Linie ein Strich. `versatz` zählt in Linienbreiten quer zur Strecke, um die Mitte verteilt, sodass
 * die Linien einer Strecke nebeneinander laufen. `bit` wählt die Zeit: 0 = alle Fahrten, i + 1 = `KARTEN_SCHEIBEN[i]`;
 * Linien, die dann nicht fahren, fehlen und machen den übrigen Platz.
 */
export function streckenMerkmale(ausschnitt: Pick<KartenAusschnitt, 'linien' | 'strecken'>, farbeVon: (l: KartenLinie) => string, bit = 0): StreckenMerkmal[] {
  const linien = new Map(ausschnitt.linien.map((l) => [l.id, l]));
  const merkmale: StreckenMerkmal[] = [];
  ausschnitt.strecken.forEach((s, strecke) => {
    const faehrt = linienDerStrecke(s, bit);
    const n = faehrt.length;
    const abstand = Math.min(1, SPUREN_HOECHSTENS / n);
    faehrt.forEach(({ id, vereinzelt }, i) => {
      const linie = linien.get(id);
      if (!linie) return;
      merkmale.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [s.von, s.nach] },
        properties: { strecke, linie: id, farbe: farbeVon(linie), versatz: (i - (n - 1) / 2) * abstand, vereinzelt },
      });
    });
  });
  return merkmale;
}

export interface KategorieMerkmal {
  type: 'Feature';
  geometry: { type: 'LineString'; coordinates: [number, number][] };
  /** `linien`: die Linien des Bands in ihrer Reihenfolge. */
  properties: { strecke: number; verkehrsmittel: VerkehrsmittelId; farbe: string; versatz: number; vereinzelt: boolean; linien: number[] };
}

/**
 * Je Strecke und Verkehrsmittel ein Band in der Farbe des Verkehrsmittels; die Bänder einer Strecke liegen
 * nebeneinander. Vereinzelt ist ein Band nur, wenn es jede seiner Linien ist.
 */
export function kategorieMerkmale(ausschnitt: Pick<KartenAusschnitt, 'linien' | 'strecken'>, farbeVon: (vm: VerkehrsmittelId) => string): KategorieMerkmal[] {
  const linien = new Map(ausschnitt.linien.map((l) => [l.id, l]));
  const merkmale: KategorieMerkmal[] = [];
  ausschnitt.strecken.forEach((s, strecke) => {
    const baender = new Map<VerkehrsmittelId, { linien: number[]; vereinzelt: boolean }>();
    for (const { id, vereinzelt } of linienDerStrecke(s, 0)) {
      const vm = linien.get(id)?.verkehrsmittel;
      if (!vm) continue;
      const band = baender.get(vm);
      if (!band) baender.set(vm, { linien: [id], vereinzelt });
      else {
        band.linien.push(id);
        band.vereinzelt &&= vereinzelt;
      }
    }
    const n = baender.size;
    [...baender].forEach(([verkehrsmittel, band], i) => {
      merkmale.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [s.von, s.nach] },
        properties: { strecke, verkehrsmittel, farbe: farbeVon(verkehrsmittel), versatz: i - (n - 1) / 2, vereinzelt: band.vereinzelt, linien: band.linien },
      });
    });
  });
  return merkmale;
}

export interface SignetKette {
  /** Die Orte der Kette der Reihe nach. */
  orte: [number, number][];
  /** Die Linien der Kette in ihrer Reihenfolge: alle, die auf ihren Strecken fahren, gleich welches Verkehrsmittel. */
  linien: number[];
  /** Je Strecke der Kette ihre Stelle im Ausschnitt, für den Klick auf ein Signet. */
  strecken: number[];
}

/**
 * Hängt aufeinanderfolgende Strecken mit denselben Linien zu Ketten zusammen: Die Signets stehen dann einmal je Stück
 * des Wegs und nicht an jeder Strecke zwischen zwei Halten, und sie finden auch dort Platz, wo die einzelne Strecke
 * zu kurz für sie ist. Eine Kette endet, wo sich die Linien ändern oder verzweigen. Die Linien paralleler Bänder
 * (S-Bahn und Straßenbahn auf derselben Strecke) bilden zusammen eine Gruppe.
 */
export function signetKetten(strecken: KartenAusschnitt['strecken']): SignetKette[] {
  const gruppen = new Map<string, { strecke: number; linien: number[]; orte: [[number, number], [number, number]] }[]>();
  strecken.forEach((s, strecke) => {
    const linien = linienDerStrecke(s, 0).map((l) => l.id);
    if (linien.length === 0) return;
    const eintrag = { strecke, linien, orte: [s.von, s.nach] as [[number, number], [number, number]] };
    const gruppe = gruppen.get(linien.join('.'));
    if (gruppe) gruppe.push(eintrag);
    else gruppen.set(linien.join('.'), [eintrag]);
  });
  const ketten: SignetKette[] = [];
  for (const gruppe of gruppen.values()) {
    const anOrt = new Map<string, number[]>();
    gruppe.forEach((e, i) => {
      for (const ort of e.orte) {
        const dort = anOrt.get(ort.join());
        if (dort) dort.push(i);
        else anOrt.set(ort.join(), [i]);
      }
    });
    const verbraucht = new Set<number>();
    const gehe = (erste: number, von: string) => {
      const orte: [number, number][] = [];
      const folge: number[] = [];
      let jetzt = erste;
      let ort = von;
      for (;;) {
        verbraucht.add(jetzt);
        const [a, b] = gruppe[jetzt]!.orte;
        const vorwaerts = a.join() === ort;
        if (orte.length === 0) orte.push(vorwaerts ? a : b);
        orte.push(vorwaerts ? b : a);
        folge.push(gruppe[jetzt]!.strecke);
        ort = (vorwaerts ? b : a).join();
        const weiter = anOrt.get(ort)!;
        const naechste = weiter.length === 2 ? weiter.find((i) => !verbraucht.has(i)) : undefined;
        if (naechste === undefined) break;
        jetzt = naechste;
      }
      ketten.push({ orte, linien: gruppe[erste]!.linien, strecken: folge });
    };
    // Erst von den Enden und Verzweigungen aus, dann die Ringe, die keines von beiden haben.
    for (const [ort, dort] of anOrt) if (dort.length !== 2) for (const i of dort) if (!verbraucht.has(i)) gehe(i, ort);
    gruppe.forEach((e, i) => {
      if (!verbraucht.has(i)) gehe(i, e.orte[0].join());
    });
  }
  return ketten;
}

/**
 * Platz, den die Signets zu jedem Ende einer Strecke lassen: Dort sitzt der Kreis der Station, und ohne Luft davor
 * und dahinter wirkt eine volle Strecke überladen.
 */
const SIGNET_RAND = 14;
const SIGNET_ABSTAND = 3;
/** Längere Strecken zählen in Stücken dieser Länge, damit sich die Signets auch auf ihnen wiederholen. */
const SIGNET_STUECK = 420;

/**
 * Setzt die Signets einer Kette auf ihre Strecken (alles in Pixeln). Die Reihe bleibt zusammen, wo sie zwischen zwei
 * Stationen ganz Platz hat; nur wenn das auf der ganzen Kette nirgends geht, verteilt sie sich der Reihe nach über die
 * Strecken, je so viele, wie passen. Sind alle gesetzt, beginnt die Reihe nach `pause` von vorn. Passt ein Signet
 * nirgends, fehlt es. Ergebnis: je Signet seine Strecke, die Stelle seiner Mitte darauf und sein Durchlauf der Reihe
 * (`lauf`): Die Signets eines Durchlaufs bilden eine Gruppe.
 */
export function verteileSignets(laengen: number[], breiten: number[], pause = 220): { signet: number; strecke: number; stelle: number; lauf: number }[] {
  const gesetzt: { signet: number; strecke: number; stelle: number; lauf: number }[] = [];
  let lauf = 0;
  if (breiten.length === 0) return gesetzt;
  // Die Stücke: je Strecke eines, lange Strecken geteilt. Am Rand der Strecke bleibt Platz für die Station.
  const stuecke = laengen.flatMap((laenge, strecke) => {
    const anzahl = Math.max(1, Math.ceil(laenge / SIGNET_STUECK));
    const lang = laenge / anzahl;
    return Array.from({ length: anzahl }, (_, k) => ({
      strecke, lang, vorn: k * lang + (k === 0 ? SIGNET_RAND : SIGNET_ABSTAND / 2),
      frei: lang - (k === 0 ? SIGNET_RAND : SIGNET_ABSTAND / 2) - (k === anzahl - 1 ? SIGNET_RAND : SIGNET_ABSTAND / 2),
    }));
  });
  const alle = breiten.reduce((a, b) => a + b, 0) + (breiten.length - 1) * SIGNET_ABSTAND;
  const amStueck = stuecke.some((st) => st.frei >= alle);
  let naechstes = 0;
  let seitEnde = Infinity;
  for (const st of stuecke) {
    if (naechstes === 0 && (seitEnde < pause || (amStueck && st.frei < alle))) {
      seitEnde += st.lang;
      continue;
    }
    let breite = 0;
    let anzahl = 0;
    while (naechstes + anzahl < breiten.length && breite + breiten[naechstes + anzahl]! + (anzahl > 0 ? SIGNET_ABSTAND : 0) <= st.frei) {
      breite += breiten[naechstes + anzahl]! + (anzahl > 0 ? SIGNET_ABSTAND : 0);
      anzahl++;
    }
    let x = st.vorn + (st.frei - breite) / 2;
    for (let i = 0; i < anzahl; i++) {
      const b = breiten[naechstes + i]!;
      gesetzt.push({ signet: naechstes + i, strecke: st.strecke, stelle: x + b / 2, lauf });
      x += b + SIGNET_ABSTAND;
    }
    naechstes += anzahl;
    if (naechstes === breiten.length) {
      naechstes = 0;
      seitEnde = 0;
      lauf++;
    } else if (naechstes === 0) seitEnde += st.lang;
  }
  return gesetzt;
}

/** Die Linien einer Strecke, die in der gewählten Zeit dort fahren, in der Reihenfolge ihrer Lage. */
export function linienDerStrecke(s: KartenAusschnitt['strecken'][number], bit: number): { id: number; vereinzelt: boolean }[] {
  const maske = 1 << bit;
  return s.linien.flatMap((id, i) => ((s.zeiten[i]! & maske) !== 0 ? [{ id, vereinzelt: (s.selten[i]! & maske) !== 0 }] : []));
}

export interface Rechteck {
  west: number;
  sued: number;
  ost: number;
  nord: number;
}

/** Der Ausschnitt mit Rand ringsum, damit kleines Verschieben keinen neuen Abruf braucht. */
export function mitRand(r: Rechteck, anteil = 0.3): Rechteck {
  const dx = (r.ost - r.west) * anteil;
  const dy = (r.nord - r.sued) * anteil;
  return { west: Math.max(-180, r.west - dx), sued: Math.max(-90, r.sued - dy), ost: Math.min(180, r.ost + dx), nord: Math.min(90, r.nord + dy) };
}

export const umfasst = (aussen: Rechteck, innen: Rechteck): boolean =>
  aussen.west <= innen.west && aussen.sued <= innen.sued && aussen.ost >= innen.ost && aussen.nord >= innen.nord;
