import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import type { Abfahrtstafel, TafelFahrt } from '@kursbuch/shared';
import { linienStil } from '../farben';
import { formatZeit } from '../zeit';
import { Kennzeichen } from './Kennzeichen';
import stil from './Belegung.module.css';

/**
 * Maßstäbe in Pixeln je Minute; die größte Stufe zeigt ein Raster von einer Sekunde. Bei jeder Stufe liegen die
 * Rasterlinien auf ganzen Pixeln, sonst liefe das gekachelte Raster aus dem Tritt.
 */
export const BELEGUNG_STUFEN = [1, 2, 4, 8, 12, 30, 60, 120, 240];
export const BELEGUNG_NORMAL = 2;

const SCHRITTE = [1, 5, 10, 30, 60, 300, 600, 1800, 3600];
/** Kleinster Abstand zweier Rasterlinien in Pixeln. */
const RASTER_MINDEST = 4;
/** Der feinste Schritt (Sekunden), dessen Linien bei diesem Maßstab mindestens `mindest` Pixel auseinanderliegen. */
function schritt(pixelJeSekunde: number, mindest: number): number {
  return SCHRITTE.find((s) => s * pixelJeSekunde >= mindest) ?? 3600;
}
/** Abstand der feinsten Rasterlinien bei diesem Maßstab, in Sekunden. */
export const rasterSchritt = (pixelJeMinute: number) => schritt(pixelJeMinute / 60, RASTER_MINDEST);

/** Uhrzeit, mit Sekunden nur, wo sie nicht null sind (oder `immer`). */
function zeitGenau(sekunden: number, immer = false): string {
  const s = Math.round(sekunden) % 60;
  return s === 0 && !immer ? formatZeit(sekunden) : `${formatZeit(sekunden)}:${String(s).padStart(2, '0')}`;
}

function dauer(sekunden: number): string {
  if (sekunden < 60) return `${sekunden} s`;
  const s = sekunden % 60;
  return s === 0 ? `${sekunden / 60} min` : `${Math.floor(sekunden / 60)}:${String(s).padStart(2, '0')} min`;
}

/**
 * Ein Stück Belegung. `halt`: von der Ankunft bis zur Abfahrt. `endet` und `beginnt`: nur eine Zeit bekannt, eine
 * auslaufende Marke. `wendeAn` und `wendeAb`: die beiden Hälften einer Wende, je in der Farbe ihrer Fahrt.
 */
interface Balken {
  fahrt: TafelFahrt;
  art: 'halt' | 'endet' | 'beginnt' | 'wendeAn' | 'wendeAb';
  /** Die andere Fahrt der Wende. */
  partner?: TafelFahrt;
  /** Lage längs der Zeit in Pixeln ab dem Anfang des Felds. */
  a: number;
  laenge: number;
  /** Lage quer dazu: Anfang und Breite der Bahn im Feld. */
  q: number;
  breite: number;
}

interface Props {
  tafel: Abfahrtstafel;
  /** Gezeigte Fahrten (Auswahl der Kategorien); die Steige wählt `steige`. */
  sichtbar: (f: TafelFahrt) => boolean;
  /** Gezeigte Steige in ihrer Reihenfolge; leer steht für „ohne Steigangabe“. */
  steige: string[];
  zeitachse: 'senkrecht' | 'waagrecht';
  pixelJeMinute: number;
  /** Beim Öffnen zu dieser Uhrzeit schieben (Sekunden) oder null: zum Anfang. */
  startZeit: number | null;
  onFahrt: (f: TafelFahrt) => void;
}

/** Länge der Marke einer Fahrt, die hier nur ankommt oder nur abfährt. */
const MARKE = 12;
const HALT_MINDEST = 4;
/** Freier Rand vor der ersten und nach der letzten Stunde. */
const SAUM = 12;
/** Senkrecht: Breite einer Spur und kleinste Breite einer Bahn darin; waagrecht die Höhen. */
const SPUR = { senkrecht: 76, waagrecht: 34 };
const BAHN = { senkrecht: 30, waagrecht: 18 };
/** Leisten: quer zur Zeit die Steige, längs die Uhrzeiten. */
const LEISTE = { senkrecht: { steige: 30, zeiten: 58 }, waagrecht: { steige: 84, zeiten: 26 } };

/**
 * Gleisbelegung einer Station: je Steig eine Spur, die Zeit läuft nach unten oder nach rechts. Jede Fahrt ist ein
 * Balken in der Farbe ihrer Linie von der Ankunft bis zur Abfahrt; gleichzeitige Fahrten an einem Steig liegen
 * nebeneinander. Gezeichnet wird nur der sichtbare Ausschnitt.
 */
export function Belegung({ tafel, sichtbar, steige, zeitachse, pixelJeMinute, startZeit, onFahrt }: Props) {
  const senkrecht = zeitachse === 'senkrecht';
  const px = pixelJeMinute / 60;

  const { balken, spuren, quer, t0, t1 } = useMemo(() => {
    const spurVon = new Map(steige.map((s, i) => [s, i]));
    const dabei = (f: TafelFahrt) => spurVon.has(f.steig ?? '') && sichtbar(f);
    const zeiten = tafel.fahrten.filter(dabei).flatMap((f) => [f.an, f.ab].filter((z): z is number => z !== null));
    const t0 = zeiten.length ? Math.floor(Math.min(...zeiten) / 3600) * 3600 : 0;
    const t1 = zeiten.length ? Math.max(t0 + 3600, Math.ceil(Math.max(...zeiten) / 3600) * 3600) : 3600;
    const ort = (t: number) => SAUM + (t - t0) * px;

    // Einheiten: ein Halt, eine Marke oder beide Hälften einer Wende; sie teilen sich eine Bahn.
    const inWende = new Set<number>();
    const einheiten: { spur: number; teile: Omit<Balken, 'q' | 'breite'>[] }[] = [];
    for (const [e, b] of tafel.wenden) {
      const ende = tafel.fahrten[e]!;
      const beginn = tafel.fahrten[b]!;
      if (!dabei(ende) || !dabei(beginn)) continue;
      inWende.add(e).add(b);
      const a = ort(ende.an!);
      const mitte = Math.max(a + HALT_MINDEST, ort((ende.an! + beginn.ab!) / 2));
      const schluss = Math.max(mitte + HALT_MINDEST, ort(beginn.ab!));
      einheiten.push({
        spur: spurVon.get(ende.steig ?? '')!,
        teile: [
          { fahrt: ende, partner: beginn, art: 'wendeAn', a, laenge: mitte - a },
          { fahrt: beginn, partner: ende, art: 'wendeAb', a: mitte, laenge: schluss - mitte },
        ],
      });
    }
    tafel.fahrten.forEach((f, i) => {
      if (inWende.has(i) || !dabei(f)) return;
      const spur = spurVon.get(f.steig ?? '')!;
      if (f.an !== null && f.ab !== null) einheiten.push({ spur, teile: [{ fahrt: f, art: 'halt', a: ort(f.an), laenge: Math.max(HALT_MINDEST, (f.ab - f.an) * px) }] });
      else if (f.an !== null) einheiten.push({ spur, teile: [{ fahrt: f, art: 'endet', a: ort(f.an), laenge: MARKE }] });
      else einheiten.push({ spur, teile: [{ fahrt: f, art: 'beginnt', a: ort(f.ab!) - MARKE, laenge: MARKE }] });
    });

    // Bahnen je Spur: Jede Einheit nimmt die erste Bahn, die an ihrem Anfang frei ist.
    const anfang = (x: (typeof einheiten)[number]) => x.teile[0]!.a;
    const schluss = (x: (typeof einheiten)[number]) => x.teile.at(-1)!.a + x.teile.at(-1)!.laenge;
    einheiten.sort((x, y) => anfang(x) - anfang(y));
    const frei: number[][] = steige.map(() => []);
    const bahnVon = einheiten.map((x) => {
      const bahnen = frei[x.spur]!;
      let bahn = bahnen.findIndex((bis) => bis <= anfang(x));
      if (bahn < 0) bahn = bahnen.length;
      bahnen[bahn] = schluss(x) + 1;
      return bahn;
    });
    const achse = senkrecht ? 'senkrecht' : 'waagrecht';
    let lage = 0;
    const spuren = steige.map((name, i) => {
      const bahnen = Math.max(1, frei[i]!.length);
      const breite = Math.max(SPUR[achse], bahnen * BAHN[achse]);
      const spur = { name, q: lage, breite, bahnen };
      lage += breite;
      return spur;
    });
    const balken: Balken[] = einheiten.flatMap((x, i) => {
      const spur = spuren[x.spur]!;
      const breite = (spur.breite - 4) / spur.bahnen;
      return x.teile.map((t) => ({ ...t, q: spur.q + 2 + bahnVon[i]! * breite, breite: breite - 1 }));
    });
    return { balken, spuren, quer: lage, t0, t1 };
  }, [tafel, sichtbar, steige, senkrecht, px]);

  const laenge = (t1 - t0) * px + 2 * SAUM;
  const fein = schritt(px, RASTER_MINDEST);
  const beschriftet = schritt(px, senkrecht ? 22 : 58);

  // Ausschnitt längs der Zeit in Pixeln; ohne messbaren Rahmen alles.
  const rahmen = useRef<HTMLDivElement>(null);
  const [fenster, setFenster] = useState<[number, number]>([0, Infinity]);
  /** Uhrzeit an der Anfangskante des Ausschnitts: Sie bleibt stehen, wenn Maßstab oder Achse wechseln. */
  const anker = useRef<number | null>(startZeit);
  const messe = () => {
    const el = rahmen.current;
    if (!el) return;
    const sicht = senkrecht ? el.clientHeight : el.clientWidth;
    const lauf = senkrecht ? el.scrollTop : el.scrollLeft;
    const von = sicht ? Math.floor((lauf - 800) / 400) * 400 : 0;
    const bis = sicht ? von + sicht + 2000 : Infinity;
    setFenster((alt) => (alt[0] === von && alt[1] === bis ? alt : [von, bis]));
  };
  useLayoutEffect(() => {
    const el = rahmen.current;
    if (!el) return;
    const ziel = anker.current === null ? 0 : Math.max(0, (anker.current - t0) * px);
    el.scrollTo?.(senkrecht ? { top: ziel, left: 0 } : { left: ziel, top: 0 });
    messe();
    // Nur Maßstab, Achse und Zeitspanne verschieben den Ausschnitt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [px, senkrecht, t0]);
  useEffect(() => {
    const el = rahmen.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const beobachter = new ResizeObserver(messe);
    beobachter.observe(el);
    return () => beobachter.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [senkrecht]);
  const beimSchieben = () => {
    const el = rahmen.current!;
    anker.current = t0 + (senkrecht ? el.scrollTop : el.scrollLeft) / px;
    messe();
  };

  // Tooltip: Welcher Balken unter dem Zeiger liegt, ist Zustand; die Lage folgt dem Zeiger ohne neues Zeichnen.
  const [unterZeiger, setUnterZeiger] = useState<number | null>(null);
  const tipp = useRef<HTMLDivElement>(null);
  const zeiger = useRef({ x: 0, y: 0 });
  const legeTipp = () => {
    const el = tipp.current;
    if (!el) return;
    const { x, y } = zeiger.current;
    el.style.left = `${Math.max(4, Math.min(x + 14, window.innerWidth - el.offsetWidth - 4))}px`;
    el.style.top = `${y + 18 + el.offsetHeight > window.innerHeight ? y - el.offsetHeight - 10 : y + 18}px`;
  };
  useLayoutEffect(legeTipp);
  const beimZeigen = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    const nr = (e.target as HTMLElement).closest<HTMLElement>('[data-nr]')?.dataset.nr;
    zeiger.current = { x: e.clientX, y: e.clientY };
    setUnterZeiger(nr === undefined ? null : Number(nr));
    legeTipp();
  };

  const lage = (a: number, l: number, q: number, b: number): CSSProperties => (senkrecht ? { top: a, height: l, left: q, width: b } : { left: a, width: l, top: q, height: b });
  const linieVon = (f: TafelFahrt) => tafel.linien[f.linieNr]!;
  const nameVon = (f: TafelFahrt) => `${linieVon(f).name}${f.zugnummer ? ` ${f.zugnummer}` : ''}`;

  const gezeichnet = useMemo(
    () =>
      balken.map((b, nr) => {
        if (b.a + b.laenge < fenster[0] || b.a > fenster[1]) return null;
        const l = linieVon(b.fahrt);
        const f = b.fahrt;
        const zeiten = [f.an !== null && `an ${zeitGenau(f.an)}`, f.ab !== null && `ab ${zeitGenau(f.ab)}`].filter(Boolean).join(', ');
        return (
          <button
            key={nr}
            type="button"
            className={stil.balken}
            data-fahrt={f.id}
            data-nr={nr}
            data-art={b.art}
            style={{ ...linienStil(l.farbe, l.textfarbe, l.verkehrsmittel), ...lage(b.a, b.laenge, b.q, b.breite) }}
            aria-haspopup="dialog"
            aria-label={`Fahrt ${nameVon(f)}, ${f.steig ? `Steig ${f.steig}, ` : ''}${zeiten}, Einzelheiten`}
            onClick={() => onFahrt(f)}
          >
            {(b.art === 'halt' || b.art.startsWith('wende')) && b.laenge >= (senkrecht ? 13 : 22) && <span>{l.name}</span>}
          </button>
        );
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [balken, fenster, senkrecht, onFahrt],
  );

  const marken = useMemo(() => {
    const von = Math.max(t0, Math.ceil((t0 + (fenster[0] - SAUM) / px) / beschriftet) * beschriftet);
    const bis = Math.min(t1, t0 + (fenster[1] - SAUM) / px);
    const liste: number[] = [];
    for (let t = von; t <= bis; t += beschriftet) liste.push(t);
    return liste;
  }, [t0, t1, px, beschriftet, fenster]);

  // Raster als gekachelter Hintergrund: fein, an den beschrifteten Zeiten kräftiger, zur vollen Stunde am kräftigsten.
  const lagen = [
    { sekunden: 3600, farbe: 'var(--raster-stunde)' },
    ...(beschriftet < 3600 ? [{ sekunden: beschriftet, farbe: 'var(--raster-marke)' }] : []),
    ...(fein < beschriftet ? [{ sekunden: fein, farbe: 'var(--raster-fein)' }] : []),
  ];
  const raster: CSSProperties = {
    backgroundImage: lagen.map((l) => `linear-gradient(${senkrecht ? 'to bottom' : 'to right'}, ${l.farbe} 0, ${l.farbe} 1px, transparent 1px)`).join(', '),
    backgroundSize: lagen.map((l) => (senkrecht ? `100% ${l.sekunden * px}px` : `${l.sekunden * px}px 100%`)).join(', '),
    backgroundPosition: senkrecht ? `0 ${SAUM}px` : `${SAUM}px 0`,
  };

  const mass = LEISTE[senkrecht ? 'senkrecht' : 'waagrecht'];
  const gitter: CSSProperties = senkrecht
    ? { gridTemplateColumns: `${mass.zeiten}px ${quer}px`, gridTemplateRows: `${mass.steige}px ${laenge}px` }
    : { gridTemplateColumns: `${mass.steige}px ${laenge}px`, gridTemplateRows: `${mass.zeiten}px ${quer}px` };
  const b = unterZeiger === null ? undefined : balken[unterZeiger];

  return (
    <div className={stil.rahmen} ref={rahmen} onScroll={beimSchieben} role="group" aria-label="Belegung der Steige">
      <div className={stil.flaeche} data-achse={zeitachse} style={gitter}>
        <div className={stil.ecke} />
        <div className={stil.steige}>
          {spuren.map((s) => (
            <div key={s.name} className={stil.steig} data-steig={s.name} style={senkrecht ? { left: s.q, width: s.breite } : { top: s.q, height: s.breite }}>
              {s.name === '' ? 'ohne' : s.name}
            </div>
          ))}
        </div>
        <div className={stil.zeiten} aria-hidden="true">
          {marken.map((t) => (
            <span key={t} className={t % 3600 === 0 ? stil.stunde : undefined} style={senkrecht ? { top: SAUM + (t - t0) * px } : { left: SAUM + (t - t0) * px }}>
              {zeitGenau(t, beschriftet < 60)}
            </span>
          ))}
        </div>
        <div
          className={stil.feld}
          style={raster}
          onPointerMove={beimZeigen}
          onPointerLeave={() => setUnterZeiger(null)}
        >
          {spuren.slice(1).map((s) => (
            <div key={s.name} className={stil.trenner} style={senkrecht ? { left: s.q } : { top: s.q }} />
          ))}
          {gezeichnet}
        </div>
      </div>
      {b && (
        <div className={stil.tipp} ref={tipp} role="tooltip">
          <div className={stil.tippKopf}>
            <Kennzeichen {...linieVon(b.fahrt)} klein />
            {b.fahrt.zugnummer && <span>{b.fahrt.zugnummer}</span>}
            {b.fahrt.steig && <span className={stil.tippSteig}>Steig {b.fahrt.steig}</span>}
          </div>
          {b.fahrt.an !== null && (
            <div>
              an <strong>{zeitGenau(b.fahrt.an)}</strong> von {b.fahrt.von}
            </div>
          )}
          {b.fahrt.ab !== null && (
            <div>
              ab <strong>{zeitGenau(b.fahrt.ab)}</strong> nach {b.fahrt.nach}
            </div>
          )}
          {b.art === 'halt' && <div className={stil.leise}>Standzeit {dauer(b.fahrt.ab! - b.fahrt.an!)}</div>}
          {b.art === 'endet' && <div className={stil.leise}>Endet hier; wie lange der Steig belegt bleibt, nennt der Fahrplan nicht.</div>}
          {b.art === 'beginnt' && <div className={stil.leise}>Beginnt hier; seit wann der Steig belegt ist, nennt der Fahrplan nicht.</div>}
          {b.art === 'wendeAn' && (
            <div className={stil.leise}>
              Wende {dauer(b.partner!.ab! - b.fahrt.an!)}, weiter als {nameVon(b.partner!)} nach {b.partner!.nach}, ab {zeitGenau(b.partner!.ab!)}
            </div>
          )}
          {b.art === 'wendeAb' && (
            <div className={stil.leise}>
              Wende {dauer(b.fahrt.ab! - b.partner!.an!)}, kommt als {nameVon(b.partner!)} von {b.partner!.von}, an {zeitGenau(b.partner!.an!)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
