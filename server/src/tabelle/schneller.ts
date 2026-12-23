import type { SortierZeile } from './spaltenSortierung.js';
import type { RohSpalte } from './zusammenfassen.js';

const TAG = 86_400;

/**
 * Zeigt Fahrten mit `nurSchneller` nur dort, wo sie die schnellste Verbindung sind (eine S-Bahn neben dem
 * Regionalverkehr derselben Strecke). Verglichen wird zwischen je zwei aufeinanderfolgenden Halten der Fahrt, an denen
 * auch andere Fahrten der Tabelle halten: Der Abschnitt entfällt, wenn an jedem gewählten Tag der Fahrt eine andere
 * Fahrt frühestens gleichzeitig abfährt – am Anfang des Abschnitts oder an einem früheren Halt der Fahrt – und
 * spätestens gleichzeitig ankommt. Halte dazwischen, die nur sie bedient,
 * teilen das Los ihres Abschnitts. Gekürzt wird nur an den Enden: Was zwischen dem ersten und dem letzten bleibenden
 * Abschnitt liegt, bleibt stehen, die Fahrt behält eine Spalte. Start und Ziel der Fahrt gelten dann als außerhalb der Tabelle.
 * `toleranz` (Sekunden): So viel früher darf die andere Fahrt abfahren und so viel später ankommen und gilt doch als
 * mindestens gleich schnell; die Fahrt bleibt also nur, wo sie um mehr als das besser ist.
 * `alle`: die Fahrten, mit denen verglichen wird, auch die anderer Tage (ohne Angabe die gezeigten).
 * `tage`: gewählte Tage als Indizes ab Feed-Beginn. `name`: Name der Zeile mit dieser Nummer.
 */
export function nurWoSchneller(spalten: RohSpalte[], tage: number[], zeilen: SortierZeile[], name: (zeile: number) => string, toleranz = 0, alle: RohSpalte[] = spalten): RohSpalte[] {
  if (!spalten.some((s) => s.nurSchneller)) return spalten;
  /** Je Platz die erste Zeile mit Zeiten: An- und Ab-Zeile eines Halts tragen dieselben. */
  interface Halt { platz: number; zeile: number; an: number; ab: number }
  const halteVon = (s: RohSpalte): Halt[] => {
    const halte: Halt[] = [];
    s.zeiten.forEach((z, i) => {
      if (!z || halte[halte.length - 1]?.platz === zeilen[i].platz) return;
      const an = z.an ?? z.ab;
      const ab = z.ab ?? z.an;
      if (an !== null && ab !== null) halte.push({ platz: zeilen[i].platz, zeile: i, an, ab });
    });
    return halte;
  };
  // Verglichen wird mit den Fahrten der gewählten Tage und, wegen Mitternacht, des Tages davor und danach. Welche
  // Halte auch andere bedienen, entscheiden nur die gewählten Tage: Eine Umleitung an einem anderen Tag machte sonst
  // einen Halt zum Vergleichspunkt, an dem heute kein anderer Zug hält.
  const nahe = new Set(tage.flatMap((t) => [t - 1, t, t + 1]));
  const faehrt = (s: RohSpalte, an: Iterable<number>): boolean => {
    for (const t of an) if (s.tage[t]) return true;
    return false;
  };
  const andere = alle.filter((s) => !s.nurSchneller && faehrt(s, nahe)).map((s) => ({ s, zeit: new Map(halteVon(s).map((h) => [h.platz, h])) }));
  const vergleichbar = new Set(andere.filter((a) => faehrt(a.s, tage)).flatMap((a) => [...a.zeit.keys()]));

  const ergebnis: RohSpalte[] = [];
  for (const s of spalten) {
    if (!s.nurSchneller) {
      ergebnis.push(s);
      continue;
    }
    const halte = halteVon(s);
    const knoten = halte.map((h, i) => (vergleichbar.has(h.platz) ? i : -1)).filter((i) => i >= 0);
    if (knoten.length < 2) {
      ergebnis.push(s);
      continue;
    }
    const eigeneTage = tage.filter((t) => s.tage[t]);
    /** Bleibt der Abschnitt zwischen Knoten k und k+1? */
    const bleibt = knoten.slice(0, -1).map((von, k) => {
      const a = halte[von]!;
      const b = halte[knoten[k + 1]!]!;
      const offen = new Set(eigeneTage);
      for (const { s: c, zeit } of andere) {
        const cb = zeit.get(b.platz);
        if (!cb) continue;
        // Über Mitternacht stehen dieselben Uhrzeiten an verschiedenen Tagen: Die Fahrt des Vortags zählt mit
        // 24 Stunden weniger, die des Folgetags mit 24 Stunden mehr.
        for (const versatz of [-1, 0, 1]) {
          const um = versatz * TAG;
          if (cb.an + um > b.an + toleranz) continue;
          // Auch wer früher zugestiegen ist, hätte den anderen Zug nehmen können: So gilt eine überholte Fahrt
          // hinter der Überholung nicht wieder als schneller, bloß weil der andere dort längst abgefahren ist.
          // Überholt ist sie nur von einem Zug, der dort wirklich nach ihr abfuhr: Die Toleranz gilt allein am
          // Anfang des Abschnitts selbst. Ein Zug, der ihr von Halt zu Halt weiter vorausfährt, überholt sie nicht.
          const einstieg = knoten.slice(0, k + 1).some((i, nr) => {
            const ca = zeit.get(halte[i]!.platz);
            return !!ca && ca.ab + um >= halte[i]!.ab - (nr === k ? toleranz : 0) && cb.an >= ca.ab;
          });
          if (!einstieg) continue;
          for (const t of eigeneTage) if (c.tage[t + versatz]) offen.delete(t);
        }
        if (offen.size === 0) return false;
      }
      return true;
    });
    if (bleibt.every(Boolean)) {
      ergebnis.push(s);
      continue;
    }
    // Gezeigt wird ein Stück je Fahrt, vom ersten bis zum letzten Abschnitt, der bleibt: Ein Abschnitt dazwischen
    // bliebe als Lücke in der Spalte stehen und sparte nichts, die Fahrt stünde nur zerrissen in zwei Spalten.
    const k = bleibt.indexOf(true);
    if (k < 0) continue;
    const ende = bleibt.lastIndexOf(true);
    const erster = k === 0 ? 0 : knoten[k]!;
    const letzter = ende === bleibt.length - 1 ? halte.length - 1 : knoten[ende + 1]!;
    const innen = new Set(halte.slice(erster, letzter + 1).map((h) => h.platz));
    ergebnis.push({
      ...s,
      zeiten: s.zeiten.map((z, i) => (z && innen.has(zeilen[i].platz) ? z : null)),
      von: erster === 0 ? s.von : (s.von ?? name(halte[0]!.zeile)),
      durchVon: erster === 0 ? s.durchVon : null,
      nach: letzter === halte.length - 1 ? s.nach : (s.nach ?? name(halte[halte.length - 1]!.zeile)),
      durchNach: letzter === halte.length - 1 ? s.durchNach : null,
    });
  }
  return ergebnis;
}
