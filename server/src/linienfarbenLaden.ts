import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LINIENFARBEN_ORDNER } from './linienfarben.js';

// Sammlung von Träwelling (github.com/Traewelling/line-colors, CC0).
const QUELLE = 'https://raw.githubusercontent.com/Traewelling/line-colors/main/';
const DATEIEN = ['line-colors.csv', 'line-colors-AT.csv', 'line-colors-CH.csv', 'line-colors-LU.csv', 'line-colors-SE.csv', 'line-colors-FI.csv'];
/** Je Datei; alle laufen gleichzeitig, ohne Netz hält der Abruf den Start also höchstens so lange auf. */
const WARTEZEIT_MS = 15_000;

/**
 * Holt die Sammlung nach `<daten>/linienfarben/` und nennt die Zahl der geladenen Dateien. Wirft nie; der
 * Ordner entsteht erst mit der ersten geladenen Datei, damit ein Start ohne Netz es beim nächsten Mal neu versucht.
 */
export async function ladeLinienfarben(daten: string, melde: (t: string) => void, hole: typeof fetch = fetch): Promise<number> {
  const ordner = join(daten, LINIENFARBEN_ORDNER);
  const ergebnisse = await Promise.all(DATEIEN.map(async (datei) => {
    try {
      const antwort = await hole(QUELLE + datei, { signal: AbortSignal.timeout(WARTEZEIT_MS) });
      if (!antwort.ok) throw new Error(`Antwort ${antwort.status}`);
      const text = await antwort.text();
      if (!text.split('\n', 1)[0]!.includes('lineName')) throw new Error('unerwarteter Inhalt');
      return { datei, text };
    } catch (f) {
      melde(`Linienfarben: ${datei} nicht geladen (${f instanceof Error ? f.message : f})`);
      return null;
    }
  }));
  let geladen = 0;
  for (const e of ergebnisse) {
    if (!e) continue;
    try {
      mkdirSync(ordner, { recursive: true });
      // Erst vollständig schreiben, dann ersetzen: Ein abgebrochener Abruf lässt die alte Datei stehen.
      const ziel = join(ordner, e.datei);
      writeFileSync(`${ziel}.neu`, e.text);
      renameSync(`${ziel}.neu`, ziel);
      geladen++;
    } catch (f) {
      melde(`Linienfarben: ${e.datei} nicht abgelegt (${f instanceof Error ? f.message : f})`);
    }
  }
  return geladen;
}
