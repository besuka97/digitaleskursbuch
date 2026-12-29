import { join } from 'node:path';
import { fasseRichtungenZusammen } from '../vorlagen/beideRichtungen.js';
import { leseSperrliste } from '../vorlagen/sperrliste.js';

// Setzt an erzeugten Linienvorlagen „Gilt für beide Richtungen“, wo die Rückrichtung das Spiegelbild der Hinrichtung
// ist; die Vorlage der Rückrichtung entfällt (ihre Adresse leitet der Server weiter). Ohne --schreiben wird nur gezählt.
const daten = process.env.DATA_DIR ?? './data';
const schreiben = process.argv.includes('--schreiben');
const e = fasseRichtungenZusammen(join(daten, 'vorlagen'), { schreiben, gesperrt: leseSperrliste(join(daten, 'vorlagen-gesperrt.json')).gesperrt });
console.log(
  `Linien mit zwei Vorlagen: ${e.paare}\n` +
    `  ${schreiben ? 'zusammengefasst' : 'zusammenfassbar (mit --schreiben)'}: ${e.zusammengefasst}\n` +
    `  Rückrichtung kein Spiegelbild: ${e.verschieden}\n` +
    `  in der Verwaltung bearbeitet: ${e.bearbeitet}\n` +
    `  ausgeblendet: ${e.ausgeblendet}\n` +
    `  sonst abweichend: ${e.abweichend}\n` +
    `  nicht lesbar: ${e.unlesbar}`,
);
