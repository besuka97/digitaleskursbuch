import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { LinieKurz, VerkehrsmittelId } from '@kursbuch/shared';
import { ApiFehler, ladeLinien } from '../api';
import type { Gruppierung } from '../gruppierung';
import { LinienListe } from '../komponenten/LinienListe';
import { landPfad } from '../land';
import stil from './Start.module.css';

// Schon geladene Linien je Land und Verkehrsmittel: Wer von einer Tabelle zurückkommt, findet den Abschnitt so
// vor, wie er ihn verlassen hat, samt nachgeladener Seiten; nur so stimmt auch die gemerkte Scrollposition.
const gemerkt = new Map<string, { linien: LinieKurz[]; gesamt: number; seiten: number }>();

/** Vergisst die gemerkten Abschnitte (für Tests). */
export function vergissAbschnitte(): void {
  gemerkt.clear();
}

interface Props {
  /** Land in Adressform; undefined, wenn der Bestand nur eines kennt. */
  land: string | undefined;
  vm: { id: VerkehrsmittelId; name: string; linien: number };
  /** Wonach die Linien gegliedert sind. Wechselt sie, braucht der Abschnitt einen neuen `key`: Er lädt dann neu. */
  gruppe: Gruppierung;
  offen: boolean;
  onUmschalten: () => void;
  /**
   * Suchtext: Der Abschnitt zeigt nur die Treffer dieses Verkehrsmittels, nennt ihre Zahl und entfällt ohne Treffer.
   * Wechselt er, braucht der Abschnitt einen neuen `key`.
   */
  suche?: string;
  /** Meldet bei einer Suche die Zahl der Treffer, sobald sie feststeht. */
  onTreffer?: (anzahl: number) => void;
}

/**
 * Ein Verkehrsmittel auf der Startseite: Überschrift mit Link zur eigenen Seite und Knopf zum Ein- und Ausklappen, darunter die Linien nach
 * System oder Verkehrsunternehmen. Geladen wird seitenweise und nur auf Wunsch weiter, damit die folgenden Abschnitte erreichbar bleiben.
 */
export function VerkehrsmittelAbschnitt({ land, vm, gruppe, offen, onUmschalten, suche, onTreffer }: Props) {
  const merkName = `${land ?? ''}|${vm.id}|${gruppe}`;
  // Suchtreffer werden nicht gemerkt: Sie gelten nur für diesen Text.
  const stand = suche ? undefined : gemerkt.get(merkName);
  const [linien, setLinien] = useState<LinieKurz[]>(stand?.linien ?? []);
  const [gesamt, setGesamt] = useState<number | null>(stand?.gesamt ?? null);
  const [gewuenscht, setGewuenscht] = useState(Math.max(1, stand?.seiten ?? 1));
  const [versuch, setVersuch] = useState(0);
  const [laedt, setLaedt] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  // So viele Seiten stehen schon in der Liste; Zuklappen und Aufklappen lädt nichts doppelt.
  const geladen = useRef(stand?.seiten ?? 0);

  useEffect(() => {
    if (!offen || geladen.current >= gewuenscht) return;
    const seite = geladen.current + 1;
    const abbruch = new AbortController();
    let gilt = true;
    setLaedt(true);
    setFehler(null);
    ladeLinien({ land, verkehrsmittel: vm.id, gruppe, seite, ...(suche ? { suche } : {}) }, abbruch.signal).then(
      (s) => {
        if (!gilt) return;
        geladen.current = seite;
        setLinien((bisher) => {
          const alle = [...bisher, ...s.linien];
          if (!suche) gemerkt.set(merkName, { linien: alle, gesamt: s.gesamt, seiten: seite });
          return alle;
        });
        setGesamt(s.gesamt);
        setLaedt(false);
        if (suche) onTreffer?.(s.gesamt);
      },
      (f) => {
        if (!gilt) return;
        setFehler(f instanceof ApiFehler ? f.meldung : 'Die Linien konnten nicht geladen werden.');
        setLaedt(false);
      },
    );
    return () => {
      gilt = false;
      abbruch.abort();
    };
  }, [offen, gewuenscht, versuch, land, vm.id, gruppe]);

  const mehr = gesamt !== null && linien.length < gesamt;
  if (suche && gesamt === 0) return null;
  const anzahl = suche ? gesamt : vm.linien;
  return (
    <section className={stil.abschnitt} aria-label={vm.name}>
      <h2 className={stil.abschnittKopf}>
        {/* Der Name führt zur eigenen Seite des Verkehrsmittels, der Knopf daneben klappt den Abschnitt ein und aus. */}
        <Link to={`${landPfad(land)}/v/${vm.id}`} className={stil.vmLink}>
          <span className={stil.vmFarbe} style={{ background: `var(--vm-${vm.id})` }} aria-hidden="true" />
          <span className={stil.vmName}>{vm.name}</span>
        </Link>
        <button type="button" aria-expanded={offen} aria-label={`${vm.name}: Linien ${offen ? 'einklappen' : 'ausklappen'}`} onClick={onUmschalten}>
          <span className={stil.vmAnzahl}>{anzahl === null ? '' : suche ? (anzahl === 1 ? '1 Treffer' : `${anzahl.toLocaleString('de')} Treffer`) : anzahl === 1 ? '1 Linie' : `${anzahl.toLocaleString('de')} Linien`}</span>
          <span className={stil.pfeil} aria-hidden="true" />
        </button>
      </h2>
      {offen && (
        <div className={stil.abschnittInhalt}>
          <LinienListe linien={linien} mitUnternehmen={false} gruppiert dicht firmaLink={(u) => `${landPfad(land)}/u/${encodeURIComponent(u)}`} systemLink={(s) => `${landPfad(land)}/s/${encodeURIComponent(s)}`} />
          {fehler && (
            <p className={stil.meldung} role="alert">
              {fehler}{' '}
              <button type="button" className={stil.mehr} onClick={() => setVersuch((v) => v + 1)}>
                Noch einmal versuchen
              </button>
            </p>
          )}
          {laedt && <p className={stil.meldung}>Linien werden geladen …</p>}
          {mehr && !laedt && !fehler && (
            <button type="button" className={stil.mehr} onClick={() => setGewuenscht((g) => g + 1)}>
              Weitere laden ({linien.length.toLocaleString('de')} von {gesamt.toLocaleString('de')})
            </button>
          )}
        </div>
      )}
    </section>
  );
}
