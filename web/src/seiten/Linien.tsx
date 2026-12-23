import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { VERKEHRSMITTEL, type LinieKurz, type Uebersicht, type VerkehrsmittelId } from '@kursbuch/shared';
import { ApiFehler, ladeLinien, ladeUebersicht } from '../api';
import { Hinweis } from '../komponenten/Hinweis';
import { Kopf } from '../komponenten/Kopf';
import { LinienListe } from '../komponenten/LinienListe';
import { landName, landPfad } from '../land';
import { useLand } from '../landwahl';
import { useSeitentitel } from '../seitentitel';
import stil from './Linien.module.css';

// Schon geladene Linien je Auswahl: Wer von einer Tabelle zurückkommt, findet die Liste so vor, wie er sie verlassen
// hat, samt nachgeladener Seiten; nur so ist die Seite lang genug für die gemerkte Scrollposition.
const gemerkt = new Map<string, { linien: LinieKurz[]; gesamt: number; familien: number; seiten: number }>();

// Ebenso die Übersicht je Land: Aus ihr kommt die Auswahl der Unternehmen über der Liste. Erschiene sie erst nach
// dem Zurückscrollen, stünde die Liste um ihre Höhe versetzt.
const uebersichtGemerkt = new Map<string, Uebersicht>();

/** Vergisst die gemerkten Listen (für Tests). */
export function vergissLinienlisten(): void {
  gemerkt.clear();
  uebersichtGemerkt.clear();
}

export function Linien() {
  // Zwei Zugänge: /v/<verkehrsmittel> (mit Unternehmen als Filter) und /u/<unternehmen> (alle Verkehrsmittel).
  // Beide gibt es auch je Land: /l/<land>/v/… und /l/<land>/u/…
  // Ohne Land in der Adresse gilt das gemerkte, wie auf der Startseite.
  const { verkehrsmittel, unternehmen: firma } = useParams();
  const { land, bereit } = useLand();
  const wurzel = landPfad(land);
  const vm = VERKEHRSMITTEL.find((v) => v.id === verkehrsmittel);
  const [parameter, setParameter] = useSearchParams();
  const unternehmen = firma ?? parameter.get('unternehmen') ?? '';
  // Ein Verkehrsmittel steht nach Unternehmen gruppiert da, solange keines gewählt ist; abwählen lässt es sich (`gruppe=keine`).
  const ungruppiert = parameter.get('gruppe') === 'keine';
  const gruppiert = firma === undefined && !unternehmen && !ungruppiert;
  useSeitentitel(firma ?? vm?.name ?? null);

  const merkName = `${land ?? ''}|${verkehrsmittel ?? ''}|${unternehmen}|${gruppiert ? 'g' : ''}`;
  const stand = gemerkt.get(merkName);
  const [uebersicht, setUebersicht] = useState<Uebersicht | null>(uebersichtGemerkt.get(land ?? '') ?? null);
  const [linien, setLinien] = useState<LinieKurz[]>(stand?.linien ?? []);
  const [gesamt, setGesamt] = useState<number | null>(stand?.gesamt ?? null);
  const [familien, setFamilien] = useState(stand?.familien ?? 0);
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
    setFamilien(s?.familien ?? 0);
    setSeite(s?.seiten ?? 1);
  }, [merkName]);

  useEffect(() => {
    if ((!vm && firma === undefined) || !bereit || geladen.current.seiten >= seite) return;
    const abbruch = new AbortController();
    setLaedt(true);
    ladeLinien({ land, verkehrsmittel: vm?.id as VerkehrsmittelId | undefined, unternehmen: unternehmen || undefined, gruppe: gruppiert ? 'unternehmen' : undefined, seite }, abbruch.signal).then(
      (s) => {
        geladen.current = { name: merkName, seiten: seite };
        setLinien((bisher) => {
          const alle = seite === 1 ? s.linien : [...bisher, ...s.linien];
          gemerkt.set(merkName, { linien: alle, gesamt: s.gesamt, familien: s.familien, seiten: seite });
          return alle;
        });
        setGesamt(s.gesamt);
        setFamilien(s.familien);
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
  }, [land, bereit, vm, firma, unternehmen, gruppiert, seite]);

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

  if (!vm && firma === undefined) {
    return (
      <>
        <Kopf />
        <Hinweis titel="Dieses Verkehrsmittel gibt es nicht." zurStartseite />
      </>
    );
  }

  const firmen = uebersicht?.unternehmen ?? [];
  return (
    <>
      <Kopf>
        <h1 className={stil.titel}>{firma ?? vm?.name}</h1>
      </Kopf>
      <main className={stil.inhalt}>
        <nav className={stil.zurueck}>
          <Link to={wurzel || '/'}>Startseite</Link>
          {land !== undefined && <span className={stil.ort}>{landName(land)}</span>}
        </nav>
        {firma === undefined && firmen.length > 1 && (
          <p className={stil.filter}>
            <label htmlFor="unternehmen">Verkehrsunternehmen</label>
            <select
              id="unternehmen"
              value={unternehmen}
              onChange={(e) => setParameter(e.target.value ? { unternehmen: e.target.value } : ungruppiert ? { gruppe: 'keine' } : {}, { replace: true })}
            >
              <option value="">Alle</option>
              {firmen.map((f) => (
                <option key={f.name} value={f.name}>
                  {f.name}
                </option>
              ))}
            </select>
            {!unternehmen && (
              <label className={stil.schalter}>
                <input
                  type="checkbox"
                  checked={gruppiert}
                  onChange={(e) => setParameter(e.target.checked ? {} : { gruppe: 'keine' }, { replace: true })}
                />
                Nach Verkehrsunternehmen gruppieren
              </label>
            )}
          </p>
        )}
        {fehler && <Hinweis titel={fehler} />}
        {gesamt !== null && (
          <p className={stil.anzahl} aria-live="polite">
            {gesamt - familien === 1 ? '1 Linie' : `${gesamt - familien} Linien`}
          </p>
        )}
        <LinienListe linien={linien} mitUnternehmen={firma === undefined && firmen.length > 1} gruppiert={gruppiert} firmaLink={(u) => `${wurzel}/u/${encodeURIComponent(u)}`} />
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
