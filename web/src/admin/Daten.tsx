import { useEffect, useId, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import {
  SIGNET_FORMEN, VERKEHRSMITTEL,
  type AdminDaten, type Datenquelle, type EigeneLinienfarbe, type SignetForm, type VerkehrsmittelId, type VerkehrsmittelVorgabe,
} from '@kursbuch/shared';
import type { ApiFehler } from '../api';
import { Kennzeichen } from '../komponenten/Kennzeichen';
import { ladeDaten, speichereLinienfarben, speichereQuellen, speichereVerkehrsmittel } from './adminApi';
import stil from './Admin.module.css';

/** Ein Abschnitt mit eigener Schaltfläche zum Speichern, eigener Meldung und eigenem Fehler. */
function Abschnitt(p: {
  titel: string; erklaerung: ReactNode; children: ReactNode;
  /** Liefert die Meldung nach gelungenem Speichern. */
  onSpeichern: () => Promise<string>;
}) {
  const kennung = useId();
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  async function speichere() {
    setLaeuft(true);
    setMeldung(null);
    setFehler(null);
    try {
      setMeldung(await p.onSpeichern());
    } catch (f) {
      setFehler((f as ApiFehler).meldung);
    }
    setLaeuft(false);
  }
  return (
    <section className={stil.block} aria-labelledby={kennung}>
      <h2 id={kennung}>{p.titel}</h2>
      <p className={stil.leise}>{p.erklaerung}</p>
      {p.children}
      <div className={stil.datenFuss}>
        <button type="button" className={stil.knopf} disabled={laeuft} onClick={speichere}>
          {laeuft ? 'Speichert …' : 'Speichern'}
        </button>
        {meldung && <span role="status">{meldung}</span>}
        {fehler && (
          <span className={stil.fehler} role="alert">
            {fehler}
          </span>
        )}
      </div>
    </section>
  );
}

/** Ersetzt die Zeile `i` durch die geänderte. */
const mit = <T,>(liste: T[], i: number, teil: Partial<T>): T[] => liste.map((z, j) => (j === i ? { ...z, ...teil } : z));
const ohne = <T,>(liste: T[], i: number): T[] => liste.filter((_, j) => j !== i);

function Entfernen(p: { was: string; onClick: () => void }) {
  return (
    <button type="button" className={stil.textknopf} aria-label={`${p.was} entfernen`} title="Entfernen" onClick={p.onClick}>
      ✕
    </button>
  );
}

function Verkehrsmittel(p: { anfang: VerkehrsmittelVorgabe[]; vorschlaege: string }) {
  const [zeilen, setZeilen] = useState(p.anfang);
  const wahl = (wert: string | undefined, name: string, onChange: (w: string) => void, leer?: string) => (
    <select aria-label={name} value={wert ?? ''} onChange={(e) => onChange(e.target.value)}>
      {leer !== undefined && <option value="">{leer}</option>}
      {VERKEHRSMITTEL.map((v) => (
        <option key={v.id} value={v.id}>
          {v.name}
        </option>
      ))}
    </select>
  );
  return (
    <Abschnitt
      titel="Verkehrsmittel"
      erklaerung="Linien, die der Feed falsch einordnet. Beim Speichern wechseln die betroffenen Linien das Verkehrsmittel, und ihre Vorlagen entstehen neu; ein Import ist nicht nötig. Das kann einige Sekunden dauern."
      onSpeichern={async () => {
        const e = await speichereVerkehrsmittel(zeilen.map((z) => ({ ...z, linie: z.linie?.trim() || undefined, statt: z.statt || undefined })));
        return e.linien === 0 ? 'Gespeichert. Am Bestand ändert sich nichts.' : `Gespeichert. ${e.linien} Linien geändert, ${e.erzeugt} Vorlagen neu erzeugt.`;
      }}
    >
      <table className={stil.daten}>
        <thead>
          <tr>
            <th>Unternehmen</th>
            <th>Linie</th>
            <th>im Feed als</th>
            <th>richtig ist</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {zeilen.map((z, i) => (
            <tr key={i}>
              <td>
                <input aria-label={`Unternehmen, Zeile ${i + 1}`} list={p.vorschlaege} size={30} value={z.unternehmen} onChange={(e) => setZeilen(mit(zeilen, i, { unternehmen: e.target.value }))} />
              </td>
              <td>
                <input aria-label={`Linie, Zeile ${i + 1}`} placeholder="alle" size={8} value={z.linie ?? ''} onChange={(e) => setZeilen(mit(zeilen, i, { linie: e.target.value }))} />
              </td>
              <td>{wahl(z.statt, `Im Feed als, Zeile ${i + 1}`, (w) => setZeilen(mit(zeilen, i, { statt: (w || undefined) as VerkehrsmittelId | undefined })), 'beliebig')}</td>
              <td>{wahl(z.verkehrsmittel, `Richtig ist, Zeile ${i + 1}`, (w) => setZeilen(mit(zeilen, i, { verkehrsmittel: w as VerkehrsmittelId })))}</td>
              <td>
                <Entfernen was={`Zeile ${i + 1}`} onClick={() => setZeilen(ohne(zeilen, i))} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" className={stil.textknopf} onClick={() => setZeilen([...zeilen, { unternehmen: '', verkehrsmittel: 'bus' }])}>
        Vorgabe hinzufügen
      </button>
    </Abschnitt>
  );
}

const hexFeld = (w: string | null | undefined) => (w ? `#${w.replace(/^#/, '')}` : '');

function Linienfarben(p: { anfang: EigeneLinienfarbe[]; vorschlaege: string }) {
  const [zeilen, setZeilen] = useState(p.anfang);
  const farbfeld = (i: number, name: string, feld: 'textfarbe' | 'rand') => (
    <input
      aria-label={`${name}, Zeile ${i + 1}`} placeholder="von selbst" size={8} value={zeilen[i]![feld] ?? ''}
      onChange={(e) => setZeilen(mit(zeilen, i, { [feld]: e.target.value }))}
    />
  );
  return (
    <Abschnitt
      titel="Linienfarben"
      erklaerung="Eigene Farbe je Linie. Sie gilt vor der Farbe aus dem Feed und vor der Sammlung von Träwelling. Farben als sechs Hex-Ziffern; Textfarbe, Rand und Form sind freiwillig."
      onSpeichern={async () => {
        const linien = await speichereLinienfarben(zeilen.map((z) => ({ ...z, textfarbe: z.textfarbe?.trim() || null, rand: z.rand?.trim() || null, form: z.form || null })));
        setZeilen(linien);
        return 'Gespeichert.';
      }}
    >
      <table className={stil.daten}>
        <thead>
          <tr>
            <th>Unternehmen</th>
            <th>Linie</th>
            <th>Farbe</th>
            <th>Textfarbe</th>
            <th>Rand</th>
            <th>Form</th>
            <th>Vorschau</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {zeilen.map((z, i) => (
            <tr key={i}>
              <td>
                <input aria-label={`Unternehmen, Zeile ${i + 1}`} list={p.vorschlaege} size={30} value={z.unternehmen} onChange={(e) => setZeilen(mit(zeilen, i, { unternehmen: e.target.value }))} />
              </td>
              <td>
                <input aria-label={`Linie, Zeile ${i + 1}`} size={8} value={z.linie} onChange={(e) => setZeilen(mit(zeilen, i, { linie: e.target.value }))} />
              </td>
              <td>
                <input aria-label={`Farbe, Zeile ${i + 1}`} size={8} value={z.farbe} onChange={(e) => setZeilen(mit(zeilen, i, { farbe: e.target.value }))} />
              </td>
              <td>{farbfeld(i, 'Textfarbe', 'textfarbe')}</td>
              <td>{farbfeld(i, 'Rand', 'rand')}</td>
              <td>
                <select aria-label={`Form, Zeile ${i + 1}`} value={z.form ?? ''} onChange={(e) => setZeilen(mit(zeilen, i, { form: (e.target.value || null) as SignetForm | null }))}>
                  <option value="">wie Sammlung</option>
                  {SIGNET_FORMEN.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </td>
              <td>
                <Kennzeichen name={z.linie || '?'} farbe={hexFeld(z.farbe)} textfarbe={hexFeld(z.textfarbe)} rand={hexFeld(z.rand)} form={z.form} verkehrsmittel="bus" klein />
              </td>
              <td>
                <Entfernen was={`Zeile ${i + 1}`} onClick={() => setZeilen(ohne(zeilen, i))} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" className={stil.textknopf} onClick={() => setZeilen([...zeilen, { unternehmen: '', linie: '', farbe: '' }])}>
        Linie hinzufügen
      </button>
    </Abschnitt>
  );
}

const LEERE_QUELLE: Datenquelle = { herausgeber: '', datensatz: '', seite: '', lizenz: '', lizenzSeite: '' };
const QUELLEN_FELDER: { feld: keyof Datenquelle; name: string; platz?: string }[] = [
  { feld: 'herausgeber', name: 'Herausgeber' },
  { feld: 'datensatz', name: 'Datensatz' },
  { feld: 'seite', name: 'Seite', platz: 'https://…' },
  { feld: 'lizenz', name: 'Lizenz', platz: 'CC-BY-4.0' },
  { feld: 'lizenzSeite', name: 'Lizenztext', platz: 'aus der Kennung' },
];

function Quellen(p: { anfang: AdminDaten['quellen'] }) {
  const [quellen, setQuellen] = useState(p.anfang.quellen);
  const [hinweise, setHinweise] = useState(p.anfang.hinweise.join('\n'));
  return (
    <Abschnitt
      titel="Datenquellen und Lizenzen"
      erklaerung="Füllt die öffentliche Seite „Datenquellen und Lizenzen“. Die Lizenz ist eine SPDX-Kennung (CC0-1.0, CC-BY-4.0, CC-BY-SA-4.0, DL-DE-BY-2.0, ODbL-1.0) oder ein freier Text mit Adresse des Lizenztexts. Wirkt sofort."
      onSpeichern={async () => {
        const gespeichert = await speichereQuellen({ quellen, hinweise: hinweise.split('\n') });
        setQuellen(gespeichert.quellen);
        setHinweise(gespeichert.hinweise.join('\n'));
        return 'Gespeichert.';
      }}
    >
      <table className={stil.daten}>
        <thead>
          <tr>
            {QUELLEN_FELDER.map((f) => (
              <th key={f.feld}>{f.name}</th>
            ))}
            <th />
          </tr>
        </thead>
        <tbody>
          {quellen.map((q, i) => (
            <tr key={i}>
              {QUELLEN_FELDER.map((f) => (
                <td key={f.feld}>
                  <input aria-label={`${f.name}, Zeile ${i + 1}`} placeholder={f.platz} size={f.feld === 'lizenz' ? 14 : 24} value={q[f.feld]} onChange={(e) => setQuellen(mit(quellen, i, { [f.feld]: e.target.value }))} />
                </td>
              ))}
              <td>
                <Entfernen was={`Zeile ${i + 1}`} onClick={() => setQuellen(ohne(quellen, i))} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" className={stil.textknopf} onClick={() => setQuellen([...quellen, LEERE_QUELLE])}>
        Quelle hinzufügen
      </button>
      <label className={stil.datenHinweise}>
        Hinweise (je Zeile ein Satz)
        <textarea rows={3} value={hinweise} onChange={(e) => setHinweise(e.target.value)} />
      </label>
    </Abschnitt>
  );
}

/** Seite „Daten“: Verkehrsmittel, eigene Linienfarben und Datenquellen. `?unternehmen=…&linie=…` beginnt eine Farbzeile für diese Linie. */
export function Daten() {
  const vorschlaege = useId();
  const [parameter] = useSearchParams();
  const [daten, setDaten] = useState<AdminDaten | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);

  useEffect(() => {
    const abbruch = new AbortController();
    ladeDaten(abbruch.signal)
      .then((d) => {
        const unternehmen = parameter.get('unternehmen');
        const linie = parameter.get('linie');
        // Aus dem Vorlagenbaum: die Linie steht als neue Zeile bereit, sofern sie noch keine eigene Farbe hat.
        if (unternehmen && linie && !d.linienfarben.some((z) => z.unternehmen === unternehmen && z.linie === linie)) {
          d = { ...d, linienfarben: [...d.linienfarben, { unternehmen, linie, farbe: parameter.get('farbe') ?? '' }] };
        }
        setDaten(d);
      })
      .catch((f: ApiFehler) => {
        if (!abbruch.signal.aborted) setFehler(f.meldung);
      });
    return () => abbruch.abort();
    // nur beim Öffnen der Seite
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <div className={stil.titelzeile}>
        <h1>Daten</h1>
      </div>
      {fehler && (
        <p className={stil.fehler} role="alert">
          {fehler}
        </p>
      )}
      {daten && (
        <div className={stil.stapel}>
          <datalist id={vorschlaege}>
            {daten.unternehmen.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
          <Linienfarben anfang={daten.linienfarben} vorschlaege={vorschlaege} />
          <Verkehrsmittel anfang={daten.verkehrsmittel} vorschlaege={vorschlaege} />
          <Quellen anfang={daten.quellen} />
        </div>
      )}
    </>
  );
}
