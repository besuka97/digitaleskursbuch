import { useMemo, useState, type CSSProperties } from 'react';
import type { Tagesgruppe } from '@kursbuch/shared';
import { formatDatum, tagPlus } from '../zeit';
import { farbversatz, rasterfarben } from './tagesrasterFarben';
import stil from './Tagesraster.module.css';

const WOCHENTAGE = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const MONATE = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

/** Wochentag eines Datums, Montag = 0. */
function wochentag(iso: string): number {
  return (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
}

interface Feld {
  datum: string;
  /** Stelle der Gruppe in der Liste; null = an dem Tag fährt nichts. */
  gruppe: number | null;
}

/** Wochen als Spalten, je Spalte Montag bis Sonntag; Felder außerhalb des Zeitraums sind null. */
function wochenspalten(gruppen: Tagesgruppe[]): (Feld | null)[][] {
  const jeTag = new Map<string, number>();
  gruppen.forEach((g, i) => g.tage.forEach((t) => jeTag.set(t, i)));
  const tage = [...jeTag.keys()].sort();
  if (tage.length === 0) return [];
  const [von, bis] = [tage[0]!, tage[tage.length - 1]!];
  const spalten: (Feld | null)[][] = [];
  for (let montag = tagPlus(von, -wochentag(von)); montag <= bis; montag = tagPlus(montag, 7)) {
    spalten.push(
      WOCHENTAGE.map((_, w) => {
        const datum = tagPlus(montag, w);
        return datum < von || datum > bis ? null : { datum, gruppe: jeTag.get(datum) ?? null };
      }),
    );
  }
  return spalten;
}

interface Props {
  gruppen: Tagesgruppe[];
  /** Kennungen der gewählten Gruppen. */
  gewaehlt: string[];
  /** Ein Tag schaltet seine ganze Gruppe um. */
  onUmschalten: (id: string) => void;
}

/**
 * Kalender der Tagesgruppen: Wochen nebeneinander, Wochentage untereinander. Tage mit gleichem Fahrplan
 * tragen dieselbe Farbe und hängen als Fläche zusammen; ein Tag wählt seine Gruppe.
 */
export function Tagesraster({ gruppen, gewaehlt, onUmschalten }: Props) {
  const spalten = useMemo(() => wochenspalten(gruppen), [gruppen]);
  const farben = useMemo(
    () => rasterfarben(spalten.map((s) => s.map((f) => f?.gruppe ?? null)), farbversatz(gruppen.map((g) => g.id).join())),
    [spalten, gruppen],
  );
  const [schwebt, setSchwebt] = useState<number | null>(null);
  if (spalten.length === 0) return null;

  // Kopfzeile: ein Feld je Monat über den Wochen, deren erster Tag in ihm liegt.
  const monate: { name: string; breite: number }[] = [];
  for (const spalte of spalten) {
    const erster = spalte.find((f) => f !== null)!.datum;
    const name = `${MONATE[Number(erster.slice(5, 7)) - 1]} ${erster.slice(2, 4)}`;
    const letzter = monate[monate.length - 1];
    if (letzter?.name === name) letzter.breite++;
    else monate.push({ name, breite: 1 });
  }
  const gruppeBei = (s: number, w: number) => spalten[s]?.[w]?.gruppe ?? null;
  const monatBei = (s: number, w: number) => spalten[s]?.[w]?.datum.slice(0, 7);

  return (
    <div className={stil.ganz}>
      <div className={stil.rahmen}>
      <table className={stil.raster}>
        <thead>
          <tr>
            <th className={stil.ecke} />
            {monate.map((m, i) => (
              <th key={i} colSpan={m.breite} scope="colgroup" className={stil.monat}>
                {m.breite > 1 ? m.name : m.name.slice(0, 3)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {WOCHENTAGE.map((name, w) => (
            <tr key={name}>
              <th scope="row" className={stil.wochentag}>
                {name}
              </th>
              {spalten.map((spalte, s) => {
                const feld = spalte[w];
                if (!feld) return <td key={s} />;
                const monat = feld.datum.slice(0, 7);
                // Monatsgrenze: Strich zum Feld darüber oder links daneben, wenn dort ein anderer Monat liegt.
                const grenze = [
                  w > 0 && monatBei(s, w - 1) !== undefined && monatBei(s, w - 1) !== monat ? stil.monatOben : '',
                  s > 0 && monatBei(s - 1, w) !== undefined && monatBei(s - 1, w) !== monat ? stil.monatLinks : '',
                ].join(' ');
                const tag = Number(feld.datum.slice(8, 10));
                if (feld.gruppe === null) {
                  return (
                    <td key={s} className={grenze}>
                      <span className={stil.ohne} title={`${formatDatum(feld.datum)} · kein Verkehr`}>
                        {tag}
                      </span>
                    </td>
                  );
                }
                const g = feld.gruppe;
                const gruppe = gruppen[g]!;
                const farbe = farben.get(g)!;
                // Kanten und runde Ecken nur am Rand der zusammenhängenden Fläche einer Gruppe
                const oben = gruppeBei(s, w - 1) !== g;
                const unten = gruppeBei(s, w + 1) !== g;
                const links = gruppeBei(s - 1, w) !== g;
                const rechts = gruppeBei(s + 1, w) !== g;
                const r = (a: boolean, b: boolean) => (a && b ? 5 : 0);
                const gedrueckt = gewaehlt.includes(gruppe.id);
                const form = {
                  background: farbe.grund,
                  color: farbe.schrift,
                  borderTopLeftRadius: r(oben, links),
                  borderTopRightRadius: r(oben, rechts),
                  borderBottomLeftRadius: r(unten, links),
                  borderBottomRightRadius: r(unten, rechts),
                  '--oben': oben ? 'var(--kante-hell)' : 'transparent',
                  '--rechts': rechts ? 'var(--kante-dunkel)' : 'transparent',
                  '--unten': unten ? 'var(--kante-dunkel)' : 'transparent',
                  '--links': links ? 'var(--kante-hell)' : 'transparent',
                } as CSSProperties;
                return (
                  <td key={s} className={grenze}>
                    <button
                      type="button"
                      className={`${stil.tag} ${schwebt === g && !gedrueckt ? stil.schwebt : ''}`}
                      style={form}
                      aria-pressed={gedrueckt}
                      aria-label={`${formatDatum(feld.datum)}, ${gruppe.text}`}
                      title={`${formatDatum(feld.datum)} · ${gruppe.text}`}
                      data-gruppe={gruppe.id}
                      onClick={() => onUmschalten(gruppe.id)}
                      onMouseEnter={() => setSchwebt(g)}
                      onMouseLeave={() => setSchwebt(null)}
                    >
                      {tag}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      {/* Was gewählt ist, im Wortlaut: Die Farbe allein nennt die Verkehrstage nicht. */}
      {gewaehlt.length > 0 && (
        <ul className={stil.gewaehlt} aria-label="Gewählte Tagesgruppen">
          {gruppen.map((g, i) =>
            gewaehlt.includes(g.id) ? (
              <li key={g.id}>
                <span className={stil.farbfeld} style={{ background: farben.get(i)?.grund }} aria-hidden="true" />
                <span className={stil.text}>{g.text}</span>
                <span className={stil.anzahl}>{g.anzahl === 1 ? '1 Tag' : `${g.anzahl} Tage`}</span>
              </li>
            ) : null,
          )}
        </ul>
      )}
    </div>
  );
}
