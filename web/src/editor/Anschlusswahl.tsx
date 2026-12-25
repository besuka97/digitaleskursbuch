import { ANSCHLUESSE_HOECHSTENS, ANSCHLUSS_HALTE_HOECHSTENS, ANSCHLUSS_UEBERGANG_HOECHSTENS, ANSCHLUSS_UEBERGANG_VORGABE, VERKEHRSMITTEL, type Anschlussleiste, type EditorLinie } from '@kursbuch/shared';
import { Kennzeichen } from '../komponenten/Kennzeichen';
import { Auswahl } from './Auswahl';
import { sucheHalte, sucheLinien } from './editorApi';
import type { EditorKontext } from './kontext';
import { linienOption, linienOptionen } from './Kopfdaten';
import { abschnitte, anschluesse, anschluesseOhneBezug, fuegeAnschlussEin, loescheAnschluss, setzeAnschluss, verschiebeAnschluss } from './modell';
import { haltOptionen, type HaltWahl } from './Zeilenliste';
import stil from './Editor.module.css';

/**
 * Anschlussleisten: Zubringer und Abbringer anderer Linien an einer Station der Tabelle. Jede Leiste hat ihren
 * eigenen Linienfilter und ihre eigenen Halte; in der Tabelle steht sie unmittelbar an ihrer Bezugsstation.
 */
export function Anschlusswahl({ k }: { k: EditorKontext }) {
  const leisten = anschluesse(k.vorlage);
  const ohneBezug = new Set(anschluesseOhneBezug(k.vorlage));
  const zeilenName = new Map((k.auskunft?.zeilen ?? []).map((z) => [z.rowId, z.name]));
  // Je Station ein Eintrag: bei getrennter An- und Abfahrtszeile die erste.
  const stationen = abschnitte(k.vorlage).flatMap((a) =>
    a.zeilen.flatMap((z) => (z.art === 'halt' ? [{ schluessel: z.schluessel, stopRef: z.stopRef, name: z.name || zeilenName.get(z.schluessel) || k.namen.get(z.stopRef)?.name || z.stopRef }] : [])),
  );
  // Gesucht wird von der Bezugsstation aus: Unter gleich guten Treffern stehen die Halte ihrer Gegend vorn.
  const sucheHaltNahe = (bezug: string) => async (text: string, signal: AbortSignal) =>
    (await sucheHalte(text, stationen.find((s) => s.schluessel === bezug)?.stopRef, signal)).flatMap(haltOptionen);
  const merke = (h: HaltWahl) => k.merkeName(h.ref, { name: h.steig ? `${h.name}, nur Steig ${h.steig}` : h.name, steig: h.steig, unbekannt: false });

  return (
    <fieldset className={stil.gruppe}>
      <legend>Anschlüsse</legend>
      <p className={stil.leise}>
        Zubringer und Abbringer anderer Linien an einer Station der Tabelle. In der Tabelle stehen sie kursiv und hinterlegt unmittelbar über (Zubringer) oder
        unter (Abbringer) dieser Station; je Fahrt die letzte Ankunft davor bzw. die nächste Abfahrt danach.
      </p>
      {leisten.map((l, i) => {
        const auskunft = k.auskunft?.anschluesse?.find((a) => a.id === l.id);
        const nameVon = (ref: string) => auskunft?.halte.find((h) => h.ref === ref && !h.unbekannt)?.name || k.namen.get(ref)?.name || ref;
        const umstiegName = !l.umstieg ? '' : (auskunft?.umstieg?.ref === l.umstieg.stopRef && !auskunft.umstieg.unbekannt && auskunft.umstieg.name) || k.namen.get(l.umstieg.stopRef)?.name || l.umstieg.stopRef;
        const bezugName = stationen.find((s) => s.schluessel === l.bezug)?.name ?? zeilenName.get(l.bezug) ?? '';
        const titel = `${l.richtung === 'von' ? 'Zubringer' : 'Abbringer'} ${i + 1}${bezugName ? ` in ${bezugName}` : ''}`;
        const setze = (felder: Partial<Omit<Anschlussleiste, 'id'>>, gruppe?: string) => k.aendere(setzeAnschluss(k.vorlage, l.id, felder), gruppe ? `${gruppe}-${l.id}` : undefined);
        const bestimmte = l.routeIds !== undefined;
        // Die gewählten Linien nennt die Auskunft; bis sie da ist, bleibt nur die Zahl der Routen.
        const linien = auskunft?.linien ?? [];
        const ohneLinie = (weg: EditorLinie) => setze({ routeIds: (l.routeIds ?? []).filter((r) => !weg.routeIds.includes(r)) });
        const tauscheHalt = (a: number, b: number) => {
          const halte = [...l.halte];
          [halte[a], halte[b]] = [halte[b]!, halte[a]!];
          setze({ halte });
        };
        return (
          <section key={l.id} className={stil.anschluss} aria-label={titel}>
            <div className={stil.anschlussKopf}>
              <strong>{titel}</strong>
              <span className={stil.marke}>
                <button type="button" aria-label={`${titel} nach oben`} title="Nach oben" disabled={i === 0} onClick={() => k.aendere(verschiebeAnschluss(k.vorlage, l.id, -1))}>
                  ▲
                </button>
                <button type="button" aria-label={`${titel} nach unten`} title="Nach unten" disabled={i === leisten.length - 1} onClick={() => k.aendere(verschiebeAnschluss(k.vorlage, l.id, 1))}>
                  ▼
                </button>
              </span>
              <button type="button" className={stil.textknopf} onClick={() => k.aendere(loescheAnschluss(k.vorlage, l.id))}>
                Anschluss löschen
              </button>
            </div>
            {ohneBezug.has(l.id) && <p className={stil.warnung}>Ohne Bezugsstation: Ihre Zeile gibt es in der Tabelle nicht mehr. Bitte eine Station wählen, sonst zeigt die Tabelle diesen Anschluss nicht.</p>}
            <div className={stil.dreier}>
              <label className={stil.feld}>
                <span>Bezugsstation</span>
                <select value={ohneBezug.has(l.id) ? '' : l.bezug} onChange={(e) => e.target.value && setze({ bezug: e.target.value })}>
                  {ohneBezug.has(l.id) && <option value="">– wählen –</option>}
                  {!ohneBezug.has(l.id) && !stationen.some((s) => s.schluessel === l.bezug) && <option value={l.bezug}>{bezugName || 'gewählte Zeile'}</option>}
                  {stationen.map((s) => (
                    <option key={s.schluessel} value={s.schluessel}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className={stil.feld}>
                <span>Richtung</span>
                <select value={l.richtung} onChange={(e) => setze({ richtung: e.target.value === 'von' ? 'von' : 'nach' })}>
                  <option value="von">Zubringer (kommt hier an)</option>
                  <option value="nach">Abbringer (fährt hier ab)</option>
                </select>
              </label>
              <label className={stil.feld}>
                <span>Übergangszeit in Minuten</span>
                <input
                  type="number"
                  min={0}
                  max={ANSCHLUSS_UEBERGANG_HOECHSTENS}
                  value={l.uebergang ?? ANSCHLUSS_UEBERGANG_VORGABE}
                  onChange={(e) => {
                    const n = Math.round(Number(e.target.value));
                    if (e.target.value !== '' && Number.isFinite(n)) setze({ uebergang: Math.max(0, Math.min(ANSCHLUSS_UEBERGANG_HOECHSTENS, n)) }, 'uebergang');
                  }}
                />
              </label>
            </div>

            <div className={stil.feld}>
              <span>Anschluss an anderer Station (Fußweg); die Übergangszeit schließt den Weg ein</span>
              {l.umstieg ? (
                <p className={stil.marken}>
                  <span className={stil.marke}>
                    {umstiegName}
                    <button type="button" aria-label={`Andere Station für ${titel} entfernen`} onClick={() => setze({ umstieg: undefined })}>
                      ×
                    </button>
                  </span>
                </p>
              ) : (
                <Auswahl
                  name={`Andere Station für ${titel}`}
                  platzhalter="Station suchen, an der umgestiegen wird …"
                  suche={sucheHaltNahe(l.bezug)}
                  onWahl={(h) => {
                    merke(h);
                    setze({ umstieg: { stopRef: h.ref } });
                  }}
                />
              )}
            </div>

            <div className={stil.feld}>
              <span>Linien des Anschlusses</span>
              <div className={stil.wahlzeile} role="radiogroup" aria-label={`Art der Linienwahl für ${titel}`}>
                <label>
                  <input type="radio" name={`anschlusslinien-${l.id}`} checked={bestimmte} onChange={() => setze({ routeIds: l.routeIds ?? [] })} /> bestimmte Linien
                </label>
                <label>
                  <input type="radio" name={`anschlusslinien-${l.id}`} checked={!bestimmte} onChange={() => setze({ routeIds: undefined })} /> nach Liniennamen
                </label>
              </div>
              {bestimmte ? (
                <>
                  <p className={stil.marken}>
                    {linien.map((linie) => (
                      <span key={linienOption(linie).schluessel} className={stil.marke}>
                        <Kennzeichen name={linie.name} farbe={linie.farbe} textfarbe={linie.textfarbe} form={linie.form} rand={linie.rand} verkehrsmittel={linie.verkehrsmittel} klein />
                        {linie.unternehmen && <span className={stil.leise}>{linie.unternehmen}</span>}
                        <button type="button" aria-label={`Linie ${linie.name} aus ${titel} entfernen`} onClick={() => ohneLinie(linie)}>
                          ×
                        </button>
                      </span>
                    ))}
                    {(l.routeIds ?? []).length === 0 && <span className={stil.leise}>Noch keine Linie gewählt.</span>}
                  </p>
                  <Auswahl
                    name={`Linie für ${titel}`}
                    platzhalter="Linie suchen …"
                    abZeichen={1}
                    suche={async (text, signal) => linienOptionen(await sucheLinien(text, signal))}
                    onWahl={(linie) => setze({ routeIds: [...new Set([...(l.routeIds ?? []), ...linie.routeIds])] })}
                  />
                </>
              ) : (
                <>
                  <div className={stil.wahlzeile} role="radiogroup" aria-label={`Wirkung des Filters für ${titel}`}>
                    <label>
                      <input type="radio" name={`anschlussfilter-${l.id}`} checked={l.lineFilterMode === 'positive'} onChange={() => setze({ lineFilterMode: 'positive' })} /> nur diese Linien
                    </label>
                    <label>
                      <input type="radio" name={`anschlussfilter-${l.id}`} checked={l.lineFilterMode === 'negative'} onChange={() => setze({ lineFilterMode: 'negative' })} /> alle außer diesen
                    </label>
                  </div>
                  <label className={stil.feld}>
                    <span>Liniennamen, mit Komma getrennt</span>
                    <input type="text" value={l.linePrimaryText} placeholder="z. B. S7, S8" onChange={(e) => setze({ linePrimaryText: e.target.value }, 'namen')} />
                  </label>
                  <label className={stil.feld}>
                    <span>Immer ausschließen</span>
                    <input type="text" value={l.lineHardExcludeText} onChange={(e) => setze({ lineHardExcludeText: e.target.value }, 'ausschluss')} />
                  </label>
                  <div className={stil.wahlzeile} role="group" aria-label={`Verkehrsmittel für ${titel}`}>
                    {VERKEHRSMITTEL.map(({ id, name }) => (
                      <label key={id}>
                        <input
                          type="checkbox"
                          checked={l.verkehrsmittel.includes(id)}
                          onChange={(e) => setze({ verkehrsmittel: e.target.checked ? [...l.verkehrsmittel, id] : l.verkehrsmittel.filter((t) => t !== id) })}
                        />{' '}
                        {name}
                      </label>
                    ))}
                  </div>
                  <p className={stil.leise}>Ohne Haken bei den Verkehrsmitteln zählen alle.</p>
                </>
              )}
            </div>

            <div className={stil.feld}>
              <span>Halte der Leiste, in Fahrtrichtung des Anschlusses</span>
              <ol className={stil.marken} aria-label={`Halte von ${titel}`}>
                {l.halte.map((h, hi) => {
                  const name = nameVon(h.stopRef);
                  return (
                    <li key={`${h.stopRef}-${hi}`} className={stil.marke}>
                      {name}
                      <button type="button" aria-label={`${name} in ${titel} nach vorn`} title="Nach vorn" disabled={hi === 0} onClick={() => tauscheHalt(hi, hi - 1)}>
                        ◀
                      </button>
                      <button type="button" aria-label={`${name} in ${titel} nach hinten`} title="Nach hinten" disabled={hi === l.halte.length - 1} onClick={() => tauscheHalt(hi, hi + 1)}>
                        ▶
                      </button>
                      <button type="button" aria-label={`${name} aus ${titel} entfernen`} onClick={() => setze({ halte: l.halte.filter((_, j) => j !== hi) })}>
                        ×
                      </button>
                    </li>
                  );
                })}
                {l.halte.length === 0 && <li className={stil.leise}>Noch kein Halt: Die Tabelle zeigt diesen Anschluss erst mit mindestens einem.</li>}
              </ol>
              {l.halte.length < ANSCHLUSS_HALTE_HOECHSTENS && (
                <Auswahl
                  name={`Halt für Anschluss ${i + 1}`}
                  platzhalter="Station suchen, die die Leiste zeigen soll …"
                  suche={sucheHaltNahe(l.bezug)}
                  onWahl={(h) => {
                    merke(h);
                    setze({ halte: [...l.halte, { stopRef: h.ref }] });
                  }}
                />
              )}
            </div>
          </section>
        );
      })}
      <div>
        <button
          type="button"
          className={stil.textknopf}
          disabled={leisten.length >= ANSCHLUESSE_HOECHSTENS || stationen.length === 0}
          onClick={() => k.aendere(fuegeAnschlussEin(k.vorlage, stationen[stationen.length - 1]!.schluessel, 'nach'))}
        >
          Anschluss hinzufügen
        </button>
        {leisten.length >= ANSCHLUESSE_HOECHSTENS && <span className={stil.leise}> Eine Tabelle kann höchstens {ANSCHLUESSE_HOECHSTENS} Anschlüsse haben.</span>}
      </div>
    </fieldset>
  );
}
