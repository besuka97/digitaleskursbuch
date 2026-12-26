import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { erstelleMeldungen } from './admin/meldungen.js';
import { erstelleZugang, lesePasswort } from './admin/zugang.js';
import { FAHRTENGRENZE_VORGABE } from './api/app.js';
import { baueBetrieb } from './betrieb.js';
import { ergaenzeIndizes } from './gtfs/db.js';
import { importiereGtfs, legeLeereDbAn } from './gtfs/importieren.js';
import { ohneZugangsdaten, teileQuellen } from './gtfs/quelle.js';
import { prozessLauf } from './import/auftrag.js';
import { erstelleKatalog } from './import/katalog.js';
import { FEIERTAGS_GEBIETE, type FeiertagsGebiet } from './kalender/feiertage.js';
import { LINIENFARBEN_ORDNER } from './linienfarben.js';
import { ladeLinienfarben } from './linienfarbenLaden.js';

const hier = dirname(fileURLToPath(import.meta.url));
const daten = resolve(process.env.DATA_DIR ?? './data');
const port = Number(process.env.PORT ?? 3000);
const dbPfad = join(daten, 'gtfs.sqlite');
const webOrdner = resolve(process.env.WEB_DIR ?? join(hier, '../../web/dist'));
const meldungen = erstelleMeldungen();
const { melde } = meldungen;
const gestartetAm = new Date().toISOString();
// Liegt aus src wie aus dist eine Ebene höher.
const { version } = JSON.parse(readFileSync(join(hier, '../package.json'), 'utf8')) as { version: string };

async function main(): Promise<void> {
  // Zuerst, damit ein zu kurzes Passwort nicht erst nach einem langen Import auffällt.
  const passwort = lesePasswort(process.env.ADMIN_PASSWORT);
  const proxyVertrauen = process.env.PROXY_VERTRAUEN === '1';
  // Entwicklung: Anfragen vom eigenen Rechner sind ohne Anmeldung in der Verwaltung. Hinter einem Proxy kämen alle
  // Anfragen vom eigenen Rechner – dort wäre die Verwaltung für jeden offen.
  const adminOffen = process.env.ADMIN_OFFEN === '1';
  if (adminOffen && proxyVertrauen) throw new Error('ADMIN_OFFEN=1 und PROXY_VERTRAUEN=1 schließen sich aus: Hinter einem Proxy stünde die Verwaltung jedem offen.');
  if (adminOffen && !passwort) throw new Error('ADMIN_OFFEN=1 braucht ADMIN_PASSWORT: Wer nicht vom eigenen Rechner kommt, meldet sich weiter damit an.');

  const fahrtenRoh = process.env.EIGENE_TABELLEN_FAHRTEN;
  const fahrtenGrenze = fahrtenRoh === undefined || fahrtenRoh === '' ? FAHRTENGRENZE_VORGABE : Number(fahrtenRoh);
  if (!Number.isInteger(fahrtenGrenze) || fahrtenGrenze <= 0) {
    throw new Error(`EIGENE_TABELLEN_FAHRTEN="${fahrtenRoh}" ist keine positive ganze Zahl.`);
  }
  const eigeneTabellen = { an: (process.env.EIGENE_TABELLEN ?? '').trim() !== '0', fahrtenGrenze };

  const speicherRoh = process.env.IMPORT_SPEICHER_MB;
  const importSpeicherMb = speicherRoh === undefined || speicherRoh === '' ? 4096 : Number(speicherRoh);
  if (!Number.isInteger(importSpeicherMb) || importSpeicherMb < 256) {
    throw new Error(`IMPORT_SPEICHER_MB="${speicherRoh}" ist keine ganze Zahl ab 256.`);
  }

  const gebiet = (process.env.FEIERTAGE ?? 'DE').toUpperCase() as FeiertagsGebiet;
  if (!FEIERTAGS_GEBIETE.includes(gebiet)) {
    throw new Error(`FEIERTAGE="${process.env.FEIERTAGE}" ist unbekannt. Erlaubt: ${FEIERTAGS_GEBIETE.join(', ')}`);
  }

  if (!existsSync(dbPfad)) {
    const quelle = teileQuellen(process.env.GTFS_URL ?? '');
    if (quelle.length > 0) {
      melde('Keine Fahrplandaten vorhanden, importiere …');
      await importiereGtfs({ quelle, zielDb: dbPfad, fortschritt: melde });
    } else if (passwort) {
      // Mit Verwaltung genügt ein leerer Stand: Der erste Feed kommt über deren Import.
      mkdirSync(daten, { recursive: true });
      legeLeereDbAn(dbPfad);
      melde('Keine Fahrplandaten vorhanden. Bitte in der Verwaltung unter „Import“ einen Feed laden.');
    } else {
      throw new Error(
        `Keine Fahrplandaten gefunden (${dbPfad}).\nBitte zuerst importieren:  npm run import -- <URL, ZIP-Datei oder Ordner>\noder GTFS_URL setzen, oder ADMIN_PASSWORT setzen und in der Verwaltung importieren.`,
      );
    }
  }

  try {
    ergaenzeIndizes(dbPfad, melde);
  } catch (fehler) {
    // Etwa ein schreibgeschützter Datenordner: Der Server läuft auch ohne sie.
    melde(`Datenbank: Indizes nicht ergänzt (${fehler instanceof Error ? fehler.message : fehler}).`);
  }

  // Fehlt die Sammlung der Linienfarben, holt der Start sie. Ein vorhandener Ordner bleibt, wie er ist, auch leer:
  // So lässt sich der Abruf abstellen. Ohne Netz geht es nach kurzer Wartezeit ohne Farben weiter.
  if (!existsSync(join(daten, LINIENFARBEN_ORDNER))) {
    melde('Linienfarben fehlen, lade die Sammlung …');
    await ladeLinienfarben(daten, melde);
  }

  // KALENDERREGELN=aus: ein festes Feiertags- und Ferienregime für alle Linien, auch wenn es einen Regelordner gibt.
  const regelnAus = (process.env.KALENDERREGELN ?? '').trim().toLowerCase() === 'aus';
  const importProzess = prozessLauf({ speicherMb: importSpeicherMb });
  const betrieb = baueBetrieb({
    daten, feiertagsGebiet: gebiet, regelnAus, meldungen,
    zugang: passwort ? erstelleZugang({ passwort, offenFuerLokal: adminOffen }) : null,
    importLauf: importProzess,
    katalog: erstelleKatalog(),
    einstellungen: {
      feiertage: gebiet,
      kalenderregeln: regelnAus ? 'aus' : 'an',
      gtfsUrl: ohneZugangsdaten(process.env.GTFS_URL),
      datenOrdner: daten,
      port,
      proxyVertrauen,
    },
    version, gestartetAm, webOrdner, protokoll: true, proxyVertrauen, eigeneTabellen, karteVorbereiten: true,
  });
  const { app } = betrieb;
  await app.listen({ port, host: '0.0.0.0' });
  melde(`Kursbuch läuft auf http://localhost:${port}  (${betrieb.betriebsart()})`);
  melde(eigeneTabellen.an ? 'Eigene Tabellen für Fahrgäste eingeschaltet' : 'Eigene Tabellen für Fahrgäste abgeschaltet (EIGENE_TABELLEN=0)');
  melde(passwort ? 'Verwaltung eingeschaltet (/admin)' : 'Verwaltung nicht eingerichtet (ADMIN_PASSWORT fehlt)');
  if (adminOffen) melde('ACHTUNG: ADMIN_OFFEN=1 – vom eigenen Rechner ist die Verwaltung ohne Anmeldung offen. Nur für die Entwicklung.');
  if (!existsSync(webOrdner)) melde(`Hinweis: Oberfläche nicht gebaut (${webOrdner} fehlt). Für die Entwicklung: npm run dev`);

  const beenden = () => {
    importProzess.beende();
    betrieb.schliesse();
    app.close().finally(() => process.exit(0));
  };
  process.on('SIGINT', beenden);
  process.on('SIGTERM', beenden);
}

main().catch((fehler) => {
  console.error(fehler instanceof Error ? fehler.message : fehler);
  process.exit(1);
});
