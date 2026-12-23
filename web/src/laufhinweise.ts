import type { Durchbindung, Tabelle } from '@kursbuch/shared';

export interface Laufhinweis {
  /** Kürzel aus dem Haltestellennamen, höchstens fünf Zeichen. */
  zeichen: string;
  text: string;
}

const LAENGE = 5;

/** Wörter ohne Aussage, mit denen ein Kürzel nicht anfangen soll („Am Sportplatz“ wird „Sport“). */
const FUELLWOERTER = new Set(['am', 'an', 'auf', 'bei', 'im', 'in', 'zum', 'zur', 'der', 'die', 'das', 'den', 'dem', 'von', 'vom', 'str', 'st']);

/** Verkehrsmittel vor dem Namen („S+U Berlin Hauptbahnhof“, „U Alexanderplatz“) gehören nicht zum Ort. */
const VORSATZ = /^\s*(?:S\s*\+\s*U|U\s*\+\s*S|S|U)\s+(?=\S)/u;

/** Zusätze in Klammern („Frankfurt (Main) Riedberg“, „Hauptbahnhof (Vorplatz)“) unterscheiden nichts und gehören nicht ins Kürzel. */
const KLAMMER = /\([^)]*\)/gu;

/** Wörter, die jeden Bahnhof meinen können. */
const BAHNHOF = /^(?:hbf|bf|bhf|bahnhof|zob)$/i;

const zerlege = (name: string): string[] => name.split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((w) => (/^hauptbahnhof$/i.test(w) ? 'Hbf' : w));
const woerterVon = (name: string): string[] => {
  const ohneVorsatz = name.replace(VORSATZ, '');
  const ohneKlammern = zerlege(ohneVorsatz.replace(KLAMMER, ' '));
  // Steht alles in Klammern, bleibt nur der Zusatz.
  return ohneKlammern.length > 0 ? ohneKlammern : zerlege(ohneVorsatz);
};
const anfang = (wort: string, laenge: number): string => [...wort].slice(0, laenge).join('');
/** Erstes Wort des Namens, klein: bei Haltestellen der Ort („Ettlingen Wasen“). */
export const ortVon = (name: string): string => (woerterVon(name)[0] ?? '').toLowerCase();

/**
 * Mögliche Kürzel eines Haltestellennamens, das beste zuerst.
 * - Liegt der Halt in einem Ort der Tabelle (`orte`, erstes Wort der Zeilennamen), sagt der Ort nichts:
 *   Das Kürzel kommt aus dem Rest („Ettlingen Westbahnhof“ wird „Westb“), außer der Rest hieße nur „Hbf“ oder „Bf“.
 * - Sonst nennt es den Ort („Bruchhausen Fère-Champenoise-Str.“ wird „Bruch“). Ein kurzes erstes Wort
 *   („Bad“, „KA“) ist kein Ort für sich und wird mit dem nächsten aufgefüllt („BadHe“).
 * Die weiteren Vorschläge nehmen Buchstaben der folgenden Wörter dazu, falls das erste schon vergeben ist.
 */
export function kuerzelVorschlaege(name: string, orte: ReadonlySet<string> = new Set()): string[] {
  const k = kern(name, orte);
  if (!k) return ['?'];
  const { lokal, erstes, rest, alle } = k;
  const vorschlaege: string[] = [];
  if (!lokal && [...erstes].length <= 3 && rest.length > 0) vorschlaege.push(erstes + anfang(rest[0], LAENGE - [...erstes].length));
  else vorschlaege.push(anfang(erstes, LAENGE));
  if (rest.length > 0) {
    // Anfang des ersten Worts und der des zweiten, dann Anfangsbuchstaben aller weiteren
    vorschlaege.push(anfang(erstes, 3) + anfang(rest[0], 2));
    const buchstaben = rest.slice(0, LAENGE - 1).map((w) => anfang(w, 1));
    vorschlaege.push(anfang(erstes, LAENGE - buchstaben.length) + buchstaben.join(''));
  }
  // Im Ort der Tabelle, aber gleicher Haltname wie ein anderer: dann doch mit dem Ort
  if (lokal) vorschlaege.push(anfang(alle[0], 2) + anfang(erstes, LAENGE - 2));
  return [...new Set(vorschlaege)];
}

/** Die Wörter, aus denen das Kürzel entsteht: das tragende erste und die folgenden. */
function kern(name: string, orte: ReadonlySet<string>): { lokal: boolean; erstes: string; rest: string[]; alle: string[] } | null {
  const alle = woerterVon(name);
  if (alle.length === 0) return null;
  // „Hbf“ allein sagt nichts: Besteht der Rest nur aus solchen Wörtern, nennt das Kürzel doch den Ort.
  const lokal = alle.length > 1 && orte.has(alle[0].toLowerCase()) && alle.slice(1).some((w) => !BAHNHOF.test(w));
  let woerter = lokal ? alle.slice(1) : alle;
  const ohneFuell = woerter.filter((w) => !FUELLWOERTER.has(w.toLowerCase()));
  if (ohneFuell.length > 0) woerter = ohneFuell;
  const [erstes, ...rest] = woerter;
  return { lokal, erstes: erstes!, rest, alle };
}

/** So viele Buchstaben zeigt ein Kürzel höchstens von der Stelle, an der sich zwei Namen trennen. */
const ENDE = 3;

/**
 * Kürzel für Namen, die gleich anfangen und deshalb dasselbe beste Kürzel hätten („Neckarelz“ und „Neckarsulm“):
 * Anfang des Worts und die Buchstaben ab der Stelle, an der sie sich trennen („NeElz“, „NeSul“).
 * Liefert je Name den Vorschlag oder nichts, wenn er keinen braucht oder das tragende Wort dasselbe ist
 * („Schloss“ und „Schloss Nord“ unterscheidet erst das zweite Wort).
 */
export function trennendeKuerzel(namen: readonly string[], orte: ReadonlySet<string> = new Set()): Map<string, string> {
  const jeBestes = new Map<string, { name: string; wort: string }[]>();
  for (const name of new Set(namen)) {
    const k = kern(name, orte);
    if (!k) continue;
    const bestes = kuerzelVorschlaege(name, orte)[0]!;
    jeBestes.set(bestes, [...(jeBestes.get(bestes) ?? []), { name, wort: k.erstes }]);
  }
  const ergebnis = new Map<string, string>();
  for (const gruppe of jeBestes.values()) {
    for (const { name, wort } of gruppe) {
      const eigene = [...wort];
      // Längster gemeinsamer Anfang mit einem anders lautenden Wort der Gruppe
      let gemeinsam = 0;
      for (const anderer of gruppe) {
        if (anderer.wort.toLowerCase() === wort.toLowerCase()) continue;
        const fremde = [...anderer.wort];
        let n = 0;
        while (n < eigene.length && n < fremde.length && eigene[n]!.toLowerCase() === fremde[n]!.toLowerCase()) n++;
        gemeinsam = Math.max(gemeinsam, n);
      }
      const ende = eigene.slice(gemeinsam, gemeinsam + ENDE);
      // Ohne anderes Wort oder ganz im anderen enthalten („Neckar“ neben „Neckarsulm“): Das gewöhnliche Kürzel genügt.
      if (gemeinsam === 0 || ende.length === 0) continue;
      ende[0] = ende[0]!.toUpperCase();
      ergebnis.set(name, anfang(wort, LAENGE - ende.length) + ende.join(''));
    }
  }
  return ergebnis;
}

/** Das beste Kürzel eines Haltestellennamens (siehe `kuerzelVorschlaege`). */
export function kuerzel(name: string, orte?: ReadonlySet<string>): string {
  return kuerzelVorschlaege(name, orte)[0];
}

/**
 * Hinweise für die Zeilen „kommt von“ und „weiter nach“: Start oder Ziel außerhalb der Tabelle
 * und Durchbindungen (dasselbe Fahrzeug fährt als andere Fahrt weiter). Wechselt dabei die Linie,
 * steht das in einem eigenen zweiten Hinweis. Gleiche Texte teilen sich ein Kürzel; ist das beste
 * Kürzel in derselben Zeile schon für einen anderen Text vergeben, kommt der nächste Vorschlag zum Zug
 * und zuletzt eine Ziffer am Ende. Orte, die gleich anfangen, unterscheidet ihr Kürzel an der Stelle, an der
 * sie sich trennen (`trennendeKuerzel`). Ein Linienwechsel trägt die Linie als Kürzel.
 * Zwischen den beiden Zeilen darf sich ein Kürzel wiederholen: Die Zeile sagt, was gemeint ist.
 */
export function laufhinweise(tabelle: Tabelle): { liste: Laufhinweis[]; jeSpalte: { von: Laufhinweis[]; nach: Laufhinweis[] }[] } {
  // Orte der Tabelle: Für Halte in diesen Orten trägt der Ortsname nichts zum Kürzel bei.
  const orte = new Set((tabelle.zeilen ?? []).map((z) => ortVon(z.name)));
  const jeText = new Map<string, Laufhinweis>();
  const vergebenJeZeile = { von: new Set<string>(), nach: new Set<string>() };
  const liste: Laufhinweis[] = [];
  const hinweis = (zeile: 'von' | 'nach', vorschlaege: string[], text: string): Laufhinweis => {
    let h = jeText.get(text);
    if (!h) {
      const vergeben = vergebenJeZeile[zeile];
      // Die Ziffer hängt am letzten Vorschlag: Der ist bei Linienwechseln das Ortskürzel, keine Liniennummer.
      const basis = vorschlaege[vorschlaege.length - 1];
      let zeichen = vorschlaege.find((v) => !vergeben.has(v)) ?? basis;
      for (let n = 2; vergeben.has(zeichen); n++) zeichen = [...basis].slice(0, LAENGE - String(n).length).join('') + n;
      vergeben.add(zeichen);
      h = { zeichen, text };
      jeText.set(text, h);
      liste.push(h);
    }
    return h;
  };
  // Orte je Zeile vorab: Fangen zwei gleich an, bekommen beide ein Kürzel, das sie unterscheidet, statt einer Ziffer.
  const namenJeZeile = { von: [] as string[], nach: [] as string[] };
  for (const s of tabelle.spalten) {
    for (const n of [s.durchVon?.ort, s.durchVon ? null : s.von]) if (n) namenJeZeile.von.push(n);
    for (const n of [s.durchNach?.ort, s.durchNach ? null : s.nach]) if (n) namenJeZeile.nach.push(n);
  }
  const trennend = { von: trennendeKuerzel(namenJeZeile.von, orte), nach: trennendeKuerzel(namenJeZeile.nach, orte) };
  const ortIn = (zeile: 'von' | 'nach', name: string) => {
    const eigenes = trennend[zeile].get(name);
    const uebliche = kuerzelVorschlaege(name, orte);
    return eigenes ? [eigenes, ...uebliche.filter((v) => v !== eigenes)] : uebliche;
  };
  const ort = (name: string) => kuerzelVorschlaege(name, orte);
  // Ein Linienwechsel heißt wie die Linie; wechselt dieselbe Linie an verschiedenen Halten, kommt der Halt dazu.
  const wechsel = (d: Durchbindung) => {
    const amHalt = ort(d.wechsel);
    return [...new Set([anfang(d.linie, LAENGE), anfang(d.linie, LAENGE - 1) + anfang(amHalt[0], 1), ...amHalt])];
  };
  const jeSpalte = tabelle.spalten.map((s) => {
    const andereLinie = (d: Durchbindung) => d.linie !== '' && d.linie !== s.linie;
    const von: Laufhinweis[] = [];
    if (s.durchVon) {
      const d = s.durchVon;
      // Ohne Ort: Start oder Ziel der Kette steht als Zeile in der Spalte, zu sagen bleibt nur der Linienwechsel.
      if (andereLinie(d)) {
        if (d.ort !== null) von.push(hinweis('von', ortIn('von', d.ort), `kommt von ${d.ort}`));
        von.push(hinweis('von', wechsel(d), `bis ${d.wechsel} als Linie ${d.linie}`));
      } else if (d.ort !== null) von.push(hinweis('von', ortIn('von', d.ort), `kommt durchgehend von ${d.ort}`));
    } else if (s.von) von.push(hinweis('von', ortIn('von', s.von), `kommt von ${s.von}`));
    const nach: Laufhinweis[] = [];
    if (s.durchNach) {
      const d = s.durchNach;
      if (andereLinie(d)) {
        nach.push(hinweis('nach', wechsel(d), `ab ${d.wechsel} als Linie ${d.linie}`));
        if (d.ort !== null) nach.push(hinweis('nach', ortIn('nach', d.ort), `fährt weiter nach ${d.ort}`));
      } else if (d.ort !== null) nach.push(hinweis('nach', ortIn('nach', d.ort), `fährt durchgehend weiter nach ${d.ort}`));
    } else if (s.nach) nach.push(hinweis('nach', ortIn('nach', s.nach), `fährt weiter nach ${s.nach}`));
    return { von, nach };
  });
  return { liste, jeSpalte };
}
