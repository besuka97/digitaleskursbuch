import { Link } from 'react-router';
import { tafelPfad } from '../tafelPfad';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Tabelle, TabellenSpalte } from '@kursbuch/shared';
import { Fahrtfenster } from './Fahrtfenster';
import { linienStil } from '../farben';
import { zellenTage, type LaufendeSpalte, type Messung } from '../laufend';
import { laufhinweise, type Laufhinweis } from '../laufhinweise';
import { mitUeberholungen, wechselGruppen, type Platzwechsel } from '../ueberholung';
import { fluegelText } from '../fluegel';
import { merkeAbschnitt } from '../reiseplan';
import { istTakt, mitTakt, taktText } from '../takt';
import type { StartZiel } from '../startZiel';
import { bezugsZeile, ersteZeit, formatZeit, spalteZurZeit, stundenMarken, tagKurz } from '../zeit';
import stil from './Fahrplantabelle.module.css';

/** Was am linken oder rechten Ende der fortlaufenden Tabelle steht; null am Ende des Fahrplanzeitraums. */
export type Rand =
  | { art: 'laedt' }
  | { art: 'fehler'; meldung: string; nochmal: () => void }
  /** Mehr Tage werden nicht nachgeladen: Der Knopf springt zu diesem Tag. */
  | { art: 'sprung'; datum: string; springe: () => void }
  | null;

/** Fortlaufende Ansicht: Die Spalten der Tabelle tragen ihr Datum (`LaufendeTabelle`). */
export interface LaufendProps {
  /** Wechselt bei jedem Sprung; nur dann wird zu `start` geschoben. */
  sprung: string;
  /** Tag und Uhrzeit (Sekunden), zu denen ein Sprung führt; ohne Uhrzeit zur ersten Fahrt des Tages. */
  start: { datum: string; zeit: number | null };
  links: Rand;
  rechts: Rand;
  /** Nach jedem Verschieben und jeder Änderung der Tabelle: die Lage des Ausschnitts und der Tag an seinem linken Rand. */
  onLage: (m: Messung, tagLinks: string) => void;
  /**
   * Die Tabelle trägt hier ein, wie sich die Stelle am linken Rand des Ausschnitts erfragen lässt: Tag und Uhrzeit
   * der ersten ganz sichtbaren Fahrt (an der Bezugszeile ihres Tages). Damit öffnet sich die Gegenrichtung dort.
   */
  stelleLinks?: { current: (() => { datum: string; zeit: number | null } | null) | null };
}

interface Props {
  tabelle: Tabelle;
  laufend?: LaufendProps;
  /** Beim Öffnen zu dieser Uhrzeit springen (Sekunden) oder null. */
  startZeit: number | null;
  /** Schriftgröße der Tabelle als Faktor (1 = normal). */
  schrift: number;
  /** Als Start und Ziel gewählte Haltestellen (Namen der Zeilen). */
  wahl?: StartZiel;
  /** Ohne Angabe (Vorschau im Editor) gibt es kein Kontextmenü. */
  onWahl?: (wahl: StartZiel) => void;
  /** Tag, an dem die Abfahrtstafel einer Station aus der Haltespalte aufgeht; ohne Angabe heute. */
  tafelDatum?: string | null;
  /** Gewählte Verkehrstage in Kurzform. Schmale Bildschirme zeigen sie in der Zeile „Tag“, weil dort der Knopf der Kopfleiste fehlt. */
  tagText?: string;
  /** Überholungen zeigen: Die Fahrten tauschen an der Überholstelle die Spalten, dazwischen kreuzen sich ihre Bahnen. */
  ueberholungen?: boolean;
  /** Taktverkehr nicht zusammenfassen, auch wenn die Vorlage es wünscht. */
  alleFahrten?: boolean;
  /** Ein Klick auf „alle 10 Min.“ verlangt alle Fahrten; ohne Angabe (Vorschau im Editor) merkt es sich die Tabelle selbst. */
  onAlleFahrten?: () => void;
  /** Anschlussleisten zeigen; ohne Angabe ja. */
  anschluesse?: boolean;
  /** Zwei Finger haben die Tabelle größer oder kleiner gezogen: `faktor` auf die Schriftgröße davor. Ohne Angabe (Vorschau im Editor) gibt es die Geste nicht. */
  onZoom?: (faktor: number) => void;
}

/** Kontextmenü einer Haltestelle: `x`/`y` im Fenster, `kopf` bekommt beim Schließen per Taste den Fokus zurück. */
interface Menue {
  name: string;
  x: number;
  y: number;
  kopf: HTMLElement;
  /** Lage des Rahmens beim Öffnen: Erst wenn sie sich ändert, wurde wirklich verschoben. */
  links: number;
  oben: number;
  /** Rechtsklick auf eine Zeit statt auf die Haltestelle: Platz und Zeile der Zelle. */
  zelle?: { si: number; zi: number };
}

/** Als Einstieg gewählte Zelle: die Fahrt (Tag und Kennungen) und die Zeile. */
interface Einstieg {
  fahrt: string;
  zi: number;
}

const KEINE_WAHL: StartZiel = { von: null, nach: null };

/**
 * Fortlaufend hält die Tabelle still, solange der Rollbalken mit der Maus gehalten wird: Nachgeladene und verworfene
 * Tage ändern Breite und Lage des Inhalts, und der Browser rechnet die Lage des gehaltenen Balkens darauf um, der
 * Ausschnitt springt. Geladen wird währenddessen weiter; gezeigt wird das Neue, sobald der Balken losgelassen ist.
 * Mausrad, Tasten und Finger verschieben ohne Balken und brauchen das nicht. Ein Sprung wartet nicht.
 */
export function Fahrplantabelle(props: Props) {
  const { tabelle, laufend } = props;
  const [gezeigt, setGezeigt] = useState({ tabelle, links: laufend?.links ?? null, rechts: laufend?.rechts ?? null, sprung: laufend?.sprung });
  const haelt = useRef(false);
  const [, setLosgelassen] = useState(0);
  const balken = useRef((unten: boolean) => {
    if (haelt.current === unten) return;
    haelt.current = unten;
    if (!unten) setLosgelassen((n) => n + 1);
  });

  if (!laufend) return <Tafel {...props} />;

  const neu = gezeigt.tabelle !== tabelle || gezeigt.links !== laufend.links || gezeigt.rechts !== laufend.rechts || gezeigt.sprung !== laufend.sprung;
  let stand = gezeigt;
  if (neu && (!haelt.current || gezeigt.sprung !== laufend.sprung)) {
    stand = { tabelle, links: laufend.links, rechts: laufend.rechts, sprung: laufend.sprung };
    setGezeigt(stand);
  }
  // Die Lage wird an der gezeigten Tabelle gemessen. Liegt schon Neueres bereit, sagt sie nichts über das Geladene:
  // Sonst hieße es am Rand immer wieder „zu nah“, und es würde Tag um Tag weitergeladen.
  const wartet = stand.tabelle !== tabelle;
  const onLage: LaufendProps['onLage'] = (m, tagLinks) => {
    if (!wartet) laufend.onLage(m, tagLinks);
  };
  return <Tafel {...props} tabelle={stand.tabelle} laufend={{ ...laufend, links: stand.links, rechts: stand.rechts, onLage }} balken={balken.current} />;
}

const HALTBREITE_SCHLUESSEL = 'kursbuch.haltbreite';
/** Schmalste und breiteste Haltespalte in em. */
const HALTBREITE_GRENZEN = [2.5, 30] as const;
const KEIN_WECHSEL = new Map<number, Platzwechsel[]>();
/** Ab so vielen Zeilen steht der Takt eines Abschnitts senkrecht ausgeschrieben („alle 10 Min.“). */
const TAKT_AUSGESCHRIEBEN_AB = 4;
/** Dasselbe für die längere Angabe an einer eingerahmten Gruppe („weiter alle 10 Min. bis“). */
const TAKT_WEITER_AUSGESCHRIEBEN_AB = 8;

function Tafel({ tabelle: ganz, laufend, startZeit, schrift, wahl = KEINE_WAHL, onWahl, balken, ueberholungen = false, alleFahrten = false, onAlleFahrten, tafelDatum, tagText, anschluesse = true, onZoom }: Props & { balken?: (unten: boolean) => void }) {
  // Taktverkehr, wenn die Vorlage es wünscht: Statt der Fahrten dazwischen steht „alle 10 Min.“, bis jemand sie
  // sehen will; fortlaufend je Tag. Überholungen gelten für die Fahrten, die stehen bleiben.
  const [aufgeklappt, setAufgeklappt] = useState(false);
  const mitTaktverkehr = ganz.takt === true && !alleFahrten && !aufgeklappt;
  const geladen = useMemo(() => (mitTaktverkehr ? mitTakt(ganz) : ganz), [ganz, mitTaktverkehr]);
  // Mit Überholungen ist jede Spalte ein Platz; alles Weitere zeichnet diese umgestellte Tabelle.
  const { tabelle, wechsel, quellen } = useMemo(() => (ueberholungen ? mitUeberholungen(geladen) : { tabelle: geladen, wechsel: KEIN_WECHSEL, quellen: null }), [geladen, ueberholungen]);
  const rahmen = useRef<HTMLDivElement | null>(null);
  /** Geöffnete Einzelheiten einer Fahrt; `kopf` bekommt beim Schließen den Fokus zurück. */
  const [fahrt, setFahrt] = useState<{ spalte: Pick<TabellenSpalte, 'linie' | 'zugnummer' | 'fahrten' | 'durchVon' | 'durchNach'>; kopf: HTMLElement } | null>(null);
  const zeilenNamen = useMemo(() => new Set(tabelle.zeilen.map((z) => z.name)), [tabelle.zeilen]);
  const istLaufend = laufend !== undefined;
  /** Fortlaufend: die Tage in der Reihenfolge der Spalten, je mit erster Spalte und Spaltenzahl. */
  const tage = useMemo(() => {
    const liste: { datum: string; erste: number; anzahl: number }[] = [];
    if (!istLaufend) return liste;
    (tabelle.spalten as LaufendeSpalte[]).forEach((s, i) => {
      const letzter = liste[liste.length - 1];
      if (letzter && letzter.datum === s.datum) letzter.anzahl++;
      else liste.push({ datum: s.datum, erste: i, anzahl: 1 });
    });
    return liste;
  }, [tabelle, istLaufend]);
  const tagVonSpalte = useMemo(() => new Map(tage.map((t) => [t.erste, t.datum])), [tage]);
  const hinweise = useMemo(() => laufhinweise(tabelle), [tabelle]);
  // Stundenlinien gelten je Tag: Über mehrere Tage beginnt die Zählung an jeder Datumsgrenze neu.
  const stundeVonSpalte = useMemo(() => {
    if (tage.length === 0) return new Map(stundenMarken(tabelle.spalten).map((m) => [m.spalte, m.stunde]));
    return new Map(tage.flatMap((t) => stundenMarken(tabelle.spalten.slice(t.erste, t.erste + t.anzahl)).map((m) => [m.spalte + t.erste, m.stunde] as [number, number])));
  }, [tabelle, tage]);
  // Fortlaufend behält jede Spalte beim Nachladen ihren Schlüssel (Tag und Platz im Tag): Kommt links ein Tag dazu,
  // fügt React dessen Zellen ein, statt alle Spalten neu zu beschriften.
  const schluessel = useMemo(() => tage.flatMap((t) => Array.from({ length: t.anzahl }, (_, i) => `${t.datum}#${i}`)), [tage]);
  const sk = (si: number): string | number => schluessel[si] ?? si;
  // Taktverkehr mit ungleichen Abständen: Die Gruppe, die sich wiederholt, ist vor und nach dem Platzhalter eingerahmt.
  const gruppenRahmen = useMemo(() => {
    const klassen = new Map<number, string>();
    tabelle.spalten.forEach((s, i) => {
      if (!istTakt(s) || s.takt.wiederkehr === undefined) return;
      for (const erste of [i - s.takt.gruppe, i + 1]) {
        const letzte = erste + s.takt.gruppe - 1;
        for (let k = erste; k <= letzte; k++) klassen.set(k, ` ${stil.gruppe}${k === erste ? ` ${stil.gruppeAnfang}` : ''}${k === letzte ? ` ${stil.gruppeEnde}` : ''}`);
      }
    });
    return klassen;
  }, [tabelle]);
  /** Linie links der Spalte: Datumsgrenze vor Stundenlinie; dazu der Rahmen einer Gruppe im Takt. */
  const linieVor = (si: number) => (tagVonSpalte.has(si) ? ` ${stil.neuerTag}` : stundeVonSpalte.has(si) ? ` ${stil.neueStunde}` : '') + (gruppenRahmen.get(si) ?? '');
  // Fortlaufend: Jede Zelle gehört zu einem Tag (als Nummer) – dem ihrer Spalte oder, bei einer Fahrt über
  // Mitternacht, dem danach. Wo Nachbarzellen zu verschiedenen Tagen gehören, verläuft die Datumsgrenze: Sie
  // wechselt so von Spalte zu Spalte und schlängelt sich nach unten.
  const zellenTag = useMemo(() => {
    if (!istLaufend) return [];
    const nr = tage.flatMap((t, i) => Array.from({ length: t.anzahl }, () => i));
    return zellenTage(tabelle.spalten, nr);
  }, [tabelle, tage, istLaufend]);
  /** Linien einer Zelle: Datumsgrenze links und oben, sonst links die Stundenlinie. */
  const grenzen = (zi: number, si: number): string => {
    const hier = zellenTag[si]?.[zi];
    if (hier === undefined) return linieVor(si);
    const links = si === 0 ? (tagVonSpalte.has(0) ? -1 : hier) : zellenTag[si - 1]![zi];
    const senkrecht = (links !== hier ? ` ${stil.neuerTag}` : stundeVonSpalte.has(si) ? ` ${stil.neueStunde}` : '') + (gruppenRahmen.get(si) ?? '');
    return zi > 0 && zellenTag[si]![zi - 1] !== hier ? `${senkrecht} ${stil.tagesgrenze}` : senkrecht;
  };
  const istLeer = (si: number) => (tabelle.spalten[si] as LaufendeSpalte).leer === true;
  const mitZugnummer = tabelle.zugnummern !== false && tabelle.spalten.some((s) => s.zugnummer !== null);
  const mitGattung = tabelle.gattungen === true && tabelle.spalten.some((s) => s.gattung);
  const mitVon = hinweise.jeSpalte.some((h) => h.von.length > 0);
  const mitNach = hinweise.jeSpalte.some((h) => h.nach.length > 0);
  const hinweisText = useMemo(() => new Map(tabelle.hinweise.map((h) => [h.zeichen, h.text])), [tabelle]);
  const fussnotenText = useMemo(() => new Map(tabelle.fussnoten.map((f) => [f.zeichen, `verkehrt ${f.text}`])), [tabelle]);
  // Erklärung zum Element unter der Maus: erscheint sofort, anders als das title-Attribut des Browsers.
  const [tipp, setTipp] = useState<{ text: string; anker: DOMRect } | null>(null);
  const tippRef = useRef<HTMLDivElement | null>(null);
  const zeigeTipp = (e: React.MouseEvent) => {
    const el = (e.target as Element).closest<HTMLElement>('[data-tipp]');
    if (!el) setTipp(null);
    else if (el.dataset.tipp) setTipp({ text: el.dataset.tipp, anker: el.getBoundingClientRect() });
  };
  useLayoutEffect(() => {
    const el = tippRef.current;
    if (!el || !tipp) return;
    const rand = 6;
    const { anker } = tipp;
    const links = Math.max(rand, Math.min(anker.left + anker.width / 2 - el.offsetWidth / 2, window.innerWidth - el.offsetWidth - rand));
    const oben = anker.top - el.offsetHeight - rand;
    el.style.left = `${links}px`;
    el.style.top = `${oben >= rand ? oben : anker.bottom + rand}px`;
  }, [tipp]);
  // Breite der Haltespalte in em der Tabellenschrift; null = die übliche. Die Wahl bleibt auf dem Gerät gespeichert.
  const [haltbreite, setHaltbreite] = useState<number | null>(() => {
    try {
      const gemerkt = Number(localStorage.getItem(HALTBREITE_SCHLUESSEL));
      return gemerkt >= HALTBREITE_GRENZEN[0] && gemerkt <= HALTBREITE_GRENZEN[1] ? gemerkt : null;
    } catch {
      return null;
    }
  });
  const merkeHaltbreite = (em: number | null) => {
    setHaltbreite(em);
    try {
      if (em === null) localStorage.removeItem(HALTBREITE_SCHLUESSEL);
      else localStorage.setItem(HALTBREITE_SCHLUESSEL, String(em));
    } catch {
      // ohne Speicher gilt die Breite nur für diese Ansicht
    }
  };
  // Ohne eigene Wahl ist die Spalte so breit wie ihr längster Eintrag, höchstens so breit wie bisher. Gemessen wird
  // nach dem Zeichnen; bis dahin (und wo sich nichts messen lässt) gilt die übliche Breite.
  const [passend, setPassend] = useState<number | null>(null);
  const [schriftGeladen, setSchriftGeladen] = useState(0);
  useEffect(() => {
    // Die Hausschrift kommt nach: Mit ihr sind die Namen anders breit.
    void document.fonts?.ready.then(() => setSchriftGeladen(1));
  }, []);
  useLayoutEffect(() => {
    const r = rahmen.current;
    const tafel = r?.querySelector('table');
    if (!r || !tafel || haltbreite !== null) return;
    const schriftPx = parseFloat(getComputedStyle(tafel).fontSize) || 16;
    let breiteste = 0;
    for (const th of tafel.querySelectorAll<HTMLElement>('tbody th[scope="row"]')) {
      const inhalt = th.querySelector<HTMLElement>(`.${stil.haltInhalt}`);
      let breite = 0;
      if (inhalt) {
        // Der Name ist abgeschnitten, wenn er nicht passt: Seine volle Breite steht in scrollWidth.
        for (const kind of inhalt.children) breite += kind.classList.contains(stil.haltName) ? kind.scrollWidth : (kind as HTMLElement).offsetWidth;
      } else {
        const bereich = document.createRange();
        bereich.selectNodeContents(th);
        breite = bereich.getBoundingClientRect?.().width ?? 0;
      }
      if (breite === 0) continue;
      const stilTh = getComputedStyle(th);
      breiteste = Math.max(breiteste, breite + (parseFloat(stilTh.paddingLeft) || 0) + (parseFloat(stilTh.paddingRight) || 0));
    }
    setPassend(breiteste > 0 ? Math.ceil((breiteste / schriftPx) * 10 + 2) / 10 : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabelle.zeilen, schrift, haltbreite, wahl.von, wahl.nach, schriftGeladen]);
  const zug = useRef<{ x: number; breite: number; schrift: number; em: number } | null>(null);
  const setzeHaltbreite = (r: HTMLElement, em: number) => {
    r.style.setProperty('--haltbreite', `${em}em`);
    r.style.setProperty('--haltbreite-klein', `${em / 0.8125}em`);
  };
  const haltGriff = (
    <span
      className={stil.haltGriff}
      aria-hidden="true"
      title="Ziehen: Haltespalte schmaler oder breiter. Doppelklick: übliche Breite"
      onPointerDown={(e) => {
        const r = rahmen.current;
        const tafel = e.currentTarget.closest('table');
        if (!r || !tafel) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        const breite = e.currentTarget.parentElement!.getBoundingClientRect().width;
        const schriftPx = parseFloat(getComputedStyle(tafel).fontSize) || 16;
        zug.current = { x: e.clientX, breite, schrift: schriftPx, em: breite / schriftPx };
      }}
      onPointerMove={(e) => {
        const z = zug.current;
        const r = rahmen.current;
        if (!z || !r) return;
        z.em = Math.max(HALTBREITE_GRENZEN[0], Math.min(HALTBREITE_GRENZEN[1], (z.breite + e.clientX - z.x) / z.schrift));
        // Schmaler als vorher muss immer gehen, auch wenn die Schrift groß gezogen ist.
        if (e.clientX < z.x) z.em = Math.min(z.em, z.breite / z.schrift);
        // Während des Ziehens nur die Breite am Rahmen: Die Tabelle wird nicht bei jedem Schritt neu aufgebaut.
        setzeHaltbreite(r, z.em);
      }}
      onPointerUp={() => {
        const z = zug.current;
        zug.current = null;
        if (z) merkeHaltbreite(Math.round(z.em * 10) / 10);
      }}
      onPointerCancel={() => (zug.current = null)}
      onDoubleClick={() => merkeHaltbreite(null)}
    />
  );
  // Zwei Finger: Abstand beim Aufsetzen und der Faktor, um den die Schrift seither gewachsen ist.
  const griff = useRef<{ abstand: number; faktor: number } | null>(null);
  const fingerAbstand = (e: React.TouchEvent) => Math.hypot(e.touches[0]!.clientX - e.touches[1]!.clientX, e.touches[0]!.clientY - e.touches[1]!.clientY);
  // Rechtsklick (oder Menütaste, Umschalt+F10) auf eine Haltestelle: Start und Ziel wählen.
  const [menue, setMenue] = useState<Menue | null>(null);
  const menueRef = useRef<HTMLDivElement | null>(null);
  const oeffneMenue = (e: React.MouseEvent<HTMLElement>, name: string, zelle?: Menue['zelle']) => {
    e.preventDefault();
    e.stopPropagation();
    setTipp(null);
    const kopf = e.currentTarget;
    // Per Tastatur ausgelöst gibt es keine Mausposition: Das Menü hängt dann an der Zeile.
    const r = kopf.getBoundingClientRect();
    const mitMaus = e.clientX !== 0 || e.clientY !== 0;
    setMenue({ name, x: mitMaus ? e.clientX : r.left + 12, y: mitMaus ? e.clientY : r.bottom, kopf, links: rahmen.current?.scrollLeft ?? 0, oben: rahmen.current?.scrollTop ?? 0, zelle });
  };
  const schliesseMenue = (fokusZurueck: boolean) => {
    if (fokusZurueck) menue?.kopf.focus();
    setMenue(null);
  };
  // Reiseplan: Rechtsklick auf eine Zeit wählt den Einstieg, auf eine spätere Zeit derselben Fahrt den Ausstieg.
  const [einstieg, setEinstieg] = useState<Einstieg | null>(null);
  /** Die Fahrt, deren Zeit in dieser Zelle steht: Mit Überholungen wechselt sie von Zeile zu Zeile den Platz. */
  const fahrtIn = (zi: number, si: number) => geladen.spalten[quellen?.[zi]?.[si] ?? si]!;
  const fahrtKennung = (s: TabellenSpalte) => (s.fahrten?.length ? `${(s as LaufendeSpalte).datum ?? ''}|${s.fahrten.map((f) => f.id).join('|')}` : null);
  const planhalt = (s: TabellenSpalte, zi: number) => {
    const z = tabelle.zeilen[zi]!;
    return { name: z.name, zeit: s.zellen[zi] as number, steig: s.zellenSteige?.[zi] ?? z.steig ?? null, bahnhoefe: z.bahnhoefe ?? [] };
  };
  const steigeAus = (zi: number, si: number) => {
    const s = fahrtIn(zi, si);
    if (!einstieg) return;
    merkeAbschnitt({
      linie: s.linie,
      zugnummer: s.zugnummer,
      fahrten: s.fahrten.map((f) => f.id),
      datum: (s as LaufendeSpalte).datum ?? tafelDatum ?? null,
      von: planhalt(s, einstieg.zi),
      nach: planhalt(s, zi),
    });
    setEinstieg(null);
    schliesseMenue(false);
  };
  const waehle = (neu: StartZiel) => {
    schliesseMenue(true);
    onWahl?.(neu);
  };
  useLayoutEffect(() => {
    const el = menueRef.current;
    if (!el || !menue) return;
    const rand = 6;
    el.style.left = `${Math.max(rand, Math.min(menue.x, window.innerWidth - el.offsetWidth - rand))}px`;
    el.style.top = `${Math.max(rand, Math.min(menue.y, window.innerHeight - el.offsetHeight - rand))}px`;
    el.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [menue]);
  useEffect(() => {
    if (!menue) return;
    const daneben = (e: PointerEvent) => {
      if (!menueRef.current?.contains(e.target as Node)) setMenue(null);
    };
    document.addEventListener('pointerdown', daneben);
    return () => document.removeEventListener('pointerdown', daneben);
  }, [menue]);
  useEffect(() => setMenue(null), [tabelle]);
  const menueTaste = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const eintraege = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const hier = eintraege.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      schliesseMenue(true);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      eintraege[(hier + (e.key === 'ArrowDown' ? 1 : eintraege.length - 1)) % eintraege.length]?.focus();
    }
  };
  // Flügelzüge: ein Rahmen um den gemeinsamen Lauf. Stehen die beiden Zugteile nebeneinander, teilen sie sich einen;
  // der nächste Flügelzug daneben bekommt seinen eigenen.
  const imFluegel = (zi: number, si: number) => tabelle.spalten[si]?.zellenFluegel?.[zi] === true;
  const zugteile = (a: number, b: number) =>
    tabelle.spalten[a]!.fluegel?.some((f) => f.mit === tabelle.spalten[b]?.zugnummer && tabelle.spalten[b]?.fluegel?.some((g) => g.von === f.von && g.bis === f.bis)) === true;
  /** Die Kanten des Rahmens an dieser Zelle, mit der Erklärung dazu; nichts außerhalb eines gemeinsamen Laufs. */
  const fluegelRahmen = (zi: number, si: number): { style?: CSSProperties; 'data-tipp'?: string } => {
    if (!imFluegel(zi, si)) return {};
    const strich = '0.125rem';
    const kanten: string[] = [];
    if (!(imFluegel(zi, si - 1) && zugteile(si, si - 1))) kanten.push(`inset ${strich} 0 0 0 var(--tinte)`);
    if (!(imFluegel(zi, si + 1) && zugteile(si, si + 1))) kanten.push(`inset -${strich} 0 0 0 var(--tinte)`);
    if (!imFluegel(zi - 1, si)) kanten.push(`inset 0 ${strich} 0 0 var(--tinte)`);
    if (!imFluegel(zi + 1, si)) kanten.push(`inset 0 -${strich} 0 0 var(--tinte)`);
    return { ...(kanten.length > 0 ? { style: { boxShadow: kanten.join(', ') } } : {}), 'data-tipp': fluegelText(tabelle.spalten[si]!.fluegel ?? []) };
  };
  const spaltenKlasse = (si: number) => `${stil.zelle}${linieVor(si)}`;
  // Anschlussleisten: eigene Zeilen über (Zubringer) bzw. unter (Abbringer) der Zeile, die der Server nennt – in der Regel
  // zwischen Ankunft und Abfahrt der Bezugsstation: erst die Abbringer, dann die Zubringer.
  const leisten = anschluesse ? (tabelle.leisten ?? []) : [];
  const leistenBei = (zi: number, richtung: 'von' | 'nach') => leisten.flatMap((l, li) => (l.zeile === zi && l.richtung === richtung ? [li] : []));
  const leistenHoehe = (li: number) => 1 + leisten[li]!.zeilen.length;
  /** Zeilen der Leisten, die zwischen den Zeilen `von` und `bis` der Tabelle liegen (nicht über `von`, nicht unter `bis`). */
  const leistenZwischen = (von: number, bis: number) =>
    leisten.reduce((n, l, li) => n + ((l.richtung === 'von' ? l.zeile > von && l.zeile <= bis : l.zeile >= von && l.zeile < bis) ? leistenHoehe(li) : 0), 0);
  // Um jeden Anschlussblock steht eine Trennlinie, auch zwischen zwei Blöcken – aber nie doppelt: Folgt ein weiterer
  // Block oder trägt die Zeile davor schon eine Trennlinie, zieht nur einer von beiden den Strich.
  const leistenReihen = (li: number) => {
    const l = leisten[li]!;
    const bei = leistenBei(l.zeile, l.richtung);
    const erster = bei[0] === li;
    const letzter = bei[bei.length - 1] === li;
    const linieDavor = erster && (l.richtung === 'von' ? l.zeile > 0 && tabelle.zeilen[l.zeile - 1]!.trennlinie && leistenBei(l.zeile - 1, 'nach').length === 0 : tabelle.zeilen[l.zeile]!.trennlinie);
    const blockDanach = !letzter || (l.richtung === 'nach' && leistenBei(l.zeile + 1, 'von').length > 0);
    const oben = linieDavor ? '' : ` ${stil.anschlussOben}`;
    const unten = blockDanach ? '' : ` ${stil.anschlussUnten}`;
    // Über der ersten Zeile der Tabelle beginnt die Zelle „kein Verkehr“ noch nicht.
    const vorDerTabelle = l.richtung === 'von' && l.zeile === 0;
    const zellen = (inhalt: (si: number, a: NonNullable<NonNullable<TabellenSpalte['leisten']>[number]>) => React.ReactNode, klasse: string) =>
      tabelle.spalten.map((s, si) => {
        if (istLeer(si)) return vorDerTabelle ? <td key={sk(si)} className={`${stil.keinVerkehr} ${stil.neuerTag}`} /> : null;
        if (istTakt(s)) {
          const innen = s.takt.abschnitte.some((a) => (l.richtung === 'von' ? l.zeile > a.von && l.zeile <= a.bis : l.zeile >= a.von && l.zeile < a.bis));
          return innen ? null : <td key={sk(si)} className={stil.takt} />;
        }
        const linien = istLaufend ? grenzen(l.zeile, si).replace(` ${stil.tagesgrenze}`, '') : linieVor(si);
        const a = s.leisten?.[li] ?? null;
        return (
          <td key={sk(si)} className={`${klasse}${linien}${a?.selbst ? ` ${stil.anschlussSelbst}` : ''}`}>
            {a && inhalt(si, a)}
          </td>
        );
      });
    return (
      <React.Fragment key={`leiste${li}`}>
        <tr className={`${stil.anschluss} ${stil.anschlussLinie}${oben}`}>
          <th scope="row" className={stil.halt}>
            {l.richtung === 'von' ? 'Anschluss von' : 'Anschluss nach'}
          </th>
          {zellen((_, a) => {
            // Die eigene Weiterfahrt der Spalte braucht kein Signet: Es ist dieselbe Fahrt wie darüber bzw. darunter.
            const linie = a.selbst ? undefined : tabelle.linien[a.linieNr];
            return (
              linie && (
                <span className={linie.form ? `${stil.signet} ${stil[linie.form]}` : stil.signet} style={linienStil(linie.farbe, linie.textfarbe, linie.verkehrsmittel, linie.rand)} data-tipp={linie.name}>
                  {linie.name}
                </span>
              )
            );
          }, stil.linie)}
        </tr>
        {l.zeilen.map((z, zi) => (
          <tr key={zi} className={`${stil.anschluss}${zi === l.zeilen.length - 1 ? unten : ''}`}>
            <th scope="row" className={stil.halt}>
              <span className={stil.haltInhalt}>
                <span className={stil.haltName}>
                  {z.bahnhoefe?.length ? (
                    <Link to={tafelPfad(z.bahnhoefe, tafelDatum)} data-tipp={`Abfahrtstafel ${z.name}`}>
                      {z.name}
                    </Link>
                  ) : (
                    z.name
                  )}
                </span>
                {/* Abbringer: ab an der Umsteigestation, an den Halten danach an; Zubringer umgekehrt. */}
                <span className={`${stil.anAb} ${stil.anAbRechts}`}>{(l.richtung === 'nach' ? zi === 0 : zi < l.zeilen.length - 1) ? 'ab' : 'an'}</span>
              </span>
            </th>
            {zellen((_, a) => {
              const zelle = a.zellen[zi];
              if (zelle === '|') {
                return (
                  <>
                    <span aria-hidden="true">|</span>
                    <span className={stil.unsichtbar}>hält nicht</span>
                  </>
                );
              }
              if (typeof zelle !== 'number') return null;
              const linie = tabelle.linien[a.linieNr]?.name ?? '';
              return (
                <button
                  type="button"
                  className={stil.anschlussKnopf}
                  aria-haspopup="dialog"
                  onClick={(e) => setFahrt({ spalte: { linie, zugnummer: null, fahrten: [{ id: a.fahrt, tage: '' }], durchVon: null, durchNach: null }, kopf: e.currentTarget })}
                >
                  {formatZeit(zelle)}
                  <span className={stil.unsichtbar}>, Anschluss {linie}, Einzelheiten</span>
                </button>
              );
            }, stil.zelle)}
          </tr>
        ))}
      </React.Fragment>
    );
  };
  /** Zusatzzeile über oder unter den Halten: Beschriftung links, je Spalte ein kurzer Inhalt. */
  const zusatzZeile = (titel: string, klasse: string, inhalt: (si: number) => React.ReactNode, unten = false) => (
    <tr className={`${stil.zusatz} ${klasse}`}>
      <th scope="row" className={stil.halt}>
        {titel}
      </th>
      {tabelle.spalten.map((_, si) => (
        <td key={sk(si)} className={unten && istLaufend ? `${stil.zelle}${grenzen(tabelle.zeilen.length - 1, si).replace(` ${stil.tagesgrenze}`, '')}` : spaltenKlasse(si)}>
          {inhalt(si)}
        </td>
      ))}
    </tr>
  );
  const marke = (zeichen: string, text: string | undefined) => (
    <span key={zeichen} className={stil.marke} data-tipp={text}>
      {zeichen}
    </span>
  );
  const laufMarken = (liste: Laufhinweis[]) => (liste.length === 0 ? null : <span className={stil.marken}>{liste.map((h) => marke(h.zeichen, h.text))}</span>);
  /**
   * Zwischen zwei Zeilen: Wo Fahrten den Platz wechseln, ist das Spaltenraster unterbrochen, und jede läuft als
   * schräge Bahn zu ihrem neuen Platz. Wer nach rechts rückt, ist überholt worden (helle Bahn, unten); wer nach
   * links rückt, hat überholt (Bahn in der Linienfarbe, darüber).
   */
  const ueberholZeile = (liste: Platzwechsel[]) => {
    const gruppen = new Map(wechselGruppen(liste).map((g) => [g[0], g[1]]));
    const zellen: React.ReactNode[] = [];
    for (let p = 0; p < tabelle.spalten.length; p++) {
      if (istLeer(p) || istTakt(tabelle.spalten[p]!)) continue;
      const bis = gruppen.get(p);
      if (bis === undefined) {
        zellen.push(<td key={sk(p)} className={`${stil.zelle}${linieVor(p)}`} />);
        continue;
      }
      const hier = liste.filter((w) => w.von >= p && w.von <= bis);
      const breite = bis - p + 1;
      const raender = (w: Platzwechsel) => `M${w.von - p},0L${w.nach - p},1M${w.von - p + 1},0L${w.nach - p + 1},1`;
      const farbe = (w: Platzwechsel) => {
        const l = tabelle.linien[w.linieNr];
        return l ? linienStil(l.farbe, l.textfarbe, l.verkehrsmittel) : undefined;
      };
      const bahn = (w: Platzwechsel, zugabe = 0) => `${w.von - p - zugabe},0 ${w.von - p + 1 + zugabe},0 ${w.nach - p + 1 + zugabe},1 ${w.nach - p - zugabe},1`;
      zellen.push(
        <td key={sk(p)} colSpan={bis - p + 1} className={stil.kreuzung}>
          <div className={stil.kreuzFlaeche} aria-hidden="true">
            <svg viewBox={`0 0 ${breite} 1`} preserveAspectRatio="none">
              {hier.filter((w) => w.nach > w.von).map((w, i) => (
                <g key={`u${i}`} className={stil.ueberholt}>
                  <polygon points={bahn(w)} />
                  <path d={raender(w)} />
                </g>
              ))}
              {hier.filter((w) => w.nach < w.von).map((w, i) => (
                <g key={`s${i}`} className={stil.ueberholer} style={farbe(w)}>
                  <polygon points={bahn(w, 0.09)} className={stil.saum} />
                  <polygon points={bahn(w)} />
                  <path d={raender(w)} />
                </g>
              ))}
            </svg>
            {/* Der Pfeil liegt über der gestreckten Zeichnung und dreht sich nach der wirklichen Neigung der Bahn:
                Die ergibt sich erst aus der gemessenen Breite der Spalten. */}
            {hier.filter((w) => w.nach < w.von).map((w, i) => (
              <span
                key={i}
                className={stil.pfeil}
                style={{ ...farbe(w), left: `${((w.von + w.nach + 1 - 2 * p) / 2 / breite) * 100}%` }}
                ref={(pfeil) => {
                  const flaeche = pfeil?.parentElement;
                  if (!pfeil || !flaeche) return;
                  const dx = ((w.nach - w.von) / breite) * flaeche.clientWidth;
                  const dy = flaeche.clientHeight;
                  pfeil.style.width = `${Math.hypot(dx, dy) * 0.46}px`;
                  pfeil.style.transform = `translate(-50%, -50%) rotate(${Math.atan2(dy, dx)}rad)`;
                }}
              />
            ))}
          </div>
          <span className={stil.unsichtbar}>Überholung: Die Fahrten wechseln hier die Spalte.</span>
        </td>,
      );
      p = bis;
    }
    return (
      <tr className={stil.ueberholung} data-ueberholung>
        <th scope="row" className={stil.halt} />
        {zellen}
      </tr>
    );
  };
  // Die Zeile „Linie“ erscheint, sobald die Tabelle Fahrten mehrerer Linien enthält.
  // Linien, die nur als Anschluss vorkommen, zählen nicht: Die Tabelle einer Linie bleibt ohne Linienzeile.
  const mitLinie = tabelle.linien.filter((l) => !l.nurAnschluss).length > 1;
  // Genau eine Hauptlinie: Ihre Fahrten sind die Regel und tragen kein Signet; die Zeile nennt nur die abweichenden Linien.
  const hauptlinien = tabelle.linien.filter((l) => l.haupt && !l.nurAnschluss);
  const einzigeHaupt = hauptlinien.length === 1 ? hauptlinien[0]! : null;

  // Die Einzelheiten einer Fahrt öffnet ihr Signet im Spaltenkopf: das der Linie, sonst das der Gattung.
  // Nur eine Tabelle ohne beide Zeilen behält dafür den Info-Kreis in einer eigenen Zeile.
  const knopfIn: 'linie' | 'gattung' | 'kopf' = mitLinie ? 'linie' : mitGattung ? 'gattung' : 'kopf';
  const mitMarken = tabelle.spalten.some((s) => s.hinweis || s.fussnote);
  const hatFahrt = (s: TabellenSpalte, si: number): boolean => !istLeer(si) && !istTakt(s) && !!s.fahrten?.length;
  const fahrtName = (s: TabellenSpalte): string => {
    const zeit = ersteZeit(s);
    return `Fahrt ${istLaufend ? `am ${tagKurz((s as LaufendeSpalte).folgetag ?? (s as LaufendeSpalte).datum)} ` : ''}um ${zeit !== null ? formatZeit(zeit) : ''}`;
  };
  const fahrtKnopf = (s: TabellenSpalte, si: number, inhalt: React.ReactNode, klasse = stil.kopfKnopf) =>
    hatFahrt(s, si) ? (
      <button type="button" className={klasse} aria-haspopup="dialog" data-fahrtknopf={si} onClick={(e) => setFahrt({ spalte: s, kopf: e.currentTarget })}>
        <span className={stil.unsichtbar}>{fahrtName(s)}, Einzelheiten</span>
        {inhalt}
      </button>
    ) : (
      inhalt
    );
  // Die andere Signetzeile der Spalte öffnet dasselbe Fenster; den Fokus bekommt danach der Knopf zurück.
  const oeffneAusZelle = (s: TabellenSpalte, si: number) =>
    hatFahrt(s, si)
      ? (e: React.MouseEvent<HTMLElement>) => {
          const kopf = e.currentTarget.closest('thead')?.querySelector<HTMLElement>(`[data-fahrtknopf="${si}"]`);
          if (kopf) setFahrt({ spalte: s, kopf });
        }
      : undefined;

  const springe = (spalte: number) => {
    const r = rahmen.current;
    if (!r || spalte < 0) return;
    const kopf = r.querySelector<HTMLElement>(`[data-spalte="${spalte}"]`);
    const erste = r.querySelector<HTMLElement>('[data-ecke]');
    if (!kopf || !erste) return;
    r.scrollTo({ left: kopf.offsetLeft - erste.offsetWidth });
  };

  useEffect(() => {
    if (istLaufend) return;
    if (startZeit !== null) springe(spalteZurZeit(tabelle.spalten, startZeit));
    else rahmen.current?.scrollTo({ left: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabelle, startZeit]);

  // ---- Fortlaufend: Ausschnitt halten, Lage melden ----
  /** Abstand eines Elements vom linken Rand des verschiebbaren Inhalts. */
  const lage = (el: Element): number => {
    const r = rahmen.current!;
    return el.getBoundingClientRect().left - r.getBoundingClientRect().left + r.scrollLeft;
  };
  /** Der Tag am linken Rand samt Abstand des Ausschnitts zu seinem Beginn: Daran wird der Ausschnitt festgehalten. */
  const anker = useRef<{ datum: string; versatz: number } | null>(null);
  const erledigterSprung = useRef<string | null>(null);
  /** Lage, auf die der Anker den Rahmen zuletzt selbst gestellt hat: Das Ereignis dazu ist kein Verschieben. */
  const gehalten = useRef<number | null>(null);
  /** Ziel eines Sprungs, das noch nicht erreichbar war, weil rechts davon zu wenig geladen ist. */
  const offenesZiel = useRef<{ datum: string; versatz: number } | null>(null);
  // Wer selbst schiebt, hat das Ziel aufgegeben.
  const vergissZiel = () => {
    offenesZiel.current = null;
  };
  const meldung = useRef(0);
  const onLage = useRef(laufend?.onLage);
  onLage.current = laufend?.onLage;
  const tagKoepfe = () => [...(rahmen.current?.querySelectorAll<HTMLElement>('[data-tag]') ?? [])];
  const merkeAnker = () => {
    const r = rahmen.current;
    const koepfe = tagKoepfe();
    if (!r || koepfe.length === 0) return;
    const sichtbarAb = r.scrollLeft + (r.querySelector<HTMLElement>('[data-ecke]')?.offsetWidth ?? 0) + 1;
    const kopf = koepfe.findLast((k) => lage(k) <= sichtbarAb) ?? koepfe[0]!;
    anker.current = { datum: kopf.dataset.tag!, versatz: r.scrollLeft - lage(kopf) };
  };
  /** Meldet die Lage höchstens einmal je Bild. */
  const melde = () => {
    cancelAnimationFrame(meldung.current);
    meldung.current = requestAnimationFrame(() => {
      const r = rahmen.current;
      const koepfe = tagKoepfe();
      if (!r || koepfe.length === 0 || !anker.current) return;
      onLage.current?.(
        {
          links: r.scrollLeft,
          rechts: r.scrollWidth - r.clientWidth - r.scrollLeft,
          breite: r.clientWidth,
          ersterTag: koepfe[1] ? lage(koepfe[1]) : r.scrollWidth,
          letzterTag: r.scrollWidth - lage(koepfe[koepfe.length - 1]!),
        },
        anker.current.datum,
      );
    });
  };
  useEffect(() => () => cancelAnimationFrame(meldung.current), []);
  const stelleLinks = laufend?.stelleLinks;
  useEffect(() => {
    if (!stelleLinks) return;
    stelleLinks.current = () => {
      const r = rahmen.current;
      if (!r) return null;
      const kante = r.scrollLeft + (r.querySelector<HTMLElement>('[data-ecke]')?.offsetWidth ?? 0) - 1;
      const kopf = [...r.querySelectorAll<HTMLElement>('[data-spalte]')].find((k) => lage(k) >= kante);
      const nr = Number(kopf?.dataset.spalte);
      const spalte = tabelle.spalten[nr] as LaufendeSpalte | undefined;
      const tag = tage.find((t) => nr >= t.erste && nr < t.erste + t.anzahl);
      if (!spalte || !tag) return null;
      if (spalte.leer) return { datum: spalte.datum, zeit: null };
      const bezug = spalte.zellen[bezugsZeile(tabelle.spalten.slice(tag.erste, tag.erste + tag.anzahl))];
      const zeit = typeof bezug === 'number' ? bezug : ersteZeit(spalte);
      // Eine Fahrt des Folgetags, die noch im Block davor steht, zählt dort ab 24 Uhr.
      return spalte.folgetag && zeit !== null ? { datum: spalte.folgetag, zeit: zeit - 86_400 } : { datum: spalte.datum, zeit };
    };
    return () => {
      stelleLinks.current = null;
    };
  }, [stelleLinks, tabelle, tage]);
  const sprung = laufend?.sprung;
  const start = laufend?.start;
  useLayoutEffect(() => {
    const r = rahmen.current;
    if (!r || !start || sprung === undefined) return;
    const kopfVon = (datum: string) => r.querySelector<HTMLElement>(`[data-tag="${datum}"]`);
    const ziel = tage.find((t) => t.datum === start.datum);
    let bleibt = false;
    if (erledigterSprung.current !== sprung && ziel) {
      // Ein Sprung: zur Uhrzeit im Zieltag, sonst zu dessen erster Fahrt.
      erledigterSprung.current = sprung;
      const imTag = start.zeit === null ? 0 : Math.max(0, spalteZurZeit(tabelle.spalten.slice(ziel.erste, ziel.erste + ziel.anzahl), start.zeit));
      const kopf = r.querySelector<HTMLElement>(`[data-spalte="${ziel.erste + imTag}"]`);
      const ecke = r.querySelector<HTMLElement>('[data-ecke]');
      const tagKopf = kopfVon(ziel.datum);
      if (kopf && ecke && tagKopf) {
        const soll = lage(kopf) - ecke.offsetWidth;
        r.scrollLeft = soll;
        // Abends reicht der eine geladene Tag nicht bis zum Ziel: Es bleibt vorgemerkt, bis der Folgetag da ist.
        offenesZiel.current = r.scrollLeft < soll - 1 ? { datum: ziel.datum, versatz: soll - lage(tagKopf) } : null;
      }
    } else if (offenesZiel.current) {
      const kopf = kopfVon(offenesZiel.current.datum);
      if (kopf) {
        const soll = lage(kopf) + offenesZiel.current.versatz;
        r.scrollLeft = soll;
        if (r.scrollLeft >= soll - 1) offenesZiel.current = null;
      }
    } else if (anker.current) {
      // Links kam etwas dazu oder fiel weg: Der Tag am linken Rand bleibt, wo er war.
      const kopf = kopfVon(anker.current.datum);
      if (kopf) {
        // Der Anker bleibt, wie er war: Der Rahmen nimmt nur ganze Pixel an, und neu gemessen liefe der Rest mit
        // jedem links geladenen Tag weiter auf, bis ein anderer Tag am Rand stünde.
        r.scrollLeft = lage(kopf) + anker.current.versatz;
        gehalten.current = r.scrollLeft;
        bleibt = true;
      }
    }
    if (!bleibt) merkeAnker();
    melde();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabelle, sprung, start?.datum, laufend?.links?.art, laufend?.rechts?.art]);

  // Losgelassen wird oft außerhalb des Rahmens, und manche Browser melden das Loslassen eines Rollbalkens gar nicht.
  // Deshalb gilt er auch als frei, sobald sich die Maus ohne gedrückte Taste bewegt oder anders verschoben wird
  // (Mausrad, Taste, Finger): Bliebe er fälschlich „gehalten“, käme nichts Nachgeladenes mehr an.
  useEffect(() => {
    if (!balken) return;
    const los = () => balken(false);
    const bewegt = (e: MouseEvent) => e.buttons === 0 && balken(false);
    const immer = ['mouseup', 'pointerup', 'pointercancel', 'wheel', 'keydown', 'touchstart', 'blur'] as const;
    for (const art of immer) window.addEventListener(art, los, { passive: true, capture: true });
    window.addEventListener('mousemove', bewegt, true);
    return () => {
      for (const art of immer) window.removeEventListener(art, los, { capture: true });
      window.removeEventListener('mousemove', bewegt, true);
    };
  }, [balken]);

  const randSpalte = (rand: Rand, seite: 'links' | 'rechts') =>
    rand && (
      <div className={stil.rand}>
        <div className={stil.randInhalt}>
          {rand.art === 'laedt' && <span>wird geladen …</span>}
          {rand.art === 'fehler' && (
            <>
              <span>{rand.meldung}</span>
              <button type="button" onClick={rand.nochmal}>
                Noch einmal versuchen
              </button>
            </>
          )}
          {rand.art === 'sprung' && (
            <button type="button" onClick={rand.springe}>
              {seite === 'links' ? 'Früher' : 'Weiter'} ab {tagKurz(rand.datum)}
            </button>
          )}
        </div>
      </div>
    );

  return (
    <div className={stil.block} onMouseOver={zeigeTipp} onMouseLeave={() => setTipp(null)}>
      {tipp && (
        <div ref={tippRef} role="tooltip" className={stil.tipp}>
          {tipp.text}
        </div>
      )}
      {fahrt && (
        <Fahrtfenster
          spalte={fahrt.spalte}
          inTabelle={zeilenNamen}
          tafelDatum={tafelDatum}
          datum={(fahrt.spalte as LaufendeSpalte).datum ?? (laufend ? null : tafelDatum)}
          onZu={() => {
            setFahrt(null);
            fahrt.kopf.focus();
          }}
        />
      )}
      {menue?.zelle && (
        <div ref={menueRef} role="menu" aria-label={`${menue.name} ${formatZeit(fahrtIn(menue.zelle.zi, menue.zelle.si).zellen[menue.zelle.zi] as number)}`} className={stil.menue} onKeyDown={menueTaste}>
          {einstieg && einstieg.fahrt === fahrtKennung(fahrtIn(menue.zelle.zi, menue.zelle.si)) && menue.zelle.zi > einstieg.zi && (
            <button type="button" role="menuitem" onClick={() => steigeAus(menue.zelle!.zi, menue.zelle!.si)}>
              Ausstieg hier
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setEinstieg({ fahrt: fahrtKennung(fahrtIn(menue.zelle!.zi, menue.zelle!.si))!, zi: menue.zelle!.zi });
              schliesseMenue(false);
            }}
          >
            Einstieg hier
          </button>
          {einstieg && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setEinstieg(null);
                schliesseMenue(false);
              }}
            >
              Einstieg aufheben
            </button>
          )}
        </div>
      )}
      {menue && !menue.zelle && (
        <div ref={menueRef} role="menu" aria-label={menue.name} className={stil.menue} onKeyDown={menueTaste}>
          {/* Dieselbe Haltestelle kann nicht beides sein: Die neue Wahl verdrängt die alte. */}
          <button type="button" role="menuitem" onClick={() => waehle({ von: menue.name, nach: wahl.nach === menue.name ? null : wahl.nach })}>
            Als Start
          </button>
          <button type="button" role="menuitem" onClick={() => waehle({ von: wahl.von === menue.name ? null : wahl.von, nach: menue.name })}>
            Als Ziel
          </button>
          {(wahl.von !== null || wahl.nach !== null) && (
            <button type="button" role="menuitem" onClick={() => waehle({ von: null, nach: null })}>
              Auswahl aufheben
            </button>
          )}
        </div>
      )}
      <div
        className={stil.rahmen}
        onScroll={(e) => {
          setTipp(null);
          // Das Ereignis kommt verzögert: Eines vom Verschieben kurz vor dem Rechtsklick schließt das Menü nicht.
          const { scrollLeft, scrollTop } = e.currentTarget;
          setMenue((m) => (m && (m.links !== scrollLeft || m.oben !== scrollTop) ? null : m));
          if (istLaufend) {
            if (scrollLeft !== gehalten.current) {
              gehalten.current = null;
              merkeAnker();
            }
            melde();
          }
        }}
        // Schieben bleibt beim Browser; zwei Finger vergrößern die Tabelle selbst, nicht die ganze Seite.
        style={{ '--schrift': schrift, ...(haltbreite !== null ? { '--haltbreite': `${haltbreite}em`, '--haltbreite-klein': `${haltbreite / 0.8125}em` } : passend !== null ? { '--haltbreite': `min(42vw, 17em, ${passend}em)`, '--haltbreite-klein': `min(42vw, ${17 / 0.8125}em, ${passend / 0.8125}em)` } : {}), ...(onZoom ? { touchAction: 'pan-x pan-y' } : {}) } as CSSProperties}
        ref={rahmen}
        onWheel={vergissZiel}
        onTouchStart={(e) => {
          vergissZiel();
          griff.current = onZoom && e.touches.length === 2 ? { abstand: fingerAbstand(e), faktor: 1 } : null;
        }}
        onTouchMove={(e) => {
          const g = griff.current;
          if (!g || e.touches.length !== 2) return;
          // Die Schrift bleibt zwischen halber und dreifacher Normalgröße.
          const faktor = Math.max(0.5 / schrift, Math.min(3 / schrift, fingerAbstand(e) / g.abstand));
          if (!Number.isFinite(faktor) || faktor === g.faktor) return;
          const r = e.currentTarget;
          const lage = r.getBoundingClientRect();
          const x = (e.touches[0]!.clientX + e.touches[1]!.clientX) / 2 - lage.left;
          const y = (e.touches[0]!.clientY + e.touches[1]!.clientY) / 2 - lage.top;
          const schritt = faktor / g.faktor;
          g.faktor = faktor;
          // Während der Geste nur die Schriftgröße am Rahmen: Die Tabelle wird nicht bei jedem Schritt neu aufgebaut.
          r.style.setProperty('--schrift', String(schrift * faktor));
          // Die Stelle zwischen den Fingern bleibt stehen.
          r.scrollLeft = (r.scrollLeft + x) * schritt - x;
          r.scrollTop = (r.scrollTop + y) * schritt - y;
        }}
        onTouchEnd={() => {
          const g = griff.current;
          griff.current = null;
          if (g && g.faktor !== 1) onZoom?.(g.faktor);
        }}
        onMouseDown={(e) => {
          // Der Rollbalken gehört zum Rahmen, liegt aber außerhalb seines Inhalts (unter bzw. rechts davon).
          const r = e.currentTarget;
          const ecke = r.getBoundingClientRect();
          if (e.target === r && (e.clientY - ecke.top >= r.clientHeight || e.clientX - ecke.left >= r.clientWidth)) balken?.(true);
        }}
        onPointerDown={vergissZiel}
        onKeyDown={vergissZiel}
        tabIndex={0}
        role="region"
        aria-label="Fahrplantabelle, seitlich verschiebbar"
      >
        <div className={istLaufend ? stil.band : undefined}>
        {laufend && randSpalte(laufend.links, 'links')}
        <table className={stil.tabelle}>
          <thead>
            {istLaufend && (
              <tr className={stil.datumZeile}>
                <th scope="row" className={stil.ecke}>
                  {haltGriff}
                  Tag
                </th>
                {tage.map((t) => (
                  <th key={t.datum} scope="colgroup" colSpan={t.anzahl} data-tag={t.datum} className={`${stil.datum} ${stil.neuerTag}`}>
                    <span>{tagKurz(t.datum)}</span>
                  </th>
                ))}
              </tr>
            )}
            {!istLaufend && tagText && (
              <tr className={`${stil.datumZeile} ${stil.nurSchmal}`}>
                <th scope="row" className={stil.ecke}>
                  Tag
                </th>
                <td colSpan={Math.max(1, tabelle.spalten.length)} className={stil.datum}>
                  <span>{tagText}</span>
                </td>
              </tr>
            )}
            <tr className={knopfIn !== 'kopf' && !mitMarken ? stil.kopfLeer : undefined}>
              <th scope="col" className={stil.ecke} data-ecke>
                  {haltGriff}
                {/* Über den Zeilen „Gattung“ und „Linie“ sagt das Wort nichts: Es bleibt nur für Vorleseprogramme. */}
                <span className={stil.unsichtbar}>Haltestelle</span>
              </th>
              {tabelle.spalten.map((s, i) => (
                <th key={sk(i)} scope="col" data-spalte={i} className={`${stil.kopf}${linieVor(i)}`}>
                  {!istLeer(i) &&
                    !istTakt(s) &&
                    (knopfIn === 'kopf' && hatFahrt(s, i) ? (
                      fahrtKnopf(
                        s,
                        i,
                        <span aria-hidden="true" className={stil.kopfKreis}>
                          i
                        </span>,
                      )
                    ) : (
                      <span className={stil.unsichtbar}>{fahrtName(s)}</span>
                    ))}
                  <span className={stil.kopfInfo}>
                    {s.hinweis && marke(s.hinweis, hinweisText.get(s.hinweis))}
                    {s.fussnote && marke(s.fussnote, fussnotenText.get(s.fussnote))}
                  </span>
                </th>
              ))}
            </tr>
            {/* Die Gattung steht über der Linie und so groß wie sie. */}
            {mitGattung && (
              <tr className={stil.linienZeile}>
                <th scope="row" className={stil.ecke}>
                  {haltGriff}
                  Gattung
                </th>
                {tabelle.spalten.map((s, si) => {
                  const g = s.gattungSignet;
                  return (
                    <td key={sk(si)} className={`${stil.linie}${linieVor(si)}${knopfIn === 'linie' && hatFahrt(s, si) ? ` ${stil.oeffnet}` : ''}`} onClick={knopfIn === 'linie' ? oeffneAusZelle(s, si) : undefined}>
                      {(() => {
                        const signet = !istLeer(si) && !istTakt(s) && s.gattung && (
                          <span className={g ? (g.form ? `${stil.signet} ${stil[g.form]}` : stil.signet) : stil.gattung} style={g ? linienStil(g.farbe, g.textfarbe ?? null, 'fernverkehr', g.rand) : undefined}>
                            {s.gattung}
                          </span>
                        );
                        return knopfIn === 'gattung' ? fahrtKnopf(s, si, signet, stil.signetKnopf) : signet;
                      })()}
                    </td>
                  );
                })}
              </tr>
            )}
            {mitLinie && (
              <tr className={stil.linienZeile}>
                <th scope="row" className={stil.ecke}>
                  {haltGriff}
                  Linie
                </th>
                {tabelle.spalten.map((s, si) => {
                  const l = tabelle.linien[s.linieNr];
                  if (istLeer(si) || istTakt(s) || !l) return <td key={sk(si)} className={`${stil.linie}${linieVor(si)}`} />;
                  if (l === einzigeHaupt) {
                    // Die Einzelheiten der Fahrt bleiben erreichbar: Statt des Signets steht der Info-Kreis.
                    return (
                      <td key={sk(si)} className={`${stil.linie}${linieVor(si)}`}>
                        {fahrtKnopf(s, si, <span aria-hidden="true" className={stil.kopfKreis}>i</span>)}
                      </td>
                    );
                  }
                  return (
                    <td key={sk(si)} className={`${stil.linie}${linieVor(si)}`}>
                      {fahrtKnopf(
                        s,
                        si,
                        <span className={l.form ? `${stil.signet} ${stil[l.form]}` : stil.signet} style={linienStil(l.farbe, l.textfarbe, l.verkehrsmittel, l.rand)} data-tipp={l.name}>
                          {l.name}
                        </span>,
                        stil.signetKnopf,
                      )}
                    </td>
                  );
                })}
              </tr>
            )}
          </thead>
          <tbody>
            {mitZugnummer && zusatzZeile('Zugnummer', mitVon ? '' : stil.zusatzOben, (si) => tabelle.spalten[si].zugnummer)}
            {mitVon && zusatzZeile('kommt von', stil.zusatzOben, (si) => laufMarken(hinweise.jeSpalte[si].von))}
            {tabelle.zeilen.map((z, zi) => (
              <React.Fragment key={zi}>
              {wechsel.has(zi) && ueberholZeile(wechsel.get(zi)!)}
              {leistenBei(zi, 'von').map(leistenReihen)}
              <tr className={[z.trennlinie && stil.trennlinie, (z.name === wahl.von || z.name === wahl.nach) && stil.gewaehlt].filter(Boolean).join(' ') || undefined}>
                <th
                  scope="row"
                  className={stil.halt}
                  style={z.einrueckung > 0 ? { paddingInlineStart: `${0.75 + z.einrueckung}rem` } : undefined}
                  {...(onWahl ? { tabIndex: 0, 'aria-haspopup': 'menu' as const, onContextMenu: (e: React.MouseEvent<HTMLElement>) => oeffneMenue(e, z.name) } : {})}
                >
                  <span className={stil.haltInhalt}>
                    <span className={stil.haltName}>
                      {z.bahnhoefe?.length ? (
                        <Link to={tafelPfad(z.bahnhoefe, tafelDatum)} data-tipp={`Abfahrtstafel ${z.name}`}>
                          {z.name}
                        </Link>
                      ) : (
                        z.name
                      )}
                    </span>
                    {z.name === wahl.von && <span className={stil.wahlMarke}>Start</span>}
                    {z.name === wahl.nach && <span className={stil.wahlMarke}>Ziel</span>}
                    {z.steig && <span className={stil.anAb}>Steig {z.steig}</span>}
                    {z.art !== 'beide' && <span className={`${stil.anAb} ${stil.anAbRechts}`}>{z.art}</span>}
                  </span>
                </th>
                {tabelle.spalten.map((s, si) => {
                  const zelle = s.zellen[zi];
                  if (istLeer(si)) {
                    // Ein Tag ohne Fahrt: eine Zelle über alle Halte.
                    return zi === 0 ? (
                      <td key={sk(si)} rowSpan={tabelle.zeilen.length + wechsel.size + leistenZwischen(-1, tabelle.zeilen.length) - leistenBei(0, 'von').reduce((n, li) => n + leistenHoehe(li), 0)} className={`${stil.keinVerkehr} ${stil.neuerTag}`}>
                        <span>kein Verkehr</span>
                      </td>
                    ) : null;
                  }
                  if (istTakt(s)) {
                    // Fahrten im Takt: je Abschnitt mit gleichem Takt eine Zelle über dessen Halte; ein Klick zeigt die Fahrten einzeln.
                    const a = s.takt.abschnitte.find((x) => x.von === zi);
                    if (!a) return null;
                    // Die Zelle reicht auch über die Zeilen der Überholungen zwischen ihren Halten und unter ihrem letzten.
                    let hoehe = a.bis - a.von + 1;
                    for (let z = a.von + 1; z <= a.bis + 1; z++) if (wechsel.has(z)) hoehe++;
                    hoehe += leistenZwischen(a.von, a.bis);
                    if (a.minuten === null) return <td key={sk(si)} rowSpan={hoehe} className={stil.takt} />;
                    const weiter = s.takt.wiederkehr !== undefined;
                    const text = taktText(a, false, weiter);
                    const ansage = weiter ? `Die eingerahmten Fahrten wiederholen sich alle ${a.minuten} Min.` : text;
                    // Senkrecht ausgeschrieben braucht die Angabe einige Zeilen; darunter steht sie kurz („10′“).
                    const kurz = a.bis - a.von + 1 < (weiter ? TAKT_WEITER_AUSGESCHRIEBEN_AB : TAKT_AUSGESCHRIEBEN_AB);
                    return (
                      <td key={sk(si)} rowSpan={hoehe} className={kurz ? `${stil.takt} ${stil.taktKurz}` : stil.takt}>
                        <button type="button" data-tipp={`${ansage}: ${s.takt.fahrten} weitere Fahrten – alle zeigen`} onClick={() => (onAlleFahrten ? onAlleFahrten() : setAufgeklappt(true))}>
                          <span aria-hidden="true">{kurz ? taktText(a, true) : text}</span>
                          <span className={stil.unsichtbar}>
                            {ansage}, {s.takt.fahrten} weitere Fahrten. Alle Fahrten zeigen
                          </span>
                        </button>
                      </td>
                    );
                  }
                  const klasse = `${stil.zelle}${istLaufend ? grenzen(zi, si) : linieVor(si)}`;
                  const rahmen = fluegelRahmen(zi, si);
                  if (zelle === null) return <td key={sk(si)} className={klasse} {...rahmen} />;
                  if (zelle === 'h') {
                    return (
                      <td key={sk(si)} className={`${klasse} ${stil.durch}`} style={rahmen.style} data-tipp="hält, Zeit nicht angegeben">
                        <span aria-hidden="true">×</span>
                        <span className={stil.unsichtbar}>hält, Zeit nicht angegeben</span>
                      </td>
                    );
                  }
                  if (zelle === '|') {
                    return (
                      <td key={sk(si)} className={`${klasse} ${stil.durch}`} {...rahmen}>
                        <span aria-hidden="true">|</span>
                        <span className={stil.unsichtbar}>hält nicht</span>
                      </td>
                    );
                  }
                  const kennung = onWahl ? fahrtKennung(fahrtIn(zi, si)) : null;
                  const istEinstieg = kennung !== null && einstieg?.fahrt === kennung && einstieg.zi === zi;
                  return (
                    <td
                      key={sk(si)}
                      className={istEinstieg ? `${klasse} ${stil.einstieg}` : klasse}
                      {...rahmen}
                      {...(istEinstieg ? { 'data-einstieg': '' } : {})}
                      {...(kennung !== null ? { 'aria-haspopup': 'menu' as const, onContextMenu: (e: React.MouseEvent<HTMLElement>) => oeffneMenue(e, z.name, { si, zi }) } : {})}
                    >
                      {s.zellenHinweise?.[zi] && (
                        <sup className={stil.zellenHinweis} data-tipp={hinweisText.get(s.zellenHinweise[zi]!)}>
                          {s.zellenHinweise[zi]}
                        </sup>
                      )}
                      {formatZeit(zelle)}
                      {s.zellenSteige?.[zi] && (
                        <span className={stil.zellenSteig} data-tipp={`Steig ${s.zellenSteige[zi]}`}>
                          <span className={stil.unsichtbar}>Steig </span>
                          {s.zellenSteige[zi]}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
              {leistenBei(zi, 'nach').map(leistenReihen)}
              </React.Fragment>
            ))}
            {mitNach && zusatzZeile('weiter nach', stil.zusatzUnten, (si) => laufMarken(hinweise.jeSpalte[si].nach), true)}
          </tbody>
        </table>
        {laufend && randSpalte(laufend.rechts, 'rechts')}
        </div>
      </div>
    </div>
  );
}
