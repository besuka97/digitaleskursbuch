/**
 * Farben für das Tagesraster: je Tagesgruppe eine eigene, eher helle Farbe. Gruppen, die im Raster
 * aneinanderstoßen, werden nachgestellt, bis sie sich deutlich unterscheiden.
 */

interface Hsl {
  h: number;
  s: number;
  l: number;
}

/** Goldener Winkel: verteilt die Farbtöne auch bei vielen Gruppen gleichmäßig. */
const GOLDENER_WINKEL = 137.50776405003785;
const MINDESTABSTAND = 26;
const DURCHGAENGE = 24;

/** Fester Versatz des Farbkreises aus einem Text, damit dieselbe Tabelle stets dieselben Farben zeigt. */
export function farbversatz(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 360;
  return h;
}

function abstand(a: Hsl, b: Hsl): number {
  const dh = Math.min(Math.abs(a.h - b.h), 360 - Math.abs(a.h - b.h)) / 3.6;
  return dh + Math.abs(a.s - b.s) * 0.35 + Math.abs(a.l - b.l) * 1.1;
}

/** Helligkeit nach WCAG (0–1). */
function leuchtdichte({ h, s, l }: Hsl): number {
  const sh = s / 100;
  const sl = l / 100;
  const c = (1 - Math.abs(2 * sl - 1)) * sh;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = sl - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const lin = (u: number) => (u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r + m) + 0.7152 * lin(g + m) + 0.0722 * lin(b + m);
}

export interface Rasterfarbe {
  grund: string;
  schrift: string;
}

/**
 * Farbe je Gruppe. `zellen[spalte][zeile]` nennt die Gruppe eines Felds oder null; Nachbarn sind die Felder
 * darüber, darunter und daneben.
 */
export function rasterfarben(zellen: (number | null)[][], versatz: number): Map<number, Rasterfarbe> {
  const gruppen = [...new Set(zellen.flat().filter((g): g is number => g !== null))].sort((a, b) => a - b);
  const farben = new Map<number, Hsl>();
  gruppen.forEach((g, k) => farben.set(g, { h: (k * GOLDENER_WINKEL + versatz) % 360, s: 56 + ((k * 19) % 36), l: 65 + ((k * 11) % 16) }));

  const nachbarn = new Map<number, Set<number>>();
  const verbinde = (a: number | null, b: number | null | undefined) => {
    if (a === null || b === null || b === undefined || a === b) return;
    nachbarn.set(a, (nachbarn.get(a) ?? new Set()).add(b));
    nachbarn.set(b, (nachbarn.get(b) ?? new Set()).add(a));
  };
  zellen.forEach((spalte, s) =>
    spalte.forEach((g, z) => {
      verbinde(g, spalte[z + 1]);
      verbinde(g, zellen[s + 1]?.[z]);
    }),
  );

  for (let durchgang = 0; durchgang < DURCHGAENGE; durchgang++) {
    let geaendert = false;
    for (const a of gruppen) {
      for (const b of nachbarn.get(a) ?? []) {
        if (abstand(farben.get(a)!, farben.get(b)!) >= MINDESTABSTAND) continue;
        const stelle = Math.max(a, b);
        const f = farben.get(stelle)!;
        farben.set(
          stelle,
          f.l < 82
            ? { ...f, l: Math.min(88, f.l + 8) }
            : { ...f, h: (f.h + 47 + stelle * 3) % 360, s: Math.max(52, Math.min(92, f.s + (stelle % 2 === 0 ? 10 : -8))) },
        );
        geaendert = true;
      }
    }
    if (!geaendert) break;
  }
  return new Map(
    gruppen.map((g) => {
      const f = farben.get(g)!;
      return [g, { grund: `hsl(${f.h.toFixed(1)}deg ${f.s}% ${f.l}%)`, schrift: leuchtdichte(f) > 0.45 ? '#111111' : '#ffffff' }];
    }),
  );
}
