import type { Tabelle } from '@kursbuch/shared';
import { bedienteZeilen, nurZeilen } from './laufend';

/**
 * Randzeiten (`zellenRand`) nach Wunsch: Mit `zeigen` stehen sie in den leeren Zellen – die Ankunft, wo eine Fahrt
 * von einer anderen Strecke einschert, und die Abfahrt, wo sie ausschert. Ohne fallen die Zeilen weg, die nur
 * ihretwegen da sind. Eine Tabelle ohne Randzeiten bleibt, wie sie ist.
 */
export function mitRandzeiten<T extends Tabelle>(tabelle: T, zeigen: boolean): T {
  if (!tabelle.spalten.some((s) => s.zellenRand)) return tabelle;
  if (!zeigen) {
    const mitRand = bedienteZeilen(tabelle);
    const ohneRand = bedienteZeilen(tabelle, false);
    return nurZeilen(tabelle, new Set(tabelle.zeilen.flatMap((_, i) => (mitRand.has(i) && !ohneRand.has(i) ? [] : [i]))));
  }
  return { ...tabelle, spalten: tabelle.spalten.map((s) => (s.zellenRand ? { ...s, zellen: s.zellen.map((z, i) => (z === null ? (s.zellenRand![i] ?? null) : z)) } : s)) };
}
