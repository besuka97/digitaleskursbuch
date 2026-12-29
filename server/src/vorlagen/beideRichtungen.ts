import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { VorlagenDatei } from '@kursbuch/shared';
import { pruefeVorlage } from './datei.js';
import { fuerBeideRichtungen, istSpiegelbild } from './generator.js';

export interface ZusammenfassenErgebnis {
  /** Erzeugte Linien mit je einer Vorlage für Hin- und Rückrichtung. */
  paare: number;
  /** Davon zusammengefasst (ohne `schreiben`: zusammenfassbar): Die Hinrichtung gilt für beide, die Rückrichtung entfällt. */
  zusammengefasst: number;
  /** Davon belassen, weil eine der beiden in der Verwaltung bearbeitet wurde. */
  bearbeitet: number;
  /** Davon belassen, weil eine der beiden ausgeblendet ist. */
  ausgeblendet: number;
  /** Davon belassen, weil sich die Vorlagen in mehr als Halten, Titel und Ziel unterscheiden. */
  abweichend: number;
  /** Davon belassen, weil die Rückrichtung nicht das Spiegelbild der Hinrichtung ist. */
  verschieden: number;
  /** Davon nicht lesbar oder keine gültige Vorlage. */
  unlesbar: number;
}

/** Alles, was zwei Richtungen einer erzeugten Linie gemeinsam haben müssen: die Vorlage ohne Halte, Titel und Verweis. */
function gemeinsames(d: VorlagenDatei): string {
  const { id: _i, title: _t, direction: _d, routeSections: _r, ...tabelle } = d.timetable;
  const { gegenrichtungId: _g, ...kursbuch } = d.kursbuch ?? { routeIds: [] };
  const { savedAt: _s, timetable: _tt, kursbuch: _k, ...rest } = d;
  return JSON.stringify({ rest, tabelle, kursbuch });
}

/**
 * Durchsucht die erzeugten Linienvorlagen (`<stamm>-h.json` neben `<stamm>-r.json`) und setzt, wo die Rückrichtung
 * das Spiegelbild der Hinrichtung ist, an der Hinrichtung „Gilt für beide Richtungen“; die Datei der Rückrichtung
 * entfällt. In der Verwaltung bearbeitete und ausgeblendete Vorlagen bleiben, wie sie sind. Ohne `schreiben` wird
 * nur gezählt.
 */
export function fasseRichtungenZusammen(ordner: string, o: { schreiben: boolean; gesperrt?: ReadonlySet<string> }): ZusammenfassenErgebnis {
  const e: ZusammenfassenErgebnis = { paare: 0, zusammengefasst: 0, bearbeitet: 0, ausgeblendet: 0, abweichend: 0, verschieden: 0, unlesbar: 0 };
  // Die Datei, wie sie ist: Geschrieben wird mit allen Feldern, auch denen, die der Server nicht kennt.
  const lies = (pfad: string): VorlagenDatei | null => {
    try {
      const roh = JSON.parse(readFileSync(pfad, 'utf8')) as VorlagenDatei;
      pruefeVorlage(roh);
      return roh;
    } catch {
      return null;
    }
  };
  for (const unterordner of readdirSync(ordner, { withFileTypes: true })) {
    // Linienfamilien und Strecken haben ihre eigene Verknüpfung der Richtungen.
    if (!unterordner.isDirectory() || unterordner.name === 'gesamt') continue;
    const verzeichnis = join(ordner, unterordner.name);
    for (const name of readdirSync(verzeichnis)) {
      if (!name.endsWith('-h.json')) continue;
      const stamm = name.slice(0, -'-h.json'.length);
      const [hinPfad, rueckPfad] = [join(verzeichnis, name), join(verzeichnis, `${stamm}-r.json`)];
      if (!existsSync(rueckPfad)) continue;
      e.paare++;
      const [hin, rueck] = [lies(hinPfad), lies(rueckPfad)];
      if (!hin || !rueck) e.unlesbar++;
      else if (hin.kursbuch?.bearbeitet || rueck.kursbuch?.bearbeitet) e.bearbeitet++;
      else if (o.gesperrt?.has(`${stamm}-h`) || o.gesperrt?.has(`${stamm}-r`)) e.ausgeblendet++;
      // Nur erzeugte Paare: gleiche Linie, gegenseitig als Gegenrichtung genannt, sonst in allem gleich.
      else if (hin.kursbuch?.linie !== stamm || hin.kursbuch.beideRichtungen || hin.kursbuch.gegenrichtungId !== `${stamm}-r` || rueck.kursbuch?.gegenrichtungId !== `${stamm}-h` || gemeinsames(hin) !== gemeinsames(rueck)) e.abweichend++;
      else if (!istSpiegelbild(hin, rueck)) e.verschieden++;
      else {
        e.zusammengefasst++;
        if (!o.schreiben) continue;
        writeFileSync(hinPfad, JSON.stringify({ ...fuerBeideRichtungen(hin, rueck), savedAt: new Date().toISOString() }, null, 1));
        rmSync(rueckPfad);
      }
    }
  }
  return e;
}
