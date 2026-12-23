import { useEffect, useRef, useState } from 'react';
import type { EditorHalt } from '@kursbuch/shared';
import { ladeLinien } from '../api';
import { Auswahl, type Option } from './Auswahl';
import { ladeVorlage, sucheHalte } from './editorApi';
import type { EditorKontext } from './kontext';
import {
  abschnitte, dupliziere, entferneHalt, fuegeAbschnittEin, fuegeHaltEin, fuegeHaltHinzu, fuegeZeilenEin, loesche, loescheAbschnitt, setzeAbschnitt,
  setzeGrundsteig, setzeGruppen, setzeHalt, setzeModus, setzeSortierung, setzeTrennlinie, setzeZeilenname, verschiebe, verschiebeAbschnitt, verschiebeUm, type EditorZeile, type HaltModus,
} from './modell';
import stil from './Editor.module.css';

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

/** Ein Treffer der Haltsuche steht für den ganzen Bahnhof, bei mehreren Steigen zusätzlich für jeden Steig. */
interface HaltWahl {
  ref: string;
  name: string;
  steig: string | null;
}
function haltOptionen(h: EditorHalt): Option<HaltWahl>[] {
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

/** Die Abschnitte der Vorlage mit ihren Zeilen. */
export function Zeilenliste({ k }: { k: EditorKontext }) {
  const alle = abschnitte(k.vorlage);
  /** Eintrag, unter dem der nächste Halt landet (statt am Ende seines Abschnitts). */
  const [einfuegen, setEinfuegen] = useState<{ abschnitt: number; nach: string } | null>(null);
  /** Eintrag, dessen Halt gerade ersetzt wird. */
  const [ersetzen, setErsetzen] = useState<string | null>(null);
  /** Nach dem Verschieben bekommt der Griff den Fokus zurück: Das Umhängen im Dokument nimmt ihn sonst weg. */
  const fokusAuf = useRef<string | null>(null);
  const liste = useRef<HTMLDivElement | null>(null);
  const suchfelder = useRef(new Map<number, HTMLInputElement>());
  const gezogen = useRef<string | null>(null);
  /** Der neueste Stand, für Schritte, die erst nach einer Wartezeit ändern. */
  const neueste = useRef(k.vorlage);
  neueste.current = k.vorlage;

  useEffect(() => {
    if (!fokusAuf.current) return;
    const ziel = fokusAuf.current;
    [...(liste.current?.querySelectorAll<HTMLElement>('[data-griff]') ?? [])].find((g) => g.dataset.griff === ziel)?.focus();
    fokusAuf.current = null;
  });

  const letzterHalt = [...alle.flatMap((a) => a.zeilen)].reverse().find((z) => z.art === 'halt');
  const sucheHalt = async (text: string, signal: AbortSignal, nahe?: string) => (await sucheHalte(text, nahe, signal)).flatMap(haltOptionen);
  const merke = (h: HaltWahl) => k.merkeName(h.ref, { name: h.name, steig: h.steig, unbekannt: false });

  const schiebe = (schluessel: string, richtung: -1 | 1) => {
    fokusAuf.current = schluessel;
    k.aendere(verschiebeUm(k.vorlage, schluessel, richtung));
  };
  const nameVon = (z: EditorZeile): string => (z.art === 'halt' ? (k.namen.get(z.stopRef)?.name ?? '') : `Eigenschaftszeile ${EIGENSCHAFTEN[z.typ] ?? z.typ}`);
  const hoechsteGruppe = Math.max(0, ...alle.flatMap((a) => a.zeilen.flatMap((z) => (z.art === 'halt' ? z.gruppen : []))));
  const gruppenZurWahl = Array.from({ length: Math.min(hoechsteGruppe + 1, 26) }, (_, i) => i + 1);

  return (
    <div ref={liste}>
      {alle.map((a, ai) => (
        <fieldset key={a.id} className={stil.gruppe}>
          <legend>Abschnitt {alle.length > 1 ? ai + 1 : ''}</legend>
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
                <button
                  type="button"
                  className={stil.textknopf}
                  onClick={() => {
                    if (a.zeilen.length === 0 || window.confirm(`Abschnitt „${a.name || ai + 1}“ mit ${a.zeilen.length} Zeilen löschen?`)) k.aendere(loescheAbschnitt(k.vorlage, ai));
                  }}
                >
                  Abschnitt löschen
                </button>
              </span>
            )}
          </div>

          <ol className={stil.zeilen}>
            {a.zeilen.map((z, zi) => {
              /** Name aus dem Fahrplan; `name` ist der, den die Tabelle zeigt. */
              const bahnhof = nameVon(z);
              const name = (z.art === 'halt' && z.name) || bahnhof;
              const bekannt = z.art === 'halt' ? k.namen.get(z.stopRef) : undefined;
              const info = z.art === 'halt' ? k.auskunft?.zeilen.find((x) => x.rowId === z.schluessel) : undefined;
              const haltName = (ref: string) => info?.halte.find((h) => h.ref === ref)?.name || k.namen.get(ref)?.name || 'Halt';
              const fehlt = bekannt?.unbekannt === true;
              return (
                <li
                  key={z.schluessel}
                  className={stil.zeile}
                  data-unbekannt={fehlt || undefined}
                  data-ziel={einfuegen?.nach === z.schluessel || undefined}
                  onDragOver={(e) => gezogen.current && e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (gezogen.current && gezogen.current !== z.schluessel) k.aendere(verschiebe(k.vorlage, gezogen.current, { abschnitt: ai, index: zi }));
                    gezogen.current = null;
                  }}
                >
                  <button
                    type="button"
                    className={stil.griff}
                    data-griff={z.schluessel}
                    draggable
                    aria-label={`Verschieben: ${name}`}
                    title="Ziehen oder mit den Pfeiltasten verschieben"
                    onDragStart={(e) => {
                      gezogen.current = z.schluessel;
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragEnd={() => (gezogen.current = null)}
                    onKeyDown={(e) => {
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
                  {z.art === 'eigenschaft' ? (
                    <>
                      <span className={stil.haltname}>
                        {name} <span className={stil.leise}>– ohne Wirkung in dieser Anwendung</span>
                      </span>
                      <button type="button" className={stil.weg} aria-label={`${name} löschen`} title="Zeile löschen" onClick={() => k.aendere(loesche(k.vorlage, z.schluessel))}>
                        ✕
                      </button>
                    </>
                  ) : (
                    <>
                      <span className={stil.haltname}>
                        {fehlt ? 'Halt nicht mehr im Fahrplan' : name || '…'}
                        {z.name && bahnhof && <span className={stil.leise}> ({bahnhof})</span>}
                        {bekannt?.steig && <span className={stil.leise}> (ein Steig)</span>}
                        {z.halte.length > 1 && <span className={stil.leise}> +{z.halte.length - 1}</span>}
                      </span>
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
                          const an = z.gruppen.includes(nr);
                          return (
                            <button
                              key={nr}
                              type="button"
                              aria-pressed={an}
                              aria-label={`Gruppe ${buchstabe(nr)}`}
                              onClick={() => k.aendere(setzeGruppen(k.vorlage, z.schluessel, an ? z.gruppen.filter((g) => g !== nr) : [...z.gruppen, nr]))}
                            >
                              {buchstabe(nr)}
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
                                  {haltName(ref)}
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
                          <button
                            type="button"
                            className={stil.textknopf}
                            onClick={() => {
                              setEinfuegen({ abschnitt: ai, nach: z.schluessel });
                              suchfelder.current.get(ai)?.focus();
                            }}
                          >
                            Halt darunter einfügen
                          </button>
                          <button type="button" className={stil.textknopf} onClick={() => k.aendere(dupliziere(k.vorlage, z.schluessel))}>
                            Duplizieren
                          </button>
                          <button type="button" className={stil.textknopf} onClick={() => setErsetzen(z.schluessel)}>
                            Halt ersetzen
                          </button>
                        </div>
                      </details>
                      <button type="button" className={stil.weg} aria-label={`${name} löschen`} title="Zeile löschen" onClick={() => k.aendere(loesche(k.vorlage, z.schluessel))}>
                        ✕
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
                    </>
                  )}
                </li>
              );
            })}
          </ol>
          {a.zeilen.length === 0 && (
            <p
              className={stil.leise}
              onDragOver={(e) => gezogen.current && e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (gezogen.current) k.aendere(verschiebe(k.vorlage, gezogen.current, { abschnitt: ai, index: 0 }));
                gezogen.current = null;
              }}
            >
              Noch keine Halte in diesem Abschnitt. Zeilen lassen sich hierher ziehen.
            </p>
          )}

          <div className={stil.zufuegen}>
            <Auswahl
              name="Halt hinzufügen"
              platzhalter={einfuegen?.abschnitt === ai ? 'Halt suchen (wird unter der markierten Zeile eingefügt) …' : 'Halt suchen und hinzufügen …'}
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
                  l.vorlagen.map((v) => ({ schluessel: v.id, name: `${l.name} ${v.titel}`, wert: v.id, inhalt: `${l.name}  ${v.titel}` })),
                ).slice(0, 30)
              }
              onWahl={async (vorlageId) => {
                try {
                  const quelle = await ladeVorlage(vorlageId);
                  // Was während des Ladens geändert wurde, bleibt.
                  k.aendere(fuegeZeilenEin(neueste.current, ai, einfuegen?.abschnitt === ai ? einfuegen.nach : null, quelle));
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
        </fieldset>
      ))}
      <p className={stil.knopfzeile}>
        <button type="button" className={stil.knopf} onClick={() => k.aendere(fuegeAbschnittEin(k.vorlage, `Abschnitt ${alle.length + 1}`))}>
          + Abschnitt
        </button>
      </p>
      <p className={stil.leise}>
        Bedienungsgruppen (A, B, …): Eine Fahrt erscheint, wenn sie alle Halte mindestens einer Gruppe bedient. Ohne Gruppen genügen zwei beliebige Halte der Vorlage.
      </p>
    </div>
  );
}
