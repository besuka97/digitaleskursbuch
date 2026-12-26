import type { SignetForm } from '@kursbuch/shared';

/** Ein Signet im Bild: der Name der Linie auf ihrer Farbe, in der Form der Linienfarben-Sammlung. */
export interface SignetAngabe {
  name: string;
  grund: string;
  text: string;
  form: SignetForm | null;
  rand: string | null;
}

/** Auflösung des Bilds gegenüber der Größe auf der Karte, damit die Schrift scharf bleibt. */
export const SIGNET_SCHAERFE = 2;
/** Höhe eines Signets auf der Karte in Pixeln, samt Saum. */
export const SIGNET_HOEHE = 17;
const HOEHE = SIGNET_HOEHE - 2;
const SCHRIFT = '600 11px "Barlow Semi Condensed", "Noto Sans", system-ui, sans-serif';
/** Innenabstand links und rechts: Spitze Enden und schräge Seiten brauchen mehr. */
const rand = (form: SignetForm | null): number => (form === 'sechseck' || form === 'trapez' ? 7 : form === 'pille' ? 5 : 4);

let messflaeche: CanvasRenderingContext2D | null | undefined;
const gemessen = new Map<string, number>();

/** Die Breite des Signets auf der Karte in Pixeln, samt Saum. */
export function signetBreite(name: string, form: SignetForm | null = null): number {
  const schluessel = `${form ?? ''}|${name}`;
  let breite = gemessen.get(schluessel);
  if (breite !== undefined) return breite;
  if (messflaeche === undefined) messflaeche = document.createElement('canvas').getContext('2d');
  if (messflaeche) messflaeche.font = SCHRIFT;
  breite = Math.ceil(messflaeche ? messflaeche.measureText(name).width : name.length * 6.6) + 2 * rand(form) + 2;
  // Ein Kreis ist mindestens so breit wie hoch.
  if (form === 'kreis') breite = Math.max(breite, SIGNET_HOEHE);
  gemessen.set(schluessel, breite);
  return breite;
}

/** Zeichnet ein Signet in seiner Form. */
export function zeichneSignet(s: SignetAngabe): ImageData | null {
  const flaeche = document.createElement('canvas').getContext('2d');
  if (!flaeche) return null;
  const breite = signetBreite(s.name, s.form);
  const f = SIGNET_SCHAERFE;
  flaeche.canvas.width = breite * f;
  flaeche.canvas.height = SIGNET_HOEHE * f;
  flaeche.scale(f, f);
  const [l, o, r, u] = [1, 1, breite - 1, 1 + HOEHE];
  const umriss = () => {
    flaeche.beginPath();
    if (s.form === 'sechseck') {
      const spitze = 5;
      for (const [x, y] of [[l + spitze, o], [r - spitze, o], [r, (o + u) / 2], [r - spitze, u], [l + spitze, u], [l, (o + u) / 2]]) flaeche.lineTo(x!, y!);
    } else if (s.form === 'trapez') {
      for (const [x, y] of [[l, o], [r, o], [r - 4, u], [l + 4, u]]) flaeche.lineTo(x!, y!);
    } else {
      flaeche.roundRect(l, o, r - l, HOEHE, s.form === 'rechteck' ? 0 : s.form === 'pille' || s.form === 'kreis' ? HOEHE / 2 : 3);
    }
    flaeche.closePath();
  };
  umriss();
  flaeche.fillStyle = s.grund;
  flaeche.fill();
  if (s.rand) {
    // Der Rand der Sammlung liegt innen, wie beim Kennzeichen.
    flaeche.save();
    flaeche.clip();
    flaeche.strokeStyle = s.rand;
    flaeche.lineWidth = 3;
    flaeche.stroke();
    flaeche.restore();
  }
  // Ein heller Saum hebt das Signet vom Band ab, auch wenn Linie und Verkehrsmittel dieselbe Farbe haben.
  umriss();
  flaeche.strokeStyle = '#ffffff';
  flaeche.lineWidth = 1;
  flaeche.stroke();
  flaeche.font = SCHRIFT;
  flaeche.textBaseline = 'middle';
  flaeche.textAlign = 'center';
  flaeche.fillStyle = s.text;
  flaeche.fillText(s.name, breite / 2, 1 + HOEHE / 2 + 0.5);
  return flaeche.getImageData(0, 0, flaeche.canvas.width, flaeche.canvas.height);
}
