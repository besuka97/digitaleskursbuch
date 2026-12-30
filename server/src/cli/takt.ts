import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { taktUeblich, VERKEHRSMITTEL, type VorlagenDatei } from '@kursbuch/shared';

// Setzt an allen Vorlagen für U-Bahn/Stadtbahn, Straßenbahn und Bus „Taktverkehr zusammenfassen“ (`kursbuch.takt`),
// auch an den in der Verwaltung bearbeiteten. Ohne --schreiben wird nur gezählt.
const daten = process.env.DATA_DIR ?? './data';
const schreiben = process.argv.includes('--schreiben');

const gesetzt = new Map<string, number>();
let schonAn = 0;
let andere = 0;
let unlesbar = 0;

function durchsuche(ordner: string): void {
  for (const eintrag of readdirSync(ordner, { withFileTypes: true })) {
    const pfad = join(ordner, eintrag.name);
    if (eintrag.isDirectory()) durchsuche(pfad);
    if (!eintrag.isFile() || !eintrag.name.endsWith('.json')) continue;
    let datei: VorlagenDatei;
    try {
      datei = JSON.parse(readFileSync(pfad, 'utf8')) as VorlagenDatei;
    } catch {
      unlesbar++;
      continue;
    }
    const k = datei?.kursbuch;
    if (!k?.verkehrsmittel || !taktUeblich(k.verkehrsmittel)) andere++;
    else if (k.takt === true) schonAn++;
    else {
      gesetzt.set(k.verkehrsmittel, (gesetzt.get(k.verkehrsmittel) ?? 0) + 1);
      // Die Datei, wie sie ist: Geschrieben wird mit allen Feldern, auch denen, die der Server nicht kennt.
      if (schreiben) writeFileSync(pfad, JSON.stringify({ ...datei, kursbuch: { ...k, takt: true } }, null, 1));
    }
  }
}

durchsuche(join(daten, 'vorlagen'));
const summe = [...gesetzt.values()].reduce((a, b) => a + b, 0);
console.log(
  `Taktverkehr ${schreiben ? 'eingeschaltet' : 'einzuschalten (mit --schreiben)'}: ${summe}\n` +
    VERKEHRSMITTEL.filter((v) => gesetzt.has(v.id)).map((v) => `  ${v.name}: ${gesetzt.get(v.id)}\n`).join('') +
    `schon eingeschaltet: ${schonAn}\n` +
    `anderes Verkehrsmittel: ${andere}\n` +
    `nicht lesbar: ${unlesbar}`,
);
