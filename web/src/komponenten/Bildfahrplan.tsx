import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Tabelle } from '@kursbuch/shared';
import { abstaende, fahrtlinien, gegenJeFahrt, haltLagen, laufAusserhalb, halteAus, tageZwischen, zeilenZuHalt, type FesteAbstaende, type Fahrtlinie } from '../bild';
import { linienStil } from '../farben';
import type { LaufendeSpalte } from '../laufend';
import { formatZeit, tagKurz, tagPlus } from '../zeit';
import type { LaufendProps, Rand } from './Fahrplantabelle';
import { Fahrtfenster } from './Fahrtfenster';
import stil from './Bildfahrplan.module.css';

/** Lauf der Zeit im Bild. */
export type Zeitachse = 'senkrecht' | 'waagrecht';

interface Props {
  hin: Tabelle;
  /** null: ohne Gegenrichtung oder noch nicht geladen. */
  gegen: Tabelle | null;
  /** Die Gegenrichtung wird noch geladen: Bis sie da ist, steht die Halteachse der fortlaufenden Ansicht nicht fest. */
  gegenOffen?: boolean;
  /** Fortlaufend: dieselben Angaben wie bei der Tabelle; die Spalten tragen ihr Datum. */
  laufend?: LaufendProps;
  /** Einzelner gezeigter Tag (JJJJ-MM-TT), für die Einzelansicht einer Fahrt. */
  datum?: string | null;
  /** Einzelne Auswahl: beim Öffnen zu dieser Uhrzeit schieben (Sekunden) oder null. */
  startZeit: number | null;
  zeitachse: Zeitachse;
  /** Faktor auf 240 Pixel je Stunde. */
  massstab: number;
  /** Faktor längs der Halte: 1 füllt den Rahmen, darunter wird das Bild schmaler als er, darüber läuft es in sich. */
  streckenMassstab?: number;
  /** Ausgeblendete Richtungen: Ihre Linien fehlen, Achsen und Abstände bleiben, wie sie sind. */
  ohne?: { hin?: boolean; gegen?: boolean };
  /** Zwei Finger ziehen das Bild auf oder zusammen: Faktoren für Zeit und Strecke, bezogen auf den Stand davor. */
  onZoom?: (zeit: number, strecke: number) => void;
}

const TAG = 86_400;
const STUNDE = 3600;
const PIXEL_JE_STUNDE = 240;
/** Kleinster Abstand zweier Halte, damit ihre Namen lesbar bleiben. */
const MINDEST = 22;
/** Freier Rand vor dem ersten und nach dem letzten Halt. */
const SAUM = 14;
/** Maße der festen Leisten: Zeit senkrecht – Namen oben, Stunden links; Zeit waagrecht – Namen links, Stunden oben. */
const LEISTE = { senkrecht: { namen: 124, stunden: 66 }, waagrecht: { namen: 168, stunden: 26 } };
/** So viel Zeit steht vor der Stelle, zu der geschoben wird. */
const VORLAUF = 10 * 60;

/** Die Stelle an der Anfangskante des Ausschnitts: Sekunden seit 0 Uhr von `bezug` (einzelne Auswahl: null). */
interface Kante {
  bezug: string | null;
  zeit: number;
}

function farbeDer(linie: Fahrtlinie['linie']): string {
  const s = linienStil(linie.farbe, linie.textfarbe, linie.verkehrsmittel) as Record<string, string>;
  return s['--kennzeichen'] ?? 'currentColor';
}

const farbe = (l: Fahrtlinie): string => farbeDer(l.linie);

/** Die Abschnitte einer Fahrt mit ihrer Farbe: bei einer Durchbindung je Linie einer, sonst die ganze Fahrt. */
const abschnitteVon = (l: Fahrtlinie): { farbe: string; punkte: Fahrtlinie['punkte'] }[] =>
  l.teile ? l.teile.map((t) => ({ farbe: farbeDer(t.linie), punkte: t.punkte })) : [{ farbe: farbe(l), punkte: l.punkte }];

function beschreibung(l: Fahrtlinie, namen: string[]): React.ReactNode {
  const a = l.punkte[0]!;
  const b = l.punkte[l.punkte.length - 1]!;
  const fahrt = `${l.spalte.linie}${l.spalte.zugnummer ? ` ${l.spalte.zugnummer}` : ''}`.trim() || 'Fahrt';
  const aussen = laufAusserhalb(l.spalte);
  return (
    <>
      {`${fahrt}: ${namen[a.halt]} ${formatZeit(a.zeit)} → ${namen[b.halt]} ${formatZeit(b.zeit)}`}
      {aussen && <span className={stil.tippAussen}>{aussen}</span>}
    </>
  );
}

/**
 * Bildfahrplan: Jede Fahrt der gezeigten Tabelle und ihrer Gegenrichtung ist eine Linie über Zeit und Strecke. Die
 * Halte stehen in der Reihenfolge der gezeigten Tabelle, ihr Abstand folgt der Luftlinie zwischen den Stationen (ohne bekannte Lage der Fahrzeit).
 */
export function Bildfahrplan({ hin, gegen, gegenOffen = false, laufend, datum, startZeit, zeitachse, massstab, streckenMassstab = 1, ohne, onZoom }: Props) {
  const senkrecht = zeitachse === 'senkrecht';
  const leiste = LEISTE[zeitachse];
  const px = (PIXEL_JE_STUNDE * massstab) / STUNDE;
  const rahmen = useRef<HTMLDivElement>(null);

  // Geladene Tage der fortlaufenden Ansicht, aufsteigend; die Zeit zählt ab 0 Uhr des ersten.
  const tageText = laufend ? [...new Set((hin.spalten as LaufendeSpalte[]).map((s) => s.datum))].sort().join(',') : '';
  const tage = useMemo(() => (tageText ? tageText.split(',') : []), [tageText]);
  const bezug = tage[0] ?? null;

  const halte = useMemo(() => halteAus(hin.zeilen), [hin.zeilen]);
  const linien = useMemo(() => {
    const eigene = fahrtlinien(hin, zeilenZuHalt(halte, hin.zeilen.length), 'hin', bezug);
    return gegen ? [...eigene, ...fahrtlinien(gegen, gegenJeFahrt(halte, gegen.zeilen), 'gegen', bezug)] : eigene;
  }, [hin, gegen, halte, bezug]);

  // Zeitachse: fortlaufend die geladenen Tage, sonst von der ersten bis zur letzten Zeit auf volle Stunden.
  const [t0, t1] = useMemo((): [number, number] => {
    let von = Infinity;
    let bis = -Infinity;
    for (const l of linien) {
      // Was die Gegenrichtung über die Tage der gezeigten Richtung hinaus geladen hat, verlängert die Achse nicht.
      if (tage.length > 0 && l.richtung === 'gegen') continue;
      von = Math.min(von, l.punkte[0]!.zeit);
      bis = Math.max(bis, l.punkte[l.punkte.length - 1]!.zeit);
    }
    if (tage.length > 0) return [0, Math.max(tage.length * TAG, Number.isFinite(bis) ? Math.ceil(bis / STUNDE) * STUNDE : 0)];
    if (!Number.isFinite(von)) return [0, TAG];
    return [Math.floor(von / STUNDE) * STUNDE, Math.ceil(bis / STUNDE) * STUNDE];
  }, [linien, tage]);
  const lang = (t1 - t0) * px;

  // Größe des Rahmens: Die Halteachse füllt ihn quer zur Zeit aus.
  const [groesse, setGroesse] = useState({ breite: 800, hoehe: 600 });
  useLayoutEffect(() => {
    const r = rahmen.current;
    if (!r) return;
    const miss = () => setGroesse((g) => (r.clientWidth > 0 && r.clientHeight > 0 && (g.breite !== r.clientWidth || g.hoehe !== r.clientHeight) ? { breite: r.clientWidth, hoehe: r.clientHeight } : g));
    miss();
    if (typeof ResizeObserver === 'undefined') return;
    const beobachter = new ResizeObserver(miss);
    beobachter.observe(r);
    return () => beobachter.disconnect();
  }, []);
  // Zeit senkrecht: Der schräge Name des letzten Halts ragt über seinen Halt hinaus und braucht dort Platz, sonst
  // schneidet ihn der Rand ab. Geschätzt aus der Länge des Namens, höchstens bis zu seiner größten Breite (8,5rem).
  const letzter = halte[halte.length - 1]?.name ?? '';
  const saumEnde = senkrecht ? Math.max(SAUM, Math.ceil(Math.min(136, letzter.length * 6.5) * 0.53) + 18) : SAUM;
  const quer = Math.max(120, (senkrecht ? groesse.breite - leiste.stunden : groesse.hoehe - leiste.stunden) - SAUM - saumEnde - 2) * streckenMassstab;
  // Verkleinert rücken auch die Halte unter ihren Mindestabstand zusammen; sonst ließe sich ein langes Bild nicht überblicken.
  const mindest = MINDEST * Math.min(1, streckenMassstab);

  // Fortlaufend steht die Halteachse je Sprung fest, sobald beide Richtungen ihren Starttag haben: Beim Nachladen
  // sollen die Halte nicht springen. Ein Halt, der später dazukommt, bekommt den Ersatzabstand.
  const fest = useRef<{ sprung: string; abstaende: FesteAbstaende; summe: number } | null>(null);
  const lagen = useMemo(() => {
    // Vergrößert wächst die Achse genau mit dem Maßstab: Der Mindestabstand bremste sie sonst, solange viele Halte
    // an ihm hängen (schmaler Bildschirm). Die Abstände nähern sich dabei immer mehr den wahren Verhältnissen.
    const lege = (werte: number[], laenge: number): number[] => {
      const l = haltLagen(werte, laenge, mindest);
      if (streckenMassstab <= 1) return l;
      const grund = haltLagen(werte, laenge / streckenMassstab, MINDEST);
      const f = (grund[grund.length - 1]! * streckenMassstab) / (l[l.length - 1] || 1);
      return f > 1 ? l.map((x) => x * f) : l;
    };
    if (!laufend) {
      fest.current = null;
      const { werte } = abstaende(halte, linien);
      return lege(werte, quer);
    }
    if (fest.current && fest.current.sprung !== laufend.sprung) fest.current = null;
    const a = abstaende(halte, linien, fest.current?.abstaende);
    const summe = a.werte.reduce((x, y) => x + y, 0) || 1;
    if (!fest.current && !gegenOffen && linien.length > 0) fest.current = { sprung: laufend.sprung, abstaende: a.fest, summe };
    return lege(a.werte, quer * (summe / (fest.current?.summe ?? summe)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [halte, linien, quer, laufend?.sprung, gegenOffen]);
  const breit = (lagen[lagen.length - 1] ?? 0) + SAUM + saumEnde;

  /** Punkt im Bild: `s` längs der Halteachse, `t` längs der Zeit. */
  const xy = (s: number, t: number) => (senkrecht ? `${s.toFixed(1)} ${t.toFixed(1)}` : `${t.toFixed(1)} ${s.toFixed(1)}`);
  const pfadDurch = (punkte: Fahrtlinie['punkte']) => punkte.map((p, i) => `${i === 0 ? 'M' : 'L'}${xy(SAUM + lagen[p.halt]!, (p.zeit - t0) * px)}`).join('');
  const pfad = (l: Fahrtlinie) => pfadDurch(l.punkte);

  const raster = useMemo(() => {
    const quer = (t: number) => `M${xy(0, (t - t0) * px)}L${xy(breit, (t - t0) * px)}`;
    let fein = '';
    let stunde = '';
    let tag = '';
    for (let t = t0; t <= t1; t += 600) {
      if (t % TAG === 0 && tage.length > 0) tag += quer(t);
      else if (t % STUNDE === 0) stunde += quer(t);
      else if (600 * px >= 5) fein += quer(t);
    }
    const halteLinien = lagen.map((s) => `M${xy(SAUM + s, 0)}L${xy(SAUM + s, lang)}`).join('');
    return { fein, stunde, tag, halteLinien };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t0, t1, px, breit, lagen, senkrecht, tage.length]);

  // Ein Punkt an jeder Ankunft und Abfahrt: So sieht man, wo eine Fahrt hält und wo sie durchfährt. Die Punkte sind
  // Marken an den Ecken des Linienzugs, je Farbe eine – einzelne Kreise wären bei dichten Linien Zehntausende.
  const markenId = useId().replace(/[^a-zA-Z0-9]/g, '');
  const farben = useMemo(() => [...new Set(linien.flatMap((l) => abschnitteVon(l).map((a) => a.farbe)))], [linien]);
  const marke = (f: string) => `url(#${markenId}-${farben.indexOf(f)})`;
  /** Der sichtbare Linienzug: bei einer Durchbindung je Linie ein Strich in ihrer Farbe. */
  const striche = (l: Fahrtlinie, breite: number, mehr: Record<string, unknown> = {}) =>
    abschnitteVon(l).map((a, i) => (
      <path key={i} d={pfadDurch(a.punkte)} fill="none" stroke={a.farbe} strokeWidth={breite} strokeLinejoin="round" markerStart={marke(a.farbe)} markerMid={marke(a.farbe)} markerEnd={marke(a.farbe)} {...mehr} />
    ));
  const fahrten = useMemo(
    () =>
      linien.map((l, nr) => {
        if (ohne?.[l.richtung]) return null;
        const d = pfad(l);
        return (
          <g key={nr} data-fahrt={nr} data-richtung={l.richtung} className={stil.fahrt}>
            {striche(l, 1.6, { strokeDasharray: l.gestrichelt ? '6 4' : undefined })}
            {/* Breite, unsichtbare Trefferfläche: Die Linie selbst ist zum Zeigen und Antippen zu schmal. */}
            <path d={d} fill="none" stroke="transparent" strokeWidth={12} pointerEvents="stroke" />
          </g>
        );
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [linien, lagen, px, t0, senkrecht, ohne?.hin, ohne?.gegen],
  );

  // ---- Zeigen, Antippen, Fahrtfenster ----
  const namen = useMemo(() => halte.map((h) => h.name), [halte]);
  const zeilenNamen = useMemo(() => new Set(namen), [namen]);
  const [tipp, setTipp] = useState<{ nr: number; x: number; y: number } | null>(null);
  /** Mit dem Finger gewählte Linie: Erst das zweite Antippen öffnet das Fahrtfenster. */
  const [gewaehlt, setGewaehlt] = useState<number | null>(null);
  const [fahrt, setFahrt] = useState<Fahrtlinie | null>(null);
  const finger = useRef(false);
  useEffect(() => {
    setTipp(null);
    setGewaehlt(null);
  }, [linien, ohne?.hin, ohne?.gegen]);
  const nrVon = (ziel: EventTarget): number | null => {
    const g = (ziel as Element).closest?.('[data-fahrt]');
    return g ? Number(g.getAttribute('data-fahrt')) : null;
  };
  const zeige = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch' || finger.current) return;
    const nr = nrVon(e.target);
    setTipp((t) => (nr === null ? null : t && t.nr === nr ? t : { nr, x: e.clientX, y: e.clientY }));
  };
  const klick = (e: React.MouseEvent) => {
    const nr = nrVon(e.target);
    if (nr === null) {
      setGewaehlt(null);
      setTipp(null);
      return;
    }
    if (finger.current && gewaehlt !== nr) {
      setGewaehlt(nr);
      setTipp({ nr, x: e.clientX, y: e.clientY });
      return;
    }
    setFahrt(linien[nr] ?? null);
  };
  const hervor = gewaehlt ?? tipp?.nr ?? null;
  const hervorLinie = hervor !== null ? linien[hervor] : undefined;

  // ---- Lage: Start, Festhalten der Stelle, Meldung an die fortlaufende Ansicht ----
  /** Fortlaufend: der Tag an der Anfangskante des Ausschnitts, für das Eckfeld. */
  const [eckTag, setEckTag] = useState<string | null>(null);
  const kante = useRef<Kante | null>(null);
  /** Wohin noch geschoben werden soll; bleibt offen, solange der Inhalt dafür zu kurz ist (der Folgetag fehlt noch). */
  const ziel = useRef<Kante | null>(null);
  const onLage = useRef(laufend?.onLage);
  onLage.current = laufend?.onLage;
  const stand = useRef({ t0, px, tage, lang, senkrecht, stunden: leiste.stunden });
  stand.current = { t0, px, tage, lang, senkrecht, stunden: leiste.stunden };

  const weg = (r: HTMLElement) => (stand.current.senkrecht ? r.scrollTop : r.scrollLeft);
  const schiebe = (r: HTMLElement, wert: number) => {
    if (stand.current.senkrecht) r.scrollTop = wert;
    else r.scrollLeft = wert;
  };
  /** Zeit einer Kante auf der Achse von jetzt. */
  const aufAchse = (k: Kante) => k.zeit + (k.bezug !== null && stand.current.tage[0] ? tageZwischen(stand.current.tage[0], k.bezug) * TAG : 0);

  const melde = () => {
    const r = rahmen.current;
    if (!r) return;
    const s = stand.current;
    const links = weg(r);
    kante.current = { bezug: s.tage[0] ?? null, zeit: s.t0 + links / s.px };
    if (s.tage.length === 0) return;
    const sicht = Math.max(1, (s.senkrecht ? r.clientHeight : r.clientWidth) - s.stunden);
    const tagLinks = s.tage[Math.max(0, Math.min(s.tage.length - 1, Math.floor((links / s.px + 1) / TAG)))]!;
    setEckTag(tagLinks);
    onLage.current?.(
      {
        links,
        rechts: Math.max(0, s.lang - sicht - links),
        breite: sicht,
        ersterTag: s.tage.length > 1 ? TAG * s.px : s.lang,
        letzterTag: s.lang - (s.tage.length - 1) * TAG * s.px,
      },
      tagLinks,
    );
  };

  // Ein Sprung der fortlaufenden Ansicht oder eine neue Tabelle: zur Startstelle.
  const sprung = laufend ? `l:${laufend.sprung}` : 'einzeln';
  const gesprungen = useRef<string | null>(null);
  const einzelnFuer = useRef<Tabelle | null>(null);
  if (laufend && gesprungen.current !== sprung && tage.includes(laufend.start.datum)) {
    gesprungen.current = sprung;
    const tagBeginn = tageZwischen(tage[0]!, laufend.start.datum) * TAG;
    // Ohne Uhrzeit beginnt der Tag bei seiner ersten Fahrt.
    const erste = Math.min(...linien.filter((l) => l.richtung === 'hin' && (l.spalte as LaufendeSpalte).datum === laufend.start.datum).map((l) => l.punkte[0]!.zeit));
    // Eine Uhrzeit gilt genau (sie kommt aus der Adresse oder vom Wechsel der Ansicht); vor der ersten Fahrt bleibt etwas Luft.
    const zeit = laufend.start.zeit !== null ? tagBeginn + laufend.start.zeit : Number.isFinite(erste) ? erste - VORLAUF : tagBeginn;
    ziel.current = { bezug: tage[0]!, zeit: Math.max(0, zeit) };
  } else if (!laufend && (gesprungen.current !== sprung || einzelnFuer.current !== hin)) {
    gesprungen.current = sprung;
    einzelnFuer.current = hin;
    ziel.current = { bezug: null, zeit: startZeit !== null ? Math.max(t0, startZeit - VORLAUF) : t0 };
  }

  useLayoutEffect(() => {
    const r = rahmen.current;
    if (!r) return;
    const stelle = ziel.current ?? kante.current;
    if (stelle) {
      const soll = Math.max(0, (aufAchse(stelle) - t0) * px);
      schiebe(r, soll);
      // Reicht der Inhalt noch nicht so weit, bleibt das Ziel bestehen, bis nachgeladen ist.
      if (ziel.current && (weg(r) >= soll - 1 || !laufend)) ziel.current = null;
      if (ziel.current) kante.current = ziel.current;
    }
    melde();
    if (ziel.current) kante.current = ziel.current;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tageText, t0, lang, px, senkrecht, sprung, groesse, laufend ? null : hin]);

  // ---- Zwei Finger: Jede Achse folgt dem Abstand der Finger längs von ihr; die Stelle dazwischen bleibt stehen ----
  // Waagrecht auseinanderziehen dehnt nur, was waagrecht liegt (Strecke oder Zeit), schräg beides.
  const griff = useRef<{ dx: number; dy: number; mitX: boolean; mitY: boolean; wartet: boolean } | null>(null);
  /** Quer zur Zeit: Anteil der Stelle an der Halteachse und ihr Ort im Rahmen, bis das Bild neu gezeichnet ist. */
  const querZiel = useRef<{ anteil: number; ort: number } | null>(null);
  /** Darunter sagt der Abstand längs einer Achse nichts: Kleine Bewegungen gäben riesige Faktoren. */
  const FINGER_MINDEST = 24;
  const fingerSpanne = (e: React.TouchEvent) => ({
    dx: Math.max(FINGER_MINDEST, Math.abs(e.touches[0]!.clientX - e.touches[1]!.clientX)),
    dy: Math.max(FINGER_MINDEST, Math.abs(e.touches[0]!.clientY - e.touches[1]!.clientY)),
  });
  const greife = (e: React.TouchEvent) => {
    if (e.touches.length !== 2) return null;
    const { dx, dy } = fingerSpanne(e);
    const abstand = Math.hypot(dx, dy);
    // Eine Achse macht mit, wenn die Finger längs von ihr deutlich auseinanderliegen.
    return { dx, dy, mitX: dx >= 0.4 * abstand, mitY: dy >= 0.4 * abstand, wartet: false };
  };
  const ziehe = (e: React.TouchEvent) => {
    const r = rahmen.current;
    const g = griff.current;
    if (!r || !g || !onZoom || e.touches.length !== 2 || g.wartet) return;
    const { dx, dy } = fingerSpanne(e);
    const fx = g.mitX ? dx / g.dx : 1;
    const fy = g.mitY ? dy / g.dy : 1;
    if (Math.abs(fx - 1) < 0.02 && Math.abs(fy - 1) < 0.02) return;
    g.dx = dx;
    g.dy = dy;
    const faktor = senkrecht ? fy : fx;
    const faktorStrecke = senkrecht ? fx : fy;
    g.wartet = true;
    requestAnimationFrame(() => (g.wartet = false));
    const lage = r.getBoundingClientRect();
    const x = (e.touches[0]!.clientX + e.touches[1]!.clientX) / 2 - lage.left;
    const y = (e.touches[0]!.clientY + e.touches[1]!.clientY) / 2 - lage.top;
    // Längs der Zeit hält die Kante die Stelle fest (siehe unten), quer dazu `querZiel`.
    const ortZeit = (senkrecht ? y : x) - leiste.namen;
    kante.current = { bezug: tage[0] ?? null, zeit: t0 + (weg(r) + ortZeit) / px - ortZeit / (px * faktor) };
    ziel.current = null;
    const ortQuer = (senkrecht ? x : y) - leiste.stunden;
    querZiel.current = { anteil: ((senkrecht ? r.scrollLeft : r.scrollTop) + ortQuer) / Math.max(1, breit), ort: ortQuer };
    onZoom(faktor, faktorStrecke);
  };
  useLayoutEffect(() => {
    const r = rahmen.current;
    const q = querZiel.current;
    if (!r || !q) return;
    querZiel.current = null;
    const soll = Math.max(0, q.anteil * breit - q.ort);
    if (senkrecht) r.scrollLeft = soll;
    else r.scrollTop = soll;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [breit]);

  const stelleLinks = laufend?.stelleLinks;
  useEffect(() => {
    if (!stelleLinks) return;
    stelleLinks.current = () => {
      const k = kante.current;
      if (!k || k.bezug === null) return null;
      const tag = Math.max(0, Math.floor(k.zeit / TAG));
      return { datum: tagPlus(k.bezug, tag), zeit: Math.round(k.zeit - tag * TAG) };
    };
    return () => {
      stelleLinks.current = null;
    };
  }, [stelleLinks]);

  // ---- Beschriftung ----
  const stunden: { t: number; text: string; tag: boolean }[] = [];
  // Bei kleinem Maßstab steht nur jede zweite, dritte … Stunde da; Mitternacht immer.
  const jede = [1, 2, 3, 4, 6, 12].find((n) => n * STUNDE * px >= (senkrecht ? 18 : 46)) ?? 24;
  for (let t = Math.ceil(t0 / STUNDE) * STUNDE; t <= t1; t += STUNDE) {
    const mitternacht = tage.length > 0 && t % TAG === 0;
    if (!mitternacht && (t / STUNDE) % jede !== 0) continue;
    if (mitternacht && t / TAG >= tage.length) stunden.push({ t, text: tagKurz(tagPlus(tage[0]!, t / TAG)), tag: true });
    else stunden.push({ t, text: mitternacht ? tagKurz(tage[t / TAG]!) : formatZeit(t), tag: mitternacht });
  }

  const randKasten = (rand: Rand, seite: 'links' | 'rechts') =>
    rand && (
      <div className={`${stil.rand} ${senkrecht ? stil.randSenkrecht : stil.randWaagrecht} ${seite === 'links' ? stil.randAnfang : stil.randEnde}`}>
        {rand.art === 'laedt' && <span>wird geladen …</span>}
        {rand.art === 'fehler' && (
          <>
            <span>{rand.meldung}</span>
            <button type="button" onClick={rand.nochmal}>
              Noch einmal
            </button>
          </>
        )}
        {rand.art === 'sprung' && (
          <button type="button" onClick={rand.springe}>
            {seite === 'links' ? 'Früher' : 'Weiter'} ab {tagKurz(rand.datum)}
          </button>
        )}
      </div>
    );

  const datumImEck = laufend ? (eckTag !== null && tage.includes(eckTag) ? eckTag : (tage[0] ?? null)) : /^\d{4}-\d{2}-\d{2}$/.test(hin.tage.auswahl) ? hin.tage.auswahl : null;
  const flaecheBreite = senkrecht ? breit : lang;
  const flaecheHoehe = senkrecht ? lang : breit;
  const spalten = senkrecht ? `${leiste.stunden}px ${flaecheBreite}px` : `${leiste.namen}px ${flaecheBreite}px`;
  const zeilen = senkrecht ? `${leiste.namen}px ${flaecheHoehe}px` : `${leiste.stunden}px ${flaecheHoehe}px`;

  return (
    <div className={stil.block}>
      {tipp && linien[tipp.nr] && (
        <div
          className={gewaehlt !== null ? `${stil.tipp} ${stil.tippWahl}` : stil.tipp}
          style={{ left: Math.max(6, Math.min(tipp.x + 12, window.innerWidth - 280)), top: Math.max(6, tipp.y - 44) }}
          role={gewaehlt !== null ? undefined : 'tooltip'}
        >
          {gewaehlt !== null ? (
            <button type="button" onClick={() => setFahrt(linien[tipp.nr] ?? null)}>
              {beschreibung(linien[tipp.nr]!, namen)}
              <span className={stil.tippAussen}>Fahrt anzeigen</span>
            </button>
          ) : (
            beschreibung(linien[tipp.nr]!, namen)
          )}
        </div>
      )}
      {fahrt && <Fahrtfenster spalte={fahrt.spalte} inTabelle={zeilenNamen} datum={(fahrt.spalte as LaufendeSpalte).datum ?? (laufend ? null : datum)} onZu={() => setFahrt(null)} />}
      <div
        ref={rahmen}
        className={stil.rahmen}
        data-zeitachse={zeitachse}
        onScroll={melde}
        onWheel={() => (ziel.current = null)}
        onTouchStart={(e) => {
          finger.current = true;
          ziel.current = null;
          griff.current = greife(e);
        }}
        onTouchMove={ziehe}
        onTouchEnd={() => {
          griff.current = null;
          querZiel.current = null;
        }}
        onPointerDown={(e) => {
          finger.current = e.pointerType === 'touch';
          ziel.current = null;
        }}
      >
        <div className={stil.inhalt} style={{ gridTemplateColumns: spalten, gridTemplateRows: zeilen }}>
          <div className={stil.flaeche} style={{ width: flaecheBreite, height: flaecheHoehe }}>
            <svg width={flaecheBreite} height={flaecheHoehe} aria-hidden="true" onPointerOver={zeige} onPointerLeave={() => !finger.current && setTipp(null)} onClick={klick}>
              <defs>
                {farben.map((f, i) => (
                  <marker key={f} id={`${markenId}-${i}`} markerUnits="userSpaceOnUse" markerWidth={6} markerHeight={6} refX={3} refY={3}>
                    <circle cx={3} cy={3} r={2.4} fill={f} />
                  </marker>
                ))}
              </defs>
              <path d={raster.fein} className={stil.fein} />
              <path d={raster.halteLinien} className={stil.haltLinie} />
              <path d={raster.stunde} className={stil.stunde} />
              <path d={raster.tag} className={stil.tag} />
              {fahrten}
              {hervorLinie && striche(hervorLinie, 4, { pointerEvents: 'none', 'data-gewaehlt': gewaehlt !== null ? '' : undefined })}
            </svg>
            {laufend && randKasten(laufend.links, 'links')}
            {laufend && randKasten(laufend.rechts, 'rechts')}
          </div>
          <div className={`${stil.leiste} ${senkrecht ? stil.oben : stil.seitlich}`} style={senkrecht ? { height: leiste.namen, width: flaecheBreite } : { width: leiste.namen, height: flaecheHoehe }}>
            {halte.map((h, i) => (
              <span key={i} className={`${senkrecht ? stil.nameSchraeg : stil.name}${i === 0 || i === halte.length - 1 || h.zeilen.length > 1 ? ` ${stil.wichtig}` : ''}`} style={senkrecht ? { left: SAUM + lagen[i]! } : { top: SAUM + lagen[i]! }} title={h.name}>
                {h.name}
              </span>
            ))}
          </div>
          <div className={`${stil.leiste} ${senkrecht ? stil.seitlich : stil.oben}`} style={senkrecht ? { width: leiste.stunden, height: flaecheHoehe } : { height: leiste.stunden, width: flaecheBreite }}>
            {stunden.map((s) => (
              <span key={s.t} className={s.tag ? `${stil.uhr} ${stil.uhrTag}` : stil.uhr} style={senkrecht ? { top: (s.t - t0) * px } : { left: (s.t - t0) * px }}>
                {s.text}
              </span>
            ))}
          </div>
          <div className={stil.ecke} style={senkrecht ? { width: leiste.stunden, height: leiste.namen } : { width: leiste.namen, height: leiste.stunden }}>
            {/* Der Tag, der gerade zu sehen ist: fortlaufend der an der Anfangskante, sonst das gewählte Datum. */}
            {datumImEck && <span className={stil.eckTag}>{tagKurz(datumImEck)}</span>}
          </div>
        </div>
      </div>
    </div>
  );
}
