import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  parseTagesauswahl,
  type Tagesart,
  type Tagesauswahl as Auswahl,
  type Tagesgruppe,
} from "@kursbuch/shared";
import { ApiFehler } from "../api";
import { formatLaufend, parseLaufend } from "../laufend";
import { formatDatum, heuteIso, tagKurz, tagPlus } from "../zeit";
import { KuerzelLegende } from "./KuerzelLegende";
import { Tagesraster } from "./Tagesraster";
import stil from "./Tagesauswahl.module.css";

const TAGESART_NAME: Record<Tagesart, string> = {
  "mo-fr": "Mo–Fr",
  "mo-fr-schule": "Mo–Fr (Schule)",
  "mo-fr-ferien": "Mo–Fr (Ferien)",
  sa: "Sa",
  so: "So + Feiertag",
};

function tagNr(iso: string): number {
  return Date.UTC(
    Number(iso.slice(0, 4)),
    Number(iso.slice(5, 7)) - 1,
    Number(iso.slice(8, 10)),
  ) / 86_400_000;
}

/** So viele einzelne Tage stehen vorn zur Direktwahl: heute, morgen und die drei danach. */
const NAECHSTE_TAGE = 5;

function lueckenlos(tage: string[]): boolean {
  return tagNr(tage[tage.length - 1]) - tagNr(tage[0]) === tage.length - 1;
}

/** Adress-Wert einer Gruppe abweichender Tage: Tag, Zeitraum oder Liste. */
function gruppenWert(tage: string[]): string {
  if (tage.length === 1) return tage[0];
  return lueckenlos(tage)
    ? `${tage[0]}..${tage[tage.length - 1]}`
    : tage.join(",");
}

function gruppenName(tage: string[]): string {
  if (tage.length <= 2) return tage.map(tagKurz).join(" + ");
  const d = (iso: string) =>
    `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.`;
  return lueckenlos(tage)
    ? `${d(tage[0])}–${d(tage[tage.length - 1])}`
    : `${d(tage[0])}–${d(tage[tage.length - 1])} (${tage.length} Tage)`;
}

interface Props {
  /** Kennzeichnet die Tabelle: Wechselt er, gelten die geladenen Tagesgruppen nicht mehr. */
  schluessel: string;
  ladeGruppen: (vergangen: boolean) => Promise<Tagesgruppe[]>;
  /** Die gezeigte Auswahl, in der Schreibweise des Adress-Parameters `tage`. */
  auswahl: string;
  /** Tagesarten, die die Tabelle zur Wahl stellt. */
  tagesarten: Tagesart[];
  /** Tage mit deutlich abweichendem Fahrplan, zur Direktwahl; Tage mit gleichem Fahrplan bilden eine Gruppe. */
  abweichend: string[][];
  feed: { von: string; bis: string } | null;
  onChange: (auswahl: string) => void;
  /** Betriebsfahrt-Stücke anzeigen. */
  betrieb: boolean;
  onBetrieb: (wert: boolean) => void;
  /** Tagesarten und Tagesgruppen ab Beginn des Fahrplanzeitraums statt ab heute. */
  vergangen: boolean;
  onVergangen: (wert: boolean) => void;
  /** Überholungen in der Tabelle zeigen; ohne `onUeberholungen` entfällt der Schalter (Bildfahrplan). */
  ueberholungen?: boolean;
  onUeberholungen?: (wert: boolean) => void;
  /** Ankunft beim Einscheren, Abfahrt beim Ausscheren zeigen; ohne `onRandzeiten` entfällt der Schalter (keine solche Fahrt). */
  randzeiten?: boolean;
  onRandzeiten?: (wert: boolean) => void;
  /** Taktverkehr nicht zusammenfassen; ohne `onAlleFahrten` entfällt der Schalter (die Tabelle fasst nichts zusammen). */
  alleFahrten?: boolean;
  onAlleFahrten?: (wert: boolean) => void;
  /** Anschlussleisten zeigen; ohne `onAnschluesse` entfällt der Schalter (die Tabelle hat keine). */
  anschluesse?: boolean;
  onAnschluesse?: (wert: boolean) => void;
  /** Weiterer Inhalt am Ende der erweiterten Einstellungen. */
  erweitert?: ReactNode;
  /** Weitere Bedienelemente am Ende der Knopfzeile. */
  children?: ReactNode;
}

/** Wahl der Verkehrstage: Tagesart, Datum bzw. Zeitraum oder (erweitert) Tagesgruppen. */
export function Tagesauswahl({
  schluessel,
  ladeGruppen,
  erweitert,
  auswahl,
  tagesarten,
  abweichend,
  feed,
  onChange,
  betrieb,
  onBetrieb,
  vergangen,
  onVergangen,
  ueberholungen = false,
  onUeberholungen,
  randzeiten = false,
  onRandzeiten,
  alleFahrten = false,
  onAlleFahrten,
  anschluesse = true,
  onAnschluesse,
  children,
}: Props) {
  // Die fortlaufende Ansicht liest nur der Browser; sie ist keine der Auswahlen des Servers.
  const laufend = parseLaufend(auswahl);
  const aktuell: Auswahl | { art: "laufend" } = laufend
    ? { art: "laufend" }
    : (parseTagesauswahl(auswahl) ?? { art: "mo-fr" });
  const [offen, setOffen] = useState<"laufend" | "datum" | "erweitert" | null>(
    null,
  );
  const [sprung, setSprung] = useState("");
  const [von, setVon] = useState("");
  const [bis, setBis] = useState("");
  const [gruppen, setGruppen] = useState<Tagesgruppe[] | null>(null);
  const [gruppenFehler, setGruppenFehler] = useState<string | null>(null);
  const [gewaehlt, setGewaehlt] = useState<string[]>([]);

  // Felder mit der aktuellen Auswahl vorbelegen
  useEffect(() => {
    if (laufend) {
      setSprung(laufend.ab ?? heuteIso());
    } else if (aktuell.art === "tag") {
      setVon(aktuell.datum);
      setBis("");
    } else if (aktuell.art === "bereich") {
      setVon(aktuell.von);
      setBis(aktuell.bis);
    } else if (aktuell.art === "gruppen") {
      setGewaehlt(aktuell.ids);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auswahl]);

  useEffect(() => {
    setGruppen(null);
    setGruppenFehler(null);
  }, [schluessel, vergangen]);

  useEffect(() => {
    if (offen !== "erweitert" || gruppen) return;
    let aktiv = true;
    ladeGruppen(vergangen).then(
      (g) => aktiv && setGruppen(g),
      (f) =>
        aktiv &&
        setGruppenFehler(
          f instanceof ApiFehler
            ? f.meldung
            : "Die Tagesgruppen konnten nicht geladen werden.",
        ),
    );
    return () => {
      aktiv = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offen, gruppen, schluessel, vergangen]);

  // Eine gemerkte Wahl kann Gruppen nennen, die es in der geladenen Liste nicht (mehr) gibt.
  const waehlbar = gewaehlt.filter((id) => gruppen?.some((g) => g.id === id));

  const waehle = (wert: string) => {
    setOffen(null);
    onChange(wert);
  };
  const datumAnzeigen = (e: FormEvent) => {
    e.preventDefault();
    if (!von) return;
    waehle(bis && bis > von ? `${von}..${bis}` : von);
  };
  const heute = heuteIso();
  // Die nächsten Tage zur Direktwahl, soweit der Fahrplan sie abdeckt.
  const naechste = Array.from({ length: NAECHSTE_TAGE }, (_, i) => ({
    datum: tagPlus(heute, i),
    name: i === 0 ? "Heute" : i === 1 ? "Morgen" : tagKurz(tagPlus(heute, i)),
  })).filter((t) => feed !== null && t.datum >= feed.von && t.datum <= feed.bis);

  return (
    <div className={stil.auswahl}>
      <div className={stil.knoepfe}>
        <div className={stil.tagesarten} role="group" aria-label="Verkehrstage">
          {feed && (
            <button
              type="button"
              className={stil.knopf}
              aria-pressed={laufend !== null}
              aria-expanded={offen === "laufend"}
              title="Mehrere Tage hintereinander, seitlich verschiebbar"
              onClick={() => {
                // Das Feld zum Springen geht mit auf; die Wahl selbst schließt es nicht.
                setOffen(offen === "laufend" ? null : "laufend");
                if (!laufend) onChange("laufend");
              }}
            >
              Fortlaufend
            </button>
          )}
          {naechste.map((t) => (
            <button
              key={t.datum}
              type="button"
              className={`${stil.knopf} ${stil.tag}`}
              aria-pressed={auswahl === t.datum}
              title={formatDatum(t.datum)}
              onClick={() => waehle(t.datum)}
            >
              {t.name}
            </button>
          ))}
          {naechste.length > 0 && <span className={stil.trenner} aria-hidden="true" />}
          {tagesarten.map((art) => (
            <button
              key={art}
              type="button"
              className={stil.knopf}
              aria-pressed={aktuell.art === art}
              onClick={() => waehle(art)}
            >
              {TAGESART_NAME[art]}
            </button>
          ))}
          <button
            type="button"
            className={stil.knopf}
            aria-pressed={
              (aktuell.art === "tag" || aktuell.art === "bereich") &&
              !abweichend.some((x) => auswahl === gruppenWert(x)) &&
              !naechste.some((t) => auswahl === t.datum)
            }
            aria-expanded={offen === "datum"}
            onClick={() => setOffen(offen === "datum" ? null : "datum")}
          >
            Datum
          </button>
          {abweichend.map((gruppe) => {
            const wert = gruppenWert(gruppe);
            return (
              <button
                key={wert}
                type="button"
                className={`${stil.knopf} ${stil.sondertag}`}
                aria-pressed={auswahl === wert}
                title="Abweichender Fahrplan"
                onClick={() => waehle(wert)}
              >
                {gruppenName(gruppe)}
              </button>
            );
          })}
          <button
            type="button"
            className={`${stil.knopf} ${stil.leise}`}
            aria-pressed={aktuell.art === "gruppen"}
            aria-expanded={offen === "erweitert"}
            onClick={() => setOffen(offen === "erweitert" ? null : "erweitert")}
          >
            Erweitert
          </button>
        </div>
        {children}
      </div>

      {offen === "laufend" && (
        <form
          className={`${stil.feld} ${stil.zeile}`}
          onSubmit={(e) => {
            e.preventDefault();
            if (sprung) onChange(formatLaufend(sprung));
          }}
        >
          {/* Eine Zeile: Das Feld erklärt sich über den Knopf daneben. */}
          <input
            type="date"
            required
            aria-label="Springen zu"
            value={sprung}
            min={feed?.von}
            max={feed?.bis}
            onChange={(e) => setSprung(e.target.value)}
          />
          <button type="submit" className={stil.haupt}>
            Springen
          </button>
          <button
            type="button"
            className={stil.neben}
            onClick={() => onChange("laufend")}
          >
            Jetzt
          </button>
        </form>
      )}

      {offen === "datum" && (
        <form className={stil.feld} onSubmit={datumAnzeigen}>
          <label>
            Tag oder erster Tag
            <input
              type="date"
              required
              value={von}
              min={feed?.von}
              max={feed?.bis}
              onChange={(e) => setVon(e.target.value)}
            />
          </label>
          <label>
            bis (freiwillig)
            <input
              type="date"
              value={bis}
              min={von || feed?.von}
              max={feed?.bis}
              onChange={(e) => setBis(e.target.value)}
            />
          </label>
          <div className={stil.aktionen}>
            <button type="submit" className={stil.haupt}>
              Fahrplan anzeigen
            </button>
          </div>
        </form>
      )}

      {offen === "erweitert" && (
        <form
          className={`${stil.feld} ${stil.dicht}`}
          onSubmit={(e) => {
            e.preventDefault();
            if (waehlbar.length > 0) waehle(`g:${waehlbar.join(",")}`);
          }}
        >
          <label className={`${stil.gruppe} ${stil.schalter}`}>
            <input
              type="checkbox"
              checked={betrieb}
              onChange={(e) => onBetrieb(e.target.checked)}
            />
            <span>
              <span className={stil.gruppenText}>
                Betriebsfahrten anzeigen
              </span>
              <span className={stil.gruppenInfo}>
                Abschnitte am Anfang und Ende einer Fahrt, an denen niemand
                ein- oder aussteigen darf
              </span>
            </span>
          </label>
          <label className={`${stil.gruppe} ${stil.schalter}`}>
            <input
              type="checkbox"
              checked={vergangen}
              onChange={(e) => onVergangen(e.target.checked)}
            />
            <span>
              <span className={stil.gruppenText}>
                Auch vergangene Daten
              </span>
              <span className={stil.gruppenInfo}>
                Tagesarten und Tagesgruppen ab Beginn des Fahrplanzeitraums
                statt ab heute; gilt, bis der Tab geschlossen wird
              </span>
            </span>
          </label>
          {onAlleFahrten && (
            <label className={`${stil.gruppe} ${stil.schalter}`}>
              <input type="checkbox" checked={alleFahrten} onChange={(e) => onAlleFahrten(e.target.checked)} />
              <span>
                <span className={stil.gruppenText}>Alle Fahrten einzeln zeigen</span>
                <span className={stil.gruppenInfo}>
                  Diese Tabelle fasst Fahrten in gleichem Abstand zu „alle 10 Min.“ zusammen; so steht wieder jede in
                  ihrer Spalte
                </span>
              </span>
            </label>
          )}
          {onAnschluesse && (
            <label className={`${stil.gruppe} ${stil.schalter}`}>
              <input type="checkbox" checked={anschluesse} onChange={(e) => onAnschluesse(e.target.checked)} />
              <span>
                <span className={stil.gruppenText}>Anschlüsse zeigen</span>
                <span className={stil.gruppenInfo}>Zubringer und Abbringer anderer Linien, kursiv an ihrer Station</span>
              </span>
            </label>
          )}
          {onUeberholungen && (
            <label className={`${stil.gruppe} ${stil.schalter}`}>
              <input
                type="checkbox"
                checked={ueberholungen}
                onChange={(e) => onUeberholungen(e.target.checked)}
              />
              <span>
                <span className={stil.gruppenText}>Überholungen anzeigen</span>
                <span className={stil.gruppenInfo}>
                  Wo eine Fahrt eine andere überholt, tauschen die beiden die
                  Spalten; dazwischen kreuzen sich ihre Bahnen
                </span>
              </span>
            </label>
          )}
          {onRandzeiten && (
            <label className={`${stil.gruppe} ${stil.schalter}`}>
              <input
                type="checkbox"
                checked={randzeiten}
                onChange={(e) => onRandzeiten(e.target.checked)}
              />
              <span>
                <span className={stil.gruppenText}>Ankunft beim Einscheren, Abfahrt beim Ausscheren</span>
                <span className={stil.gruppenInfo}>
                  Kommt eine Fahrt von einer anderen Strecke, steht ihre
                  Ankunft am ersten Halt dieser Tabelle; fährt sie auf einer
                  anderen weiter, ihre Abfahrt am letzten
                </span>
              </span>
            </label>
          )}
          {gruppenFehler && <p className={stil.fehler}>{gruppenFehler}</p>}
          {!gruppen && !gruppenFehler && (
            <p className={stil.erklaerung}>Tagesgruppen werden geladen …</p>
          )}
          {gruppen && gruppen.length === 0 && (
            <p className={stil.erklaerung}>
              Im Fahrplanzeitraum verkehrt diese Linie nicht.
            </p>
          )}
          {gruppen && gruppen.length > 0 && (
            <>
              <p className={stil.erklaerung}>
                Tage gleicher Farbe haben denselben Fahrplan. Ein Tag wählt
                seine Gruppe, auch mehrere.
              </p>
              <Tagesraster
                gruppen={gruppen}
                gewaehlt={waehlbar}
                onUmschalten={(id) =>
                  setGewaehlt(
                    waehlbar.includes(id)
                      ? waehlbar.filter((x) => x !== id)
                      : [...waehlbar, id],
                  )
                }
              />
              {waehlbar.length > 0 && <KuerzelLegende />}
              <div className={stil.aktionen}>
                <button
                  type="submit"
                  className={stil.haupt}
                  disabled={waehlbar.length === 0}
                >
                  Fahrplan anzeigen
                </button>
              </div>
            </>
          )}
          {erweitert}
        </form>
      )}
    </div>
  );
}
