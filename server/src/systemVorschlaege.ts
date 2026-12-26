import { VERKEHRSMITTEL, type SystemAuswahl, type SystemVorschlag, type VerkehrsmittelId } from '@kursbuch/shared';
import type { SystemLinie } from './systeme.js';

/**
 * Vorschläge für Systeme: fertige Gruppen von Linien, die noch in keinem System stehen. Die Verwaltung zeigt sie
 * zum Übernehmen; vor Fahrgästen steht nichts davon, solange es niemand angenommen und benannt hat.
 */

/** Eine Linie des Bestands mit dem, woraus Vorschläge entstehen. `halte` wie in der Zuordnung: Namen in Kleinbuchstaben. */
export type VorschlagLinie = SystemLinie & {
  schluessel: string;
  land: string;
  systeme: string[];
  /** Kürzel der Linienfarben-Sammlung (`shortOperatorName`). */
  kuerzel: string | null;
  bahnhoefe: { id: string; name: string }[];
};

const NAMEN = new Intl.Collator('de', { numeric: true });
const VM_RANG = new Map(VERKEHRSMITTEL.map((v, i) => [v.id, i]));
const gleich = (text: string) => text.trim().toLowerCase();

/** Wörter, mit denen in einem Unternehmensnamen der Name eines Systems beginnt. */
const SYSTEM_WORT = /(Regio-S-Bahn|S-Bahn|Stadtbahn|Stadtbus|Straßenbahn|U-Bahn)\b.*$/i;
const RECHTSFORM = /\s*(\(.*\)|GmbH\s*&\s*Co\.?\s*KG|gGmbH|GmbH|mbH|AG|SE|KG|e\.\s?V\.)\s*$/i;

/** Der Name des Systems, wenn der Unternehmensname ihn nennt („DB Regio AG S-Bahn Stuttgart“ → „S-Bahn Stuttgart“); sonst null. */
export function systemName(unternehmen: string): string | null {
  let name = SYSTEM_WORT.exec(unternehmen)?.[0];
  if (!name) return null;
  for (let vorher = ''; vorher !== name; ) {
    vorher = name;
    name = name.replace(RECHTSFORM, '').replace(/[\s,]+$/, '');
  }
  // Das Wort allein („Stadtbus GmbH“) benennt kein System.
  return /\s/.test(name) ? name : null;
}

const gruppiere = <T>(liste: T[], schluessel: (t: T) => string): Map<string, T[]> => {
  const gruppen = new Map<string, T[]>();
  for (const t of liste) {
    const k = schluessel(t);
    const g = gruppen.get(k);
    if (g) g.push(t);
    else gruppen.set(k, [t]);
  }
  return gruppen;
};

const firma = (l: VorschlagLinie) => `${l.land}\u0001${l.verkehrsmittel}\u0001${gleich(l.unternehmen)}`;
const linienName = (l: VorschlagLinie) => `${firma(l)}\u0001${gleich(l.name)}`;

/** Der Bahnhof, den die meisten dieser Linien bedienen; bei Gleichstand der im Alphabet erste. */
function meistbedient(linien: VorschlagLinie[]): string {
  const zahl = new Map<string, { name: string; n: number }>();
  for (const l of linien) {
    for (const b of l.bahnhoefe) {
      const z = zahl.get(b.id);
      if (z) z.n++;
      else zahl.set(b.id, { name: b.name, n: 1 });
    }
  }
  return [...zahl.values()].sort((a, b) => b.n - a.n || NAMEN.compare(a.name, b.name))[0]?.name ?? '';
}

export function systemVorschlaege(alle: VorschlagLinie[]): SystemVorschlag[] {
  const jeFirma = gruppiere(alle, firma);
  const jeName = gruppiere(alle, linienName);
  const offen = alle.filter((l) => l.systeme.length === 0);

  /**
   * Auswahlen, die genau diese Linien eines Unternehmens treffen. Heißt eine Linie wie eine andere desselben
   * Unternehmens außerhalb der Gruppe, bekommt sie eine eigene Auswahl mit einem Halt, den keine der anderen
   * bedient. Findet sich keiner, bleibt die Linie draußen (`gedeckt` nennt, was getroffen wird).
   */
  const auswahlFuer = (gruppe: VorschlagLinie[]): { auswahl: SystemAuswahl[]; gedeckt: VorschlagLinie[] } => {
    const auswahl: SystemAuswahl[] = [];
    const gedeckt: VorschlagLinie[] = [];
    const inGruppe = new Set(gruppe.map((l) => l.schluessel));
    const jeBahnhof = new Map<string, number>();
    for (const l of gruppe) for (const b of l.bahnhoefe) jeBahnhof.set(b.id, (jeBahnhof.get(b.id) ?? 0) + 1);
    for (const linien of gruppiere(gruppe, firma).values()) {
      const kopf = { unternehmen: linien[0]!.unternehmen, verkehrsmittel: linien[0]!.verkehrsmittel };
      const einfach: VorschlagLinie[] = [];
      const mitHalt: SystemAuswahl[] = [];
      for (const l of linien) {
        const andere = (jeName.get(linienName(l)) ?? []).filter((x) => !inGruppe.has(x.schluessel));
        if (andere.length === 0) {
          einfach.push(l);
          continue;
        }
        const halt = l.bahnhoefe
          .filter((b) => l.halte.has(gleich(b.name)) && !andere.some((x) => x.halte.has(gleich(b.name))))
          .sort((a, b) => jeBahnhof.get(b.id)! - jeBahnhof.get(a.id)! || NAMEN.compare(a.name, b.name))[0];
        if (!halt) continue;
        mitHalt.push({ ...kopf, linien: [l.name], halt: halt.name });
        gedeckt.push(l);
      }
      const namen = [...new Set(einfach.map((l) => l.name))].sort(NAMEN.compare);
      if (namen.length > 0) auswahl.push({ ...kopf, linien: namen });
      auswahl.push(...mitHalt);
      gedeckt.push(...einfach);
    }
    return { auswahl, gedeckt };
  };

  const vorschlaege: (SystemVorschlag & { menge: string })[] = [];
  const nimm = (quelle: SystemVorschlag['quelle'], hinweis: string, name: string | null, linien: VorschlagLinie[], auswahl: SystemAuswahl[]) => {
    vorschlaege.push({
      quelle, hinweis, name, verkehrsmittel: linien[0]!.verkehrsmittel,
      unternehmen: [...new Set(linien.map((l) => l.unternehmen))].sort(NAMEN.compare),
      linien: [...new Set(linien.map((l) => l.name))].sort(NAMEN.compare),
      auswahl,
      menge: linien.map((l) => l.schluessel).sort().join('\u0001'),
    });
  };

  // Unternehmensname: Das Unternehmen ist das System.
  for (const linien of gruppiere(offen, firma).values()) {
    const name = systemName(linien[0]!.unternehmen);
    if (name) nimm('name', linien[0]!.unternehmen, name, linien, [{ unternehmen: linien[0]!.unternehmen, verkehrsmittel: linien[0]!.verkehrsmittel }]);
  }

  // Kürzel der Linienfarben: nur, wo es mehr sagt als das Unternehmen.
  for (const gruppe of gruppiere(offen.filter((l) => l.kuerzel), (l) => `${l.land}\u0001${l.verkehrsmittel}\u0001${l.kuerzel}`).values()) {
    const kuerzel = gruppe[0]!.kuerzel!;
    const firmen = new Set(gruppe.map(firma));
    const teilt = [...firmen].some((f) => jeFirma.get(f)!.some((l) => l.kuerzel !== kuerzel));
    if (firmen.size < 2 && !teilt) continue;
    const { auswahl, gedeckt } = auswahlFuer(gruppe);
    if (gedeckt.length >= 2) nimm('kuerzel', kuerzel, null, gedeckt, auswahl);
  }

  // Zusammenhang: Netze eines Unternehmens, die sich an keinem Bahnhof berühren.
  for (const linien of jeFirma.values()) {
    if (linien.length < 2) continue;
    const eltern = linien.map((_, i) => i);
    const wurzel = (i: number): number => {
      while (eltern[i] !== i) i = eltern[i] = eltern[eltern[i]!]!;
      return i;
    };
    const ersteAm = new Map<string, number>();
    linien.forEach((l, i) => {
      for (const b of l.bahnhoefe) {
        const j = ersteAm.get(b.id);
        if (j === undefined) ersteAm.set(b.id, i);
        else eltern[wurzel(i)] = wurzel(j);
      }
    });
    const netze = new Map<number, VorschlagLinie[]>();
    linien.forEach((l, i) => {
      // Ohne bekannte Bahnhöfe sagt die Lage nichts.
      if (l.bahnhoefe.length === 0) return;
      const w = wurzel(i);
      const netz = netze.get(w);
      if (netz) netz.push(l);
      else netze.set(w, [l]);
    });
    if (netze.size < 2) continue;
    for (const netz of netze.values()) {
      const { auswahl, gedeckt } = auswahlFuer(netz.filter((l) => l.systeme.length === 0));
      if (gedeckt.length >= 2) nimm('zusammenhang', meistbedient(netz), null, gedeckt, auswahl);
    }
  }

  // Nennt schon der Unternehmensname das System, ist ein zweiter Vorschlag für dieselben Linien überflüssig.
  const benannt = new Set(vorschlaege.filter((v) => v.quelle === 'name').map((v) => v.menge));
  return vorschlaege
    .filter((v) => v.quelle === 'name' || !benannt.has(v.menge))
    .sort(
      (a, b) =>
        VM_RANG.get(a.verkehrsmittel)! - VM_RANG.get(b.verkehrsmittel)! ||
        NAMEN.compare(a.unternehmen[0]!, b.unternehmen[0]!) ||
        a.quelle.localeCompare(b.quelle) ||
        NAMEN.compare(a.linien[0]!, b.linien[0]!),
    )
    .map(({ menge: _, ...v }) => v);
}

/** Filtert Vorschläge für die Liste der Verwaltung. */
export function waehleVorschlaege(vorschlaege: SystemVorschlag[], f: { verkehrsmittel?: VerkehrsmittelId; suche?: string }, grenze: number): SystemVorschlag[] {
  const woerter = (f.suche ?? '').toLowerCase().split(/\s+/).filter((w) => w !== '');
  return vorschlaege
    .filter((v) => !f.verkehrsmittel || v.verkehrsmittel === f.verkehrsmittel)
    .filter((v) => {
      if (woerter.length === 0) return true;
      const text = [...v.unternehmen, ...v.linien, v.hinweis, v.name ?? ''].join(' ').toLowerCase();
      return woerter.every((w) => text.includes(w));
    })
    .slice(0, grenze);
}
