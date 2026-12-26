import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { VERKEHRSMITTEL, type LinieKurz, type Uebersicht, type VerkehrsmittelId } from '@kursbuch/shared';
import { ApiFehler, ladeLinien, ladeUebersicht } from '../api';
import { Hinweis } from '../komponenten/Hinweis';
import { Kopf } from '../komponenten/Kopf';
import { liesGruppierung, merkeGruppierung } from '../gruppierung';
import { LinienListe } from '../komponenten/LinienListe';
import { landName, landPfad } from '../land';
import { useLand } from '../landwahl';
import { useSeitentitel } from '../seitentitel';
import stil from './Linien.module.css';

// Schon geladene Linien je Auswahl: Wer von einer Tabelle zurückkommt, findet die Liste so vor, wie er sie verlassen
// hat, samt nachgeladener Seiten; nur so ist die Seite lang genug für die gemerkte Scrollposition.
const gemerkt = new Map<string, { linien: LinieKurz[]; gesamt: number; verschieden: number; seiten: number }>();

// Ebenso die Übersicht je Land: Aus ihr kommt die Auswahl der Unternehmen über der Liste. Erschiene sie erst nach
// dem Zurückscrollen, stünde die Liste um ihre Höhe versetzt.
const uebersichtGemerkt = new Map<string, Uebersicht>();

/** Vergisst die gemerkten Listen (für Tests). */
export function vergissLinienlisten(): void {
  gemerkt.clear();
  uebersichtGemerkt.clear();
}

export function Linien() {
  // Drei Zugänge: /v/<verkehrsmittel> (mit Unternehmen als Filter), /u/<unternehmen> und /s/<system> (je alle
  // Verkehrsmittel). Alle gibt es auch je Land: /l/<land>/v/…, /l/<land>/u/… und /l/<land>/s/…
  // Ohne Land in der Adresse gilt das gemerkte, wie auf der Startseite.
  const { verkehrsmittel, unternehmen: firma, system } = useParams();
  const { land, bereit } = useLand();
  const wurzel = landPfad(land);
  const vm = VERKEHRSMITTEL.find((v) => v.id === verkehrsmittel);
  const [parameter, setParameter] = useSearchParams();
  const unternehmen = firma ?? parameter.get('unternehmen') ?? '';
  // Ein Verkehrsmittel steht gegliedert da, solange kein Unternehmen gewählt ist: nach System oder nach Unternehmen
  // (ohne Angabe in der Adresse wie auf der Startseite gewählt) oder gar nicht (`gruppe=keine`).
  const gewaehlt = parameter.get('gruppe');
  const gliederung: 'system' | 'unternehmen' | 'keine' = gewaehlt === 'system' || gewaehlt === 'unternehmen' || gewaehlt === 'keine' ? gewaehlt : liesGruppierung();
  const gruppiert = firma === undefined && system === undefined && !unternehmen && gliederung !== 'keine';
  const gruppe = gruppiert ? (gliederung as 'system' | 'unternehmen') : undefined;
  useSeitentitel(system ?? firma ?? vm?.name ?? null);

  const merkName = `${land ?? ''}|${verkehrsmittel ?? ''}|${unternehmen}|${system ?? ''}|${gruppe ?? ''}`;
  const stand = gemerkt.get(merkName);
  const [uebersicht, setUebersicht] = useState<Uebersicht | null>(uebersichtGemerkt.get(land ?? '') ?? null);
  const [linien, setLinien] = useState<LinieKurz[]>(stand?.linien ?? []);
  const [gesamt, setGesamt] = useState<number | null>(stand?.gesamt ?? null);
  const [verschieden, setVerschieden] = useState(stand?.verschieden ?? 0);
  const [seite, setSeite] = useState(stand?.seiten ?? 1);
  // Für welche Auswahl die Liste steht und wie viele Seiten davon schon da sind: Die lädt niemand noch einmal.
  const geladen = useRef({ name: merkName, seiten: stand?.seiten ?? 0 });
  const [laedt, setLaedt] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const waechter = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!bereit) return;
    ladeUebersicht(land).then((u) => {
      uebersichtGemerkt.set(land ?? '', u);
      setUebersicht(u);
    }, () => {});
  }, [land, bereit]);

  useEffect(() => {
    if (geladen.current.name === merkName) return;
    const s = gemerkt.get(merkName);
    geladen.current = { name: merkName, seiten: s?.seiten ?? 0 };
    setLinien(s?.linien ?? []);
    setGesamt(s?.gesamt ?? null);
    setVerschieden(s?.verschieden ?? 0);
    setSeite(s?.seiten ?? 1);
  }, [merkName]);

  useEffect(() => {
    if ((!vm && firma === undefined && system === undefined) || !bereit || geladen.current.seiten >= seite) return;
    const abbruch = new AbortController();
    setLaedt(true);
    ladeLinien({ land, verkehrsmittel: vm?.id as VerkehrsmittelId | undefined, unternehmen: unternehmen || undefined, system, gruppe, seite }, abbruch.signal).then(
      (s) => {
        geladen.current = { name: merkName, seiten: seite };
        setLinien((bisher) => {
          const alle = seite === 1 ? s.linien : [...bisher, ...s.linien];
          gemerkt.set(merkName, { linien: alle, gesamt: s.gesamt, verschieden: s.verschieden, seiten: seite });
          return alle;
        });
        setGesamt(s.gesamt);
        setVerschieden(s.verschieden);
        setLaedt(false);
        setFehler(null);
      },
      (f) => {
        if (f instanceof ApiFehler) {
          setFehler(f.meldung);
          setLaedt(false);
        }
      },
    );
    return () => abbruch.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [land, bereit, vm, firma, system, unternehmen, gruppe, seite]);

  const mehr = gesamt !== null && linien.length < gesamt;
  const ladeMehr = useCallback(() => {
    if (!laedt && mehr) setSeite((s) => s + 1);
  }, [laedt, mehr]);

  // Weitere Seiten laden, sobald das Listenende sichtbar wird.
  useEffect(() => {
    const element = waechter.current;
    if (!element || !mehr) return;
    const beobachter = new IntersectionObserver((e) => e[0].isIntersecting && ladeMehr(), { rootMargin: '400px' });
    beobachter.observe(element);
    return () => beobachter.disconnect();
  }, [ladeMehr, mehr]);

  if (!vm && firma === undefined && system === undefined) {
    return (
      <>
        <Kopf />
        <Hinweis titel="Dieses Verkehrsmittel gibt es nicht." zurStartseite />
      </>
    );
  }

  const firmen = uebersicht?.unternehmen ?? [];
  const hatSysteme = (uebersicht?.systeme.length ?? 0) > 0;
  const eigeneSeite = firma !== undefined || system !== undefined;
  return (
    <>
      <Kopf>
        <h1 className={stil.titel}>{system ?? firma ?? vm?.name}</h1>
      </Kopf>
      <main className={stil.inhalt}>
        <nav className={stil.zurueck}>
          <Link to={wurzel || '/'}>Startseite</Link>
          {land !== undefined && <span className={stil.ort}>{landName(land)}</span>}
        </nav>
        {!eigeneSeite && firmen.length > 1 && (
          <p className={stil.filter}>
            <label htmlFor="unternehmen">Verkehrsunternehmen</label>
            <select
              id="unternehmen"
              value={unternehmen}
              onChange={(e) => setParameter(e.target.value ? { unternehmen: e.target.value } : gewaehlt ? { gruppe: gliederung } : {}, { replace: true })}
            >
              <option value="">Alle</option>
              {firmen.map((f) => (
                <option key={f.name} value={f.name}>
                  {f.name}
                </option>
              ))}
            </select>
            {!unternehmen && (
              <>
                <label htmlFor="gliederung" className={stil.schalter}>
                  Gliederung
                </label>
                <select
                  id="gliederung"
                  // Ohne Systeme ist „nach System“ dasselbe wie „nach Unternehmen“.
                  value={gliederung === 'system' && !hatSysteme ? 'unternehmen' : gliederung}
                  onChange={(e) => {
                    const wahl = e.target.value as 'system' | 'unternehmen' | 'keine';
                    if (wahl !== 'keine') merkeGruppierung(wahl);
                    setParameter({ gruppe: wahl }, { replace: true });
                  }}
                >
                  {hatSysteme && <option value="system">nach System</option>}
                  <option value="unternehmen">nach Unternehmen</option>
                  <option value="keine">ohne Gruppen</option>
                </select>
              </>
            )}
          </p>
        )}
        {fehler && <Hinweis titel={fehler} />}
        {gesamt !== null && (
          <p className={stil.anzahl} role="status">
            {verschieden === 1 ? '1 Linie' : `${verschieden} Linien`}
          </p>
        )}
        <LinienListe
          linien={linien}
          mitUnternehmen={firma === undefined && firmen.length > 1}
          gruppiert={gruppiert}
          firmaLink={(u) => `${wurzel}/u/${encodeURIComponent(u)}`}
          systemLink={(s) => `${wurzel}/s/${encodeURIComponent(s)}`}
        />
        {gesamt === 0 && !laedt && <Hinweis titel="Für diese Auswahl gibt es keine Linien." />}
        {laedt && <p className={stil.anzahl}>Linien werden geladen …</p>}
        <div ref={waechter} />
        {mehr && !laedt && (
          <button type="button" className={stil.mehr} onClick={ladeMehr}>
            Weitere Linien laden
          </button>
        )}
      </main>
    </>
  );
}
