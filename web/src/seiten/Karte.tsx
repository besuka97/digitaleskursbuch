import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Map as Landkarte, NavigationControl, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl';
import workerAdresse from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { KARTEN_LINIENSICHT, KARTEN_SCHEIBEN, KARTEN_ZOOM, VERKEHRSMITTEL, type GesamtKurz, type KartenAusschnitt, type KartenLinie, type KartenWeg, type VerkehrsmittelId } from '@kursbuch/shared';
import { ApiFehler, ladeKarte, ladeKartenrahmen, ladeKartenweg, ladeUebersicht } from '../api';
import { alsParameter, liesKartenEinstellung, merkeKartenEinstellung, stufeVon, ZOOM_BIS, ZOOM_VON, type KartenEinstellung } from '../karte/einstellung';
import { entwurfAus, merkeEntwurf } from '../karte/entwurf';
import { hell, hex } from '../farben';
import { SIGNET_HOEHE, SIGNET_SCHAERFE, signetBreite, zeichneSignet } from '../karte/signetbild';
import { kategorieMerkmale, linienDerStrecke, mitRand, signetKetten, streckenMerkmale, umfasst, verteileSignets, type Rechteck, type SignetKette } from '../karte/zeichnung';
import { Kennzeichen } from '../komponenten/Kennzeichen';
import { Kopf } from '../komponenten/Kopf';
import { Signete } from '../komponenten/Signete';
import { useSeitentitel } from '../seitentitel';
import { tafelPfad } from '../tafelPfad';
import stil from './Karte.module.css';

// Gebündelt liegt der Worker nicht mehr neben der Bibliothek, wo sie ihn von selbst suchte.
setWorkerUrl(workerAdresse);

const GRUNDKARTE = 'https://tiles.openfreemap.org/styles/positron';
/** Solange der Bestand noch nicht gesagt hat, wo sein Netz liegt: Mitteleuropa. */
const ANFANG = { mitte: [10.4, 51.2] as [number, number], zoom: 5.2 };
/** Linienbreite in Pixeln je Zoomstufe; der Abstand paralleler Linien folgt ihr. */
const BREITEN: [number, number][] = [[5, 1.5], [10, 2.5], [14, 4], [17, 6]];
const FANG = 6;
/** So viele Gesamttabellen nennt die Auswahl höchstens. */
const GESAMT_HOECHSTENS = 6;
/** Dieses Verkehrsmittel zeichnet die Karte als weißes Band mit Rand in seiner Farbe. */
const HOHL: VerkehrsmittelId = 'fernverkehr';

type AuswahlLinie = KartenLinie & { vereinzelt: boolean };
/** Eine Station mit den Linien, die dort halten, oder die Linien einer Strecke. */
type Auswahl = ({ art: 'station'; id: string; name: string } | { art: 'linien'; strecke: [string, string] | null }) & {
  linien: AuswahlLinie[];
  /** Tabellen mit mehreren dieser Linien (Linienfamilien, Strecken). */
  gesamt: GesamtKurz[];
};

/** Eine angeklickte Station des Wegs einer Tabelle. */
interface Wegpunkt {
  id: string;
  name: string;
  ort: [number, number];
}

const NAMEN = new Intl.Collator('de', { numeric: true });
/** Die Zeitscheiben nach ihrer Gruppe (Mo–Fr, Sa, So, Nacht), je mit ihrem Bit in den Daten der Karte. */
const ZEITGRUPPEN = [...new Set(KARTEN_SCHEIBEN.map((s) => s.gruppe))].map((gruppe) => ({
  gruppe, scheiben: KARTEN_SCHEIBEN.flatMap((s, i) => (s.gruppe === gruppe ? [{ name: s.name, bit: i + 1 }] : [])),
}));
const STUFEN = VERKEHRSMITTEL.map((v) => ({ ...v, ab: KARTEN_ZOOM[v.id] })).sort((a, b) => a.ab - b.ab);

/**
 * Das Liniennetz auf der Karte: gerade Bänder von Station zu Station, je Verkehrsmittel eines, mit den Signets der
 * Linien darin. Mit `KARTEN_LINIENSICHT` die frühere Sicht: je Linie ein Strich in ihrer Farbe, dazu die Zeitscheiben.
 */
export default function Karte() {
  useSeitentitel('Karte');
  const nachLinien = KARTEN_LINIENSICHT;
  const behaelter = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(ANFANG.zoom);
  const [auswahl, setAuswahl] = useState<Auswahl | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  // Die gewählte Zeit als Bit: 0 = alle Fahrten, sonst eine Zeitscheibe.
  const [zeit, setZeit] = useState(0);
  const zeitJetzt = useRef(0);
  const zeichneNeu = useRef<() => void>(() => {});
  // Die Linie, deren Weg hervorgehoben ist.
  const [hervor, setHervor] = useState<number | null>(null);
  const hervorJetzt = useRef<number | null>(null);
  const hebeHervorNeu = useRef<() => void>(() => {});
  const hebe = (id: number | null) => {
    hervorJetzt.current = id;
    setHervor(id);
    hebeHervorNeu.current();
  };

  // Eigene Einstellungen: abgeschaltete Verkehrsmittel und eigene Zoomstufen, im Browser gemerkt.
  const [einstellung, setEinstellungZustand] = useState<KartenEinstellung>(liesKartenEinstellung);
  const einstellungJetzt = useRef(einstellung);
  const [erweitert, setErweitert] = useState(false);
  const ladeNeu = useRef<() => void>(() => {});
  const setEinstellung = (neu: KartenEinstellung) => {
    einstellungJetzt.current = neu;
    setEinstellungZustand(neu);
    merkeKartenEinstellung(neu);
    setAuswahl(null);
    ladeNeu.current();
  };

  // Tabelle zusammenstellen: die angeklickten Stationen (null: nicht im Gang), der Weg darüber, abgewählte Linien.
  const navigiere = useNavigate();
  const [eigene, setEigene] = useState(false);
  useEffect(() => {
    ladeUebersicht().then((u) => setEigene(u.eigeneTabellen === true), () => {});
  }, []);
  const [bau, setBauZustand] = useState<Wegpunkt[] | null>(null);
  const bauJetzt = useRef<Wegpunkt[] | null>(null);
  const [weg, setWeg] = useState<KartenWeg | null>(null);
  const [wegFehler, setWegFehler] = useState<string | null>(null);
  const [ohne, setOhne] = useState<ReadonlySet<number>>(new Set());
  const zeichneWeg = useRef<(weg: KartenWeg | null, punkte: Wegpunkt[]) => void>(() => {});
  const setBau = (punkte: Wegpunkt[] | null) => {
    bauJetzt.current = punkte;
    setBauZustand(punkte);
  };
  useEffect(() => {
    setWegFehler(null);
    if (!bau || bau.length < 2) return setWeg(null);
    const abbruch = new AbortController();
    ladeKartenweg(bau.map((p) => p.id), abbruch.signal).then(
      (w) => {
        if (abbruch.signal.aborted) return;
        setWeg({ ...w, linien: [...w.linien].sort((a, b) => KARTEN_ZOOM[a.verkehrsmittel] - KARTEN_ZOOM[b.verkehrsmittel] || NAMEN.compare(a.name, b.name)) });
      },
      (f) => {
        if (abbruch.signal.aborted) return;
        setWeg(null);
        setWegFehler(f instanceof ApiFehler ? f.meldung : 'Der Weg konnte nicht geladen werden.');
      },
    );
    return () => abbruch.abort();
  }, [bau]);
  useEffect(() => zeichneWeg.current(weg, bau ?? []), [weg, bau]);
  const oeffneTabelle = () => {
    if (!weg) return;
    merkeEntwurf(entwurfAus(weg, weg.linien.filter((l) => !ohne.has(l.id))));
    navigiere('/eigene/entwurf');
  };

  useEffect(() => {
    if (!behaelter.current) return;
    // Die Adresse merkt sich den Ausschnitt (#zoom/breite/länge): Ein geteilter Link zeigt dieselbe Stelle.
    const mitOrt = window.location.hash.length > 1;
    const karte = new Landkarte({
      container: behaelter.current, style: GRUNDKARTE, center: ANFANG.mitte, zoom: ANFANG.zoom, hash: true,
      // Nach Norden und von oben: Gedreht oder gekippt ließe sich das Netz schlechter lesen.
      dragRotate: false, pitchWithRotate: false, touchPitch: false, maxPitch: 0,
    });
    karte.touchZoomRotate.disableRotation();
    karte.addControl(new NavigationControl({ showCompass: false }), 'top-right');

    const formen = getComputedStyle(document.documentElement);
    const farbeDesVerkehrsmittels = (vm: VerkehrsmittelId) => formen.getPropertyValue(`--vm-${vm}`).trim() || '#5a5f6b';
    const farbeVon = (l: KartenLinie) => hex(l.farbe) ?? farbeDesVerkehrsmittels(l.verkehrsmittel);

    let linien = new Map<number, KartenLinie>();
    let ausschnitt: KartenAusschnitt | null = null;
    let geladen: { rechteck: Rechteck; zoom: number; linie: number | null; ab: string } | null = null;
    let abbruch: AbortController | null = null;
    let bereit = false;

    let ketten: SignetKette[] = [];
    /**
     * Die Signets: je Kette gleicher Linien eine Gruppe, zusammen, wo sie zwischen zwei Stationen Platz hat, sonst
     * über die Strecken verteilt, in Richtung der Strecke gedreht. Wo sich zwei Gruppen überdeckten, bleibt die des
     * wichtigeren Verkehrsmittels, die andere fehlt ganz.
     */
    const setzeSignets = () => {
      if (!bereit || nachLinien) return;
      const flaeche = karte.getCanvas().getBoundingClientRect();
      const rang = (k: SignetKette) => KARTEN_ZOOM[linien.get(k.linien[0]!)?.verkehrsmittel ?? 'bus'];
      // Belegte Flächen in einem Raster, damit die Suche nach Überdeckung nicht alle Signets durchgeht.
      const ZELLE = 48;
      const belegt = new Map<number, [number, number, number, number][]>();
      const zellen = ([x0, y0, x1, y1]: [number, number, number, number]) => {
        const liste: number[] = [];
        for (let x = Math.floor(x0 / ZELLE); x <= Math.floor(x1 / ZELLE); x++) for (let y = Math.floor(y0 / ZELLE); y <= Math.floor(y1 / ZELLE); y++) liste.push(x * 100003 + y);
        return liste;
      };
      const features: { type: 'Feature'; geometry: { type: 'Point'; coordinates: [number, number] }; properties: Record<string, unknown> }[] = [];
      for (const k of [...ketten].sort((a, b) => rang(a) - rang(b) || b.linien.length - a.linien.length)) {
        const punkte = k.orte.map((o) => karte.project(o));
        const laengen = punkte.slice(1).map((p, i) => Math.hypot(p.x - punkte[i]!.x, p.y - punkte[i]!.y));
        const breiten = k.linien.map((id) => signetBreite(linien.get(id)?.name ?? '', linien.get(id)?.form ?? null));
        const gruppen = new Map<number, { feature: (typeof features)[number]; rahmen: [number, number, number, number] }[]>();
        for (const { signet, strecke, stelle, lauf } of verteileSignets(laengen, breiten)) {
          const [a, b] = [punkte[strecke]!, punkte[strecke + 1]!];
          const [dx, dy] = [(b.x - a.x) / laengen[strecke]!, (b.y - a.y) / laengen[strecke]!];
          const [x, y] = [a.x + dx * stelle, a.y + dy * stelle];
          if (x < -40 || y < -40 || x > flaeche.width + 40 || y > flaeche.height + 40) continue;
          // Der Rahmen des gedrehten Signets, achsenparallel.
          const [hb, hh] = [(Math.abs(dx) * breiten[signet]! + Math.abs(dy) * SIGNET_HOEHE) / 2, (Math.abs(dy) * breiten[signet]! + Math.abs(dx) * SIGNET_HOEHE) / 2];
          const ort = karte.unproject([x, y]);
          let winkel = (Math.atan2(dy, dx) * 180) / Math.PI;
          if (winkel > 90) winkel -= 180;
          if (winkel < -90) winkel += 180;
          const gruppe = gruppen.get(lauf) ?? [];
          gruppe.push({
            rahmen: [x - hb, y - hh, x + hb, y + hh],
            feature: {
              type: 'Feature', geometry: { type: 'Point', coordinates: [ort.lng, ort.lat] },
              properties: { strecke: k.strecken[strecke], linie: k.linien[signet], bild: `signet:${k.linien[signet]}`, winkel },
            },
          });
          gruppen.set(lauf, gruppe);
        }
        for (const gruppe of gruppen.values()) {
          const frei = gruppe.every(({ rahmen }) => zellen(rahmen).every((z) => (belegt.get(z) ?? []).every((r) => rahmen[0] >= r[2] || rahmen[2] <= r[0] || rahmen[1] >= r[3] || rahmen[3] <= r[1])));
          if (!frei) continue;
          for (const { rahmen, feature } of gruppe) {
            features.push(feature);
            for (const z of zellen(rahmen)) belegt.set(z, [...(belegt.get(z) ?? []), rahmen]);
          }
        }
      }
      (karte.getSource('signets') as GeoJSONSource).setData({ type: 'FeatureCollection', features });
    };
    /** Hebt den Weg einer Linie im geladenen Ausschnitt hervor; null nimmt die Hervorhebung weg. */
    const hebeHervor = () => {
      if (!bereit) return;
      const id = hervorJetzt.current;
      const linie = id === null ? undefined : linien.get(id);
      const features = !linie || !ausschnitt ? [] : ausschnitt.strecken
        .filter((s) => linienDerStrecke(s, zeitJetzt.current).some((l) => l.id === id))
        .map((s) => ({ type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates: [s.von, s.nach] }, properties: { farbe: farbeVon(linie) } }));
      (karte.getSource('hervor') as GeoJSONSource).setData({ type: 'FeatureCollection', features });
      // Alles andere tritt zurück: Bänder blass, von den Signets bleibt nur das der Linie kräftig.
      const blass = features.length > 0 ? 0.2 : 1;
      for (const ebene of ['strecken', 'strecken-vereinzelt', 'kern', 'kern-vereinzelt']) karte.setPaintProperty(ebene, 'line-opacity', blass);
      karte.setPaintProperty('signets', 'icon-opacity', ['case', ['==', ['get', 'linie'], id ?? -1], 1, blass]);
      // Auch die Stationen: Kräftig bleiben nur die am Weg der Linie.
      const amWeg = new Set(features.flatMap((f) => f.geometry.coordinates.map((o) => o.join())));
      const halte = (ausschnitt?.stationen ?? []).filter((st) => amWeg.has(st.ort.join())).map((st) => st.id);
      const station = ['case', ['in', ['get', 'id'], ['literal', halte]], 1, blass];
      karte.setPaintProperty('stationen', 'circle-opacity', station as never);
      karte.setPaintProperty('stationen', 'circle-stroke-opacity', station as never);
      karte.setPaintProperty('stationsnamen', 'text-opacity', station as never);
      // Die Namen am Weg werden zuerst gesetzt: Wo es eng ist, weicht der Name einer anderen Station.
      karte.setLayoutProperty('stationsnamen', 'symbol-sort-key', ['case', ['in', ['get', 'id'], ['literal', halte]], 0, 1]);
    };
    /** Zeichnet den geladenen Ausschnitt für die gewählte Zeit; ein Wechsel der Zeit braucht keinen neuen Abruf. */
    const zeichne = () => {
      if (!ausschnitt || !bereit) return;
      const merkmale = nachLinien
        ? streckenMerkmale(ausschnitt, farbeVon, zeitJetzt.current)
        // Das Band des Fernverkehrs ist weiß mit rotem Rand: Rot allein trüge auch die Straßenbahn.
        : kategorieMerkmale(ausschnitt, farbeDesVerkehrsmittels).map((m) => (m.properties.verkehrsmittel === HOHL ? { ...m, properties: { ...m.properties, kern: '#ffffff' } } : m));
      (karte.getSource('strecken') as GeoJSONSource).setData({ type: 'FeatureCollection', features: merkmale });
      // Nur Stationen, an denen in dieser Zeit eine Linie fährt.
      const bedient = new Set(merkmale.flatMap((m) => m.geometry.coordinates.map((o) => o.join())));
      (karte.getSource('stationen') as GeoJSONSource).setData({
        type: 'FeatureCollection',
        features: ausschnitt.stationen
          .filter((s) => bedient.has(s.ort.join()))
          .map((s) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: s.ort }, properties: { id: s.id, name: s.name } })),
      });
      if (!nachLinien) ketten = signetKetten(ausschnitt.strecken);
      setzeSignets();
      hebeHervor();
    };
    zeichneNeu.current = () => {
      setAuswahl(null);
      zeichne();
    };
    const lade = () => {
      if (!bereit) return;
      const stufe = Math.floor(karte.getZoom());
      setZoom(karte.getZoom());
      const b = karte.getBounds();
      const sicht: Rechteck = { west: b.getWest(), sued: b.getSouth(), ost: b.getEast(), nord: b.getNorth() };
      // Die hervorgehobene Linie wird mitverlangt: Sie bleibt, auch wenn ihr Verkehrsmittel herausgezoomt verschwindet.
      const linie = hervorJetzt.current;
      const ab = alsParameter(einstellungJetzt.current);
      if (geladen && geladen.zoom === stufe && geladen.linie === linie && geladen.ab === ab && umfasst(geladen.rechteck, sicht)) return setzeSignets();
      abbruch?.abort();
      const lauf = (abbruch = new AbortController());
      const rechteck = mitRand(sicht);
      ladeKarte({ ...rechteck, zoom: stufe, linie, ab }, lauf.signal).then(
        (a) => {
          if (lauf.signal.aborted) return;
          geladen = { rechteck, zoom: stufe, linie, ab };
          linien = new Map(a.linien.map((l) => [l.id, l]));
          ausschnitt = a;
          zeichne();
          setFehler(null);
        },
        (f) => {
          if (f instanceof ApiFehler) setFehler(f.meldung);
        },
      );
    };

    hebeHervorNeu.current = () => {
      hebeHervor();
      lade();
    };
    ladeNeu.current = lade;
    zeichneWeg.current = (w, punkte) => {
      if (!bereit) return;
      (karte.getSource('weg') as GeoJSONSource).setData({
        type: 'FeatureCollection',
        features: [
          ...(w ? [{ type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates: w.stationen.map((st) => st.ort) }, properties: {} }] : []),
          ...punkte.map((p) => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: p.ort }, properties: {} })),
        ],
      });
    };

    karte.on('load', () => {
      const leer = { type: 'FeatureCollection' as const, features: [] };
      karte.addSource('strecken', { type: 'geojson', data: leer });
      karte.addSource('stationen', { type: 'geojson', data: leer });
      // Die Bänder der Verkehrsmittel sind doppelt so breit wie die Striche einzelner Linien: Die Signets sitzen darin.
      const faktor = nachLinien ? 1 : 2;
      const jeZoom = (wert: (breite: number) => unknown) => ['interpolate', ['linear'], ['zoom'], ...BREITEN.flatMap(([z, b]) => [z, wert(b * faktor)])];
      karte.addSource('signets', { type: 'geojson', data: leer });
      karte.addSource('hervor', { type: 'geojson', data: leer });
      // Unter die Beschriftung der Grundkarte: Ortsnamen bleiben über den Linien lesbar.
      const ersteSchrift = karte.getStyle().layers.find((l) => l.type === 'symbol')?.id;
      // Vereinzelt befahrene Abschnitte gestrichelt; das Strichmuster gilt je Ebene, deshalb zwei.
      for (const vereinzelt of [false, true]) {
        karte.addLayer(
          {
            id: vereinzelt ? 'strecken-vereinzelt' : 'strecken', type: 'line', source: 'strecken',
            filter: ['==', ['get', 'vereinzelt'], vereinzelt],
            layout: { 'line-cap': vereinzelt ? 'butt' : 'round', 'line-join': 'round' },
            paint: {
              'line-color': ['get', 'farbe'],
              'line-width': jeZoom((b) => b),
              'line-offset': jeZoom((b) => ['*', ['get', 'versatz'], b + 0.5]),
              ...(vereinzelt ? { 'line-dasharray': [2, 1.5] } : {}),
            } as never,
          },
          ersteSchrift,
        );
      }
      // Der weiße Kern hohler Bänder, über allen Bändern, damit kein Rand ihn überdeckt.
      for (const vereinzelt of [false, true]) {
        karte.addLayer(
          {
            id: vereinzelt ? 'kern-vereinzelt' : 'kern', type: 'line', source: 'strecken',
            filter: ['all', ['has', 'kern'], ['==', ['get', 'vereinzelt'], vereinzelt]],
            layout: { 'line-cap': vereinzelt ? 'butt' : 'round', 'line-join': 'round' },
            paint: {
              'line-color': ['get', 'kern'],
              'line-width': jeZoom((b) => Math.max(1, b - 2.4)),
              'line-offset': jeZoom((b) => ['*', ['get', 'versatz'], b + 0.5]),
              ...(vereinzelt ? { 'line-dasharray': [2, 1.5] } : {}),
            } as never,
          },
          ersteSchrift,
        );
      }
      // Die hervorgehobene Linie: ihr Weg in ihrer Farbe mit hellem Saum, über allen Bändern.
      karte.addLayer({
        id: 'hervor-saum', type: 'line', source: 'hervor', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': jeZoom((b) => b + 5) } as never,
      });
      karte.addLayer({
        id: 'hervor', type: 'line', source: 'hervor', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'farbe'], 'line-width': jeZoom((b) => b + 1) } as never,
      });
      // Der Weg einer Tabelle, die gerade zusammengestellt wird, mit seinen Wegpunkten.
      karte.addSource('weg', { type: 'geojson', data: leer });
      karte.addLayer({
        id: 'weg-saum', type: 'line', source: 'weg', filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': jeZoom((b) => b + 6) } as never,
      });
      karte.addLayer({
        id: 'weg', type: 'line', source: 'weg', filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#14233b', 'line-width': jeZoom((b) => b + 2) } as never,
      });
      karte.addLayer({
        id: 'signets', type: 'symbol', source: 'signets',
        layout: { 'icon-image': ['get', 'bild'], 'icon-rotate': ['get', 'winkel'], 'icon-rotation-alignment': 'map',
          // Die Signets sind selbst verteilt, Gruppen weichen einander schon beim Setzen: Die Karte blendet keines aus.
          'icon-allow-overlap': true, 'icon-ignore-placement': true,
        },
      });
      karte.addLayer({
        id: 'stationen', type: 'circle', source: 'stationen',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 2.5, 14, 4.5, 17, 7],
          'circle-color': '#ffffff', 'circle-stroke-color': '#14233b', 'circle-stroke-width': 1.5,
        },
      });
      karte.addLayer({
        id: 'stationsnamen', type: 'symbol', source: 'stationen',
        layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-anchor': 'top', 'text-offset': [0, 0.7], 'text-optional': true },
        paint: { 'text-color': '#14233b', 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 },
      });
      karte.addLayer({
        id: 'wegpunkte', type: 'circle', source: 'weg', filter: ['==', ['geometry-type'], 'Point'],
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 5, 14, 8, 17, 11], 'circle-color': '#ffd500', 'circle-stroke-color': '#14233b', 'circle-stroke-width': 2.5 },
      }, 'stationsnamen');
      bereit = true;
      lade();
    });
    karte.on('moveend', lade);
    // Die Bilder der Signets entstehen, wenn die Karte sie braucht: je Reihe von Linien eines.
    karte.on('styleimagemissing', (e) => {
      const [art, id] = e.id.split(':');
      const l = art === 'signet' && !karte.hasImage(e.id) ? linien.get(Number(id)) : undefined;
      if (!l) return;
      const grund = hex(l.farbe);
      const text = hex(l.textfarbe);
      // Wie beim Kennzeichen: die Textfarbe des Feeds nur, wenn sie sich von der Grundfarbe abhebt.
      const bild = zeichneSignet({
        name: l.name, grund: grund ?? farbeDesVerkehrsmittels(l.verkehrsmittel), form: l.form ?? null, rand: hex(l.rand ?? null),
        text: !grund ? '#ffffff' : text && hell(text) !== hell(grund) ? text : hell(grund) ? '#14233b' : '#ffffff',
      });
      if (bild) karte.addImage(e.id, bild, { pixelRatio: SIGNET_SCHAERFE });
    });

    const treffer = (p: { x: number; y: number }) =>
      karte.queryRenderedFeatures([[p.x - FANG, p.y - FANG], [p.x + FANG, p.y + FANG]], { layers: ['stationen', 'signets', 'strecken', 'strecken-vereinzelt'] });
    karte.on('click', (e) => {
      if (!bereit) return;
      const gefunden = treffer(e.point);
      /** Die Linien der Strecken, in der gewählten Zeit und nach Verkehrsmittel und Name geordnet. */
      const linienVon = (strecken: KartenAusschnitt['strecken']): AuswahlLinie[] => {
        const je = new Map<number, AuswahlLinie>();
        for (const s of strecken) {
          for (const { id, vereinzelt } of linienDerStrecke(s, zeitJetzt.current)) {
            const l = linien.get(id);
            const bisher = je.get(id);
            // Vereinzelt nur, wenn die Linie es auf jeder dieser Strecken ist.
            if (l) je.set(id, { ...l, vereinzelt: vereinzelt && (bisher?.vereinzelt ?? true) });
          }
        }
        return [...je.values()].sort((a, b) => KARTEN_ZOOM[a.verkehrsmittel] - KARTEN_ZOOM[b.verkehrsmittel] || NAMEN.compare(a.name, b.name));
      };
      /**
       * Gesamttabellen dieser Linien: zuerst die, an denen die meisten von ihnen beteiligt sind, Familien vor Strecken.
       */
      const gesamtVon = (gewaehlt: AuswahlLinie[]): GesamtKurz[] => {
        const treffer = new Map<number, number>();
        for (const l of gewaehlt) for (const nr of l.gesamt ?? []) treffer.set(nr, (treffer.get(nr) ?? 0) + 1);
        const art = (nr: number) => (ausschnitt?.gesamt?.[nr]?.art === 'familie' ? 0 : 1);
        const alle = [...treffer].sort((a, b) => b[1] - a[1] || art(a[0]) - art(b[0])).flatMap(([nr]) => ausschnitt?.gesamt?.[nr] ?? []);
        // Hin- und Rückrichtung derselben Tabelle stehen einmal da: Die Tabelle selbst führt zur Gegenrichtung.
        const genannt = new Set<string>();
        return alle.filter((g) => !(g.gegenrichtungId && genannt.has(g.gegenrichtungId)) && genannt.add(g.id)).slice(0, GESAMT_HOECHSTENS);
      };
      const station = gefunden.find((m) => m.layer.id === 'stationen');
      // Beim Zusammenstellen einer Tabelle ist jede angeklickte Station der nächste Wegpunkt.
      const punkte = bauJetzt.current;
      if (punkte) {
        const st = station && ausschnitt?.stationen.find((s) => s.id === String(station.properties.id));
        if (st && punkte[punkte.length - 1]?.id !== st.id) setBau([...punkte, { id: st.id, name: st.name, ort: st.ort }]);
        return;
      }
      if (station) {
        // An der Station halten die Linien der Strecken, die dort enden: Eine Strecke führt von Halt zu Halt.
        const ort = ausschnitt?.stationen.find((s) => s.id === String(station.properties.id))?.ort.join();
        const dort = (ausschnitt?.strecken ?? []).filter((s) => s.von.join() === ort || s.nach.join() === ort);
        const halten = linienVon(dort);
        return setAuswahl({ art: 'station', id: String(station.properties.id), name: String(station.properties.name), linien: halten, gesamt: gesamtVon(halten) });
      }
      // Die ganze Kante zählt, nicht die Stelle des Klicks: alle Linien, die auf ihr nebeneinander liegen.
      const kante = gefunden.find((m) => m.layer.id !== 'stationen');
      const strecke = kante ? ausschnitt?.strecken[Number(kante.properties.strecke)] : undefined;
      const getroffen = strecke ? linienVon([strecke]) : [];
      setAuswahl(getroffen.length > 0 ? { art: 'linien', linien: getroffen, strecke: strecke?.namen ?? null, gesamt: gesamtVon(getroffen) } : null);
    });
    karte.on('mousemove', (e) => {
      if (bereit) karte.getCanvas().style.cursor = treffer(e.point).length > 0 ? 'pointer' : '';
    });

    // Ohne Ort in der Adresse beginnt die Karte dort, wo das Netz liegt.
    let aktuell = true;
    if (!mitOrt) {
      ladeKartenrahmen().then(
        (r) => {
          if (aktuell && r) karte.fitBounds([[r[0], r[1]], [r[2], r[3]]], { padding: 24, animate: false });
        },
        () => {},
      );
    }
    return () => {
      aktuell = false;
      abbruch?.abort();
      karte.remove();
    };
  }, [nachLinien]);

  const waehle = (bit: number) => {
    zeitJetzt.current = bit;
    setZeit(bit);
    zeichneNeu.current();
  };

  return (
    <div className={stil.seite}>
      <Kopf ansicht="karte" />
      {nachLinien && (
        <div className={stil.zeiten} role="toolbar" aria-label="Zeit der Fahrten">
          <button type="button" aria-pressed={zeit === 0} onClick={() => waehle(0)}>
            Alle Fahrten
          </button>
          {ZEITGRUPPEN.map((g) => (
            <span key={g.gruppe} className={stil.zeitgruppe}>
              <span className={stil.zeitname}>{g.gruppe}</span>
              {g.scheiben.map((sch) => (
                <button key={sch.bit} type="button" aria-pressed={zeit === sch.bit} aria-label={`${g.gruppe} ${sch.name}`} onClick={() => waehle(sch.bit)}>
                  {sch.name}
                </button>
              ))}
            </span>
          ))}
        </div>
      )}
      <main className={stil.flaeche}>
        <div ref={behaelter} className={stil.karte} />
        {fehler && <p className={stil.meldung} role="alert">{fehler}</p>}
        {eigene && !bau && (
          <button
            type="button" className={stil.bauen}
            onClick={() => {
              setAuswahl(null);
              hebe(null);
              setOhne(new Set());
              setBau([]);
            }}
          >
            Tabelle zusammenstellen
          </button>
        )}
        {bau && (
          <section className={stil.auswahl} aria-label="Tabelle zusammenstellen">
            <button type="button" className={stil.schliessen} aria-label="Zusammenstellen beenden" onClick={() => setBau(null)}>
              ×
            </button>
            <h2>Tabelle zusammenstellen</h2>
            <p className={stil.anzahl}>Stationen auf der Karte anklicken: Start, nach Bedarf Zwischenpunkte, Ziel.</p>
            <ol className={stil.wegpunkte} aria-label="Wegpunkte">
              {bau.map((p, i) => (
                <li key={`${p.id}-${i}`}>
                  <span>{p.name}</span>
                  <button type="button" aria-label={`${p.name} entfernen`} onClick={() => setBau(bau.filter((_, k) => k !== i))}>
                    ×
                  </button>
                </li>
              ))}
            </ol>
            {wegFehler && <p role="alert">{wegFehler}</p>}
            {weg && (
              <>
                <p className={stil.anzahl}>
                  {weg.stationen.length} Stationen, {weg.linien.length - weg.linien.filter((l) => ohne.has(l.id)).length} von {weg.linien.length} Linien
                </p>
                <ul className={stil.linien}>
                  {weg.linien.map((l) => (
                    <li key={l.id}>
                      <label className={stil.wahl}>
                        <input
                          type="checkbox" checked={!ohne.has(l.id)} aria-label={`${l.name} (${l.unternehmen}) in die Tabelle`}
                          onChange={(e) => setOhne(new Set(e.target.checked ? [...ohne].filter((id) => id !== l.id) : [...ohne, l.id]))}
                        />
                        <Kennzeichen name={l.name} farbe={l.farbe} textfarbe={l.textfarbe} verkehrsmittel={l.verkehrsmittel} form={l.form} rand={l.rand} klein />
                      </label>
                      <span className={stil.unternehmen}>{l.unternehmen}</span>
                    </li>
                  ))}
                </ul>
                <button type="button" className={stil.oeffnen} disabled={weg.linien.every((l) => ohne.has(l.id))} onClick={oeffneTabelle}>
                  Tabelle öffnen
                </button>
              </>
            )}
          </section>
        )}
        {auswahl && !bau && (
          <section className={stil.auswahl} aria-label="Auswahl auf der Karte">
            <button
              type="button" className={stil.schliessen} aria-label="Schließen"
              onClick={() => {
                setAuswahl(null);
                hebe(null);
              }}
            >
              ×
            </button>
            {auswahl.art === 'station' ? (
              <>
                <h2>{auswahl.name}</h2>
                <Link to={tafelPfad([auswahl.id])}>Abfahrtstafel</Link>
              </>
            ) : (
              <>
                {auswahl.strecke && <h2>{auswahl.strecke[0]} – {auswahl.strecke[1]}</h2>}
                <p className={stil.anzahl}>{auswahl.linien.length === 1 ? '1 Linie' : `${auswahl.linien.length} Linien`}</p>
              </>
            )}
            {auswahl.gesamt.length > 0 && (
              <ul className={stil.gesamt} aria-label="Tabellen mit mehreren Linien">
                {auswahl.gesamt.map((g) => (
                  <li key={g.id}>
                    <Link to={`/tabelle/${encodeURIComponent(g.id)}`}>
                      <Signete linien={g.linien} max={6} /> {g.titel}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <ul className={stil.linien}>
              {auswahl.linien.map((l) => (
                <li key={l.id}>
                  <button
                    type="button" className={stil.hervorheben} aria-pressed={hervor === l.id}
                    aria-label={`${l.name} auf der Karte hervorheben`} onClick={() => hebe(hervor === l.id ? null : l.id)}
                  >
                    <Kennzeichen name={l.name} farbe={l.farbe} textfarbe={l.textfarbe} verkehrsmittel={l.verkehrsmittel} form={l.form} rand={l.rand} klein />
                  </button>
                  {l.tabelle ? <Link to={`/tabelle/${encodeURIComponent(l.tabelle)}`}>Fahrplan</Link> : <span>ohne Tabelle</span>}
                  <span className={stil.unternehmen}>{l.unternehmen}</span>
                  {l.vereinzelt && <span className={stil.vereinzelt}>vereinzelt</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className={stil.stufen}>
          <ul aria-label="Verkehrsmittel auf der Karte">
            {STUFEN.map((v) => {
              const an = !einstellung.aus.includes(v.id);
              const sichtbar = zoom >= stufeVon(einstellung, v.id);
              return (
                <li key={v.id} data-sichtbar={sichtbar ? 'ja' : 'nein'}>
                  <button
                    type="button" aria-pressed={an} aria-label={`${v.name} zeigen`}
                    title={!an ? 'Abgeschaltet' : sichtbar ? 'Abschalten' : 'Erscheint beim Hineinzoomen'}
                    onClick={() => setEinstellung({ ...einstellung, aus: an ? [...einstellung.aus, v.id] : einstellung.aus.filter((id) => id !== v.id) })}
                  >
                    <span className={stil.punkt} data-hohl={!KARTEN_LINIENSICHT && v.id === HOHL ? 'ja' : 'nein'} style={{ background: `var(--vm-${v.id})` }} />
                    {v.name}
                  </button>
                </li>
              );
            })}
            <li>
              <button type="button" aria-expanded={erweitert} onClick={() => setErweitert(!erweitert)}>
                Erweitert
              </button>
            </li>
          </ul>
          {erweitert && (
            <fieldset className={stil.zoomstufen}>
              <legend>Erscheint ab Zoomstufe (jetzt {zoom.toFixed(1)})</legend>
              {STUFEN.map((v) => (
                <label key={v.id}>
                  {v.name}
                  <input
                    type="number" min={ZOOM_VON} max={ZOOM_BIS} step={1} value={einstellung.ab[v.id] ?? v.ab} aria-label={`${v.name} ab Zoomstufe`}
                    onChange={(e) => {
                      const stufe = Math.round(Number(e.target.value));
                      if (e.target.value === '' || stufe < ZOOM_VON || stufe > ZOOM_BIS) return;
                      const { [v.id]: _, ...rest } = einstellung.ab;
                      setEinstellung({ ...einstellung, ab: stufe === v.ab ? rest : { ...rest, [v.id]: stufe } });
                    }}
                  />
                </label>
              ))}
              <button type="button" disabled={Object.keys(einstellung.ab).length === 0} onClick={() => setEinstellung({ ...einstellung, ab: {} })}>
                Zurücksetzen
              </button>
            </fieldset>
          )}
        </div>
      </main>
    </div>
  );
}
