import { useEffect, useId, useState } from 'react';
import { VERKEHRSMITTEL, type SystemAuswahl, type SystemStand, type SystemVorgabe, type SystemVorschau, type SystemVorschlag, type VerkehrsmittelId } from '@kursbuch/shared';
import type { ApiFehler } from '../api';
import { ladeSystemVorschau, ladeSystemVorschlaege, speichereSysteme } from './adminApi';
import stil from './Admin.module.css';
import { Abschnitt, Entfernen, Listenfilter, mit, ohne } from './datenTeile';

/** Eine Auswahl, wie sie im Formular steht: alles Text, Listen mit Komma getrennt. */
interface AuswahlZeile {
  feed: string;
  unternehmen: string;
  verkehrsmittel: VerkehrsmittelId | '';
  linien: string;
  muster: string;
  ohne: string;
  halt: string;
}
interface SystemZeile {
  name: string;
  /** Kategorie des Systems; leer = jede Linie mit ihrer eigenen. */
  verkehrsmittel: VerkehrsmittelId | '';
  /** Zahl der Linien beim letzten Speichern; null, solange das System neu oder geändert ist. */
  linien: number | null;
  auswahl: AuswahlZeile[];
  vorschau?: SystemVorschau | string;
}

const LEERE_AUSWAHL: AuswahlZeile = { feed: '', unternehmen: '', verkehrsmittel: '', linien: '', muster: '', ohne: '', halt: '' };
const liste = (text: string) => text.split(',').map((t) => t.trim()).filter((t) => t !== '');

const alsZeile = (a: SystemAuswahl): AuswahlZeile => ({
  feed: a.feed ?? '', unternehmen: a.unternehmen ?? '', verkehrsmittel: a.verkehrsmittel ?? '', linien: (a.linien ?? []).join(', '),
  muster: a.muster ?? '', ohne: (a.ohne ?? []).join(', '), halt: a.halt ?? '',
});
const alsAuswahl = (z: AuswahlZeile): SystemAuswahl => ({
  ...(z.feed.trim() ? { feed: z.feed.trim() } : {}),
  ...(z.unternehmen.trim() ? { unternehmen: z.unternehmen.trim() } : {}),
  ...(z.verkehrsmittel ? { verkehrsmittel: z.verkehrsmittel } : {}),
  ...(liste(z.linien).length ? { linien: liste(z.linien) } : {}),
  ...(z.muster.trim() ? { muster: z.muster.trim() } : {}),
  ...(liste(z.ohne).length ? { ohne: liste(z.ohne) } : {}),
  ...(z.halt.trim() ? { halt: z.halt.trim() } : {}),
});
const alsSystem = (s: SystemStand): SystemZeile => ({ name: s.name, verkehrsmittel: s.verkehrsmittel ?? '', linien: s.linien, auswahl: s.auswahl.map(alsZeile) });
const alsVorgabe = (s: SystemZeile): SystemVorgabe => ({ name: s.name.trim(), ...(s.verkehrsmittel ? { verkehrsmittel: s.verkehrsmittel } : {}), auswahl: s.auswahl.map(alsAuswahl) });

const QUELLE: Record<SystemVorschlag['quelle'], string> = {
  kuerzel: 'Kürzel der Linienfarben',
  zusammenhang: 'eigenes Netz um',
  name: 'Name des Unternehmens',
};
const kennung = (v: SystemVorschlag) => JSON.stringify(v.auswahl);

/**
 * Systeme, nach denen die Linienlisten gegliedert sind, und darunter die Vorschläge: fertige Gruppen von Linien
 * ohne System. Übernehmen ändert nur das Formular; es gilt, was gespeichert ist.
 */
export function Systeme(p: { anfang: SystemStand[]; fehler?: string; vorschlaege: string; feeds: string[]; suche?: string }) {
  const feedListe = useId();
  const [systeme, setSysteme] = useState(() => p.anfang.map(alsSystem));
  const [filter, setFilter] = useState(p.suche ?? '');
  const [vm, setVm] = useState<VerkehrsmittelId | ''>('');
  const [suche, setSuche] = useState('');
  const [vorschlaege, setVorschlaege] = useState<SystemVorschlag[] | null>(null);
  const [vorschlagFehler, setVorschlagFehler] = useState<string | null>(null);
  /** Schon ins Formular übernommene Vorschläge stehen nicht mehr in der Liste. */
  const [uebernommen, setUebernommen] = useState<string[]>([]);
  /** Zählt die Speicherungen: Danach gelten andere Vorschläge. */
  const [stand, setStand] = useState(0);

  useEffect(() => {
    const abbruch = new AbortController();
    const wecker = setTimeout(() => {
      ladeSystemVorschlaege({ verkehrsmittel: vm || undefined, suche: suche.trim() || undefined }, abbruch.signal).then(
        (v) => {
          setVorschlaege(v);
          setVorschlagFehler(null);
        },
        (f: ApiFehler) => {
          if (!abbruch.signal.aborted) setVorschlagFehler(f.meldung ?? 'Die Vorschläge konnten nicht geladen werden.');
        },
      );
    }, 250);
    return () => {
      clearTimeout(wecker);
      abbruch.abort();
    };
  }, [vm, suche, stand]);

  /** Ändert ein System; seine Linienzahl und Vorschau gelten danach nicht mehr. */
  const aendere = (i: number, teil: Partial<SystemZeile>) => setSysteme(mit(systeme, i, { linien: null, vorschau: undefined, ...teil }));
  const aendereAuswahl = (i: number, j: number, teil: Partial<AuswahlZeile>) => aendere(i, { auswahl: mit(systeme[i]!.auswahl, j, teil) });

  async function zeigeLinien(i: number) {
    try {
      const vorschau = await ladeSystemVorschau(systeme[i]!.auswahl.map(alsAuswahl));
      setSysteme((s) => mit(s, i, { vorschau }));
    } catch (f) {
      setSysteme((s) => mit(s, i, { vorschau: (f as ApiFehler).meldung }));
    }
  }

  const alsNeues = (v: SystemVorschlag) => {
    setSysteme([{ name: v.name ?? '', verkehrsmittel: '', linien: null, auswahl: v.auswahl.map(alsZeile) }, ...systeme]);
    setUebernommen([...uebernommen, kennung(v)]);
  };
  const zuSystem = (v: SystemVorschlag, i: number) => {
    aendere(i, { auswahl: [...systeme[i]!.auswahl, ...v.auswahl.map(alsZeile)] });
    setUebernommen([...uebernommen, kennung(v)]);
  };

  const feld = (i: number, j: number, name: string, was: 'feed' | 'unternehmen' | 'linien' | 'muster' | 'ohne' | 'halt', groesse: number, mehr: { list?: string; placeholder?: string; title?: string } = {}) => (
    <label>
      <span>{name}</span>
      <input
        aria-label={`${name}, System ${i + 1}, Auswahl ${j + 1}`}
        size={groesse}
        value={systeme[i]!.auswahl[j]![was]}
        onChange={(e) => aendereAuswahl(i, j, { [was]: e.target.value })}
        {...mehr}
      />
    </label>
  );

  const offen = (vorschlaege ?? []).filter((v) => !uebernommen.includes(kennung(v)));
  const gesucht = filter.trim().toLowerCase();
  // Ungespeicherte Systeme bleiben stehen, sonst verschwänden sie beim Tippen.
  const passt = (s: SystemZeile) =>
    gesucht === '' || s.linien === null || [s.name, ...s.auswahl.flatMap((a) => [a.feed, a.unternehmen, a.linien, a.halt])].some((t) => t.toLowerCase().includes(gesucht));
  return (
    <Abschnitt
      titel="Systeme"
      speichernOben
      stand={systeme.map(alsVorgabe)}
      erklaerung="Wonach die Linienlisten gegliedert sind: S-Bahn RheinNeckar statt „DB Regio AG Mitte Region Südwest“. Eine Linie gehört zu einem System, wenn eine seiner Auswahlen zutrifft; in einer Auswahl müssen alle ausgefüllten Felder zutreffen. Eine Linie kann in mehreren Systemen stehen, Linien ohne System stehen unter ihrem Unternehmen. Mit einer Kategorie stehen alle Linien des Systems unter dieser, auch ein RE in einer S-Bahn. Wirkt sofort, ohne Import."
      onSpeichern={async () => {
        setSysteme((await speichereSysteme(systeme.map(alsVorgabe))).map(alsSystem));
        setUebernommen([]);
        setStand((s) => s + 1);
        return 'Gespeichert.';
      }}
    >
      {(fehlerZeile) => (
      <>
      {p.fehler && (
        <p className={stil.fehler} role="alert">
          Die Datei der Systeme ist nicht lesbar und wird nicht überschrieben. Bitte zuerst reparieren oder entfernen: {p.fehler}
        </p>
      )}
      <datalist id={feedListe}>
        {p.feeds.map((f) => (
          <option key={f} value={f} />
        ))}
      </datalist>
      {/* Neue Systeme kommen oben in die Liste, gleich unter den Knopf. */}
      <button type="button" className={stil.textknopf} onClick={() => setSysteme([{ name: '', verkehrsmittel: '', linien: null, auswahl: [LEERE_AUSWAHL] }, ...systeme])}>
        System hinzufügen
      </button>
      <Listenfilter name="Systeme durchsuchen" wert={filter} onChange={setFilter} treffer={systeme.filter(passt).length} gesamt={systeme.length} />
      <ol className={stil.regeln}>
        {systeme.map((s, i) => (
          <li key={i} aria-label={`System ${i + 1}`} hidden={!passt(s) && fehlerZeile !== i} data-fehler={fehlerZeile === i ? '' : undefined}>
            <div className={stil.regelZeile}>
              <label>
                <span>Name</span>
                <input aria-label={`Name, System ${i + 1}`} size={28} value={s.name} onChange={(e) => aendere(i, { name: e.target.value, linien: s.linien, vorschau: s.vorschau })} />
              </label>
              <label>
                <span>Kategorie</span>
                <select
                  aria-label={`Kategorie, System ${i + 1}`}
                  title="Unter dieser Kategorie stehen alle Linien des Systems, gleich wie sie selbst eingestuft sind"
                  value={s.verkehrsmittel}
                  onChange={(e) => aendere(i, { verkehrsmittel: e.target.value as VerkehrsmittelId | '', linien: s.linien, vorschau: s.vorschau })}
                >
                  <option value="">wie die Linien</option>
                  {VERKEHRSMITTEL.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
              <span className={stil.regelWort}>
                {s.linien === null ? 'ungespeichert' : s.linien === 0 ? <span className={stil.fehler}>trifft keine Linie</span> : s.linien === 1 ? '1 Linie' : `${s.linien} Linien`}
              </span>
              <span className={stil.regelKnoepfe}>
                <button type="button" className={stil.textknopf} onClick={() => zeigeLinien(i)}>
                  Linien ansehen
                </button>
                <Entfernen was={`System ${i + 1}`} onClick={() => setSysteme(ohne(systeme, i))} />
              </span>
            </div>
            {s.auswahl.map((a, j) => (
              <div key={j} className={stil.regelZeile}>
                <span className={stil.regelWort}>{j === 0 ? 'Linien' : 'oder'}</span>
                {feld(i, j, 'Feed', 'feed', 10, { list: feedListe, placeholder: 'alle' })}
                {feld(i, j, 'Unternehmen', 'unternehmen', 22, { list: p.vorschlaege, placeholder: 'alle' })}
                <label>
                  <span>Verkehrsmittel</span>
                  <select aria-label={`Verkehrsmittel, System ${i + 1}, Auswahl ${j + 1}`} value={a.verkehrsmittel} onChange={(e) => aendereAuswahl(i, j, { verkehrsmittel: e.target.value as VerkehrsmittelId | '' })}>
                    <option value="">alle</option>
                    {VERKEHRSMITTEL.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                {feld(i, j, 'Linien', 'linien', 24, { placeholder: 'alle', title: 'Liniennamen, mit Komma getrennt' })}
                {feld(i, j, 'Muster', 'muster', 10, { placeholder: 'ohne', title: 'Regulärer Ausdruck, der im Liniennamen vorkommen muss' })}
                {feld(i, j, 'Ohne', 'ohne', 10, { placeholder: 'keine', title: 'Liniennamen, die trotzdem nicht dazugehören, mit Komma getrennt' })}
                {feld(i, j, 'Halt', 'halt', 16, { placeholder: 'beliebig', title: 'Nur Linien, die diesen Halt bedienen: trennt gleichnamige Linien eines Unternehmens' })}
                <span className={stil.regelKnoepfe}>
                  <Entfernen was={`Auswahl ${j + 1} von System ${i + 1}`} onClick={() => aendere(i, { auswahl: ohne(s.auswahl, j) })} />
                </span>
              </div>
            ))}
            <button type="button" className={stil.textknopf} onClick={() => aendere(i, { auswahl: [...s.auswahl, LEERE_AUSWAHL] })}>
              Auswahl hinzufügen
            </button>
            {typeof s.vorschau === 'string' && (
              <p className={stil.fehler} role="alert">
                {s.vorschau}
              </p>
            )}
            {typeof s.vorschau === 'object' && (
              <p className={stil.leise}>
                {s.vorschau.gesamt === 0 ? 'Trifft keine Linie.' : `${s.vorschau.gesamt === 1 ? '1 Linie' : `${s.vorschau.gesamt} Linien`}: `}
                {s.vorschau.linien.map((l) => `${l.name} (${l.unternehmen})`).join(', ')}
                {s.vorschau.gesamt > s.vorschau.linien.length && ' …'}
              </p>
            )}
          </li>
        ))}
      </ol>

      <h3>Vorschläge</h3>
      <p className={stil.leise}>
        Linien ohne System, die zusammengehören dürften: nach dem Kürzel der Linienfarben-Sammlung, als eigenes Netz eines Unternehmens oder nach dessen Namen. Übernehmen
        füllt nur das Formular oben; es gilt erst nach dem Speichern.
      </p>
      <div className={stil.regelZeile}>
        <label>
          <span>Verkehrsmittel</span>
          <select aria-label="Vorschläge für Verkehrsmittel" value={vm} onChange={(e) => setVm(e.target.value as VerkehrsmittelId | '')}>
            <option value="">alle</option>
            {VERKEHRSMITTEL.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Suche</span>
          <input aria-label="Vorschläge durchsuchen" size={24} value={suche} onChange={(e) => setSuche(e.target.value)} placeholder="Unternehmen, Linie, Halt" />
        </label>
      </div>
      {vorschlagFehler && (
        <p className={stil.fehler} role="alert">
          {vorschlagFehler}
        </p>
      )}
      {vorschlaege === null && !vorschlagFehler && <p className={stil.leise}>Vorschläge werden geladen …</p>}
      {vorschlaege !== null && offen.length === 0 && <p className={stil.leise}>Keine Vorschläge für diese Auswahl.</p>}
      <ol className={stil.regeln}>
        {offen.map((v, i) => (
          <li key={kennung(v)} aria-label={`Vorschlag ${i + 1}`}>
            <div>
              <strong>{v.name ?? v.unternehmen.join(', ')}</strong>
              {' · '}
              {VERKEHRSMITTEL.find((x) => x.id === v.verkehrsmittel)?.name}
              {' · '}
              {v.linien.length === 1 ? '1 Linie' : `${v.linien.length} Linien`}: {v.linien.slice(0, 40).join(' ')}
              {v.linien.length > 40 && ' …'}
            </div>
            <div className={stil.leise}>
              {v.name !== null && `${v.unternehmen.join(', ')} · `}
              {QUELLE[v.quelle]}
              {v.quelle !== 'name' && ` ${v.hinweis}`}
            </div>
            <div className={stil.regelZeile}>
              <button type="button" className={stil.textknopf} aria-label={`Vorschlag ${i + 1} als neues System`} onClick={() => alsNeues(v)}>
                Als neues System
              </button>
              {systeme.some((s) => s.name.trim() !== '') && (
                <select
                  aria-label={`Vorschlag ${i + 1} zu System`}
                  value=""
                  onChange={(e) => {
                    if (e.target.value !== '') zuSystem(v, Number(e.target.value));
                  }}
                >
                  <option value="">Zu System …</option>
                  {systeme.map((s, k) => (s.name.trim() === '' ? null : (
                    <option key={k} value={k}>
                      {s.name}
                    </option>
                  )))}
                </select>
              )}
            </div>
          </li>
        ))}
      </ol>
      </>
      )}
    </Abschnitt>
  );
}
