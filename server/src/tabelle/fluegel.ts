import type { SortierZeile } from './spaltenSortierung.js';
import type { RohFahrt, RohSpalte } from './zusammenfassen.js';

/** Eine vermutete Flügelung einer Spalte: der gemeinsame Lauf mit einer anderen Fahrt. */
export interface RohFluegel {
  /** Erste und letzte gemeinsame Zeile. */
  von: number;
  bis: number;
  /** Zugnummer der anderen Fahrt, falls sie eine hat. */
  mit: string | null;
  /** Ein Byte (0/1) je Tag ab Feed-Beginn: die Tage, an denen beide fahren. */
  tage: Uint8Array;
}


/**
 * Die gemeinsamen Läufe zweier Fahrten, auch verschiedener Linien (ein Zugteil S7, der andere S8): zusammenhängende
 * Abschnitte über mindestens zwei Halte, auf denen beide an denselben Zeilen zu denselben Zeiten am selben Steig
 * halten. Zwei Fahrten, die nur zeitgleich nebeneinander fahren, stehen an verschiedenen Steigen und zählen nicht;
 * fehlt die Angabe des Halts, entscheiden die Zeiten allein. Nur am letzten Halt darf der Steig abweichen (der Feed
 * trennt die Zugteile dort mitunter schon bei der Ankunft). Am ersten Halt eines Abschnitts zählt nur die Abfahrt,
 * am letzten nur die Ankunft: Die Zugteile kommen dort getrennt an bzw. fahren getrennt weiter. Davor und danach
 * dürfen beide dieselben Halte zu anderen Zeiten bedienen (ein Eilzug, der auf den anderen Zugteil wartet).
 * Liefert je Abschnitt die erste und letzte Zeile; hat der erste Halt eine Ankunfts- und eine Abfahrtszeile, beginnt
 * der Abschnitt an der Abfahrtszeile.
 */
function gemeinsameLaeufe(a: RohSpalte, b: RohSpalte, zeilen: SortierZeile[]): { von: number; bis: number }[] {
  const laeufe: { von: number; bis: number }[] = [];
  /** Der Abschnitt, der gerade wächst: erste und letzte Zeile, erster und letzter Platz. */
  let lauf: { von: number; bis: number; erster: number; letzter: number } | null = null;
  const schliesse = () => {
    if (lauf && lauf.erster !== lauf.letzter) laeufe.push({ von: lauf.von, bis: lauf.bis });
    lauf = null;
  };
  for (let i = 0; i < a.zeiten.length; i++) {
    const x = a.zeiten[i];
    const y = b.zeiten[i];
    if (!x && !y) continue;
    if (!x || !y) {
      schliesse();
      continue;
    }
    const selberHalt = !x.halt || !y.halt || x.halt === y.halt;
    const platz = zeilen[i]!.platz;
    // Ankunfts- und Abfahrtszeile desselben Halts tragen dieselben Zeiten: Die zweite verlängert nur den Abschnitt.
    // Am ersten Halt beginnt er erst mit der Abfahrtszeile: Die Ankunft davor ist nicht gemeinsam.
    if (lauf && lauf.letzter === platz) {
      if (lauf.erster === platz) lauf.von = i;
      lauf.bis = i;
      continue;
    }
    if (lauf && x.an === y.an) {
      // Am Trennbahnhof nennt der Feed den Zugteilen mitunter verschiedene Steige: Die gemeinsame Ankunft zählt
      // trotzdem, wenn davor schon zwei gemeinsame Halte liegen. Weiter geht der Abschnitt dort nicht.
      if (!selberHalt && lauf.erster === lauf.letzter) {
        lauf = null;
        continue;
      }
      lauf.bis = i;
      lauf.letzter = platz;
      if (x.ab !== y.ab || !selberHalt) schliesse();
      continue;
    }
    schliesse();
    if (selberHalt && x.ab === y.ab) lauf = { von: i, bis: i, erster: platz, letzter: platz };
  }
  schliesse();
  return laeufe;
}

/**
 * Vermutet Flügelungen (`kursbuch.fluegel`): Zwei Fahrten mit einem gemeinsamen Lauf (`gemeinsameLaeufe`), die an
 * mindestens einem Tag beide fahren, bekommen den Vermerk `fluegel`. Die Spalten selbst bleiben, wie sie sind.
 * `ohne` nimmt Spalten aus, die nicht flügeln können (Bus, Fähre, Seilbahn): Zwei Busse, die zeitgleich dieselben
 * Halte bedienen, sind zwei Fahrzeuge.
 *
 * Mit `haltnamen` (je Zeile der Name des Halts) entfällt ein Zugteil derselben Linie, der in der Tabelle nur auf dem
 * gemeinsamen Lauf steht: Seine Fahrt steht schon in der Spalte des anderen. Die bekommt dafür einen Hinweis, woher
 * der Zugteil kommt oder wohin er weiterfährt, und seine Fahrten. Das gilt je Tag: Fährt einer der beiden an
 * weiteren Tagen allein, steht er für diese Tage in einer eigenen Spalte.
 */
export function markiereFluegel(spalten: RohSpalte[], zeilen: SortierZeile[], ohne: (s: RohSpalte) => boolean = () => false, haltnamen?: string[]): RohSpalte[] {
  const draussen = spalten.map(ohne);
  // Wer zur selben Zeit an derselben Zeile steht, kommt als Partner in Frage.
  // Schlüssel aus Zeile und Zeit als Zahl: Hier laufen je Spalte alle Zellen durch, Texte wären das Teuerste daran.
  const jeZeit = new Map<number, number[]>();
  const breite = zeilen.length;
  const trageEin = (i: number, t: number, nr: number) => {
    const liste = jeZeit.get(t * breite + i);
    if (liste) liste.push(nr);
    else jeZeit.set(t * breite + i, [nr]);
  };
  spalten.forEach((s, nr) => {
    if (draussen[nr]) return;
    s.zeiten.forEach((z, i) => {
      if (!z) return;
      if (z.an !== null) trageEin(i, z.an, nr);
      if (z.ab !== null && z.ab !== z.an) trageEin(i, z.ab, nr);
    });
  });
  // Die Tage je Spalte als Bits, 32 je Zahl: Gesucht wird je Fahrt des Feeds, das sind bei Feeds mit einem Dienst je
  // Datum Tausende Spalten und Hunderttausende Paare.
  const gepackt = spalten.map((s) => {
    const bits = new Uint32Array(Math.ceil(s.tage.length / 32));
    s.tage.forEach((t, i) => {
      if (t) bits[i >> 5]! |= 1 << (i & 31);
    });
    return bits;
  });
  const vermerke = new Map<number, RohFluegel[]>();
  const merke = (nr: number, f: RohFluegel) => {
    const liste = vermerke.get(nr);
    if (liste) liste.push(f);
    else vermerke.set(nr, [f]);
  };
  /** Zugteile, die in der Spalte eines anderen aufgehen (nur mit `haltnamen`). */
  const aufgenommen: { teil: number; haupt: number; lauf: { von: number; bis: number }; tage: Uint8Array }[] = [];
  /** Steht die Fahrt in der Tabelle nur an Halten des gemeinsamen Laufs? */
  const innerhalb = (s: RohSpalte, lauf: { von: number; bis: number }): boolean =>
    s.zeiten.every((z, i) => !z || (zeilen[i]!.platz >= zeilen[lauf.von]!.platz && zeilen[i]!.platz <= zeilen[lauf.bis]!.platz));
  /** Je Spalte die letzte, für die sie schon als Partner geprüft wurde. */
  const geprueftFuer = new Int32Array(spalten.length).fill(-1);
  spalten.forEach((s, nr) => {
    if (draussen[nr]) return;
    const eigeneBits = gepackt[nr]!;
    const partner: number[] = [];
    // Die meisten Paare sind Tagesvarianten derselben Fahrt und fahren nie am selben Tag: erst prüfen, dann rechnen.
    const pruefe = (liste: number[] | undefined) => {
      if (!liste) return;
      for (const p of liste) {
        if (p <= nr || geprueftFuer[p] === nr) continue;
        geprueftFuer[p] = nr;
        const bits = gepackt[p]!;
        for (let k = 0; k < bits.length; k++) {
          if ((eigeneBits[k]! & bits[k]!) !== 0) {
            partner.push(p);
            break;
          }
        }
      }
    };
    s.zeiten.forEach((z, i) => {
      if (!z) return;
      if (z.an !== null) pruefe(jeZeit.get(z.an * breite + i));
      if (z.ab !== null) pruefe(jeZeit.get(z.ab * breite + i));
    });
    for (const p of partner) {
      const anderer = spalten[p]!;
      const tage = s.tage.map((t, i) => (t && anderer.tage[i] ? 1 : 0));
      for (const lauf of gemeinsameLaeufe(s, anderer, zeilen)) {
        // Steht einer der beiden nur auf dem gemeinsamen Lauf, geht er im anderen auf; stehen beide nur dort, bleibt der erste.
        const teil = !haltnamen || s.linie !== anderer.linie ? null : innerhalb(anderer, lauf) ? p : innerhalb(s, lauf) ? nr : null;
        if (teil !== null) {
          aufgenommen.push({ teil, haupt: teil === p ? nr : p, lauf, tage });
          continue;
        }
        merke(nr, { ...lauf, mit: anderer.zugnummer, tage });
        merke(p, { ...lauf, mit: s.zugnummer, tage });
      }
    }
  });
  if (aufgenommen.length === 0) return spalten.map((s, nr) => (vermerke.has(nr) ? { ...s, fluegel: vermerke.get(nr) } : s));

  /** Je Spalte die Tage, an denen sie noch selbst in der Tabelle steht. */
  const rest = new Map<number, Uint8Array>();
  const restVon = (nr: number): Uint8Array => {
    let tage = rest.get(nr);
    if (!tage) rest.set(nr, (tage = Uint8Array.from(spalten[nr]!.tage)));
    return tage;
  };
  /** Je Spalte die Zugteile, die sie aufnimmt: Hinweis, Tage und Fahrten des Zugteils. */
  const zusaetze = new Map<number, { text: string | null; tage: Uint8Array; fahrten: RohFahrt[] }[]>();
  for (const a of aufgenommen) {
    const vomTeil = restVon(a.teil);
    const vomHaupt = restVon(a.haupt);
    const tage = a.tage.map((t, i) => (t && vomTeil[i] && vomHaupt[i] ? 1 : 0));
    if (!tage.some(Boolean)) continue;
    tage.forEach((t, i) => {
      if (t) vomTeil[i] = 0;
    });
    const teil = spalten[a.teil]!;
    const eintrag = { text: hinweisZumZugteil(teil, spalten[a.haupt]!, a.lauf, zeilen, haltnamen!), tage, fahrten: teil.fahrten ?? [] };
    const liste = zusaetze.get(a.haupt);
    if (liste) liste.push(eintrag);
    else zusaetze.set(a.haupt, [eintrag]);
  }
  return spalten.flatMap((s, nr) => {
    const mitVermerk = vermerke.has(nr) ? { ...s, fluegel: vermerke.get(nr) } : s;
    const tage = rest.get(nr);
    const zus = zusaetze.get(nr);
    if (!tage) return [mitVermerk];
    if (!zus) return tage.some(Boolean) ? [anTagen(mitVermerk, tage)] : [];
    // Je Tag gilt eine andere Auswahl von Zugteilen: eine Spalte je Auswahl, die ohne Zugteil zuerst.
    const jeAuswahl = new Map<string, Uint8Array>();
    tage.forEach((t, i) => {
      if (!t) return;
      const auswahl = zus.flatMap((z, k) => (z.tage[i] ? [k] : [])).join(',');
      let gruppe = jeAuswahl.get(auswahl);
      if (!gruppe) jeAuswahl.set(auswahl, (gruppe = new Uint8Array(tage.length)));
      gruppe[i] = 1;
    });
    return [...jeAuswahl].sort(([a], [b]) => a.length - b.length).map(([auswahl, gruppe]) => {
      const teile = auswahl === '' ? [] : auswahl.split(',').map((k) => zus[Number(k)]!);
      const spalte = anTagen(mitVermerk, gruppe);
      const texte = [...new Set([s.hinweis, ...teile.map((z) => z.text)].filter((x): x is string => !!x))];
      const fahrten = [...(spalte.fahrten ?? []), ...teile.flatMap((z) => anTagen({ ...s, fahrten: z.fahrten, fluegel: undefined }, gruppe).fahrten ?? [])];
      return { ...spalte, ...(texte.length > 0 ? { hinweis: texte.join('; ') } : {}), ...(fahrten.length > 0 ? { fahrten } : {}) };
    });
  });
}

/** Die Spalte, beschränkt auf einen Teil ihrer Tage: mit den Fahrten und Flügelungen, die es an diesen Tagen gibt. */
function anTagen(s: RohSpalte, tage: Uint8Array): RohSpalte {
  const nur = (t: Uint8Array) => t.map((x, i) => (x && tage[i] ? 1 : 0));
  const fahrten = s.fahrten?.map((f) => ({ ...f, tage: nur(f.tage) })).filter((f) => f.tage.some(Boolean));
  const fluegel = s.fluegel?.map((f) => ({ ...f, tage: nur(f.tage) })).filter((f) => f.tage.some(Boolean));
  const { fahrten: _f, fluegel: _g, ...uebrig } = s;
  return { ...uebrig, tage: nur(s.tage), ...(fahrten ? { fahrten } : {}), ...(fluegel && fluegel.length > 0 ? { fluegel } : {}) };
}

/**
 * Der Hinweis an der Spalte, die einen Zugteil aufnimmt: woher er kommt und wohin er weiterfährt, soweit das
 * außerhalb der Tabelle liegt und nicht ohnehin für die Spalte selbst gilt. Der Ort des Vereinigens oder Trennens
 * steht dabei, wenn die Tabelle ihn zeigt: Beginnt der gemeinsame Lauf am ersten Halt einer Fahrt, die selbst von
 * außerhalb kommt, kann er auch davor liegen (am Ende entsprechend).
 */
function hinweisZumZugteil(teil: RohSpalte, haupt: RohSpalte, lauf: { von: number; bis: number }, zeilen: SortierZeile[], haltnamen: string[]): string | null {
  const erste = haupt.zeiten.findIndex((z) => z !== null);
  const letzte = haupt.zeiten.findLastIndex((z) => z !== null);
  const texte: string[] = [];
  if (teil.von && teil.von !== haupt.von) {
    const ortBekannt = !haupt.von || zeilen[lauf.von]!.platz !== zeilen[erste]!.platz;
    texte.push(`${ortBekannt ? `Ab ${haltnamen[lauf.von]} vereint` : 'Vereint'} mit dem Zugteil aus ${teil.von}`);
  }
  if (teil.nach && teil.nach !== haupt.nach) {
    const ortBekannt = !haupt.nach || zeilen[lauf.bis]!.platz !== zeilen[letzte]!.platz;
    texte.push(`${ortBekannt ? `Bis ${haltnamen[lauf.bis]} vereint` : 'Vereint'} mit dem Zugteil nach ${teil.nach}`);
  }
  return texte.length > 0 ? texte.join('; ') : null;
}
