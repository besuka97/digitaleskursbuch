import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { EditorHalt } from '@kursbuch/shared';
import { ladeLinien } from '../api';
import { Auswahl, type Option } from './Auswahl';
import { ladeAuskunft, ladeVorlage, sucheHalte } from './editorApi';
import type { EditorKontext } from './kontext';
import {
  abschnitte, AM_ANFANG, dupliziere, entferneHalt, fuegeAbschnittEin, fuegeHaltEin, fuegeHaltHinzu, fuegeZeilenEin, haltfolge, loescheAbschnitt, loescheMehrere,
  setzeAbschnitt, setzeGrundsteig, setzeGruppenStand, setzeHalt, setzeModus, setzeSortierung, setzeTrennlinie, setzeZeilenname, teileAbschnitt, verbindeAbschnitte,
  verschiebeAbschnitt, verschiebeMehrere, verschiebeUm, type EditorZeile, type GruppenStand, type HaltModus, type Roh,
} from './modell';
import { Teilstueck, type Haltfolge } from './Teilstueck';
import { zielStelle, type AbschnittLage } from './ziehen';
import stil from './Editor.module.css';
import { HandbuchLink } from '../handbuch/HandbuchLink';

const MODI: { modus: HaltModus; name: string }[] = [
  { modus: 'beide', name: 'eine Zeile' },
  { modus: 'an', name: 'nur Ankunft' },
  { modus: 'ab', name: 'nur Abfahrt' },
  { modus: 'getrennt', name: 'An und Ab getrennt' },
];

const EIGENSCHAFTEN: Record<string, string> = {
  TRAIN_NUMBER: 'Zugnummer', TRAIN_CATEGORY: 'Zuggattung', TRAIN_NAME: 'Zugname', LINE_NUMBER: 'Liniennummer', OPERATING_DAYS: 'Verkehrstage',
  VEHICLES: 'Fahrzeuge', NOTES: 'Bemerkungen', COMES_FROM: 'kommt von', CONTINUES_TO: 'weiter nach',
};

const buchstabe = (nr: number) => String.fromCharCode(64 + nr);
/** Ein Klick auf den Gruppenknopf schaltet weiter: aus → nötig („A“) → Ausschluss („−A“) → aus. */
const NAECHSTER_STAND: Record<GruppenStand, GruppenStand> = { aus: 'noetig', noetig: 'ausschluss', ausschluss: 'aus' };
const standIn = (z: { gruppen: number[]; ausschluss: number[] }, nr: number): GruppenStand => (z.ausschluss.includes(nr) ? 'ausschluss' : z.gruppen.includes(nr) ? 'noetig' : 'aus');
const gruppenName = (nr: number, stand: GruppenStand) => `${stand === 'ausschluss' ? '−' : ''}${buchstabe(nr)}`;

/** Ein Treffer der Haltsuche steht für den ganzen Bahnhof, bei mehreren Steigen zusätzlich für jeden Steig. */
export interface HaltWahl {
  ref: string;
  name: string;
  steig: string | null;
}
export function haltOptionen(h: EditorHalt): Option<HaltWahl>[] {
  const zusatz = h.linien.length > 0 ? ` (${h.linien.join(', ')})` : '';
  const ganz: Option<HaltWahl> = {
    schluessel: h.ref,
    name: `${h.name}${zusatz}`,
    wert: { ref: h.ref, name: h.name, steig: null },
    inhalt: (
      <>
        {h.name} {h.linien.length > 0 && <span className={stil.leise}>{h.linien.join(', ')}</span>}
      </>
    ),
  };
  return [
    ganz,
    ...h.steige.map((s, i) => {
      // Bezeichnung aus dem Feed, sonst laufende Nummer
      const steig = s.steig || String(i + 1);
      return {
        schluessel: s.ref,
        name: `${h.name}, nur Steig ${steig}`,
        wert: { ref: s.ref, name: h.name, steig: s.name },
        inhalt: <span className={stil.unterpunkt}>nur Steig {steig}{s.name !== h.name ? ` (${s.name})` : ''}</span>,
      };
    }),
  ];
}

/** Die nächste Fläche über `el`, die sich senkrecht rollen lässt; sonst das Fenster. */
function rollflaeche(el: HTMLElement | null): { oben: number; unten: number; rolle: (um: number) => void } {
  for (let e = el?.parentElement; e; e = e.parentElement) {
    const art = getComputedStyle(e).overflowY;
    if ((art === 'auto' || art === 'scroll') && e.scrollHeight > e.clientHeight) {
      const r = e.getBoundingClientRect();
      const flaeche = e;
      return { oben: r.top, unten: r.bottom, rolle: (um) => flaeche.scrollBy(0, um) };
    }
  }
  return { oben: 0, unten: window.innerHeight, rolle: (um) => window.scrollBy(0, um) };
}

/** Die Abschnitte der Vorlage mit ihren Zeilen. */
export function Zeilenliste({ k }: { k: EditorKontext }) {
  const alle = abschnitte(k.vorlage);
  /** Stelle, an der der nächste Halt landet (statt am Ende seines Abschnitts): unter `nach` oder `AM_ANFANG`. */
  const [einfuegen, setEinfuegen] = useState<{ abschnitt: number; nach: string } | null>(null);
  /** Eintrag, dessen Halt gerade ersetzt wird. */
  const [ersetzen, setErsetzen] = useState<string | null>(null);
  /** Markierte Zeilen: Sie werden gemeinsam gezogen, gelöscht und eingestellt. */
  const [markiert, setMarkiert] = useState<string[]>([]);
  /** Zuletzt einzeln markierte Zeile: von ihr aus markiert Umschalt-Klick einen Bereich. */
  const anker = useRef<string | null>(null);
  /** Laufendes Ziehen: die gezogenen Zeilen und die Stelle, an der sie beim Loslassen landen. */
  const [zug, setZug] = useState<{ schluessel: string[]; ziel: { abschnitt: number; index: number } | null } | null>(null);
  const zugJetzt = useRef(zug);
  zugJetzt.current = zug;
  const start = useRef<{ x: number; y: number; schluessel: string } | null>(null);
  const zeigerY = useRef(0);
  /** Hinweis an der Stelle des zuletzt Gelöschten; gilt, solange die Vorlage seither unverändert ist. */
  const [geloescht, setGeloescht] = useState<{ text: string; abschnitt: string | null; index: number; stand: Roh } | null>(null);
  /** Tabelle, aus deren Haltfolge gerade ein Stück gewählt wird. */
  const [uebernahme, setUebernahme] = useState<{ abschnitt: number; quelle: unknown; folge: Haltfolge } | null>(null);
  /** Nach dem Verschieben bekommt dasselbe Element den Fokus zurück: Das Umhängen im Dokument nimmt ihn sonst weg. */
  const fokusAuf = useRef<{ schluessel: string; art: 'griff' | 'name' } | null>(null);
  const liste = useRef<HTMLDivElement | null>(null);
  const suchfelder = useRef(new Map<number, HTMLInputElement>());
  /** Der neueste Stand, für Schritte, die erst nach einer Wartezeit ändern. */
  const neueste = useRef(k.vorlage);
  neueste.current = k.vorlage;

  useEffect(() => {
    if (!fokusAuf.current) return;
    const { schluessel, art } = fokusAuf.current;
    [...(liste.current?.querySelectorAll<HTMLElement>(`[data-${art}]`) ?? [])].find((g) => g.dataset[art] === schluessel)?.focus();
    fokusAuf.current = null;
  });

  const reihenfolge = alle.flatMap((a) => a.zeilen.map((z) => z.schluessel));
  const markierte = reihenfolge.filter((s) => markiert.includes(s));
  const halte = new Map(alle.flatMap((a) => a.zeilen.flatMap((z) => (z.art === 'halt' ? [[z.schluessel, z] as const] : []))));
  const markierteHalte = markierte.filter((s) => halte.has(s));
  const letzterHalt = [...alle.flatMap((a) => a.zeilen)].reverse().find((z) => z.art === 'halt');
  const sucheHalt = async (text: string, signal: AbortSignal, nahe?: string) => (await sucheHalte(text, nahe, signal)).flatMap(haltOptionen);
  const merke = (h: HaltWahl) => k.merkeName(h.ref, { name: h.name, steig: h.steig, unbekannt: false });

  const markiere = (schluessel: string, bereich: boolean) => {
    const von = anker.current === null ? -1 : reihenfolge.indexOf(anker.current);
    if (bereich && von >= 0) {
      const bis = reihenfolge.indexOf(schluessel);
      const dazu = reihenfolge.slice(Math.min(von, bis), Math.max(von, bis) + 1);
      setMarkiert([...new Set([...markierte, ...dazu])]);
      return;
    }
    anker.current = schluessel;
    setMarkiert(markierte.includes(schluessel) ? markierte.filter((s) => s !== schluessel) : [...markierte, schluessel]);
  };

  const schiebe = (schluessel: string, richtung: -1 | 1, art: 'griff' | 'name' = 'griff') => {
    fokusAuf.current = { schluessel, art };
    k.aendere(verschiebeUm(k.vorlage, schluessel, richtung));
  };
  const nameVon = (z: EditorZeile): string => (z.art === 'halt' ? (k.namen.get(z.stopRef)?.name ?? '') : `Eigenschaftszeile ${EIGENSCHAFTEN[z.typ] ?? z.typ}`);
  const gezeigterName = (z: EditorZeile): string => (z.art === 'halt' && z.name) || nameVon(z);
  const hoechsteGruppe = Math.max(0, ...alle.flatMap((a) => a.zeilen.flatMap((z) => (z.art === 'halt' ? [...z.gruppen, ...z.ausschluss] : []))));
  const gruppenZurWahl = Array.from({ length: Math.min(hoechsteGruppe + 1, 26) }, (_, i) => i + 1);

  /** Löscht ohne Rückfrage; an der Stelle bleibt ein Hinweis, der das Löschen zurücknimmt. */
  const entferne = (schluessel: string[]) => {
    if (schluessel.length === 0) return;
    const erster = schluessel[0]!;
    const ai = alle.findIndex((a) => a.zeilen.some((z) => z.schluessel === erster));
    if (ai < 0) return;
    const zi = alle[ai]!.zeilen.findIndex((z) => z.schluessel === erster);
    const neu = loescheMehrere(k.vorlage, schluessel);
    const text = schluessel.length === 1 ? `„${gezeigterName(alle[ai]!.zeilen[zi]!) || 'Zeile'}“ gelöscht.` : `${schluessel.length} Zeilen gelöscht.`;
    // Der Fokus geht auf die Zeile, die nachrückt.
    const danach = reihenfolge.slice(reihenfolge.indexOf(erster)).find((s) => !schluessel.includes(s)) ?? reihenfolge.filter((s) => !schluessel.includes(s)).at(-1);
    if (danach && liste.current?.contains(document.activeElement)) fokusAuf.current = { schluessel: danach, art: 'name' };
    k.aendere(neu);
    setGeloescht({ text, abschnitt: alle[ai]!.id, index: zi, stand: neu });
  };
  const hinweis = geloescht && geloescht.stand === k.vorlage ? geloescht : null;
  const hinweisZeile = hinweis && (
    <li key="geloescht" className={stil.geloescht} role="status">
      {hinweis.text}{' '}
      <button type="button" className={stil.textknopf} onClick={k.rueckgaengig}>
        Rückgängig
      </button>
    </li>
  );

  const setzeStelle = (abschnitt: number, nach: string) => {
    setEinfuegen({ abschnitt, nach });
    suchfelder.current.get(abschnitt)?.focus();
  };

  // ---- Ziehen: mit Maus, Finger oder Stift am Griff ----
  const lagen = (): AbschnittLage[] =>
    [...(liste.current?.querySelectorAll<HTMLElement>('[data-abschnitt]') ?? [])].map((f) => {
      const r = f.getBoundingClientRect();
      return {
        oben: r.top,
        unten: r.bottom,
        zeilen: [...f.querySelectorAll<HTMLElement>('li[data-zeile]')].map((li) => {
          const z = li.getBoundingClientRect();
          return { oben: z.top, unten: z.bottom };
        }),
      };
    });
  const ziehe = (e: PointerEvent) => {
    const s = start.current;
    if (!s) return;
    if (!zugJetzt.current && Math.hypot(e.clientX - s.x, e.clientY - s.y) < 6) return;
    zeigerY.current = e.clientY;
    setZug({ schluessel: markierte.includes(s.schluessel) ? markierte : [s.schluessel], ziel: zielStelle(e.clientY, lagen()) });
  };
  const beendeZug = (uebernehmen: boolean) => {
    const z = zugJetzt.current;
    const s = start.current;
    start.current = null;
    if (!z) return;
    setZug(null);
    if (!uebernehmen || !z.ziel || !s) return;
    const neu = verschiebeMehrere(k.vorlage, z.schluessel, z.ziel);
    // Fällt alles an seinen alten Platz, ist das kein Schritt.
    const folge = (v: Roh) => abschnitte(v).map((a) => a.zeilen.map((x) => x.schluessel).join(' ')).join('|');
    if (folge(neu) === folge(k.vorlage)) return;
    fokusAuf.current = { schluessel: s.schluessel, art: 'griff' };
    k.aendere(neu);
  };
  const zieht = zug !== null;
  useEffect(() => {
    if (!zieht) return;
    // Nahe am Rand der Rollfläche wandert sie mit, auch wenn der Zeiger stillsteht.
    const takt = setInterval(() => {
      const f = rollflaeche(liste.current);
      const y = zeigerY.current;
      const um = y < f.oben + 60 ? -16 : y > f.unten - 60 ? 16 : 0;
      if (um === 0) return;
      f.rolle(um);
      setZug((z) => z && { ...z, ziel: zielStelle(y, lagen()) });
    }, 40);
    return () => clearInterval(takt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zieht]);
  const marke = <li key="marke" className={stil.einfuegemarke} aria-hidden="true" />;

  const tasten = (e: KeyboardEvent, z: EditorZeile) => {
    const ziel = e.target as HTMLElement;
    // Der Griff verschiebt selbst; in Feldern gehören die Tasten dem Feld.
    if (ziel.dataset.griff !== undefined) return;
    const imFeld = ziel.closest('input, select, textarea') !== null;
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      schiebe(z.schluessel, e.key === 'ArrowUp' ? -1 : 1, 'name');
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      k.aendere(dupliziere(k.vorlage, z.schluessel));
    } else if (e.key === 'Delete' && !imFeld) {
      e.preventDefault();
      entferne([z.schluessel]);
    }
  };

  return (
    <div ref={liste}>
      {hinweis && !alle.some((a) => a.id === hinweis.abschnitt) && <ul className={stil.zeilen}>{hinweisZeile}</ul>}
      {markierte.length > 0 && (
        <div className={stil.auswahlleiste} role="toolbar" aria-label="Markierte Zeilen">
          <strong>
            {markierte.length} {markierte.length === 1 ? 'Zeile' : 'Zeilen'} markiert
          </strong>
          <select
            className={stil.modus}
            aria-label="Zeiten der markierten Zeilen"
            value=""
            disabled={markierteHalte.length === 0}
            onChange={(e) => {
              const modus = e.target.value as HaltModus | '';
              if (modus) k.aendere(markierteHalte.reduce((v, s) => setzeModus(v, s, modus), k.vorlage));
            }}
          >
            <option value="">Zeiten setzen …</option>
            {MODI.map((m) => (
              <option key={m.modus} value={m.modus}>
                {m.name}
              </option>
            ))}
          </select>
          <span className={stil.gruppen} role="group" aria-label="Bedienungsgruppen der markierten Zeilen">
            {markierteHalte.length > 0 &&
              gruppenZurWahl.map((nr) => {
                // Gemeinsamer Stand der markierten Zeilen; sind sie sich nicht einig, gilt die Gruppe als aus.
                const erster = standIn(halte.get(markierteHalte[0]!)!, nr);
                const stand = markierteHalte.every((s) => standIn(halte.get(s)!, nr) === erster) ? erster : 'aus';
                return (
                  <button
                    key={nr}
                    type="button"
                    aria-pressed={stand !== 'aus'}
                    data-ausschluss={stand === 'ausschluss' || undefined}
                    aria-label={`Gruppe ${gruppenName(nr, stand)} für die markierten Zeilen`}
                    onClick={() => k.aendere(markierteHalte.reduce((v, s) => setzeGruppenStand(v, halte.get(s)!, nr, NAECHSTER_STAND[stand]), k.vorlage))}
                  >
                    {gruppenName(nr, stand)}
                  </button>
                );
              })}
          </span>
          <button type="button" className={stil.textknopf} onClick={() => entferne(markierte)}>
            Markierte löschen
          </button>
          <button type="button" className={stil.textknopf} onClick={() => setMarkiert([])}>
            Auswahl aufheben
          </button>
        </div>
      )}
      {alle.map((a, ai) => (
        <fieldset key={a.id} className={stil.gruppe} data-abschnitt data-zielabschnitt={zug?.ziel?.abschnitt === ai || undefined}>
          <legend>
            Abschnitt {alle.length > 1 ? ai + 1 : ''}
            {ai === 0 && <HandbuchLink kapitel="zeilen" />}
          </legend>
          <div className={stil.abschnittKopf}>
            <label className={stil.feld}>
              <span>Name</span>
              <input type="text" value={a.name} onChange={(e) => k.aendere(setzeAbschnitt(k.vorlage, ai, { name: e.target.value }), `abschnitt-${a.id}`)} />
            </label>
            <label className={stil.feld}>
              <span>Einrückung</span>
              <select value={a.einrueckung} onChange={(e) => k.aendere(setzeAbschnitt(k.vorlage, ai, { indentationLevel: Number(e.target.value) }))}>
                {[0, 1, 2, 3].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            {alle.length > 1 && (
              <span className={stil.knopfzeile}>
                <button type="button" className={stil.textknopf} disabled={ai === 0} aria-label={`Abschnitt ${ai + 1} nach oben`} onClick={() => k.aendere(verschiebeAbschnitt(k.vorlage, ai, -1))}>
                  ▲
                </button>
                <button type="button" className={stil.textknopf} disabled={ai === alle.length - 1} aria-label={`Abschnitt ${ai + 1} nach unten`} onClick={() => k.aendere(verschiebeAbschnitt(k.vorlage, ai, 1))}>
                  ▼
                </button>
                {ai < alle.length - 1 && (
                  <button type="button" className={stil.textknopf} aria-label={`Abschnitt ${ai + 1} mit dem nächsten verbinden`} onClick={() => k.aendere(verbindeAbschnitte(k.vorlage, ai))}>
                    Mit nächstem verbinden
                  </button>
                )}
                <button
                  type="button"
                  className={stil.textknopf}
                  aria-label={`Abschnitt ${ai + 1} löschen`}
                  onClick={() => {
                    const neu = loescheAbschnitt(k.vorlage, ai);
                    k.aendere(neu);
                    setGeloescht({ text: `Abschnitt „${a.name || ai + 1}“ mit ${a.zeilen.length} Zeilen gelöscht.`, abschnitt: null, index: 0, stand: neu });
                  }}
                >
                  Abschnitt löschen
                </button>
              </span>
            )}
          </div>

          <ol className={stil.zeilen}>
            {a.zeilen.length > 0 && (
              <li className={stil.anfang} data-ziel={(einfuegen?.abschnitt === ai && einfuegen.nach === AM_ANFANG) || undefined}>
                <button type="button" className={stil.plus} aria-label={`Am Anfang von Abschnitt ${ai + 1} einfügen`} title="Hier einfügen" onClick={() => setzeStelle(ai, AM_ANFANG)}>
                  +
                </button>
              </li>
            )}
            {a.zeilen.flatMap((z, zi) => {
              /** Name aus dem Fahrplan; `name` ist der, den die Tabelle zeigt. */
              const bahnhof = nameVon(z);
              const name = gezeigterName(z);
              const bekannt = z.art === 'halt' ? k.namen.get(z.stopRef) : undefined;
              const info = z.art === 'halt' ? k.auskunft?.zeilen.find((x) => x.rowId === z.schluessel) : undefined;
              const haltName = (ref: string) => info?.halte.find((h) => h.ref === ref)?.name || k.namen.get(ref)?.name || 'Halt';
              const fehlt = bekannt?.unbekannt === true;
              const istMarkiert = markierte.includes(z.schluessel);
              const zeile = (
                <li
                  key={z.schluessel}
                  className={stil.zeile}
                  data-zeile={z.schluessel}
                  data-unbekannt={fehlt || undefined}
                  data-markiert={istMarkiert || undefined}
                  data-gezogen={zug?.schluessel.includes(z.schluessel) || undefined}
                  data-ziel={(einfuegen?.abschnitt === ai && einfuegen.nach === z.schluessel) || undefined}
                  onKeyDown={(e) => tasten(e, z)}
                >
                  <button
                    type="button"
                    className={stil.griff}
                    data-griff={z.schluessel}
                    aria-label={`Verschieben: ${name}`}
                    title="Ziehen oder mit den Pfeiltasten verschieben; markierte Zeilen wandern gemeinsam"
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      e.currentTarget.setPointerCapture?.(e.pointerId);
                      start.current = { x: e.clientX, y: e.clientY, schluessel: z.schluessel };
                    }}
                    onPointerMove={ziehe}
                    onPointerUp={() => beendeZug(true)}
                    onPointerCancel={() => beendeZug(false)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') beendeZug(false);
                      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                      e.preventDefault();
                      schiebe(z.schluessel, e.key === 'ArrowUp' ? -1 : 1);
                    }}
                  >
                    ⠿
                  </button>
                  <span className={stil.schieber}>
                    <button type="button" aria-label={`${name} nach oben`} onClick={() => schiebe(z.schluessel, -1)}>
                      ▲
                    </button>
                    <button type="button" aria-label={`${name} nach unten`} onClick={() => schiebe(z.schluessel, 1)}>
                      ▼
                    </button>
                  </span>
                  <button
                    type="button"
                    className={stil.haltname}
                    data-name={z.schluessel}
                    aria-pressed={istMarkiert}
                    aria-label={`Markieren: ${name}`}
                    title="Klick markiert die Zeile, Umschalt-Klick den Bereich bis hierher"
                    onClick={(e) => markiere(z.schluessel, e.shiftKey)}
                  >
                    {z.art === 'eigenschaft' ? (
                      <span>
                        {name} <span className={stil.leise}>– ohne Wirkung in dieser Anwendung</span>
                      </span>
                    ) : (
                      <>
                        <span>
                          {fehlt ? 'Halt nicht mehr im Fahrplan' : name || '…'}
                          {z.name && bahnhof && <span className={stil.leise}> ({bahnhof})</span>}
                          {bekannt?.steig && <span className={stil.leise}> (ein Steig)</span>}
                          {z.halte.length > 1 && <span className={stil.leise}> +{z.halte.length - 1}</span>}
                        </span>
                        <span className={stil.kennung}>{z.stopRef}</span>
                      </>
                    )}
                  </button>
                  {z.art === 'halt' && (
                    <>
                      <select className={stil.modus} aria-label={`Zeiten für ${name}`} title="Ankunft und Abfahrt: in einer Zeile, nur eine von beiden oder in zwei Zeilen" value={z.modus} onChange={(e) => k.aendere(setzeModus(k.vorlage, z.schluessel, e.target.value as HaltModus))}>
                        {MODI.map((m) => (
                          <option key={m.modus} value={m.modus}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                      <label className={stil.haken} title="Trennlinie unter dieser Zeile">
                        <input type="checkbox" checked={z.trennlinie} aria-label={`Trennlinie unter ${name}`} onChange={(e) => k.aendere(setzeTrennlinie(k.vorlage, z.schluessel, e.target.checked))} />
                        Linie
                      </label>
                      <span className={stil.gruppen} role="group" aria-label={`Bedienungsgruppen für ${name}`}>
                        {gruppenZurWahl.map((nr) => {
                          const stand = standIn(z, nr);
                          return (
                            <button
                              key={nr}
                              type="button"
                              aria-pressed={stand !== 'aus'}
                              data-ausschluss={stand === 'ausschluss' || undefined}
                              aria-label={`Gruppe ${gruppenName(nr, stand)}`}
                              title="Klick schaltet weiter: nötig, Ausschluss (−), aus"
                              onClick={() => k.aendere(setzeGruppenStand(k.vorlage, z, nr, NAECHSTER_STAND[stand]))}
                            >
                              {gruppenName(nr, stand)}
                            </button>
                          );
                        })}
                      </span>
                      <details className={stil.mehr}>
                        <summary aria-label={`Mehr zu ${name}`}>⋮</summary>
                        <div className={stil.mehrInhalt}>
                          <label className={stil.feld}>
                            <span>Name in der Tabelle</span>
                            <input
                              type="text"
                              value={z.name}
                              placeholder={bahnhof}
                              maxLength={80}
                              aria-label={`Name in der Tabelle für ${bahnhof}`}
                              onChange={(e) => k.aendere(setzeZeilenname(k.vorlage, z.schluessel, e.target.value), `zeilenname-${z.schluessel}`)}
                            />
                          </label>
                          <label className={stil.feld}>
                            <span>Grundsteig</span>
                            <select
                              aria-label={`Grundsteig für ${name}`}
                              title="Steht an der Zeile. Hält eine Fahrt an einem anderen Steig, steht der an der Zeit."
                              value={z.grundsteig ?? ''}
                              onChange={(e) => k.aendere(setzeGrundsteig(k.vorlage, z.schluessel, e.target.value || null))}
                            >
                              <option value="">keiner</option>
                              {(info?.steige ?? []).map((s) => (
                                <option key={s.ref} value={s.ref}>
                                  {s.name}
                                </option>
                              ))}
                              {z.grundsteig && !info?.steige.some((s) => s.ref === z.grundsteig) && <option value={z.grundsteig}>{info ? 'nicht an diesen Halten' : '…'}</option>}
                            </select>
                          </label>
                          <div className={stil.feld}>
                            <span>Halte dieser Zeile</span>
                            <ul className={stil.zeilenHalte}>
                              {z.halte.map((ref) => (
                                <li key={ref}>
                                  {haltName(ref)} <span className={stil.kennung}>{ref}</span>
                                  {z.halte.length > 1 && (
                                    <button type="button" className={stil.weg} aria-label={`${haltName(ref)} aus der Zeile nehmen`} onClick={() => k.aendere(entferneHalt(k.vorlage, z.schluessel, ref))}>
                                      ✕
                                    </button>
                                  )}
                                </li>
                              ))}
                            </ul>
                            <Auswahl
                              name={`Weiterer Halt für ${name}`}
                              platzhalter="Weiteren Halt oder Steig dazunehmen …"
                              suche={(text, signal) => sucheHalt(text, signal, z.stopRef)}
                              onWahl={(h) => {
                                merke(h);
                                k.aendere(fuegeHaltHinzu(k.vorlage, z.schluessel, h.ref));
                              }}
                            />
                          </div>
                          <label className={stil.haken}>
                            <input type="checkbox" checked={z.sortierung} onChange={(e) => k.aendere(setzeSortierung(k.vorlage, z.schluessel, e.target.checked))} />
                            zählt für die Reihenfolge der Spalten
                          </label>
                          <button type="button" className={stil.textknopf} onClick={() => setzeStelle(ai, z.schluessel)}>
                            Halt darunter einfügen
                          </button>
                          <button type="button" className={stil.textknopf} title="Strg+D" onClick={() => k.aendere(dupliziere(k.vorlage, z.schluessel))}>
                            Duplizieren
                          </button>
                          <button type="button" className={stil.textknopf} onClick={() => setErsetzen(z.schluessel)}>
                            Halt ersetzen
                          </button>
                          {zi > 0 && (
                            <button type="button" className={stil.textknopf} onClick={() => k.aendere(teileAbschnitt(k.vorlage, z.schluessel, `Abschnitt ${alle.length + 1}`))}>
                              Abschnitt hier teilen
                            </button>
                          )}
                        </div>
                      </details>
                    </>
                  )}
                  <button type="button" className={stil.weg} aria-label={`${name} löschen`} title="Zeile löschen (Entf)" onClick={() => entferne([z.schluessel])}>
                    ✕
                  </button>
                  <button type="button" className={stil.plus} aria-label={`Unter ${name} einfügen`} title="Hier einfügen" onClick={() => setzeStelle(ai, z.schluessel)}>
                    +
                  </button>
                  {ersetzen === z.schluessel && (
                    <div className={stil.ersetzen}>
                      <Auswahl
                        name={`Ersatz für ${name}`}
                        platzhalter="Neuen Halt suchen …"
                        suche={(text, signal) => sucheHalt(text, signal)}
                        onWahl={(h) => {
                          merke(h);
                          k.aendere(setzeHalt(k.vorlage, z.schluessel, h));
                          setErsetzen(null);
                        }}
                      />
                      <button type="button" className={stil.textknopf} onClick={() => setErsetzen(null)}>
                        Abbrechen
                      </button>
                    </div>
                  )}
                </li>
              );
              return [
                hinweis?.abschnitt === a.id && hinweis.index === zi && hinweisZeile,
                zug?.ziel?.abschnitt === ai && zug.ziel.index === zi && marke,
                zeile,
              ];
            })}
            {hinweis?.abschnitt === a.id && hinweis.index >= a.zeilen.length && hinweisZeile}
            {zug?.ziel?.abschnitt === ai && zug.ziel.index >= a.zeilen.length && marke}
          </ol>
          {a.zeilen.length === 0 && <p className={stil.leise}>Noch keine Halte in diesem Abschnitt. Zeilen lassen sich hierher ziehen.</p>}

          <div className={stil.zufuegen}>
            <Auswahl
              name="Halt hinzufügen"
              platzhalter={einfuegen?.abschnitt === ai ? 'Halt suchen (wird an der markierten Stelle eingefügt) …' : 'Halt suchen und hinzufügen …'}
              feldRef={(el) => {
                if (el) suchfelder.current.set(ai, el);
                else suchfelder.current.delete(ai);
              }}
              suche={(text, signal) => sucheHalt(text, signal, letzterHalt?.art === 'halt' ? letzterHalt.stopRef : undefined)}
              onWahl={(h) => {
                merke(h);
                const nach = einfuegen?.abschnitt === ai ? einfuegen.nach : null;
                const { vorlage, schluessel } = fuegeHaltEin(k.vorlage, ai, nach, h);
                k.aendere(vorlage);
                // Der nächste Halt folgt dem eben eingefügten.
                setEinfuegen(nach === null ? null : { abschnitt: ai, nach: schluessel });
              }}
            />
            <Auswahl
              name="Halte aus Tabelle übernehmen"
              platzhalter="Halte einer vorhandenen Tabelle übernehmen …"
              suche={async (text, signal) =>
                (await ladeLinien({ suche: text }, signal)).linien.flatMap((l) =>
                  l.vorlagen.map((v) => ({ schluessel: v.id, name: `${l.name} ${v.titel}`, wert: { id: v.id, titel: `${l.name} ${v.titel}` }, inhalt: `${l.name}  ${v.titel}` })),
                ).slice(0, 30)
              }
              onWahl={async (tabelle) => {
                try {
                  const quelle = await ladeVorlage(tabelle.id);
                  // Die Namen der Halte kennt der Server; ohne sie steht die Kennung da.
                  const namen = await ladeAuskunft(quelle).then((a) => a.zeilen.map((z) => z.name), () => [] as string[]);
                  const halte = haltfolge(quelle).map((h) => ({ name: h.name || namen[h.zeile] || k.namen.get(h.stopRef)?.name || h.stopRef, kennung: h.stopRef }));
                  if (halte.length > 0) setUebernahme({ abschnitt: ai, quelle, folge: { titel: tabelle.titel, halte } });
                } catch {
                  // Die Tabelle ist nicht (mehr) lesbar: Es ändert sich nichts.
                }
              }}
            />
            {einfuegen?.abschnitt === ai && (
              <button type="button" className={stil.textknopf} onClick={() => setEinfuegen(null)}>
                wieder am Ende einfügen
              </button>
            )}
          </div>
          {uebernahme?.abschnitt === ai && (
            <Teilstueck
              key={uebernahme.folge.titel}
              folge={uebernahme.folge}
              onAbbruch={() => setUebernahme(null)}
              onWahl={(stueck) => {
                // Was seit der Wahl der Tabelle geändert wurde, bleibt.
                k.aendere(fuegeZeilenEin(neueste.current, ai, einfuegen?.abschnitt === ai ? einfuegen.nach : null, uebernahme.quelle, stueck));
                setUebernahme(null);
              }}
            />
          )}
        </fieldset>
      ))}
      <p className={stil.knopfzeile}>
        <button type="button" className={stil.knopf} onClick={() => k.aendere(fuegeAbschnittEin(k.vorlage, `Abschnitt ${alle.length + 1}`))}>
          + Abschnitt
        </button>
      </p>
      <p className={stil.leise}>
        Bedienungsgruppen (A, B, …): Eine Fahrt erscheint, wenn sie alle Halte mindestens einer Gruppe bedient. Ohne Gruppen genügen zwei beliebige Halte der Vorlage. Ein zweiter Klick macht daraus eine Ausschlussgruppe (−A, −B, …): Fahrten, die nur zwischen ihrer ersten und letzten Zeile halten, entfallen.
      </p>
      <p className={stil.leise}>Tasten in einer Zeile: Alt+↑/↓ verschiebt, Strg+D dupliziert, Entf löscht.</p>
    </div>
  );
}
