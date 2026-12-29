import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import type { VorlagenAuskunft } from '@kursbuch/shared';
import { ApiFehler } from '../api';
import { StandVeraltet, type Ablage } from './ablage';
import { ladeAuskunft, ladeVorlage } from './editorApi';
import { signeteDer } from './signete';
import { JsonDialog } from './JsonDialog';
import { Kopfdaten } from './Kopfdaten';
import type { EditorKontext, HaltName } from './kontext';
import { Anschlusswahl } from './Anschlusswahl';
import { Linienwahl } from './Linienwahl';
import { Signetwahl } from './Signetwahl';
import { eigeneKennungen } from './eigeneKennungen';
import { abschnitte, gegenrichtung, haltzeilen, kopf, kopieVon, leereVorlage, setzeGegenrichtung, setzeKopf, type Roh } from './modell';
import { useVerlauf } from './verlauf';
import { Vorschau } from './Vorschau';
import { Zeilenliste } from './Zeilenliste';
import stil from './Editor.module.css';
import { HandbuchLink } from '../handbuch/HandbuchLink';

interface Props {
  ablage: Ablage;
  /** null = neue Vorlage. */
  id: string | null;
  /** Für eine neue Vorlage: Kennung einer vorhandenen als Ausgangspunkt. */
  von?: string | null;
}

/** Was eine Seite der nächsten über den Verlauf mitgibt. */
interface Uebergabe {
  /** Fertige Vorlage für den Editor (erzeugte Gegenrichtung). */
  vorlage?: Roh;
  /** Nach dem Anlegen fragen, ob die neue Vorlage dort als Gegenrichtung eingetragen werden soll. */
  eintragenIn?: string;
}

const meldungVon = (f: unknown): string => (f instanceof ApiFehler ? f.meldung : f instanceof Error ? f.message : 'Das hat nicht geklappt.');
/** Wartezeit nach der letzten Änderung, bevor die Auskunft neu geholt wird. */
const AUSKUNFT_VERZOEGERUNG = 250;

/** Der Vorlageneditor: Formular und Vorschau nebeneinander, am Handy als zwei Reiter. */
export default function Editor({ ablage, id, von = null }: Props) {
  const navigiere = useNavigate();
  const ort = useLocation();
  const uebergabe = (ort.state ?? {}) as Uebergabe;
  const verlauf = useVerlauf<Roh>(useMemo(leereVorlage, []));
  const [stand, setStand] = useState<string | null>(null);
  const [geladen, setGeladen] = useState(false);
  const [ladeFehler, setLadeFehler] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [meldung, setMeldung] = useState<string | null>(null);
  const [speichert, setSpeichert] = useState(false);
  const [veraltet, setVeraltet] = useState(false);
  const [json, setJson] = useState(false);
  const [reiter, setReiter] = useState<'formular' | 'vorschau'>('formular');
  const [auskunft, setAuskunft] = useState<VorlagenAuskunft | null>(null);
  const [namen, setNamen] = useState<ReadonlyMap<string, HaltName>>(new Map());
  /** Offene Frage nach dem Anlegen einer Gegenrichtung: Kennung der Ausgangsvorlage. */
  const [eintragenIn, setEintragenIn] = useState<string | null>(null);

  const { ersetze } = verlauf;
  const startVorlage = useRef(uebergabe.vorlage);
  useEffect(() => {
    let aktuell = true;
    setGeladen(false);
    setLadeFehler(null);
    setAuskunft(null);
    (async () => {
      if (id !== null) {
        const g = await ablage.lade(id);
        return { vorlage: g.vorlage, stand: g.stand as string | null };
      }
      if (startVorlage.current) return { vorlage: startVorlage.current, stand: null };
      if (von) return { vorlage: kopieVon(ablage.art === 'admin' ? (await ablage.lade(von)).vorlage : await ladeVorlage(von)), stand: null };
      return { vorlage: leereVorlage(), stand: null };
    })().then(
      (g) => {
        if (!aktuell) return;
        ersetze(g.vorlage, g.stand !== null);
        setStand(g.stand);
        setGeladen(true);
      },
      (f) => aktuell && setLadeFehler(meldungVon(f)),
    );
    return () => {
      aktuell = false;
    };
  }, [ablage, id, von, ersetze]);

  useEffect(() => {
    if (id !== null && uebergabe.eintragenIn) setEintragenIn(uebergabe.eintragenIn);
    // Nur beim Betreten der Seite.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Auskunft: Namen der Halte, Linien am Weg, Fehler. Folgt der Vorlage mit kurzer Verzögerung.
  const vorlage = verlauf.wert;
  useEffect(() => {
    if (!geladen) return;
    const abbruch = new AbortController();
    const wecker = setTimeout(() => {
      ladeAuskunft(vorlage, abbruch.signal).then(
        (a) => {
          if (abbruch.signal.aborted) return;
          setAuskunft(a);
          const zeilen = haltzeilen(vorlage);
          if (a.zeilen.length !== zeilen.length) return;
          setNamen((alt) => {
            const neu = new Map(alt);
            a.zeilen.forEach((z, i) => neu.set(zeilen[i]!.stopRef, { name: z.name, steig: z.steig, unbekannt: z.unbekannt }));
            return neu;
          });
        },
        () => {},
      );
    }, AUSKUNFT_VERZOEGERUNG);
    return () => {
      clearTimeout(wecker);
      abbruch.abort();
    };
  }, [vorlage, geladen]);

  // Schließen oder Neuladen des Fensters mit ungespeicherten Änderungen fragt nach.
  const ungespeichert = geladen && verlauf.ungespeichert;
  useEffect(() => {
    if (!ungespeichert) return;
    const frage = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', frage);
    return () => window.removeEventListener('beforeunload', frage);
  }, [ungespeichert]);
  const verlasse = (e: { preventDefault(): void }) => {
    if (ungespeichert && !window.confirm('Die Änderungen sind nicht gespeichert. Seite trotzdem verlassen?')) e.preventDefault();
  };

  const merkeName = useCallback((ref: string, name: HaltName) => setNamen((alt) => new Map(alt).set(ref, name)), []);
  const aendere = useCallback(
    (neu: Roh, gruppe?: string) => {
      setMeldung(null);
      verlauf.setze(neu, gruppe);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [verlauf.setze],
  );
  const k: EditorKontext = { vorlage, aendere, rueckgaengig: verlauf.zurueck, auskunft, namen, merkeName, ablage, id };

  /**
   * Signets für die Liste der eigenen Tabellen. Die Auskunft folgt der Vorlage mit Verzögerung, darum wird sie zum
   * Speichern frisch geholt; gelingt das nicht, gilt die zuletzt gezeigte.
   */
  async function signete(v: Roh) {
    if (ablage.art !== 'browser') return undefined;
    return signeteDer(v, await ladeAuskunft(v).catch(() => auskunft));
  }

  /** Eine Tabelle ohne Titel heißt beim Speichern nach ihrem ersten und letzten Halt. */
  function mitTitel(v: Roh): Roh {
    if (kopf(v).titel.trim()) return v;
    const zeilenName = new Map((auskunft?.zeilen ?? []).map((z) => [z.rowId, z.name]));
    const halte = abschnitte(v).flatMap((a) => a.zeilen.flatMap((z) => (z.art === 'halt' ? [z.name || zeilenName.get(z.schluessel) || namen.get(z.stopRef)?.name || ''] : [])));
    const enden = [...new Set([halte[0], halte[halte.length - 1]])].filter((n): n is string => !!n);
    return enden.length > 0 ? setzeKopf(v, { title: enden.join(' – ') }) : v;
  }

  async function speichere(ueberschreiben = false) {
    const vorlage = mitTitel(verlauf.wert);
    if (vorlage !== verlauf.wert) verlauf.setze(vorlage);
    setSpeichert(true);
    setFehler(null);
    setMeldung(null);
    setVeraltet(false);
    try {
      if (id === null) {
        const neu = await ablage.legeAn(vorlage, await signete(vorlage));
        verlauf.merkeGespeichert(vorlage);
        navigiere(ablage.pfadEditor(neu.id), { replace: true, state: { eintragenIn: uebergabe.eintragenIn } satisfies Uebergabe });
        return;
      }
      const gueltig = ueberschreiben ? (await ablage.lade(id)).stand : stand!;
      const ergebnis = await ablage.speichere(id, vorlage, gueltig, await signete(vorlage));
      setStand(ergebnis.stand);
      verlauf.merkeGespeichert(vorlage);
      setMeldung('Gespeichert.');
    } catch (f) {
      if (f instanceof StandVeraltet) setVeraltet(true);
      else setFehler(meldungVon(f));
    } finally {
      setSpeichert(false);
    }
  }

  /** Legt den jetzigen Stand als neue Vorlage ab und wechselt dorthin; die geöffnete bleibt, wie sie gespeichert ist. */
  async function speichereUnter() {
    const titel = window.prompt('Titel der neuen Tabelle', `${kopf(vorlage).titel || 'Ohne Titel'} (Kopie)`)?.trim();
    if (!titel) return;
    setSpeichert(true);
    setFehler(null);
    setMeldung(null);
    try {
      const neu = await ablage.legeAn(setzeKopf(kopieVon(vorlage), { title: titel }), await signete(vorlage));
      verlauf.merkeGespeichert(vorlage);
      navigiere(ablage.pfadEditor(neu.id));
    } catch (f) {
      setFehler(meldungVon(f));
    } finally {
      setSpeichert(false);
    }
  }

  async function ladeNeu() {
    if (id === null) return;
    try {
      const g = await ablage.lade(id);
      ersetze(g.vorlage, true);
      setStand(g.stand);
      setVeraltet(false);
    } catch (f) {
      setFehler(meldungVon(f));
    }
  }

  function erzeugeGegenrichtung() {
    if (id === null) return;
    const neu = gegenrichtung(vorlage, id, (ref) => namen.get(ref)?.name ?? '');
    navigiere(ablage.pfadNeu(), { state: { vorlage: neu, eintragenIn: kopf(vorlage).gegenrichtungId ? undefined : id } satisfies Uebergabe });
  }

  /** Die Frage ist beantwortet: Sie soll nach einem Neuladen der Seite nicht wiederkommen. */
  function vergissFrage() {
    setEintragenIn(null);
    navigiere(ort.pathname + ort.search, { replace: true, state: null });
  }

  async function trageGegenrichtungEin() {
    const ziel = eintragenIn;
    vergissFrage();
    if (!ziel || id === null) return;
    try {
      const g = await ablage.lade(ziel);
      await ablage.speichere(ziel, setzeGegenrichtung(g.vorlage, id), g.stand);
      setMeldung('In der Ausgangsvorlage als Gegenrichtung eingetragen.');
    } catch (f) {
      setFehler(meldungVon(f));
    }
  }

  /** Löscht die geöffnete Vorlage nach Rückfrage und geht zur Übersicht; ungespeicherte Änderungen gehen mit. */
  async function loesche() {
    if (id === null || !ablage.loesche) return;
    const folge = ablage.art === 'admin' ? 'Die Datei wird entfernt; die Tabelle verschwindet für Fahrgäste sofort.' : 'Die Tabelle liegt nur auf diesem Gerät und lässt sich nicht wiederherstellen.';
    if (!window.confirm(`„${kopf(vorlage).titel || 'Ohne Titel'}“ löschen? ${folge}`)) return;
    setFehler(null);
    try {
      await ablage.loesche(id);
      navigiere(ablage.pfadListe);
    } catch (f) {
      setFehler(meldungVon(f));
    }
  }

  /** Neue Adresse für die gespeicherte Tabelle; die alte leitet weiter. */
  async function aendereAdresse() {
    if (id === null || !ablage.benenneUm) return;
    const wunsch = window.prompt('Adresse der Tabelle (der Teil nach /tabelle/). Leer lassen, um sie neu aus dem Titel zu bilden. Die bisherige Adresse leitet weiter.', id);
    if (wunsch === null || wunsch.trim() === id) return;
    setFehler(null);
    try {
      const neu = await ablage.benenneUm(id, wunsch.trim() === '' ? null : wunsch.trim());
      if (neu.id !== id) navigiere(ablage.pfadEditor(neu.id), { replace: true });
    } catch (f) {
      setFehler(meldungVon(f));
    }
  }

  if (ladeFehler) {
    return (
      <>
        <p className={stil.fehler} role="alert">
          {ladeFehler}
        </p>
        <p>
          <Link to={ablage.pfadListe}>Zurück zur Übersicht</Link>
        </p>
      </>
    );
  }
  if (!geladen) return <p className={stil.leise}>Lädt …</p>;

  const auskunftFehler = auskunft?.fehler ?? [];
  const eintraege = abschnitte(vorlage).flatMap((a) => a.zeilen).filter((z) => z.art === 'halt');
  const bekannteZeilen = auskunft && auskunft.zeilen.length === haltzeilen(vorlage).length ? auskunft.zeilen.filter((z) => !z.unbekannt).length : null;
  const titel = kopf(vorlage).titel || (id === null ? 'Neue Vorlage' : 'Ohne Titel');
  // Die Gegenrichtung lässt sich hier bearbeiten, wenn sie in derselben Ablage liegt: bei eigenen Tabellen also nur
  // eine eigene, nicht eine Vorlage des Servers.
  const gegenId = geladen ? kopf(vorlage).gegenrichtungId : undefined;
  const gegenEditor = gegenId && (ablage.art === 'admin' || eigeneKennungen().includes(gegenId)) ? ablage.pfadEditor(gegenId) : null;
  const darfSpeichern = !speichert && auskunftFehler.length === 0 && (id === null || verlauf.ungespeichert);

  return (
    <div className={stil.editor}>
      <div className={stil.leiste}>
        <Link to={ablage.pfadListe} onClick={verlasse}>
          ← {ablage.art === 'admin' ? 'Vorlagen' : 'Eigene Tabellen'}
        </Link>
        <h1>
          {titel}
          {ungespeichert && <span title="Ungespeicherte Änderungen"> *</span>}
        </h1>
        {gegenEditor && (
          <Link to={gegenEditor} onClick={verlasse} className={`${stil.knopf} ${stil.knopfLink}`} title="Die Tabelle der Gegenrichtung bearbeiten">
            ⇄ Gegenrichtung bearbeiten
          </Link>
        )}
        <span className={stil.knopfzeile}>
          <button type="button" className={stil.knopf} disabled={!verlauf.kannZurueck} onClick={verlauf.zurueck} aria-label="Rückgängig" title="Rückgängig (Strg+Z)">
            ↶
          </button>
          <button type="button" className={stil.knopf} disabled={!verlauf.kannVor} onClick={verlauf.vor} aria-label="Wiederholen" title="Wiederholen (Strg+Umschalt+Z)">
            ↷
          </button>
          <button type="button" className={stil.knopf} onClick={() => setJson(true)}>
            JSON
          </button>
          <button type="button" className={`${stil.knopf} ${stil.haupt}`} disabled={!darfSpeichern} onClick={() => speichere()}>
            Speichern
          </button>
          {id !== null && (
            <button
              type="button"
              className={stil.knopf}
              disabled={speichert || auskunftFehler.length > 0}
              onClick={speichereUnter}
              title="Den jetzigen Stand als neue Tabelle ablegen; diese hier bleibt unverändert."
            >
              Speichern unter …
            </button>
          )}
          {id !== null && ablage.benenneUm && (
            <button
              type="button"
              className={stil.knopf}
              disabled={speichert || verlauf.ungespeichert}
              onClick={aendereAdresse}
              title={verlauf.ungespeichert ? 'Erst speichern: Die Adresse gilt für die gespeicherte Tabelle.' : 'Die Adresse (den Link) der Tabelle ändern oder neu aus dem Titel bilden; die bisherige leitet weiter.'}
            >
              Adresse …
            </button>
          )}
          {id !== null && ablage.loesche && (
            <button type="button" className={stil.knopf} disabled={speichert} onClick={loesche}>
              Löschen
            </button>
          )}
          <HandbuchLink className={`${stil.knopf} ${stil.knopfLink}`} />
        </span>
      </div>

      {id !== null && !ungespeichert && (
        <p className={stil.leise}>
          <Link to={ablage.pfadTabelle(id)} target={ablage.art === 'admin' ? '_blank' : undefined}>
            Fertige Tabelle ansehen
          </Link>
        </p>
      )}
      {meldung && <p role="status">{meldung}</p>}
      {fehler && (
        <p className={stil.fehler} role="alert">
          {fehler}
        </p>
      )}
      {auskunftFehler.length > 0 && (
        <div className={stil.warnung} role="alert">
          <strong>So lässt sich die Vorlage nicht speichern:</strong>
          <ul>
            {auskunftFehler.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </div>
      )}
      {veraltet && (
        <div className={stil.warnung} role="alert">
          Die Vorlage wurde inzwischen an anderer Stelle geändert.
          <span className={stil.knopfzeile}>
            <button type="button" className={stil.knopf} onClick={ladeNeu}>
              Neu laden (meine Änderungen verwerfen)
            </button>
            <button type="button" className={stil.knopf} onClick={() => speichere(true)}>
              Überschreiben
            </button>
          </span>
        </div>
      )}
      {eintragenIn && (
        <div className={stil.warnung}>
          Soll diese Tabelle auch in der Ausgangsvorlage als Gegenrichtung eingetragen werden?
          <span className={stil.knopfzeile}>
            <button type="button" className={stil.knopf} onClick={trageGegenrichtungEin}>
              Ja, eintragen
            </button>
            <button type="button" className={stil.knopf} onClick={vergissFrage}>
              Nein
            </button>
          </span>
        </div>
      )}

      <div className={stil.reiter} role="tablist" aria-label="Ansicht">
        <button type="button" role="tab" aria-selected={reiter === 'formular'} onClick={() => setReiter('formular')}>
          Formular
        </button>
        <button type="button" role="tab" aria-selected={reiter === 'vorschau'} onClick={() => setReiter('vorschau')}>
          Vorschau
        </button>
      </div>
      <div className={stil.spalten} data-reiter={reiter}>
        <form className={stil.formular} onSubmit={(e) => e.preventDefault()}>
          <Kopfdaten k={k} onGegenrichtungErzeugen={erzeugeGegenrichtung} darfErzeugen={id !== null && !ungespeichert} />
          <Linienwahl k={k} />
          <Signetwahl k={k} />
          <Zeilenliste k={k} />
          <Anschlusswahl k={k} />
        </form>
        <Vorschau vorlage={vorlage} bekannteZeilen={bekannteZeilen} halte={eintraege.length} />
      </div>

      {json && <JsonDialog vorlage={vorlage} onUebernehmen={aendere} onSchliessen={() => setJson(false)} />}
    </div>
  );
}
