import { useEffect, useState } from 'react';
import { VERKEHRSMITTEL, titelDerGegenrichtung, type EditorLinie, type VerkehrsmittelId, type VorlagenArt } from '@kursbuch/shared';
import { Kennzeichen } from '../komponenten/Kennzeichen';
import type { AblageEintrag } from './ablage';
import { Auswahl, type Option } from './Auswahl';
import { sucheLinien } from './editorApi';
import type { EditorKontext } from './kontext';
import { kopf, setzeBeideRichtungen, setzeGegenKopf, setzeOrdner, setzeFluegel, setzeGanzeRoute, setzeRing, setzeTakt, setzeZugnummern, setzeGattungen, setzeOhneNullen, setzeGegenrichtung, setzeKopf, setzeZuordnung } from './modell';
import stil from './Editor.module.css';
import { HandbuchLink } from '../handbuch/HandbuchLink';

const ARTEN: { art: VorlagenArt; name: string }[] = [
  { art: 'linie', name: 'Tabelle einer Linie' },
  { art: 'familie', name: 'Gesamttabelle einer Linienfamilie' },
  { art: 'strecke', name: 'Gesamttabelle einer Strecke' },
];

/**
 * Sagt, welche Linien einer Liste sich in Name und Unternehmen mit einer anderen decken (RE11 von National Express
 * als Zug und als Ersatzbus): Bei ihnen gehört das Verkehrsmittel dazu, sonst sind sie nicht zu unterscheiden.
 */
export function mehrdeutig(linien: EditorLinie[]): (l: EditorLinie) => boolean {
  const arten = new Map<string, Set<string>>();
  const k = (l: EditorLinie) => `${l.name}\u0001${l.unternehmen}`;
  for (const l of linien) arten.set(k(l), (arten.get(k(l)) ?? new Set()).add(l.verkehrsmittel));
  return (l) => (arten.get(k(l))?.size ?? 0) > 1;
}

export const verkehrsmittelName = (l: EditorLinie): string => VERKEHRSMITTEL.find((v) => v.id === l.verkehrsmittel)?.name ?? l.verkehrsmittel;

/** `mitVerkehrsmittel`: nennt es hinter dem Unternehmen, siehe `mehrdeutig`. */
export function linienOption(l: EditorLinie, mitVerkehrsmittel = false): Option<EditorLinie> {
  const zusatz = [l.unternehmen, mitVerkehrsmittel ? verkehrsmittelName(l) : ''].filter(Boolean).join(' · ');
  return {
    schluessel: `${l.verkehrsmittel}|${l.name}|${l.unternehmen}|${l.routeIds[0] ?? ''}`,
    name: `${l.name} ${zusatz}`,
    wert: l,
    inhalt: (
      <>
        <Kennzeichen name={l.name} farbe={l.farbe} textfarbe={l.textfarbe} form={l.form} rand={l.rand} verkehrsmittel={l.verkehrsmittel} klein /> <span>{zusatz}</span>
      </>
    ),
  };
}

/** Die Treffer einer Liniensuche als Auswahl; gleichnamige Linien eines Unternehmens nennen ihr Verkehrsmittel. */
export function linienOptionen(linien: EditorLinie[]): Option<EditorLinie>[] {
  const doppelt = mehrdeutig(linien);
  return linien.map((l) => linienOption(l, doppelt(l)));
}

/** Titel, Zuordnung zu Linie oder Gesamttabelle und Gegenrichtung. */
export function Kopfdaten({ k, onGegenrichtungErzeugen, darfErzeugen }: { k: EditorKontext; onGegenrichtungErzeugen: () => void; darfErzeugen: boolean }) {
  const d = kopf(k.vorlage);
  const [andere, setAndere] = useState<AblageEintrag[]>([]);
  /** Zeigt die gewählte Gegenrichtung zurück? null = unbekannt oder nicht gewählt. */
  const [zeigtZurueck, setZeigtZurueck] = useState<boolean | null>(null);
  /** Titel der Gegenrichtung, die der Haken „beide Richtungen“ gerade abgelöst hat. */
  const [abgeloest, setAbgeloest] = useState<string | null>(null);

  useEffect(() => {
    let aktuell = true;
    k.ablage.liste().then(
      (liste) => aktuell && setAndere(liste.filter((e) => e.id !== k.id)),
      () => {},
    );
    return () => {
      aktuell = false;
    };
  }, [k.ablage, k.id]);

  useEffect(() => {
    setZeigtZurueck(null);
    if (!d.gegenrichtungId || k.id === null) return;
    let aktuell = true;
    k.ablage.lade(d.gegenrichtungId).then(
      (g) => aktuell && setZeigtZurueck(kopf(g.vorlage).gegenrichtungId === k.id),
      () => {},
    );
    return () => {
      aktuell = false;
    };
  }, [k.ablage, k.id, d.gegenrichtungId]);

  const gegenTitel = andere.find((e) => e.id === d.gegenrichtungId)?.titel;

  return (
    <fieldset className={stil.gruppe}>
      <legend>
        Kopf
        <HandbuchLink kapitel="kopf" />
      </legend>
      <label className={stil.feld}>
        <span>Titel</span>
        <input type="text" value={d.titel} placeholder="z. B. Hochstetten – Bad Herrenalb" onChange={(e) => k.aendere(setzeKopf(k.vorlage, { title: e.target.value }), 'titel')} />
      </label>
      <label className={stil.feld}>
        <span>Richtung</span>
        <input type="text" value={d.richtung} placeholder="Zielangabe, z. B. Bad Herrenalb" onChange={(e) => k.aendere(setzeKopf(k.vorlage, { direction: e.target.value }), 'richtung')} />
      </label>

      <label className={stil.feld}>
        <span>Gehört zu</span>
        <select value={d.art} onChange={(e) => k.aendere(setzeZuordnung(k.vorlage, { art: e.target.value as VorlagenArt }))}>
          {ARTEN.map((a) => (
            <option key={a.art} value={a.art}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      {d.art === 'linie' && (
        <div className={stil.feld}>
          <span>Linie übernehmen</span>
          <Auswahl
            name="Linie suchen"
            platzhalter="Linie oder Unternehmen …"
            abZeichen={1}
            suche={async (text, signal) => linienOptionen(await sucheLinien(text, signal))}
            onWahl={(l) =>
              k.aendere(
                setzeZuordnung(setzeKopf(k.vorlage, { identifier: l.name }), {
                  art: 'linie', verkehrsmittel: l.verkehrsmittel, unternehmen: l.unternehmen, linienFarbe: l.farbe, linienTextfarbe: l.textfarbe, linie: l.schluessel,
                }),
              )
            }
          />
        </div>
      )}
      <div className={stil.dreier}>
        <label className={stil.feld}>
          <span>{d.art === 'linie' ? 'Linienbezeichnung' : 'Bezeichnung'}</span>
          <input
            type="text"
            value={d.bezeichnung}
            // Eine von Hand geänderte Bezeichnung gehört nicht mehr sicher zur bisherigen Linie: Den Schlüssel vergibt der Server neu.
            onChange={(e) => k.aendere(setzeZuordnung(setzeKopf(k.vorlage, { identifier: e.target.value }), d.art === 'linie' ? { linie: '' } : {}), 'bezeichnung')}
          />
        </label>
        <label className={stil.feld}>
          <span>Verkehrsmittel</span>
          <select value={d.verkehrsmittel} onChange={(e) => k.aendere(setzeZuordnung(k.vorlage, { verkehrsmittel: e.target.value as VerkehrsmittelId | '' }))}>
            <option value="">(aus der Linie)</option>
            {VERKEHRSMITTEL.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
        <label className={stil.feld}>
          <span>Unternehmen</span>
          <input type="text" value={d.unternehmen} onChange={(e) => k.aendere(setzeZuordnung(k.vorlage, { unternehmen: e.target.value }), 'unternehmen')} />
        </label>
      </div>
      {k.ablage.art === 'browser' && <p className={stil.leise}>Diese Angaben bestimmen bei eigenen Tabellen nur Kopf und Farbe.</p>}

      {k.ablage.art === 'browser' && (
        <label className={stil.feld}>
          <span>Ordner</span>
          <input
            type="text"
            value={d.ordner}
            list="editor-ordner"
            placeholder="ohne Ordner"
            title="Tabellen mit demselben Ordner stehen in der Liste der eigenen Tabellen beisammen."
            onChange={(e) => k.aendere(setzeOrdner(k.vorlage, e.target.value), 'ordner')}
          />
          <datalist id="editor-ordner">
            {[...new Set(andere.flatMap((e) => (e.ordner ? [e.ordner] : [])))].sort().map((o) => (
              <option key={o} value={o} />
            ))}
          </datalist>
        </label>
      )}

      <label className={stil.haken} title="Die Gegenrichtung entsteht bei jedem Aufruf aus dieser Tabelle: Halte in umgekehrter Folge, Ankunft und Abfahrt getauscht, Anschlüsse gespiegelt. Sie wird nicht eigens gepflegt.">
        <input
          type="checkbox"
          checked={d.beideRichtungen}
          onChange={(e) => {
            if (e.target.checked && d.gegenrichtungId) setAbgeloest(gegenTitel ?? 'die bisher gewählte Tabelle');
            k.aendere(setzeBeideRichtungen(k.vorlage, e.target.checked));
          }}
        />
        Gilt für beide Richtungen: Die Gegenrichtung entsteht aus dieser Tabelle
      </label>
      {d.beideRichtungen && (
        <>
          {abgeloest && <p className={stil.leise}>Hinweis: „{abgeloest}“ war bisher die Gegenrichtung. Die Tabelle bleibt bestehen und lässt sich in der Übersicht löschen.</p>}
          <label className={stil.feld}>
            <span>Titel der Gegenrichtung</span>
            <input type="text" value={d.gegenTitel} placeholder={titelDerGegenrichtung(d.titel) || 'wie der Titel'} onChange={(e) => k.aendere(setzeGegenKopf(k.vorlage, { gegenTitel: e.target.value }), 'gegenTitel')} />
          </label>
          <label className={stil.feld}>
            <span>Richtung der Gegenrichtung</span>
            <input type="text" value={d.gegenRichtung} placeholder="Zielangabe der Gegenrichtung" onChange={(e) => k.aendere(setzeGegenKopf(k.vorlage, { gegenRichtung: e.target.value }), 'gegenRichtung')} />
          </label>
        </>
      )}
      {!d.beideRichtungen && (
      <div className={stil.feld}>
        <span>Gegenrichtung</span>
        {d.gegenrichtungId ? (
          <p className={stil.marken}>
            <span className={stil.marke}>
              {gegenTitel ?? 'gewählte Tabelle'}
              <button type="button" aria-label="Gegenrichtung entfernen" onClick={() => k.aendere(setzeGegenrichtung(k.vorlage, null))}>
                ×
              </button>
            </span>
          </p>
        ) : (
          <Auswahl
            name="Gegenrichtung wählen"
            platzhalter="Tabelle suchen …"
            abZeichen={1}
            suche={async (text) => {
              const t = text.toLowerCase();
              return andere
                .filter((e) => e.titel.toLowerCase().includes(t))
                .slice(0, 20)
                .map((e) => ({ schluessel: e.id, name: e.titel, wert: e.id, inhalt: e.titel }));
            }}
            onWahl={(id) => k.aendere(setzeGegenrichtung(k.vorlage, id))}
          />
        )}
        {zeigtZurueck === false && <p className={stil.leise}>Hinweis: Die gewählte Tabelle nennt diese nicht als ihre Gegenrichtung.</p>}
        <button type="button" className={stil.textknopf} disabled={!darfErzeugen} onClick={onGegenrichtungErzeugen} title={darfErzeugen ? undefined : 'Erst speichern'}>
          Gegenrichtung erzeugen
        </button>
      </div>
      )}

      <label className={stil.haken}>
        <input type="checkbox" checked={d.ganzeRoute} onChange={(e) => k.aendere(setzeGanzeRoute(k.vorlage, e.target.checked))} />
        Durchgebundene Fahrten ganz zeigen (auch Halte unter anderer Liniennummer)
      </label>
      <label className={stil.haken} title="Die Zeilen nennen eine Runde, vom ersten Halt bis wieder zu ihm. Fährt eine Fahrt darüber hinaus, steht sie je Runde in einer eigenen Spalte.">
        <input type="checkbox" checked={d.ring} onChange={(e) => k.aendere(setzeRing(k.vorlage, e.target.checked))} />
        Ringlinie: Zeilen sind eine Runde, längere Fahrten werden an der Naht geteilt
      </label>
      <label className={stil.haken} title="Wiederholen sich Fahrten mit gleichem Laufweg in gleichem Abstand, stehen nur die erste und die letzte in der Tabelle, dazwischen der Takt. Ein Klick darauf zeigt alle Fahrten.">
        <input type="checkbox" checked={d.takt} onChange={(e) => k.aendere(setzeTakt(k.vorlage, e.target.checked))} />
        Taktverkehr zusammenfassen: Fahrten in gleichem Abstand stehen als „alle 10 Min.“
      </label>
      <label
        className={stil.haken}
        title="Als Flügelzug gelten zwei Fahrten derselben Linie, die an gemeinsamen Halten dieselben Zeiten haben oder von denen eine an einem Halt der anderen zur selben Minute beginnt oder endet. Jede behält ihre Spalte – außer ein Zugteil steht in der Tabelle nur auf dem gemeinsamen Abschnitt: Dann entfällt seine Spalte, und die andere Fahrt nennt ihn im Hinweis („Ab Neumünster vereint mit dem Zugteil aus Kiel Hbf“)."
      >
        <input type="checkbox" checked={d.fluegel} onChange={(e) => k.aendere(setzeFluegel(k.vorlage, e.target.checked))} />
        Flügelungen vermuten: Züge, die ein Stück vereint fahren, sind als Flügelzug markiert
      </label>
      <label className={stil.feld}>
        <span>Zugnummern</span>
        <select
          value={d.zugnummern === null ? '' : d.zugnummern ? 'an' : 'aus'}
          onChange={(e) => k.aendere(setzeZugnummern(k.vorlage, e.target.value === '' ? null : e.target.value === 'an'))}
        >
          <option value="">nach Verkehrsmittel (nur Eisenbahn)</option>
          <option value="an">zeigen</option>
          <option value="aus">nicht zeigen</option>
        </select>
      </label>
      <label className={stil.haken}>
        <input type="checkbox" checked={d.ohneNullen} onChange={(e) => k.aendere(setzeOhneNullen(k.vorlage, e.target.checked))} />
        Führende Nullen der Zugnummern weglassen: „510“ statt „000510“
      </label>
      <label className={stil.feld} title="Die Gattung je Fahrt (ICE, IC, RE …) bestimmen die Gattungsregeln der Verwaltung.">
        <span>Gattungen</span>
        <select
          value={d.gattungen === null ? '' : d.gattungen ? 'an' : 'aus'}
          onChange={(e) => k.aendere(setzeGattungen(k.vorlage, e.target.value === '' ? null : e.target.value === 'an'))}
        >
          <option value="">nach Verkehrsmittel (nur mit Fernverkehr)</option>
          <option value="an">zeigen</option>
          <option value="aus">nicht zeigen</option>
        </select>
      </label>
    </fieldset>
  );
}
