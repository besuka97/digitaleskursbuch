import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { GesamtKurz } from '@kursbuch/shared';
import { ApiFehler, ladeGesamt } from '../api';
import { GesamtListe } from '../komponenten/GesamtListe';
import { Hinweis } from '../komponenten/Hinweis';
import { Kopf } from '../komponenten/Kopf';
import { landName, landPfad } from '../land';
import { useLand } from '../landwahl';
import { useSeitentitel } from '../seitentitel';
import stil from './Gesamt.module.css';

type Art = '' | 'familie' | 'strecke';
const ARTEN: { id: Art; name: string }[] = [
  { id: '', name: 'Alle' },
  { id: 'familie', name: 'Linienfamilien' },
  { id: 'strecke', name: 'Strecken' },
];

// Schon geladene Einträge je Auswahl: Wer von einer Tabelle zurückkommt, findet die Liste so vor, wie er sie verlassen
// hat, samt nachgeladener Seiten; nur so ist die Seite lang genug für die gemerkte Scrollposition.
const gemerkt = new Map<string, { eintraege: GesamtKurz[]; gesamt: number; seiten: number }>();

/** Vergisst die gemerkten Listen (für Tests). */
export function vergissGesamtlisten(): void {
  gemerkt.clear();
}

/** Tabellen mit mehreren Linien: Linienfamilien und Strecken, filterbar und seitenweise nachgeladen. */
export function Gesamt() {
  useSeitentitel('Gesamttabellen');
  // Nur die Tabellen eines Landes: das der Adresse (/l/<land>/gesamt), sonst das gemerkte.
  const { land, bereit } = useLand();
  const [parameter, setParameter] = useSearchParams();
  const artRoh = parameter.get('art');
  const art: Art = artRoh === 'familie' || artRoh === 'strecke' ? artRoh : '';
  const suche = parameter.get('suche') ?? '';

  const [eingabe, setEingabe] = useState(suche);
  const merkName = `${land ?? ''}|${art}|${suche}`;
  const stand = gemerkt.get(merkName);
  const [eintraege, setEintraege] = useState<GesamtKurz[]>(stand?.eintraege ?? []);
  const [gesamt, setGesamt] = useState<number | null>(stand?.gesamt ?? null);
  const [seite, setSeite] = useState(stand?.seiten ?? 1);
  // Für welche Auswahl die Liste steht und wie viele Seiten davon schon da sind: Die lädt niemand noch einmal.
  const geladen = useRef({ name: merkName, seiten: stand?.seiten ?? 0 });
  const [laedt, setLaedt] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const waechter = useRef<HTMLDivElement | null>(null);

  const setze = (neu: { art?: Art; suche?: string }) => {
    const a = neu.art ?? art;
    const s = neu.suche ?? suche;
    setParameter({ ...(a ? { art: a } : {}), ...(s ? { suche: s } : {}) }, { replace: true });
  };

  // Die Eingabe wirkt mit kurzer Verzögerung, damit nicht jeder Tastendruck eine Abfrage auslöst.
  useEffect(() => {
    const text = eingabe.trim();
    if (text === suche) return;
    const wecker = setTimeout(() => setze({ suche: text }), 250);
    return () => clearTimeout(wecker);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eingabe]);

  useEffect(() => {
    if (geladen.current.name === merkName) return;
    const s = gemerkt.get(merkName);
    geladen.current = { name: merkName, seiten: s?.seiten ?? 0 };
    setEintraege(s?.eintraege ?? []);
    setGesamt(s?.gesamt ?? null);
    setSeite(s?.seiten ?? 1);
  }, [merkName]);

  useEffect(() => {
    if (!bereit || geladen.current.seiten >= seite) return;
    const abbruch = new AbortController();
    setLaedt(true);
    ladeGesamt({ land, art: art || undefined, suche: suche || undefined, seite }, abbruch.signal).then(
      (s) => {
        geladen.current = { name: merkName, seiten: seite };
        setEintraege((bisher) => {
          const alle = seite === 1 ? s.eintraege : [...bisher, ...s.eintraege];
          gemerkt.set(merkName, { eintraege: alle, gesamt: s.gesamt, seiten: seite });
          return alle;
        });
        setGesamt(s.gesamt);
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
  }, [land, bereit, art, suche, seite]);

  const mehr = gesamt !== null && eintraege.length < gesamt;
  const ladeMehr = useCallback(() => {
    if (!laedt && mehr) setSeite((s) => s + 1);
  }, [laedt, mehr]);

  useEffect(() => {
    const element = waechter.current;
    if (!element || !mehr) return;
    const beobachter = new IntersectionObserver((e) => e[0].isIntersecting && ladeMehr(), { rootMargin: '400px' });
    beobachter.observe(element);
    return () => beobachter.disconnect();
  }, [ladeMehr, mehr]);

  return (
    <>
      <Kopf>
        <h1 className={stil.titel}>Mehrere Linien in einer Tabelle</h1>
      </Kopf>
      <main className={stil.inhalt}>
        <nav className={stil.zurueck}>
          <Link to={landPfad(land) || '/'}>{land === undefined ? 'Startseite' : landName(land)}</Link>
        </nav>
        <div className={stil.filter}>
          <div className={stil.arten} role="group" aria-label="Art der Tabelle">
            {ARTEN.map((a) => (
              <button key={a.id} type="button" aria-pressed={art === a.id} className={stil.art} onClick={() => setze({ art: a.id })}>
                {a.name}
              </button>
            ))}
          </div>
          <label className={stil.suche}>
            <span>Linie oder Haltestelle</span>
            <input type="search" value={eingabe} onChange={(e) => setEingabe(e.target.value)} autoComplete="off" enterKeyHint="search" />
          </label>
        </div>
        {fehler && <Hinweis titel={fehler} />}
        {gesamt !== null && (
          <p className={stil.anzahl} aria-live="polite">
            {gesamt === 1 ? '1 Tabelle' : `${gesamt} Tabellen`}
          </p>
        )}
        <GesamtListe eintraege={eintraege} />
        {gesamt === 0 && !laedt && <Hinweis titel="Für diese Auswahl gibt es keine Tabellen." />}
        {laedt && <p className={stil.anzahl}>Tabellen werden geladen …</p>}
        <div ref={waechter} />
        {mehr && !laedt && (
          <button type="button" className={stil.mehr} onClick={ladeMehr}>
            Weitere Tabellen laden
          </button>
        )}
      </main>
    </>
  );
}
