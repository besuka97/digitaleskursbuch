/**
 * Stößt am laufenden Server den Import an, für den Aufruf nach Zeitplan (cron):
 *
 *   npm run import:starten -- [--alle-vorlagen] [--mit-gesamt] [--ohne-herunterladen] [--ohne-warten] [--still] [--adresse=http://127.0.0.1:3000]
 *
 * Die Feeds werden vorher neu heruntergeladen; mit --ohne-herunterladen gelten die Dateien, die schon da sind.
 * Passwort und Port kommen aus der Umgebung (`ADMIN_PASSWORT`, `PORT`), also aus der `.env` des Servers.
 * Rückgabewert: 0 = fertig, 1 = Import fehlgeschlagen, 2 = Server nicht erreichbar oder Anmeldung abgelehnt,
 * 3 = es läuft schon ein Import.
 */
import { AnstossFehler, stosseImportAn } from '../import/anstossen.js';

const BEKANNT = ['--alle-vorlagen', '--mit-gesamt', '--ohne-herunterladen', '--ohne-warten', '--still'];
const schalter = process.argv.slice(2);
const adresse = schalter.find((s) => s.startsWith('--adresse='))?.slice('--adresse='.length) ?? `http://127.0.0.1:${process.env.PORT ?? 3000}`;
const unbekannt = schalter.filter((s) => !BEKANNT.includes(s) && !s.startsWith('--adresse='));
const passwort = process.env.ADMIN_PASSWORT ?? '';
if (unbekannt.length > 0 || passwort === '') {
  console.error(unbekannt.length > 0 ? `Unbekannte Angabe: ${unbekannt.join(' ')}` : 'ADMIN_PASSWORT fehlt: Der Import läuft über die Verwaltung des Servers.');
  console.error('Aufruf: npm run import:starten -- [--alle-vorlagen] [--mit-gesamt] [--ohne-herunterladen] [--ohne-warten] [--still] [--adresse=http://127.0.0.1:3000]');
  process.exit(2);
}
// Mit --still erscheint nur ein Fehler: cron verschickt jede Ausgabe als E-Mail.
const still = schalter.includes('--still');

stosseImportAn({
  adresse: adresse.replace(/\/+$/, ''),
  passwort,
  import: { vorlagen: schalter.includes('--alle-vorlagen') ? 'alle' : 'fehlende', nurLinien: !schalter.includes('--mit-gesamt'), ...(schalter.includes('--ohne-herunterladen') ? {} : { herunterladen: 'vorher' as const }) },
  warten: !schalter.includes('--ohne-warten'),
  melde: (text) => still || console.log(text),
}).catch((fehler: unknown) => {
  console.error(fehler instanceof Error ? fehler.message : String(fehler));
  process.exit(fehler instanceof AnstossFehler ? fehler.code : 1);
});
