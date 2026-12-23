import { useEffect, useState, type ReactNode } from 'react';
import type { AdminZustand } from '@kursbuch/shared';
import type { ApiFehler } from '../api';
import { heuteIso } from '../zeit';
import { ladeZustand } from './adminApi';
import stil from './Admin.module.css';

/** Ab so vielen verbleibenden Tagen wird das Ende des Feeds hervorgehoben. */
const WARNFRIST_TAGE = 14;

const zwei = (n: number) => String(n).padStart(2, '0');

/** '2026-12-13' → '13.12.26' */
function kurzDatum(iso: string): string {
  return iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(2, 4)}` : '–';
}

/** ISO-Zeitstempel → 'TT.MM.JJ HH:MM' in der Zeit des Browsers. */
function zeitpunkt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '–';
  return `${zwei(d.getDate())}.${zwei(d.getMonth() + 1)}.${zwei(d.getFullYear() % 100)} ${zwei(d.getHours())}:${zwei(d.getMinutes())}`;
}

function groesse(bytes: number | null): string {
  if (bytes === null) return '–';
  const mb = bytes / 1024 ** 2;
  const [wert, einheit] = mb < 1024 ? [mb, 'MB'] : [mb / 1024, 'GB'];
  return `${wert.toLocaleString('de-DE', { maximumFractionDigits: 1 })} ${einheit}`;
}

function laufzeit(seit: string): string {
  const minuten = Math.max(0, Math.floor((Date.now() - Date.parse(seit)) / 60_000));
  if (minuten < 60) return `${minuten} min`;
  if (minuten < 48 * 60) return `${Math.floor(minuten / 60)} h`;
  return `${Math.floor(minuten / (24 * 60))} Tagen`;
}

function laeuftBaldAb(bis: string): boolean {
  return (Date.parse(bis) - Date.parse(heuteIso())) / 86_400_000 < WARNFRIST_TAGE;
}

function unverschluesseltImNetz(zustand: AdminZustand): boolean {
  return !zustand.https && !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
}

function Block({ titel, werte }: { titel: string; werte: [name: string, wert: ReactNode][] }) {
  return (
    <section className={stil.block}>
      <h2>{titel}</h2>
      <dl>
        {werte.map(([name, wert]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{wert}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function Zustand() {
  const [zustand, setZustand] = useState<AdminZustand | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laedt, setLaedt] = useState(true);
  const [anlauf, setAnlauf] = useState(0);

  useEffect(() => {
    const abbruch = new AbortController();
    setLaedt(true);
    ladeZustand(abbruch.signal)
      .then((z) => {
        setZustand(z);
        setFehler(null);
        setLaedt(false);
      })
      .catch((f: ApiFehler) => {
        if (abbruch.signal.aborted) return;
        setFehler(f.meldung);
        setLaedt(false);
      });
    return () => abbruch.abort();
  }, [anlauf]);

  return (
    <>
      {zustand && unverschluesseltImNetz(zustand) && (
        <p className={stil.warnung} role="alert">
          Diese Verbindung ist nicht verschlüsselt. Das Passwort wird im Klartext übertragen.
        </p>
      )}
      <div className={stil.titelzeile}>
        <h1>Zustand</h1>
        <button type="button" className={stil.knopf} disabled={laedt} onClick={() => setAnlauf((n) => n + 1)}>
          Aktualisieren
        </button>
      </div>
      {fehler && (
        <p className={stil.fehler} role="alert">
          {fehler}
        </p>
      )}
      {zustand && <Angaben zustand={zustand} />}
    </>
  );
}

function Angaben({ zustand }: { zustand: AdminZustand }) {
  const { feed, vorlagen, kalender, einstellungen, meldungen } = zustand;
  const gueltig = `${kurzDatum(feed.von)}–${kurzDatum(feed.bis)}`;
  return (
    <>
      <div className={stil.raster}>
        <Block
          titel="Fahrplandaten"
          werte={[
            ['Herausgeber', feed.herausgeber ?? '–'],
            ['Version', feed.version ?? '–'],
            ['Gültig', laeuftBaldAb(feed.bis) ? <strong className={stil.hervor}>{gueltig}</strong> : gueltig],
            ...(feed.feeds.length > 0
              ? [['Feeds', feed.feeds.map((f) => `${f.kennung} (bis ${kurzDatum(f.bis)})`).join(', ')] as [string, string]]
              : []),
            ['Importiert', zeitpunkt(feed.importiertAm)],
            ['Datenbank', groesse(feed.dbBytes)],
          ]}
        />
        <Block
          titel="Vorlagen"
          werte={[
            ['Linientabellen', vorlagen.linien],
            ['Familien', vorlagen.familien],
            ['Strecken', vorlagen.strecken],
            ['Übersprungen', vorlagen.uebersprungen],
            ['Ausgeblendet', vorlagen.ausgeblendet],
          ]}
        />
        <Block
          titel="Kalender"
          werte={[
            ['Regeln', kalender.betriebsart],
            [
              'Schulferien',
              kalender.schulferien ? `${kalender.schulferien.quelle}, ${kalender.schulferien.tage} Tage` : 'keine hinterlegt',
            ],
          ]}
        />
        <Block
          titel="Einstellungen"
          werte={[
            ['FEIERTAGE', einstellungen.feiertage],
            ['KALENDERREGELN', einstellungen.kalenderregeln],
            ['GTFS_URL', einstellungen.gtfsUrl ?? '–'],
            ['DATA_DIR', einstellungen.datenOrdner],
            ['PORT', einstellungen.port],
            ['PROXY_VERTRAUEN', einstellungen.proxyVertrauen ? 'an' : 'aus'],
            ['Version', zustand.version],
            ['Läuft seit', laufzeit(zustand.gestartetAm)],
          ]}
        />
      </div>
      <section className={stil.block}>
        <h2>Meldungen</h2>
        {meldungen.length === 0 ? (
          <p>Keine Meldungen.</p>
        ) : (
          <ul className={stil.meldungen}>
            {meldungen.map((m, i) => (
              <li key={meldungen.length - i}>
                <time dateTime={m.zeit}>{zeitpunkt(m.zeit)}</time>
                <span>{m.text}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
