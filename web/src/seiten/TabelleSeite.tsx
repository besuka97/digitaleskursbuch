import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { parseTagesauswahl, VERKEHRSMITTEL, type Tabelle, type TabellenNachbar, type Tagesart, type Uebersicht } from '@kursbuch/shared';
import { ApiFehler, ladeUebersicht } from '../api';
import { Bildfahrplan, type Zeitachse } from '../komponenten/Bildfahrplan';
import { Fahrplantabelle } from '../komponenten/Fahrplantabelle';
import { useFlacheTabelle } from '../flach';
import { formatLaufend, parseLaufend, startTag } from '../laufend';
import { useLaufend } from '../laufendLaden';
import { useGegenTage } from '../gegenLaden';
import { laufhinweise } from '../laufhinweise';
import { Hinweis } from '../komponenten/Hinweis';
import { Kennzeichen } from '../komponenten/Kennzeichen';
import { Kopf } from '../komponenten/Kopf';
import { Signete } from '../komponenten/Signete';
import { FehlerMelden } from '../komponenten/FehlerMelden';
import { KuerzelLegende } from '../komponenten/KuerzelLegende';
import { Tagesauswahl } from '../komponenten/Tagesauswahl';
import { useSeitentitel } from '../seitentitel';
import { mitRandzeiten } from '../randzeiten';
import { ohneFernverkehr, setzeOhneFernverkehr } from '../fernverkehr';
import { bekannteWahl, filtereStartZiel, type StartZiel } from '../startZiel';
import { serverQuelle, type Tabellenquelle } from '../tabellenquelle';
import { formatDatum, heuteIso, jetztSekunden, tagKurz } from '../zeit';
import { ladeSitzung } from '../admin/adminApi';
import stil from './TabelleSeite.module.css';

function kurzDatum(iso: string): string {
  return `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.`;
}

/** Kurze Bezeichnung der Tagesauswahl für die Kopfleiste. */
function tageKurz(auswahl: string): string {
  const a = parseTagesauswahl(auswahl);
  if (!a) return 'Tage';
  switch (a.art) {
    case 'mo-fr':
      return 'Mo–Fr';
    case 'mo-fr-schule':
      return 'Mo–Fr Schule';
    case 'mo-fr-ferien':
      return 'Mo–Fr Ferien';
    case 'sa':
      return 'Sa';
    case 'so':
      return 'So/Feiertag';
    case 'tag':
      return kurzDatum(a.datum);
    case 'bereich':
      return `${kurzDatum(a.von)}–${kurzDatum(a.bis)}`;
    case 'tage':
      return a.daten.length <= 2 ? a.daten.map(kurzDatum).join(' + ') : `${kurzDatum(a.daten[0])} + ${a.daten.length - 1} Tage`;
    default:
      return 'Tagesgruppen';
  }
}

const TAGESART_LANG: Record<Tagesart, string> = {
  'mo-fr': 'Montag bis Freitag',
  'mo-fr-schule': 'Montag bis Freitag an Schultagen',
  'mo-fr-ferien': 'Montag bis Freitag in den Schulferien',
  sa: 'Samstag',
  so: 'Sonn- und Feiertag',
};

function tageText(t: Tabelle): string {
  const a = parseTagesauswahl(t.tage.auswahl);
  if (!a || t.tage.anzahl === 0 || !t.tage.von || !t.tage.bis) return 'Für diese Auswahl liegen keine Tage im Fahrplanzeitraum.';
  if (a.art === 'tag') return `Fahrplan für ${formatDatum(a.datum)}`;
  const zeitraum = `${formatDatum(t.tage.von, false)} bis ${formatDatum(t.tage.bis, false)}`;
  if (a.art === 'bereich') return `Fahrplan vom ${zeitraum}`;
  if (a.art === 'tage') return `Fahrplan für ${a.daten.map((d) => formatDatum(d)).join('; ')}`;
  const art = a.art === 'gruppen' ? 'Gewählte Tagesgruppen' : TAGESART_LANG[a.art];
  return `${art}, ${t.tage.anzahl} ${t.tage.anzahl === 1 ? 'Tag' : 'Tage'} vom ${zeitraum}`;
}

function istGesamtArt(t: Tabelle): boolean {
  return t.art !== 'linie';
}

/** Welche Feiertags- und Schulferienregel für die Tabelle gilt. */
function regelText(t: Tabelle): string {
  return `Feiertage: ${t.regeln.feiertage}${t.regeln.schulferien ? ` · Schulferien: ${t.regeln.schulferien}` : ''}`;
}

/** Wählbare Schriftgrößen der Tabelle als Faktor; die Wahl bleibt auf dem Gerät gespeichert. */
const SCHRIFTEN = [0.75, 0.875, 1, 1.125, 1.25, 1.5, 1.75];
const SCHRIFT_NORMAL = 2;
const SCHRIFT_SCHLUESSEL = 'kursbuch.schrift';

function useSchrift(): [number, (stufe: number) => void] {
  const [stufe, setStufe] = useState<number>(() => {
    try {
      const gemerkt = Number(localStorage.getItem(SCHRIFT_SCHLUESSEL) ?? SCHRIFT_NORMAL);
      if (Number.isInteger(gemerkt) && gemerkt >= 0 && gemerkt < SCHRIFTEN.length) return gemerkt;
    } catch {
      // kein Speicher verfügbar: normale Größe
    }
    return SCHRIFT_NORMAL;
  });
  const setze = (neu: number) => {
    const begrenzt = Math.max(0, Math.min(SCHRIFTEN.length - 1, neu));
    setStufe(begrenzt);
    try {
      localStorage.setItem(SCHRIFT_SCHLUESSEL, String(begrenzt));
    } catch {
      // ohne Speicher gilt die Wahl nur für diese Ansicht
    }
  };
  return [stufe, setze];
}

/** Maßstäbe des Bildfahrplans als Faktor, getrennt für Zeit und Strecke; die Wahl bleibt auf dem Gerät gespeichert. */
const BILD_STUFEN = [0.125, 0.1875, 0.25, 0.375, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];
const BILD_NORMAL = 6;

function useBildStufe(schluessel: string): [number, (stufe: number) => void] {
  const [stufe, setStufe] = useState<number>(() => {
    try {
      const gemerkt = Number(localStorage.getItem(schluessel) ?? BILD_NORMAL);
      if (Number.isInteger(gemerkt) && gemerkt >= 0 && gemerkt < BILD_STUFEN.length) return gemerkt;
    } catch {
      // kein Speicher verfügbar: normale Größe
    }
    return BILD_NORMAL;
  });
  const setze = (neu: number) => {
    const begrenzt = Math.max(0, Math.min(BILD_STUFEN.length - 1, neu));
    setStufe(begrenzt);
    try {
      localStorage.setItem(schluessel, String(begrenzt));
    } catch {
      // ohne Speicher gilt die Wahl nur für diese Ansicht
    }
  };
  return [stufe, setze];
}

const prozent = (faktor: number) => `${Math.round(faktor * 100)} %`;

/** Ein Schalter, dessen Stellung auf dem Gerät bleibt. */
function useSchalter(schluessel: string): [boolean, (wert: boolean) => void] {
  const [wert, setWert] = useState<boolean>(() => {
    try {
      return localStorage.getItem(schluessel) === '1';
    } catch {
      return false;
    }
  });
  const setze = (neu: boolean) => {
    setWert(neu);
    try {
      localStorage.setItem(schluessel, neu ? '1' : '0');
    } catch {
      // ohne Speicher gilt die Wahl nur für diese Ansicht
    }
  };
  return [wert, setze];
}

/** Überholungen in der Tabelle zeigen (Spalten tauschen an der Überholstelle). */
const useUeberholungen = () => useSchalter('kursbuch.ueberholungen');
/** Auch dort jede Fahrt einzeln zeigen, wo die Vorlage Taktverkehr zusammenfasst. */
const useAlleFahrten = () => useSchalter('kursbuch.alleFahrten');
/** Ankunft beim Einscheren und Abfahrt beim Ausscheren zeigen (`mitRandzeiten`). */
const useRandzeiten = () => useSchalter('kursbuch.randzeiten');
/** Anschlussleisten ausblenden; gemerkt wird das Abschalten, damit sie ohne Zutun zu sehen sind. */
const useOhneAnschluesse = () => useSchalter('kursbuch.ohneAnschluesse');

const ZEITACHSE_SCHLUESSEL = 'kursbuch.zeitachse';

/** Lauf der Zeit im Bildfahrplan; die Wahl bleibt auf dem Gerät gespeichert. Üblich ist in Deutschland senkrecht. */
function useZeitachse(): [Zeitachse, (wert: Zeitachse) => void] {
  const [wert, setWert] = useState<Zeitachse>(() => {
    try {
      if (localStorage.getItem(ZEITACHSE_SCHLUESSEL) === 'waagrecht') return 'waagrecht';
    } catch {
      // kein Speicher verfügbar: Vorgabe gilt
    }
    return 'senkrecht';
  });
  const setze = (neu: Zeitachse) => {
    setWert(neu);
    try {
      localStorage.setItem(ZEITACHSE_SCHLUESSEL, neu);
    } catch {
      // ohne Speicher gilt die Wahl nur für diese Ansicht
    }
  };
  return [wert, setze];
}

/** Auf-/Zu-Zustand, der beim Wechsel zwischen Tabellen erhalten bleibt. */
function useGemerkt(schluessel: string, vorgabe: () => boolean): [boolean, (wert: boolean) => void] {
  const [wert, setWert] = useState<boolean>(() => {
    try {
      const gemerkt = sessionStorage.getItem(schluessel);
      if (gemerkt !== null) return gemerkt === '1';
    } catch {
      // kein Speicher verfügbar: Vorgabe gilt
    }
    return vorgabe();
  });
  const setze = (neu: boolean) => {
    setWert(neu);
    try {
      sessionStorage.setItem(schluessel, neu ? '1' : '0');
    } catch {
      // ohne Speicher gilt die Wahl nur für diese Ansicht
    }
  };
  return [wert, setze];
}

/** Tabelle einer Vorlage des Servers. */
/** Liniennamen in der Titelleiste: RE5 vor RE11, danach S1. */
const NACH_NAME = new Intl.Collator('de', { numeric: true });

export function TabelleSeite() {
  const { vorlageId = '' } = useParams();
  const quelle = useMemo(() => serverQuelle(vorlageId), [vorlageId]);
  return <TabellenAnsicht quelle={quelle} kopierbar={vorlageId} />;
}

interface AnsichtProps {
  quelle: Tabellenquelle;
  /** Kennung der Vorlage des Servers: Aus ihr lässt sich eine eigene Tabelle machen, Angemeldete ändern sie selbst. */
  kopierbar?: string;
}

/** Die Verkehrstage einer Adresse ohne Angabe; sie stehen deshalb auch nicht in der Adresse. */
const STANDARD_TAGE = 'laufend';

/** Die Tabellenseite, unabhängig davon, woher die Tabelle kommt. */
export function TabellenAnsicht({ quelle: quelleRoh, kopierbar }: AnsichtProps) {
  // Nur Nahverkehr: Die Wahl liest jede Anfrage selbst (`ohneFernverkehr`); eine neue Quelle lässt alles neu laden.
  const [ohneFern, setOhneFernZustand] = useState(ohneFernverkehr);
  const setOhneFern = (ohne: boolean) => {
    setzeOhneFernverkehr(ohne);
    setOhneFernZustand(ohne);
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const quelle = useMemo(() => ({ ...quelleRoh }), [quelleRoh, ohneFern]);
  const [parameter, setParameter] = useSearchParams();
  const navigate = useNavigate();
  // Ohne Angabe gilt der fortlaufende Fahrplan ab jetzt. Er braucht den Fahrplanzeitraum aus der Übersicht;
  // ist sie nicht zu bekommen, zeigt die Seite stattdessen Mo–Fr.
  const [ohneUebersicht, setOhneUebersicht] = useState(false);
  const tage = parameter.get('tage') ?? (ohneUebersicht ? 'mo-fr' : STANDARD_TAGE);
  // Betriebsfahrt-Stücke (Halte ohne Ein- und Ausstieg am Anfang und Ende der Fahrten) sind nur auf Wunsch zu sehen.
  const betrieb = parameter.get('betrieb') === '1';
  // Bildfahrplan statt Tabelle; jeder andere Wert ist die Tabelle.
  const bild = parameter.get('ansicht') === 'bild';
  const [zeitachse, setZeitachse] = useZeitachse();
  // Im Bildfahrplan lässt sich jede Richtung ausblenden; nie beide zugleich.
  const [ohneRichtung, setOhneRichtung] = useState<{ hin: boolean; gegen: boolean }>({ hin: false, gegen: false });
  const schalteRichtung = (richtung: 'hin' | 'gegen') =>
    setOhneRichtung((o) => {
      const andere = richtung === 'hin' ? 'gegen' : 'hin';
      // Wer die letzte sichtbare Richtung ausblendet, bekommt die andere zurück.
      return o[richtung] ? { ...o, [richtung]: false } : { hin: false, gegen: false, [richtung]: true, [andere]: false };
    });
  const [ueberholungen, setUeberholungen] = useUeberholungen();
  const [alleFahrten, setAlleFahrten] = useAlleFahrten();
  const [ohneAnschluesse, setOhneAnschluesse] = useOhneAnschluesse();
  const [randzeiten, setRandzeiten] = useRandzeiten();
  const [zeitStufe, setZeitStufe] = useBildStufe('kursbuch.bild.zeit');
  const [streckenStufe, setStreckenStufe] = useBildStufe('kursbuch.bild.strecke');
  // Mit zwei Fingern lässt sich das Bild stufenlos aufziehen: je Achse ein Faktor auf ihre Stufe, bis sie neu gewählt wird.
  const [bildFein, setBildFein] = useState({ zeit: 1, strecke: 1 });
  const zoomeBild = useCallback((zeit: number, strecke: number) => {
    const begrenzt = (f: number) => Math.max(0.1, Math.min(10, f));
    setBildFein((f) => ({ zeit: begrenzt(f.zeit * zeit), strecke: begrenzt(f.strecke * strecke) }));
  }, []);
  // Gilt für alle Tabellen, bis der Tab geschlossen wird; steht deshalb nicht in der Adresse.
  const [vergangen, merkeVergangen] = useGemerkt('kursbuch.vergangen', () => false);

  const [tabelleEinzeln, setTabelle] = useState<Tabelle | null>(null);
  /** Schlüssel der Quelle, zu der die gezeigte Tabelle gehört. */
  const [geladenFuer, setGeladenFuer] = useState<string | null>(null);
  /** Zählt die Wiederholungen nach „zu viele Anfragen“. */
  const [versuch, setVersuch] = useState(0);
  const [fehlerEinzeln, setFehler] = useState<ApiFehler | null>(null);
  const [laedtEinzeln, setLaedt] = useState(true);
  const [uebersicht, setUebersicht] = useState<Uebersicht | null>(null);
  // Auf großen Bildschirmen ist die Steuerung anfangs offen, auf kleinen gehört der Platz der Tabelle.
  const [leiste, setLeiste] = useState<HTMLElement | null>(null);
  // Schmale Bildschirme: Was nicht ständig gebraucht wird, steht hinter „Mehr“ statt als Knopf in der Leiste.
  const [mehrOffen, setMehrOffen] = useState(false);
  const mehrRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!mehrOffen) return;
    const zu = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !mehrRef.current?.contains(e.target as Node)) setMehrOffen(false);
    };
    document.addEventListener('pointerdown', zu);
    document.addEventListener('keydown', zu);
    return () => {
      document.removeEventListener('pointerdown', zu);
      document.removeEventListener('keydown', zu);
    };
  }, [mehrOffen]);
  useFlacheTabelle(leiste);
  const [steuerungOffen, setSteuerungOffen] = useGemerkt('kursbuch.steuerung', () => window.innerWidth >= 900 && window.innerHeight >= 700);
  const [schrift, setSchriftStufe] = useSchrift();
  // Mit zwei Fingern lässt sich die Tabelle stufenlos aufziehen: ein Faktor auf die Stufe, bis eine Stufe neu gewählt wird.
  const [schriftFein, setSchriftFein] = useState(1);
  const setSchrift = (stufe: number) => (setSchriftFein(1), setSchriftStufe(stufe));
  const zoomeTabelle = useCallback((faktor: number) => setSchriftFein((f) => f * faktor), []);
  const [legendeOffen, setLegendeOffen] = useGemerkt('kursbuch.legende', () => false);

  useEffect(() => {
    ladeUebersicht().then(setUebersicht, () => setOhneUebersicht(true));
  }, []);

  // „Bearbeiten“ ändert die gezeigte Tabelle. Eine Vorlage des Servers ändern nur Angemeldete; alle anderen
  // (und auf Wunsch auch sie) bekommen eine eigene Kopie, die der Editor danach nur noch überschreibt.
  // Die Knöpfe stehen in der Titelleiste; bis die Sitzung beantwortet ist, gibt es keinen.
  const [admin, setAdmin] = useState<boolean | null>(null);
  const fragtSitzung = kopierbar !== undefined;
  useEffect(() => {
    if (!fragtSitzung) return;
    let aktuell = true;
    ladeSitzung().then(
      (s) => aktuell && setAdmin(s.angemeldet),
      () => aktuell && setAdmin(false),
    );
    return () => {
      aktuell = false;
    };
  }, [fragtSitzung]);
  const bearbeiten = useMemo((): { ziel: string; text: string; erklaerung: string; admin?: boolean }[] => {
    if (quelle.bearbeiten) return [{ ziel: quelle.bearbeiten, text: 'Bearbeiten', erklaerung: 'Diese Tabelle ändern.' }];
    if (kopierbar === undefined || admin === null) return [];
    const wege: { ziel: string; text: string; erklaerung: string; admin?: boolean }[] = [];
    // Angemeldete haben beide Wege und müssen sie auseinanderhalten können; alle anderen sehen schlicht „Bearbeiten“.
    if (admin) {
      wege.push({ ziel: `/admin/vorlagen/${encodeURIComponent(kopierbar)}/bearbeiten`, text: 'Auf dem Server bearbeiten', erklaerung: 'Ändert die Vorlage auf dem Server, für alle.', admin: true });
    }
    if (uebersicht?.eigeneTabellen) {
      wege.push({
        ziel: `/eigene/neu?von=${encodeURIComponent(kopierbar)}`,
        text: admin ? 'Als eigene Tabelle bearbeiten' : 'Bearbeiten',
        erklaerung: 'Legt eine eigene Kopie an; sie bleibt auf diesem Gerät.',
      });
    }
    return wege;
  }, [quelle, kopierbar, admin, uebersicht]);

  // Fortlaufende Ansicht: Tage hintereinander, an den Rändern wird nachgeladen. Ihre Tabelle nimmt denselben Weg
  // durch die Seite wie die eines einzelnen Tages.
  const laufend = useMemo(() => parseLaufend(tage), [tage]);
  const feed = uebersicht?.feed ?? null;
  // Jeder Sprung zählt, auch einer zum selben Ziel („Jetzt“ bei unveränderter Adresse, „Noch einmal versuchen“).
  const [sprungNr, setSprungNr] = useState(0);
  const stelleLinks = useRef<(() => { datum: string; zeit: number | null } | null) | null>(null);
  // Tag und Uhrzeit des Starts gelten je Sprung: Ein Datumswechsel um Mitternacht setzt die Ansicht nicht neu auf.
  const laufendBeginn = useMemo(() => {
    if (!laufend || !feed) return null;
    const datum = startTag(laufend, heuteIso(), feed);
    // Eine Uhrzeit aus der Adresse gilt nur an ihrem Tag, nicht an einem, auf den der Fahrplanzeitraum ihn begrenzt.
    if (laufend.ab !== null) return { datum, zeit: datum === laufend.ab ? laufend.zeit : null };
    return { datum, zeit: datum === heuteIso() ? jetztSekunden() : null };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quelle, laufend, feed?.von, feed?.bis, sprungNr]);
  const laufendStart = laufendBeginn?.datum ?? null;
  const fortlaufend = useLaufend(quelle, laufendStart, sprungNr, betrieb, feed, (datum) => setzeTage(formatLaufend(datum)));
  // Die gezeigte Tabelle kommt ohne Umweg aus der fortlaufenden Ansicht: Ein Zeichnen mit der Tabelle von vorher
  // setzte die Lage des Ausschnitts zurück. Bis der erste Tag da ist, bleibt die bisherige Tabelle stehen.
  const geladen = laufend ? (fortlaufend.tabelle ?? tabelleEinzeln) : tabelleEinzeln;
  const hatRandzeiten = geladen?.spalten.some((s) => s.zellenRand) === true;
  const tabelle = useMemo(() => (geladen ? mitRandzeiten(geladen, randzeiten) : geladen), [geladen, randzeiten]);
  const fehler = laufend ? fortlaufend.fehler : fehlerEinzeln;
  const laedt = laufend ? fortlaufend.laedt || (!fortlaufend.tabelle && !fortlaufend.fehler) : laedtEinzeln;
  useEffect(() => {
    // Beim Wechsel zu anderen Verkehrstagen bleibt die fortlaufende Tabelle stehen, bis die neue geladen ist.
    if (!laufend || !fortlaufend.tabelle) return;
    setTabelle(fortlaufend.tabelle);
    setGeladenFuer(quelle.schluessel);
    setFehler(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [laufend, fortlaufend.tabelle]);

  useEffect(() => {
    if (laufend) return;
    const abbruch = new AbortController();
    setLaedt(true);
    quelle.tabelle(tage, betrieb, vergangen, abbruch.signal).then(
      (t) => {
        setTabelle(t);
        setGeladenFuer(quelle.schluessel);
        setFehler(null);
        setLaedt(false);
      },
      (f) => {
        if (f instanceof ApiFehler) {
          setFehler(f);
          setLaedt(false);
        }
      },
    );
    return () => abbruch.abort();
  }, [quelle, tage, laufend, betrieb, vergangen, versuch]);

  // Bildfahrplan: die Gegenrichtung dazu. Ihre Quelle nennt die Quelle selbst (eigene Tabellen) oder die Tabelle.
  const [gegenQuelle, setGegenQuelle] = useState<Tabellenquelle | null>(null);
  /** Steht fest, ob es eine Gegenrichtung gibt? */
  const [gegenGeklaert, setGegenGeklaert] = useState(false);
  const gegenId = tabelle && geladenFuer === quelle.schluessel ? tabelle.vorlage.gegenrichtungId : undefined;
  useEffect(() => {
    setGegenQuelle(null);
    setGegenGeklaert(false);
    if (!bild) return;
    let aktuell = true;
    const setze = (q: Tabellenquelle | null) => {
      if (!aktuell) return;
      setGegenQuelle(q);
      setGegenGeklaert(true);
    };
    if (quelle.gegenQuelle) quelle.gegenQuelle().then(setze, () => setze(null));
    else if (gegenId !== undefined) setze(gegenId ? serverQuelle(gegenId) : null);
    return () => {
      aktuell = false;
    };
  }, [quelle, gegenId, bild]);
  // Tagesgruppen gehören zu einer Tabelle: Die Gegenrichtung hätte andere.
  const mitGruppen = tage.startsWith('g:');
  const auswahlGegen = !laufend && !mitGruppen && tabelle && geladenFuer === quelle.schluessel ? tabelle.tage.auswahl : null;
  const [gegenEinzeln, setGegenEinzeln] = useState<{ fuer: string; tabelle: Tabelle | null; fehler: string | null } | null>(null);
  const gegenSchluessel = gegenQuelle && auswahlGegen !== null ? `${gegenQuelle.schluessel}|${auswahlGegen}|${betrieb}|${vergangen}` : null;
  useEffect(() => {
    if (!gegenQuelle || auswahlGegen === null || gegenSchluessel === null) return;
    const abbruch = new AbortController();
    gegenQuelle.tabelle(auswahlGegen, betrieb, vergangen, abbruch.signal).then(
      (t) => setGegenEinzeln({ fuer: gegenSchluessel, tabelle: t, fehler: null }),
      (f) => f instanceof ApiFehler && setGegenEinzeln({ fuer: gegenSchluessel, tabelle: null, fehler: f.meldung }),
    );
    return () => abbruch.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gegenSchluessel]);
  // Fortlaufend lädt die Gegenrichtung genau die Tage der gezeigten Richtung: Was nachgeladen und verworfen wird,
  // entscheidet allein deren Lage.
  const tageImBild = useMemo(
    () => (bild && laufend && fortlaufend.tabelle ? [...new Set(fortlaufend.tabelle.spalten.map((s) => s.datum))].sort() : []),
    [bild, laufend, fortlaufend.tabelle],
  );
  const gegenLaufend = useGegenTage(bild && laufend ? gegenQuelle : null, tageImBild, betrieb);

  // Einmal je geladener Tabelle bestimmen, sonst spränge die Ansicht bei jedem Neuzeichnen zur aktuellen Uhrzeit zurück.
  const startZeit = useMemo(() => (tage === heuteIso() ? jetztSekunden() : null), [tabelle, tage]);

  useSeitentitel(tabelle ? `${tabelle.art === 'linie' ? tabelle.linie.name : 'Gesamtfahrplan'} ${tabelle.vorlage.titel}` : null);

  // Die Wahl der Tage ersetzt den Verlaufseintrag: „Zurück“ verlässt die Tabelle, statt Tage zurückzublättern.
  const adresse = (t: string, b: boolean, a = bild): Record<string, string> => ({ ...(t === STANDARD_TAGE ? {} : { tage: t }), ...(b ? { betrieb: '1' } : {}), ...(a ? { ansicht: 'bild' } : {}) });
  /** Zwischen Tabelle und Bildfahrplan wechseln; fortlaufend bleibt die Stelle am Anfang des Ausschnitts. */
  const setzeBild = (wert: boolean) => {
    const stelle = laufend ? stelleLinks.current?.() : null;
    if (laufend) setSprungNr((n) => n + 1);
    setParameter(mitWahl(adresse(stelle ? formatLaufend(stelle.datum, stelle.zeit) : tage, betrieb, wert), inAdresse), { replace: true });
  };
  // Start und Ziel stehen in der Adresse und gelten für diese Tabelle: Tage und Betriebsfahrten behalten sie,
  // Links zu anderen Tabellen nicht.
  const vonParameter = parameter.get('von');
  const nachParameter = parameter.get('nach');
  const mitWahl = (a: Record<string, string>, w: StartZiel) => ({ ...a, ...(w.von !== null ? { von: w.von } : {}), ...(w.nach !== null ? { nach: w.nach } : {}) });
  const inAdresse: StartZiel = { von: vonParameter, nach: nachParameter };
  const setzeTage = (wert: string) => {
    if (parseLaufend(wert)) setSprungNr((n) => n + 1);
    setParameter(mitWahl(adresse(wert, betrieb), inAdresse), { replace: true });
  };
  const setzeBetrieb = (wert: boolean) => setParameter(mitWahl(adresse(tage, wert), inAdresse), { replace: true });
  /** Adresse dieser Tabelle für andere Verkehrstage; Start und Ziel bleiben gewählt. */
  const pfadFuerTage = (t: string) => {
    const p = new URLSearchParams(mitWahl(adresse(t, betrieb), inAdresse)).toString();
    return `${quelle.pfad}${p ? `?${p}` : ''}`;
  };
  const setzeWahl = (w: StartZiel) => setParameter(mitWahl(adresse(tage, betrieb), w), { replace: true });
  const wahl = useMemo(() => (tabelle ? bekannteWahl(tabelle, vonParameter, nachParameter) : { von: null, nach: null }), [tabelle, vonParameter, nachParameter]);
  const gezeigteTabelle = useMemo(() => (tabelle ? filtereStartZiel(tabelle, wahl) : null), [tabelle, wahl]);
  const setzeVergangen = (wert: boolean) => {
    // Ohne vergangene Tage kann eine gewählte Tagesgruppe wegfallen; mit ihnen bleibt jede bestehen.
    if (!wert && tage.startsWith('g:')) setzeTage('mo-fr');
    merkeVergangen(wert);
  };
  const pfadMitTagen = (pfad: string, t = tage) => {
    const p = new URLSearchParams(adresse(t, betrieb)).toString();
    return `${pfad}${p ? `?${p}` : ''}`;
  };
  const mitTagen = (id: string, t = tage) => pfadMitTagen(`/tabelle/${encodeURIComponent(id)}`, t);

  if (fehler && (!tabelle || geladenFuer !== quelle.schluessel || fehler.status === 404 || fehler.status === 400)) {
    const nurAuswahl = (tabelle !== null && geladenFuer === quelle.schluessel) || fehler.meldung.includes('Tages');
    return (
      <>
        <Kopf />
        <Hinweis titel={fehler.meldung} zurStartseite>
          {nurAuswahl && (
            <p>
              <Link to={quelle.pfad}>Fahrplan für Montag bis Freitag anzeigen</Link>
            </p>
          )}
          {fehler.status === 429 && (
            <p>
              <button
                type="button"
                onClick={() => {
                  setVersuch((v) => v + 1);
                  setSprungNr((n) => n + 1);
                }}
              >
                Noch einmal versuchen
              </button>
            </p>
          )}
          {quelle.bearbeiten && (
            <p>
              <Link to={quelle.bearbeiten}>Tabelle bearbeiten</Link>
            </p>
          )}
        </Hinweis>
      </>
    );
  }

  if (!tabelle || !gezeigteTabelle) {
    return (
      <>
        <Kopf />
        <Hinweis titel="Fahrplan wird geladen …" />
      </>
    );
  }

  // Nur die Tabelle der fortlaufenden Ansicht selbst wird fortlaufend gezeichnet, nicht eine, die vom Wechsel übrig ist.
  const istFortlaufend = laufend !== null && laufendStart !== null && fortlaufend.tabelle !== null;
  const tagLinks = fortlaufend.tagLinks ?? laufendStart;
  const gegenStand = gegenEinzeln && gegenEinzeln.fuer === gegenSchluessel ? gegenEinzeln : null;
  const gegenTabelle = !bild || !gegenQuelle ? null : laufend ? gegenLaufend.tabelle : (gegenStand?.tabelle ?? null);
  const gegenFehler = !bild || !gegenQuelle ? null : laufend ? gegenLaufend.fehler : (gegenStand?.fehler ?? null);
  /** Die Gegenrichtung wird noch geladen: Bis dahin steht die Halteachse des fortlaufenden Bildes nicht fest. */
  const gegenOffen = bild && !mitGruppen && (!gegenGeklaert || (gegenQuelle !== null && (laufend ? gegenLaufend.offen : gegenTabelle === null && gegenFehler === null)));
  const beschreibung = laufend && tagLinks ? `Fortlaufender Fahrplan ab ${formatDatum(tagLinks)}` : tageText(tabelle);
  const vm = VERKEHRSMITTEL.find((v) => v.id === tabelle.linie.verkehrsmittel);
  const hinweise = laufhinweise(gezeigteTabelle);
  const andereTagesarten = tabelle.tage.tagesarten.filter((a) => a !== tabelle.tage.auswahl);
  // „Mo–Fr“ in der Adresse kann für Schule oder Ferien stehen; gezeigt wird, was die Tabelle daraus gemacht hat.
  const gezeigt = tage.startsWith('mo-fr') && tabelle.tage.auswahl.startsWith('mo-fr') ? tabelle.tage.auswahl : tage;
  // Eine Ebene zurück: dorthin, woher man kam; bei direktem Aufruf zur Liste, in der die Tabelle steht.
  // Nur wo die Vorlage Taktverkehr zusammenfasst, gibt es etwas zu schalten; der Bildfahrplan zeigt ohnehin jede Fahrt.
  const mitTaktSchalter = tabelle.takt === true && !bild;
  const eltern = quelle.eltern ?? (istGesamtArt(tabelle) ? `/gesamt?art=${tabelle.art}` : vm ? `/v/${vm.id}` : '/');
  const zurueck = () => {
    if ((window.history.state as { idx?: number } | null)?.idx) navigate(-1);
    else navigate(eltern);
  };
  const istGesamt = tabelle.art !== 'linie';
  // Fortlaufend bleibt die Gegenrichtung am Tag, der gerade zu sehen ist; nur „heute, jetzt“ bleibt ohne Datum.
  const tageGegen = laufend && tagLinks && !(laufend.ab === null && tagLinks === heuteIso()) ? formatLaufend(tagLinks) : tage;
  const gegenPfad = (t: string) =>
    quelle.gegenrichtung ? pfadMitTagen(quelle.gegenrichtung, t) : tabelle.vorlage.gegenrichtungId ? mitTagen(tabelle.vorlage.gegenrichtungId, t) : null;
  const gegenrichtung = gegenPfad(tageGegen);
  /** Beim Klick zählt die Stelle, die gerade am linken Rand steht: Tag und Uhrzeit. Der Link selbst nennt nur den Tag. */
  const zurGegenrichtung = (e: React.MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const stelle = istFortlaufend ? stelleLinks.current?.() : null;
    const ziel = stelle ? gegenPfad(formatLaufend(stelle.datum, stelle.zeit)) : null;
    if (!ziel) return;
    e.preventDefault();
    navigate(ziel, { replace: true });
  };
  // Blättern wie im Kursbuch: ganz links zur vorigen, ganz rechts zur nächsten Tabelle. Am Anfang und Ende bleibt der
  // Platz frei, damit die Leiste beim Blättern nicht springt; Tabellen außerhalb des Verzeichnisses blättern nicht.
  const blaettert = tabelle.nachbarn.vor !== null || tabelle.nachbarn.nach !== null;
  const blatt = (nachbar: TabellenNachbar | null, wohin: string, zeichen: string) => {
    if (!blaettert) return null;
    if (!nachbar) return <span className={stil.blatt} aria-hidden="true" />;
    const ziel = `${wohin}: ${nachbar.linie ? `${nachbar.linie} ` : ''}${nachbar.titel}`;
    return (
      <Link to={mitTagen(nachbar.id)} replace className={stil.blatt} aria-label={ziel} title={ziel}>
        <span aria-hidden="true">{zeichen}</span>
      </Link>
    );
  };
  // Hinweise, die für alle Fahrten gelten (etwa Voranmeldung beim Anruflinientaxi), stehen sichtbar über der Tabelle.
  const fuerAlle = tabelle.hinweise.filter((h) => h.zeichen === null);
  const einzelneLinien = tabelle.linien.filter((l) => l.vorlageId !== null);
  // Im Bildfahrplan erklärt der Fuß die Linien; Fußnoten und Hinweiszeichen stehen dort an keiner Fahrt.
  const mitFluegel = !bild && gezeigteTabelle.spalten.some((s) => s.fluegel);
  const anmerkungen = bild
    ? 1 + (istGesamt ? tabelle.linien.length : 0)
    : tabelle.fussnoten.length + tabelle.hinweise.length + hinweise.liste.length + (tabelle.sondertage.length > 0 ? 1 : 0) + (istGesamt ? tabelle.linien.length : 0) + (mitFluegel ? 1 : 0);

  return (
    <div className={stil.seite}>
      <header className={stil.leiste} ref={setLeiste}>
        {blatt(tabelle.nachbarn.vor, 'Vorige Tabelle', '◀')}
        <button type="button" className={stil.heim} aria-label="Zurück" title="Zurück" onClick={zurueck}>
          <span aria-hidden="true">‹</span>
        </button>
        <Link to="/" className={`${stil.heim} ${stil.nurBreit}`} aria-label="Digitales Kursbuch, zur Startseite" title="Startseite">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 11.5 12 4l9 7.5" strokeLinecap="round" />
            <path d="M5.5 10v9.5h13V10" />
          </svg>
        </Link>
        <Link to="/" state={{ suchen: true }} className={`${stil.heim} ${stil.nurBreit}`} aria-label="Linie suchen" title="Linie suchen">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6" />
            <path d="m15 15 5.5 5.5" />
          </svg>
        </Link>
        {tabelle.signete ? (
          <span className={stil.signetband}>
            <Signete linien={tabelle.signete} max={Infinity} />
          </span>
        ) : istGesamt ? (
          <span className={stil.signetband}>
            <Signete linien={tabelle.linien.filter((l) => !l.nurAnschluss).sort((a, b) => NACH_NAME.compare(a.name, b.name))} max={Infinity} />
          </span>
        ) : (
          <Kennzeichen name={tabelle.linie.name} farbe={tabelle.linie.farbe} textfarbe={tabelle.linie.textfarbe} form={tabelle.linie.form} rand={tabelle.linie.rand} verkehrsmittel={tabelle.linie.verkehrsmittel} />
        )}
        <h1 className={stil.titel}>{tabelle.vorlage.titel}</h1>
        {gegenrichtung && (
          <Link to={gegenrichtung} replace className={stil.gegen} aria-label="Gegenrichtung" title="Gegenrichtung" onClick={zurGegenrichtung}>
            <span aria-hidden="true">⇄</span>
          </Link>
        )}
        {(tabelle.fernverkehr || ohneFern) && (
          <button
            type="button"
            className={ohneFern ? `${stil.gegen} ${stil.nurBreit} ${stil.fern} ${stil.fernAus}` : `${stil.gegen} ${stil.nurBreit} ${stil.fern}`}
            aria-pressed={!ohneFern}
            aria-label="Fernverkehr"
            title={ohneFern ? 'Nur Nahverkehr (etwa fürs Deutschlandticket). Fernverkehr wieder einblenden' : 'Fernverkehr ausblenden: nur Nahverkehr, etwa fürs Deutschlandticket'}
            onClick={() => setOhneFern(!ohneFern)}
          >
            <span aria-hidden="true">FV</span>
          </button>
        )}
        <button
          type="button"
          className={bild ? `${stil.gegen} ${stil.nurBreit} ${stil.gedrueckt}` : `${stil.gegen} ${stil.nurBreit}`}
          aria-pressed={bild}
          aria-label="Bildfahrplan"
          title={bild ? 'Zur Tabelle' : 'Bildfahrplan: beide Richtungen als Linien über Zeit und Strecke'}
          onClick={() => setzeBild(!bild)}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M4 4v16h16" />
            <path d="M7 7l10 10M7 17 17 7" />
          </svg>
        </button>
        {mitTaktSchalter && (
          <button
            type="button"
            className={alleFahrten ? `${stil.gegen} ${stil.nurBreit} ${stil.gedrueckt}` : `${stil.gegen} ${stil.nurBreit}`}
            aria-pressed={alleFahrten}
            aria-label="Alle Fahrten einzeln"
            title={alleFahrten ? 'Jede Fahrt steht in ihrer Spalte. Taktverkehr wieder zusammenfassen („alle 10 Min.“)' : 'Alle Fahrten einzeln zeigen, statt Taktverkehr zusammenzufassen („alle 10 Min.“)'}
            onClick={() => setAlleFahrten(!alleFahrten)}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M5 5v14M9.670 5v14M14.330 5v14M19 5v14" />
            </svg>
          </button>
        )}
        {quelle.speichern && (
          <button type="button" className={`${stil.gegen} ${stil.speichern}`} title="Als eigene Tabelle auf diesem Gerät speichern. Bis dahin gibt es sie nur in diesem Tab." onClick={quelle.speichern}>
            Speichern
          </button>
        )}
        {bearbeiten.map((w) => (
          <Link key={w.ziel} to={w.ziel} className={w.admin ? `${stil.gegen} ${stil.nurBreit} ${stil.stiftAdmin}` : `${stil.gegen} ${stil.nurBreit}`} aria-label={w.text} title={`${w.text}. ${w.erklaerung}`}>
            {/* Der Weg der Verwaltung trägt ein A vor dem Stift, damit Angemeldete die beiden auseinanderhalten. */}
            {w.admin && <span aria-hidden="true">A</span>}
            <svg viewBox="0 0 24 24" width={w.admin ? 14 : 18} height={w.admin ? 14 : 18} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 20l1-4.5L16.5 4 20 7.500 8.500 19z" />
              <path d="M14 6.500l3.500 3.500" />
            </svg>
          </Link>
        ))}
        <button
          type="button"
          className={`${stil.schalter} ${stil.nurBreit}`}
          aria-expanded={steuerungOffen}
          aria-controls="steuerung"
          onClick={() => setSteuerungOffen(!steuerungOffen)}
        >
          <span className={stil.unsichtbar}>Verkehrstage und Richtung, gewählt: </span>
          {laufend ? (tagLinks ? tagKurz(tagLinks) : 'Fortlaufend') : tageKurz(gezeigt)}
          <span className={steuerungOffen ? `${stil.pfeil} ${stil.pfeilOffen}` : stil.pfeil} aria-hidden="true" />
        </button>
        <div className={stil.mehr} ref={mehrRef}>
          <button type="button" className={stil.gegen} aria-expanded={mehrOffen} aria-controls="mehr" aria-label="Mehr" title="Mehr" onClick={() => setMehrOffen(!mehrOffen)}>
            <span aria-hidden="true">⋯</span>
          </button>
          {mehrOffen && (
            <nav id="mehr" className={stil.mehrListe} aria-label="Weitere Funktionen" onClick={() => setMehrOffen(false)}>
              <button type="button" aria-expanded={steuerungOffen} aria-controls="steuerung" onClick={() => setSteuerungOffen(!steuerungOffen)}>
                Verkehrstage: {laufend ? (tagLinks ? tagKurz(tagLinks) : 'Fortlaufend') : tageKurz(gezeigt)}
              </button>
              <Link to="/">Startseite</Link>
              <Link to="/" state={{ suchen: true }}>
                Linie suchen
              </Link>
              {(tabelle.fernverkehr || ohneFern) && (
                <button type="button" onClick={() => setOhneFern(!ohneFern)}>
                  {ohneFern ? 'Fernverkehr einblenden' : 'Fernverkehr ausblenden'}
                </button>
              )}
              <button type="button" onClick={() => setzeBild(!bild)}>
                {bild ? 'Zur Tabelle' : 'Bildfahrplan'}
              </button>
              {mitTaktSchalter && (
                <button type="button" aria-pressed={alleFahrten} onClick={() => setAlleFahrten(!alleFahrten)}>
                  {alleFahrten ? 'Taktverkehr zusammenfassen' : 'Alle Fahrten einzeln'}
                </button>
              )}
              {bearbeiten.map((w) => (
                <Link key={w.ziel} to={w.ziel}>
                  {w.text}
                </Link>
              ))}
            </nav>
          )}
        </div>
        {blatt(tabelle.nachbarn.nach, 'Nächste Tabelle', '▶')}
      </header>

      {steuerungOffen && (
        <section id="steuerung" className={stil.steuerung} aria-label="Verkehrstage und Richtung">
          <Tagesauswahl
            schluessel={quelle.schluessel}
            ladeGruppen={quelle.tagesgruppen}
            auswahl={gezeigt}
            tagesarten={tabelle.tage.tagesarten}
            abweichend={tabelle.tage.abweichend}
            feed={uebersicht?.feed ?? null}
            onChange={setzeTage}
            betrieb={betrieb}
            onBetrieb={setzeBetrieb}
            vergangen={vergangen}
            onVergangen={setzeVergangen}
            ueberholungen={ueberholungen}
            onUeberholungen={bild ? undefined : setUeberholungen}
            randzeiten={randzeiten}
            onRandzeiten={hatRandzeiten && !bild ? setRandzeiten : undefined}
            anschluesse={!ohneAnschluesse}
            onAnschluesse={tabelle.leisten?.length && !bild ? (an: boolean) => setOhneAnschluesse(!an) : undefined}
          >
            {tabelle.geschwister.length > 2 && (
              <label className={stil.weitere}>
                Tabelle
                <select value={tabelle.vorlage.id} onChange={(e) => navigate(mitTagen(e.target.value))}>
                  {tabelle.geschwister.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.titel}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {tabelle.gesamt.length > 0 && (
              <label className={stil.weitere}>
                Gesamtansicht
                <select value="" onChange={(e) => e.target.value && navigate(mitTagen(e.target.value))}>
                  <option value="">nur Linie {tabelle.linie.name}</option>
                  {tabelle.gesamt.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.art === 'familie'
                        ? `Linien ${g.linien.map((l) => l.name).join(', ')}`
                        : `Strecke ${g.titel.replace(' → ', ' – ')} (${g.linien.length} Linien)`}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {istGesamt && einzelneLinien.length > 0 && (
              <label className={stil.weitere}>
                Einzelne Linie
                <select value="" onChange={(e) => e.target.value && navigate(mitTagen(e.target.value))}>
                  <option value="">alle Linien</option>
                  {einzelneLinien.map((l) => (
                    <option key={l.vorlageId} value={l.vorlageId!}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {bild && (
              <div className={stil.zeitachse} role="group" aria-label="Richtungen im Bildfahrplan">
                <button type="button" aria-pressed={!ohneRichtung.hin} onClick={() => schalteRichtung('hin')} title="Diese Richtung ein- oder ausblenden">
                  → {tabelle.vorlage.richtung || 'Richtung'}
                </button>
                {(gegenQuelle || gegenTabelle) && (
                  <button type="button" aria-pressed={!ohneRichtung.gegen} onClick={() => schalteRichtung('gegen')} title="Gegenrichtung ein- oder ausblenden">
                    ← {gegenTabelle?.vorlage.richtung || 'Gegenrichtung'}
                  </button>
                )}
              </div>
            )}
            {bild && (
              <div className={stil.zeitachse} role="group" aria-label="Lauf der Zeit im Bildfahrplan">
                <button type="button" aria-pressed={zeitachse === 'senkrecht'} onClick={() => setZeitachse('senkrecht')}>
                  Zeit senkrecht
                </button>
                <button type="button" aria-pressed={zeitachse === 'waagrecht'} onClick={() => setZeitachse('waagrecht')}>
                  Zeit waagrecht
                </button>
              </div>
            )}
            {bild ? (
              <>
                {(
                  [
                    ['Zeit', zeitStufe, (n: number) => (setBildFein((f) => ({ ...f, zeit: 1 })), setZeitStufe(n)), bildFein.zeit],
                    ['Strecke', streckenStufe, (n: number) => (setBildFein((f) => ({ ...f, strecke: 1 })), setStreckenStufe(n)), bildFein.strecke],
                  ] as const
                ).map(([name, stufe, setze, fein], i) => (
                  <div key={name} className={i === 0 ? stil.schrift : `${stil.schrift} ${stil.schriftFolge}`} role="group" aria-label={`Maßstab ${name}`}>
                    <span>{name}</span>
                    <button type="button" onClick={() => setze(stufe - 1)} disabled={stufe === 0} aria-label={`${name} kleiner`}>
                      −
                    </button>
                    <button type="button" onClick={() => setze(BILD_NORMAL)} disabled={stufe === BILD_NORMAL && fein === 1} aria-label={`${name} auf normale Größe`}>
                      {prozent(BILD_STUFEN[stufe]! * fein)}
                    </button>
                    <button type="button" onClick={() => setze(stufe + 1)} disabled={stufe === BILD_STUFEN.length - 1} aria-label={`${name} größer`}>
                      +
                    </button>
                  </div>
                ))}
              </>
            ) : (
              <div className={stil.schrift} role="group" aria-label="Schriftgröße der Tabelle">
                <button type="button" onClick={() => setSchrift(schrift - 1)} disabled={schrift === 0} aria-label="Schrift kleiner">
                  A−
                </button>
                <button type="button" onClick={() => setSchrift(SCHRIFT_NORMAL)} disabled={schrift === SCHRIFT_NORMAL && schriftFein === 1} aria-label="Schrift auf normale Größe">
                  {Math.round(SCHRIFTEN[schrift] * schriftFein * 100)} %
                </button>
                <button type="button" onClick={() => setSchrift(schrift + 1)} disabled={schrift === SCHRIFTEN.length - 1} aria-label="Schrift größer">
                  A+
                </button>
              </div>
            )}
          </Tagesauswahl>
          <p className={stil.unterzeile}>
            {istGesamt ? (
              <Link to={`/gesamt?art=${tabelle.art}`}>{tabelle.art === 'familie' ? 'Linienfamilie' : 'Strecke mit allen Linien'}</Link>
            ) : (
              <>
                {vm && <Link to={`/v/${vm.id}`}>{vm.name}</Link>}
                {tabelle.linie.unternehmen && <span>{tabelle.linie.unternehmen}</span>}
              </>
            )}
            <span>{beschreibung}</span>
            <span>{regelText(tabelle)}</span>
            {bild && mitGruppen && <span>Mit Tagesgruppen zeigt der Bildfahrplan nur diese Richtung.</span>}
            {gegenFehler && <span>Gegenrichtung: {gegenFehler}</span>}
          </p>
        </section>
      )}

      <p className={stil.unsichtbar} aria-live="polite">
        {laedt ? 'Fahrplan wird geladen' : beschreibung}
      </p>
      {fehler && <p className={stil.fehler}>{fehler.meldung}</p>}
      {fuerAlle.length > 0 && (
        <p className={stil.fuerAlle}>
          {fuerAlle.map((h, i) => (
            <span key={i}>{h.text}</span>
          ))}
        </p>
      )}

      {!bild && (wahl.von !== null || wahl.nach !== null) && (
        <p className={stil.wahl}>
          <span>
            <span className={stil.unsichtbar}>Nur Fahrten von </span>
            {wahl.von ?? '…'} <span aria-hidden="true">→</span>
            <span className={stil.unsichtbar}> nach </span> {wahl.nach ?? '…'}
          </span>
          <button type="button" onClick={() => setzeWahl({ von: null, nach: null })}>
            Auswahl aufheben
          </button>
        </p>
      )}

      <main className={laedt ? `${stil.haupt} ${stil.veraltet}` : stil.haupt}>
        {bild && (tabelle.spalten.length > 0 || (gegenTabelle?.spalten.length ?? 0) > 0 || gegenOffen) ? (
          <Bildfahrplan
            hin={tabelle}
            gegen={gegenTabelle}
            gegenOffen={gegenOffen}
            laufend={
              istFortlaufend
                ? { sprung: String(fortlaufend.sprung), start: laufendBeginn!, links: fortlaufend.links, rechts: fortlaufend.rechts, onLage: fortlaufend.onLage, stelleLinks }
                : undefined
            }
            datum={/^\d{4}-\d{2}-\d{2}$/.test(gezeigt) ? gezeigt : null}
            startZeit={startZeit}
            zeitachse={zeitachse}
            massstab={BILD_STUFEN[zeitStufe]! * bildFein.zeit}
            streckenMassstab={BILD_STUFEN[streckenStufe]! * bildFein.strecke}
            onZoom={zoomeBild}
            ohne={ohneRichtung}
          />
        ) : tabelle.spalten.length === 0 ? (
          <Hinweis titel={istGesamt ? 'An diesen Tagen verkehrt hier keine Fahrt.' : 'An diesen Tagen verkehrt die Linie nicht.'}>
            <p>
              Fahrplan ansehen für:{' '}
              {andereTagesarten.map((a, i) => (
                <span key={a}>
                  {i > 0 && ', '}
                  <Link to={pfadFuerTage(a)} replace>
                    {TAGESART_LANG[a]}
                  </Link>
                </span>
              ))}
            </p>
          </Hinweis>
        ) : gezeigteTabelle.spalten.length === 0 ? (
          <Hinweis titel={`Keine Fahrt hält erst in ${wahl.von} und danach in ${wahl.nach}.`}>
            <p>
              <button type="button" onClick={() => setzeWahl({ von: null, nach: null })}>
                Auswahl aufheben
              </button>
            </p>
          </Hinweis>
        ) : (
          <Fahrplantabelle
            tabelle={gezeigteTabelle}
            laufend={
              istFortlaufend
                ? { sprung: String(fortlaufend.sprung), start: laufendBeginn!, links: fortlaufend.links, rechts: fortlaufend.rechts, onLage: fortlaufend.onLage, stelleLinks }
                : undefined
            }
            startZeit={startZeit}
            schrift={SCHRIFTEN[schrift] * schriftFein}
            onZoom={zoomeTabelle}
            wahl={wahl}
            onWahl={setzeWahl}
            ueberholungen={ueberholungen}
            alleFahrten={alleFahrten}
            onAlleFahrten={() => setAlleFahrten(true)}
            anschluesse={!ohneAnschluesse}
            tagText={istFortlaufend ? undefined : tageKurz(gezeigt)}
            tafelDatum={istFortlaufend ? tagLinks : /^\d{4}-\d{2}-\d{2}$/.test(gezeigt) ? gezeigt : null}
          />
        )}
      </main>

      {anmerkungen > 0 && (
        <footer className={stil.fuss}>
          {legendeOffen && (
            <section id="legende" className={stil.anmerkungen} aria-label="Anmerkungen">
              {bild && <p>Punkt: Ankunft oder Abfahrt; ohne Punkt fährt die Fahrt durch. Durchgezogen: fährt an allen gewählten Tagen. Gestrichelt: nicht an allen. Ein Klick auf eine Linie zeigt die Fahrt.</p>}
              {!bild && tabelle.sondertage.length > 0 && (
                <p>
                  Abweichender Fahrplan am{' '}
                  {tabelle.sondertage.map((d, i) => (
                    <span key={d}>
                      {i > 0 && ', '}
                      <Link to={pfadFuerTage(d)} replace>
                        {formatDatum(d)}
                      </Link>
                    </span>
                  ))}
                  . Diese Tage sind in der Tabelle nicht enthalten.
                </p>
              )}
              {fuerAlle.map((h, i) => (
                <p key={i}>Alle Fahrten: {h.text}</p>
              ))}
              {!bild && (mitFluegel || tabelle.fussnoten.length > 0 || hinweise.liste.length > 0 || tabelle.hinweise.length > fuerAlle.length) && (
                <dl className={stil.legende}>
                  {mitFluegel && (
                    <div>
                      <dt>
                        <span aria-hidden="true" style={{ display: 'inline-block', width: '1em', height: '0.8em', boxShadow: 'inset 0 0 0 0.125rem var(--tinte)' }} />
                        <span className={stil.unsichtbar}>Rahmen</span>
                      </dt>
                      <dd>Flügelzug: Die eingerahmten Fahrten sind auf diesem Abschnitt ein Zug (vermutet aus gleichen Fahrzeiten)</dd>
                    </div>
                  )}
                  {tabelle.hinweise
                    .filter((h) => h.zeichen !== null)
                    .map((h) => (
                      <div key={h.zeichen}>
                        <dt>{h.zeichen}</dt>
                        <dd>{h.text}</dd>
                      </div>
                    ))}
                  {tabelle.fussnoten.map((f) => (
                    <div key={f.zeichen}>
                      <dt>{f.zeichen}</dt>
                      <dd>verkehrt {f.text}</dd>
                    </div>
                  ))}
                  {hinweise.liste.map((h) => (
                    <div key={h.text}>
                      <dt>{h.zeichen}</dt>
                      <dd>{h.text}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {istGesamt && tabelle.linien.length > 0 && (
                <ul className={stil.linien}>
                  {tabelle.linien.map((l, i) => (
                    <li key={i}>
                      <Kennzeichen name={l.name} farbe={l.farbe} textfarbe={l.textfarbe} form={l.form} rand={l.rand} verkehrsmittel={l.verkehrsmittel} klein />
                      <span>
                        {VERKEHRSMITTEL.find((v) => v.id === l.verkehrsmittel)?.name}
                        {l.unternehmen && `, ${l.unternehmen}`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {!bild && tabelle.fussnoten.length > 0 && <KuerzelLegende />}
              <p className={stil.regeln}>{regelText(tabelle)}</p>
              <p className={stil.regeln}>
                <FehlerMelden />
              </p>
            </section>
          )}
          <button
            type="button"
            className={stil.fussSchalter}
            aria-expanded={legendeOffen}
            aria-controls="legende"
            onClick={() => setLegendeOffen(!legendeOffen)}
          >
            Legende ({anmerkungen})
            <span className={legendeOffen ? stil.pfeil : `${stil.pfeil} ${stil.pfeilOffen}`} aria-hidden="true" />
          </button>
        </footer>
      )}
    </div>
  );
}
