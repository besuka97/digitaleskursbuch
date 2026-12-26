import { useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  GATTUNGS_FELDER, GATTUNGS_VORGABEN, SIGNET_FORMEN, VERKEHRSMITTEL,
  type AdminDaten, type Datenquelle, type EigeneLinienfarbe, type GattungsFeld, type GattungsProbe, type GattungsRegel, type SignetForm, type VerkehrsmittelId, type VerkehrsmittelVorgabe,
} from '@kursbuch/shared';
import type { ApiFehler } from '../api';
import { Hinweis } from '../komponenten/Hinweis';
import { Kennzeichen } from '../komponenten/Kennzeichen';
import { ladeDaten, probiereGattungen, speichereGattungen, speichereLinienfarben, speichereQuellen, speichereVerkehrsmittel } from './adminApi';
import stil from './Admin.module.css';
import { Abschnitt, Aenderungsmelder, Entfernen, Farbwahl, Listenfilter, mit, ohne } from './datenTeile';
import { merkeUngespeichert, verlasse } from './ungespeichert';
import { LinienVonHand } from './LinienVonHand';
import { Systeme } from './Systeme';

function Verkehrsmittel(p: { anfang: VerkehrsmittelVorgabe[]; neu: boolean; vorschlaege: string }) {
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
      stand={zeilen}
      neu={p.neu}
      erklaerung="Linien, die der Feed falsch einordnet. Beim Speichern wechseln die betroffenen Linien das Verkehrsmittel, und ihre Vorlagen entstehen neu; ein Import ist nicht nötig. Das kann einige Sekunden dauern."
      onSpeichern={async () => {
        const e = await speichereVerkehrsmittel(zeilen.map((z) => ({ ...z, linie: z.linie?.trim() || undefined, statt: z.statt || undefined })));
        return e.linien === 0 ? 'Gespeichert. Am Bestand ändert sich nichts.' : `Gespeichert. ${e.linien} Linien geändert, ${e.erzeugt} Vorlagen neu erzeugt.`;
      }}
    >
      {(fehlerZeile) => (
      <>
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
            <tr key={i} data-fehler={fehlerZeile === i ? '' : undefined}>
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
      </>
      )}
    </Abschnitt>
  );
}

/** Eine Gattungsregel, wie sie in den Feldern steht: Listen als Text. */
interface GattungsZeile {
  feed: string; unternehmen: string; verkehrsmittel: VerkehrsmittelId | ''; typ: string; zugnummern: string; feld: GattungsFeld; muster: string; gattung: string; farbe: string; textfarbe: string; rand: string; form: SignetForm | '';
}
const alsZeile = (r: GattungsRegel): GattungsZeile => ({
  feed: r.feed ?? '', unternehmen: r.unternehmen ?? '', verkehrsmittel: r.verkehrsmittel ?? '', typ: (r.typ ?? []).join(', '),
  zugnummern: (r.zugnummern ?? []).join(', '), feld: r.feld ?? 'linie', muster: r.muster ?? '', gattung: r.gattung,
  farbe: r.farbe ?? '', textfarbe: r.textfarbe ?? '', rand: r.rand ?? '', form: r.form ?? '',
});
const teile = (text: string) => text.split(/[,;\s]+/).filter((t) => t !== '');
const alsRegel = (z: GattungsZeile): GattungsRegel => ({
  ...(z.feed.trim() ? { feed: z.feed.trim() } : {}),
  ...(z.unternehmen.trim() ? { unternehmen: z.unternehmen.trim() } : {}),
  ...(z.verkehrsmittel ? { verkehrsmittel: z.verkehrsmittel } : {}),
  // Was keine Zahl ist, geht unverändert an den Server: Er meldet die Zeile.
  ...(teile(z.typ).length > 0 ? { typ: teile(z.typ).map((t) => (/^\d+$/.test(t) ? Number(t) : (t as unknown as number))) } : {}),
  // Bereiche dürfen Leerzeichen um den Strich haben.
  ...(teile(z.zugnummern.replace(/\s*-\s*/g, '-')).length > 0 ? { zugnummern: teile(z.zugnummern.replace(/\s*-\s*/g, '-')) } : {}),
  ...(z.muster.trim() ? { muster: z.muster.trim(), feld: z.feld } : {}),
  gattung: z.gattung.trim(),
  ...(z.farbe.trim() ? { farbe: z.farbe.trim() } : {}),
  ...(z.textfarbe.trim() ? { textfarbe: z.textfarbe.trim() } : {}),
  ...(z.rand.trim() ? { rand: z.rand.trim() } : {}),
  ...(z.form ? { form: z.form } : {}),
});
const LEERE_REGEL: GattungsZeile = { feed: '', unternehmen: '', verkehrsmittel: '', typ: '', zugnummern: '', feld: 'linie', muster: '', gattung: '', farbe: '', textfarbe: '', rand: '', form: '' };

function Gattungen(p: { anfang: GattungsRegel[]; vorschlaege: string; feeds: string[] }) {
  const feedListe = useId();
  const [zeilen, setZeilen] = useState(() => p.anfang.map(alsZeile));
  const tausche = (i: number, j: number) => setZeilen(zeilen.map((z, k) => (k === i ? zeilen[j]! : k === j ? zeilen[i]! : z)));
  const farbfeld = (i: number, name: string, was: 'farbe' | 'textfarbe' | 'rand', mehr: { placeholder?: string; title?: string }) => (
    <label>
      <span>{name}</span>
      <span className={stil.farbfeld}>
        <input aria-label={`${name}, Regel ${i + 1}`} size={7} value={zeilen[i]![was]} onChange={(e) => setZeilen(mit(zeilen, i, { [was]: e.target.value }))} {...mehr} />
        <Farbwahl name={`${name}, Regel ${i + 1}`} wert={zeilen[i]![was]} onChange={(hex) => setZeilen(mit(zeilen, i, { [was]: hex }))} />
      </span>
    </label>
  );
  const [probe, setProbe] = useState('');
  const [prueft, setPrueft] = useState(false);
  const [ergebnis, setErgebnis] = useState<GattungsProbe | string | null>(null);
  async function probiere(e: FormEvent) {
    e.preventDefault();
    setPrueft(true);
    try {
      setErgebnis(await probiereGattungen(zeilen.map(alsRegel), probe));
    } catch (f) {
      setErgebnis((f as ApiFehler).meldung);
    }
    setPrueft(false);
  }
  const feld = (i: number, name: string, was: 'feed' | 'unternehmen' | 'typ' | 'zugnummern' | 'muster' | 'gattung' | 'farbe' | 'textfarbe' | 'rand', groesse: number, mehr: { list?: string; placeholder?: string; title?: string } = {}) => (
    <label>
      <span>{name}</span>
      <input aria-label={`${name}, Regel ${i + 1}`} size={groesse} value={zeilen[i]![was]} onChange={(e) => setZeilen(mit(zeilen, i, { [was]: e.target.value }))} {...mehr} />
    </label>
  );
  return (
    <Abschnitt
      titel="Zuggattungen"
      stand={zeilen}
      erklaerung="Welche Fahrten welche Gattung tragen (ICE, IC, RE, Eilzug …). Die Regeln gelten von oben nach unten, die erste passende entscheidet; leere Bedingungen gelten für alle Fahrten. Das Muster ist ein regulärer Ausdruck auf Linienname, Fahrtziel oder Zugnummer; in der Gattung steht $1 für seine erste Klammer. Mit einer Farbe steht die Gattung in der Tabelle als Signet. Eine Regel ohne Gattung nimmt Fahrten aus. Wirkt sofort, ohne Import."
      onSpeichern={async () => {
        setZeilen((await speichereGattungen(zeilen.map(alsRegel))).map(alsZeile));
        return 'Gespeichert.';
      }}
    >
      {(fehlerZeile) => (
      <>
      <datalist id={feedListe}>
        {p.feeds.map((f) => (
          <option key={f} value={f} />
        ))}
      </datalist>
      <ol className={stil.regeln}>
        {zeilen.map((z, i) => (
          <li key={i} aria-label={`Regel ${i + 1}`} data-fehler={fehlerZeile === i ? '' : undefined}>
            <div className={stil.regelZeile}>
              <span className={stil.regelWort}>{i + 1}. wenn</span>
              {feld(i, 'Feed', 'feed', 10, { list: feedListe, placeholder: 'alle' })}
              {feld(i, 'Unternehmen', 'unternehmen', 16, { list: p.vorschlaege, placeholder: 'alle' })}
              <label>
                <span>Verkehrsmittel</span>
                <select aria-label={`Verkehrsmittel, Regel ${i + 1}`} value={z.verkehrsmittel} onChange={(e) => setZeilen(mit(zeilen, i, { verkehrsmittel: e.target.value as VerkehrsmittelId | '' }))}>
                  <option value="">alle</option>
                  {VERKEHRSMITTEL.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
              {feld(i, 'Typ im Feed', 'typ', 7, { placeholder: 'alle', title: 'route_type des Feeds, mehrere mit Komma' })}
              {feld(i, 'Zugnummern', 'zugnummern', 13, { placeholder: 'alle', title: 'Einzelne Nummern oder Bereiche wie 85100-85199, mit Komma getrennt' })}
              <label>
                <span>Muster in</span>
                <select aria-label={`Muster in, Regel ${i + 1}`} value={z.feld} onChange={(e) => setZeilen(mit(zeilen, i, { feld: e.target.value as GattungsFeld }))}>
                  {GATTUNGS_FELDER.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
              {feld(i, 'Muster', 'muster', 16, { placeholder: 'ohne' })}
            </div>
            <div className={stil.regelZeile}>
              <span className={stil.regelWort}>dann</span>
              {feld(i, 'Gattung', 'gattung', 8, { placeholder: 'keine' })}
              {farbfeld(i, 'Farbe', 'farbe', { placeholder: 'ohne', title: 'Mit Farbe steht die Gattung als Signet; sechs Hex-Ziffern' })}
              {farbfeld(i, 'Textfarbe', 'textfarbe', { placeholder: 'von selbst' })}
              {farbfeld(i, 'Rand', 'rand', { placeholder: 'ohne' })}
              <label>
                <span>Form</span>
                <select aria-label={`Form, Regel ${i + 1}`} value={z.form} onChange={(e) => setZeilen(mit(zeilen, i, { form: e.target.value as SignetForm | '' }))}>
                  <option value="">Rechteck</option>
                  {SIGNET_FORMEN.filter((f) => f.id !== 'rechteck').map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
              {z.farbe.trim() && (
                <Kennzeichen name={z.gattung.includes('$') || !z.gattung ? 'ICE' : z.gattung} farbe={hexFeld(z.farbe)} textfarbe={hexFeld(z.textfarbe)} rand={hexFeld(z.rand)} form={z.form || null} verkehrsmittel="fernverkehr" klein />
              )}
              <span className={stil.regelKnoepfe}>
                <button type="button" className={stil.textknopf} aria-label={`Regel ${i + 1} ganz nach oben`} title="Ganz nach oben" disabled={i === 0} onClick={() => setZeilen([z, ...ohne(zeilen, i)])}>
                  ⤒
                </button>
                <button type="button" className={stil.textknopf} aria-label={`Regel ${i + 1} nach oben`} title="Nach oben" disabled={i === 0} onClick={() => tausche(i, i - 1)}>
                  ↑
                </button>
                <button type="button" className={stil.textknopf} aria-label={`Regel ${i + 1} nach unten`} title="Nach unten" disabled={i === zeilen.length - 1} onClick={() => tausche(i, i + 1)}>
                  ↓
                </button>
                <Entfernen was={`Regel ${i + 1}`} onClick={() => setZeilen(ohne(zeilen, i))} />
              </span>
            </div>
          </li>
        ))}
      </ol>
      <button type="button" className={stil.textknopf} onClick={() => setZeilen([...zeilen, LEERE_REGEL])}>
        Regel hinzufügen
      </button>{' '}
      <button
        type="button"
        className={stil.textknopf}
        onClick={() => {
          if (window.confirm('Alle Regeln durch die Vorgaben ersetzen? Es gilt erst nach dem Speichern.')) setZeilen(GATTUNGS_VORGABEN.map(alsZeile));
        }}
      >
        Vorgaben einsetzen
      </button>

      <h3>Ausprobieren</h3>
      <p className={stil.leise}>Welche Regel entscheidet über die Fahrten einer Linie oder Zugnummer? Geprüft werden die Regeln, wie sie oben stehen, auch ungespeichert.</p>
      <form className={stil.formzeile} onSubmit={probiere}>
        <label>
          Linie oder Zugnummer
          <input size={16} value={probe} onChange={(e) => setProbe(e.target.value)} placeholder="RE1 oder 85012" />
        </label>
        <button type="submit" className={stil.knopf} disabled={prueft || probe.trim() === ''}>
          {prueft ? 'Prüft …' : 'Prüfen'}
        </button>
      </form>
      {typeof ergebnis === 'string' && (
        <p className={stil.fehler} role="alert">
          {ergebnis}
        </p>
      )}
      {ergebnis !== null && typeof ergebnis === 'object' && (
        <div role="status">
          {ergebnis.zeilen.length === 0 && <p className={stil.leise}>Im Bestand gibt es dazu keine Fahrten.</p>}
          <ul className={stil.probe} aria-label="Ergebnis der Probe">
            {ergebnis.zeilen.map((t, i) => (
              <li key={i}>
                <span>
                  <strong>{t.linie || 'ohne Liniennamen'}</strong> · {t.unternehmen || 'ohne Unternehmen'} · {VERKEHRSMITTEL.find((v) => v.id === t.verkehrsmittel)?.name} ·{' '}
                  {t.fahrten === 1 ? '1 Fahrt' : `${t.fahrten} Fahrten`}
                  <span className={stil.leise}>
                    {' '}
                    (etwa {[t.beispiel.zugnummer, t.beispiel.ziel && `nach ${t.beispiel.ziel}`].filter(Boolean).join(' ') || 'ohne Nummer und Ziel'})
                  </span>
                </span>
                <span>
                  {t.regel === null ? 'keine Regel passt' : t.gattung === null ? `Regel ${t.regel + 1} nimmt sie aus` : `Regel ${t.regel + 1}: ${t.gattung}`}
                </span>
              </li>
            ))}
          </ul>
          {ergebnis.mehr && <p className={stil.leise}>Es gibt mehr Fahrten, als geprüft wurden.</p>}
        </div>
      )}
      </>
      )}
    </Abschnitt>
  );
}

const hexFeld = (w: string | null | undefined) => (w ? `#${w.replace(/^#/, '')}` : '');

function Linienfarben(p: { anfang: EigeneLinienfarbe[]; neu: boolean; vorschlaege: string }) {
  const [zeilen, setZeilen] = useState(p.anfang);
  const [suche, setSuche] = useState('');
  const farbfeld = (i: number, name: string, feld: 'farbe' | 'textfarbe' | 'rand') => (
    <span className={stil.farbfeld}>
      <input
        aria-label={`${name}, Zeile ${i + 1}`} placeholder={feld === 'farbe' ? undefined : 'von selbst'} size={8} value={zeilen[i]![feld] ?? ''}
        onChange={(e) => setZeilen(mit(zeilen, i, { [feld]: e.target.value }))}
      />
      <Farbwahl name={`${name}, Zeile ${i + 1}`} wert={zeilen[i]![feld]} onChange={(hex) => setZeilen(mit(zeilen, i, { [feld]: hex }))} />
    </span>
  );
  const gesucht = suche.trim().toLowerCase();
  // Angefangene Zeilen bleiben stehen, sonst verschwänden sie beim Tippen.
  const passt = (z: EigeneLinienfarbe) => gesucht === '' || !z.unternehmen || !z.linie || `${z.unternehmen} ${z.linie}`.toLowerCase().includes(gesucht);
  return (
    <Abschnitt
      titel="Linienfarben"
      stand={zeilen}
      neu={p.neu}
      erklaerung="Eigene Farbe je Linie. Sie gilt vor der Farbe aus dem Feed und vor der Sammlung von Träwelling. Farben als sechs Hex-Ziffern; Textfarbe, Rand und Form sind freiwillig."
      onSpeichern={async () => {
        const linien = await speichereLinienfarben(zeilen.map((z) => ({ ...z, textfarbe: z.textfarbe?.trim() || null, rand: z.rand?.trim() || null, form: z.form || null })));
        setZeilen(linien);
        return 'Gespeichert.';
      }}
    >
      {(fehlerZeile) => (
      <>
      <Listenfilter name="Linienfarben durchsuchen" wert={suche} onChange={setSuche} treffer={zeilen.filter(passt).length} gesamt={zeilen.length} />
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
            <tr key={i} hidden={!passt(z) && fehlerZeile !== i} data-fehler={fehlerZeile === i ? '' : undefined}>
              <td>
                <input aria-label={`Unternehmen, Zeile ${i + 1}`} list={p.vorschlaege} size={24} value={z.unternehmen} onChange={(e) => setZeilen(mit(zeilen, i, { unternehmen: e.target.value }))} />
              </td>
              <td>
                <input aria-label={`Linie, Zeile ${i + 1}`} size={8} value={z.linie} onChange={(e) => setZeilen(mit(zeilen, i, { linie: e.target.value }))} />
              </td>
              <td>{farbfeld(i, 'Farbe', 'farbe')}</td>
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
              <td className={stil.zeilenKnoepfe}>
                {z.unternehmen.trim() !== '' && (
                  <Link className={stil.textknopf} to={`/admin/vorlagen?${new URLSearchParams({ suche: z.unternehmen.trim() })}`} onClick={verlasse} title="Die Vorlagen dieses Unternehmens">
                    Vorlagen
                  </Link>
                )}
                <Entfernen was={`Zeile ${i + 1}`} onClick={() => setZeilen(ohne(zeilen, i))} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" className={stil.textknopf} onClick={() => setZeilen([...zeilen, { unternehmen: '', linie: '', farbe: '' }])}>
        Linie hinzufügen
      </button>
      </>
      )}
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
      stand={{ quellen, hinweise }}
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

/** Unterseiten der Seite „Daten“, in der Reihenfolge der Navigation. */
export const DATEN_TEILE = [
  { pfad: 'systeme', text: 'Systeme' },
  { pfad: 'linienfarben', text: 'Linienfarben' },
  { pfad: 'verkehrsmittel', text: 'Verkehrsmittel' },
  { pfad: 'gattungen', text: 'Zuggattungen' },
  { pfad: 'quellen', text: 'Datenquellen' },
] as const;
type Teil = (typeof DATEN_TEILE)[number]['pfad'];

/**
 * Seite „Daten“ mit einer Unterseite je Abschnitt (`/admin/daten/<teil>`).
 * Alle Abschnitte bleiben eingehängt, sichtbar ist nur der gewählte: So überstehen Eingaben den Wechsel.
 * Aus dem Vorlagenbaum: `linienfarben?unternehmen=…&linie=…&farbe=…` und `verkehrsmittel?unternehmen=…&linie=…&statt=…`
 * beginnen eine Zeile für diese Linie, `systeme?suche=…` sucht in den Systemen.
 */
export function Daten() {
  const vorschlaege = useId();
  const { teil } = useParams();
  const navigiere = useNavigate();
  const [parameter] = useSearchParams();
  const [daten, setDaten] = useState<AdminDaten | null>(null);
  /** Der Abschnitt, für den beim Öffnen eine Zeile vorbereitet wurde. */
  const [vorbereitet, setVorbereitet] = useState<Teil | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [offen, setOffen] = useState<Partial<Record<Teil, boolean>>>({});
  const melder = useMemo(
    () => Object.fromEntries(DATEN_TEILE.map((t) => [t.pfad, (wert: boolean) => setOffen((o) => (!!o[t.pfad] === wert ? o : { ...o, [t.pfad]: wert }))])) as Record<Teil, (wert: boolean) => void>,
    [],
  );

  useEffect(() => {
    const abbruch = new AbortController();
    ladeDaten(abbruch.signal)
      .then((d) => {
        const unternehmen = parameter.get('unternehmen');
        const linie = parameter.get('linie');
        // Die Linie steht als neue Zeile bereit, sofern sie noch keine eigene hat.
        if (unternehmen && linie && teil === 'linienfarben' && !d.linienfarben.some((z) => z.unternehmen === unternehmen && z.linie === linie)) {
          d = { ...d, linienfarben: [...d.linienfarben, { unternehmen, linie, farbe: parameter.get('farbe') ?? '' }] };
          setVorbereitet('linienfarben');
        }
        if (unternehmen && linie && teil === 'verkehrsmittel' && !d.verkehrsmittel.some((z) => z.unternehmen === unternehmen && z.linie === linie)) {
          const statt = VERKEHRSMITTEL.find((v) => v.id === parameter.get('statt'))?.id;
          d = { ...d, verkehrsmittel: [...d.verkehrsmittel, { unternehmen, linie, ...(statt ? { statt } : {}), verkehrsmittel: statt ?? 'bus' }] };
          setVorbereitet('verkehrsmittel');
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

  // Ohne Unterseite: die erste. Die Abschnitte bleiben dabei stehen.
  useEffect(() => {
    if (!teil) navigiere('/admin/daten/systeme', { replace: true });
  }, [teil, navigiere]);

  // Schließen oder Neuladen des Fensters und Verweise aus der Seite „Daten“ hinaus fragen nach.
  const ungespeichert = Object.values(offen).some(Boolean);
  useEffect(() => {
    merkeUngespeichert(ungespeichert);
    if (!ungespeichert) return;
    const frage = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', frage);
    return () => {
      window.removeEventListener('beforeunload', frage);
      merkeUngespeichert(false);
    };
  }, [ungespeichert]);

  const aktiv = teil ?? 'systeme';
  if (!DATEN_TEILE.some((t) => t.pfad === aktiv)) return <Hinweis titel="Diese Seite gibt es nicht." />;
  const zeige = (pfad: Teil, inhalt: ReactNode) => (
    <div hidden={aktiv !== pfad}>
      <Aenderungsmelder.Provider value={melder[pfad]}>{inhalt}</Aenderungsmelder.Provider>
    </div>
  );

  return (
    <>
      <div className={stil.titelzeile}>
        <h1>Daten</h1>
      </div>
      <nav className={stil.unternavigation} aria-label="Daten">
        <ul>
          {DATEN_TEILE.map((t) => (
            <li key={t.pfad}>
              <NavLink to={`/admin/daten/${t.pfad}`} aria-current={aktiv === t.pfad ? 'page' : undefined}>
                {t.text}
                {offen[t.pfad] && (
                  <span className={stil.offenPunkt} title="Ungespeicherte Änderungen" aria-label="ungespeichert">
                    {' '}
                    •
                  </span>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      {fehler && (
        <p className={stil.fehler} role="alert">
          {fehler}
        </p>
      )}
      {daten && (
        <>
          <datalist id={vorschlaege}>
            {daten.unternehmen.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
          {zeige('systeme', <Systeme anfang={daten.systeme} fehler={daten.systemeFehler} vorschlaege={vorschlaege} feeds={daten.feeds} suche={parameter.get('suche') ?? ''} />)}
          {zeige('linienfarben', <Linienfarben anfang={daten.linienfarben} neu={vorbereitet === 'linienfarben'} vorschlaege={vorschlaege} />)}
          {zeige('verkehrsmittel', (
            <>
              <Verkehrsmittel anfang={daten.verkehrsmittel} neu={vorbereitet === 'verkehrsmittel'} vorschlaege={vorschlaege} />
              <LinienVonHand />
            </>
          ))}
          {zeige('gattungen', <Gattungen anfang={daten.gattungen} vorschlaege={vorschlaege} feeds={daten.feeds} />)}
          {zeige('quellen', <Quellen anfang={daten.quellen} />)}
        </>
      )}
    </>
  );
}
