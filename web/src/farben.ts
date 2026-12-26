import type { CSSProperties } from 'react';
import type { VerkehrsmittelId } from '@kursbuch/shared';

export function hex(farbe: string | null): string | null {
  if (!farbe) return null;
  const f = farbe.replace('#', '').trim();
  return /^[0-9a-fA-F]{6}$/.test(f) ? `#${f}` : null;
}

export function hell(farbe: string): boolean {
  const r = parseInt(farbe.slice(1, 3), 16);
  const g = parseInt(farbe.slice(3, 5), 16);
  const b = parseInt(farbe.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6;
}

/** CSS-Variablen für ein Linienkennzeichen: Farbe aus dem Feed, sonst die des Verkehrsmittels. */
export function linienStil(farbe: string | null, textfarbe: string | null, verkehrsmittel: VerkehrsmittelId, rand?: string | null): CSSProperties {
  const grund = hex(farbe);
  const saum = hex(rand ?? null);
  if (!grund) return { '--kennzeichen': `var(--vm-${verkehrsmittel})`, '--kennzeichen-text': '#ffffff' } as CSSProperties;
  const text = hex(textfarbe);
  // Textfarbe aus dem Feed nur verwenden, wenn sie sich von der Grundfarbe abhebt.
  const brauchbar = text !== null && hell(text) !== hell(grund);
  return {
    '--kennzeichen': grund,
    '--kennzeichen-text': brauchbar ? text : hell(grund) ? '#14233b' : '#ffffff',
    // Ein Rand in der Grundfarbe wäre unsichtbar und bliebe nur als Rechenaufwand.
    ...(saum && saum.toLowerCase() !== grund.toLowerCase() ? { '--kennzeichen-rand': saum } : {}),
  } as CSSProperties;
}
