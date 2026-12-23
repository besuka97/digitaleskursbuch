import type { LinienSignet } from '@kursbuch/shared';
import { ApiFehler } from '../api';
import { StandVeraltet, type Ablage } from './ablage';
import { inUmschlag, kopf, type Roh } from './modell';

import { EIGENE_PRAEFIX, eigeneKennungen, sichererSpeicher } from './eigeneKennungen';

export { EIGENE_PRAEFIX, eigeneKennungen };

interface Eintrag {
  vorlage: Roh;
  /** ISO-Zeitstempel; dient zugleich als Stand. */
  geaendertAm: string;
  /** Signets der Linien vom letzten Speichern im Editor: Die Liste zeigt sie, ohne den Server zu fragen. */
  linien?: LinienSignet[];
}

export type BrowserAblage = Ablage & {
  /** Einträge, die beim letzten Auflisten nicht lesbar waren. */
  unlesbar(): number;
  /** Diese Einträge mit ihrem rohen Inhalt, zum Retten von Hand oder Löschen. */
  unlesbare(): { id: string; text: string }[];
  /** Lässt der Browser das Speichern überhaupt zu? */
  benutzbar(): boolean;
};

/** Eigene Tabellen eines Fahrgasts: Sie liegen nur im Speicher dieses Browsers. */
export function browserAblage(speicher?: Storage): BrowserAblage {
  const s = sichererSpeicher(speicher);
  let unlesbar = 0;
  let unlesbare: { id: string; text: string }[] = [];

  const lies = (id: string): Eintrag | null => {
    try {
      const roh = JSON.parse(s?.getItem(EIGENE_PRAEFIX + id) ?? 'null') as Partial<Eintrag> | null;
      if (!roh || typeof roh.geaendertAm !== 'string') return null;
      return { vorlage: inUmschlag(roh.vorlage), geaendertAm: roh.geaendertAm, ...(Array.isArray(roh.linien) ? { linien: roh.linien } : {}) };
    } catch {
      return null;
    }
  };
  const schreibe = (id: string, vorlage: Roh, linien?: LinienSignet[]): string => {
    // Zwei Speicherungen in derselben Millisekunde sollen sich trotzdem unterscheiden.
    const geaendertAm = `${new Date().toISOString()}#${crypto.randomUUID().slice(0, 8)}`;
    try {
      if (!s) throw new Error('kein Speicher');
      s.setItem(EIGENE_PRAEFIX + id, JSON.stringify({ vorlage, geaendertAm, ...(linien ? { linien } : {}) } satisfies Eintrag));
    } catch {
      throw new ApiFehler('Der Browser lässt das Speichern nicht zu. Die Tabelle lässt sich über die JSON-Ansicht sichern.', 0);
    }
    return geaendertAm;
  };

  return {
    art: 'browser',
    pfadListe: '/eigene',
    pfadTabelle: (id) => `/eigene/${encodeURIComponent(id)}`,
    pfadEditor: (id) => `/eigene/${encodeURIComponent(id)}/bearbeiten`,
    pfadNeu: (von) => `/eigene/neu${von ? `?von=${encodeURIComponent(von)}` : ''}`,
    unlesbar: () => unlesbar,
    unlesbare: () => unlesbare,
    benutzbar: () => {
      if (!s) return false;
      try {
        s.setItem(`${EIGENE_PRAEFIX}probe`, '1');
        s.removeItem(`${EIGENE_PRAEFIX}probe`);
        return true;
      } catch {
        return false;
      }
    },
    async liste() {
      const eintraege: { id: string; titel: string; geaendertAm: string; linien?: LinienSignet[] }[] = [];
      unlesbar = 0;
      unlesbare = [];
      for (const id of eigeneKennungen(s ?? undefined)) {
        const e = lies(id);
        if (!e) {
          unlesbar++;
          unlesbare.push({ id, text: s?.getItem(EIGENE_PRAEFIX + id) ?? '' });
        }
        else eintraege.push({ id, titel: kopf(e.vorlage).titel || 'Ohne Titel', geaendertAm: e.geaendertAm, linien: e.linien });
      }
      // Zuletzt Geändertes zuerst
      eintraege.sort((a, b) => (a.geaendertAm < b.geaendertAm ? 1 : -1));
      return eintraege.map(({ id, titel, linien }) => ({ id, titel, ...(linien ? { linien } : {}) }));
    },
    async lade(id) {
      const e = lies(id);
      if (!e) throw new ApiFehler('Diese Tabelle gibt es auf diesem Gerät nicht.', 404);
      return { vorlage: e.vorlage, stand: e.geaendertAm };
    },
    async speichere(id, vorlage, stand, linien) {
      // In einem anderen Fenster geändert oder gelöscht?
      const bisher = lies(id);
      if (bisher?.geaendertAm !== stand) throw new StandVeraltet();
      return { stand: schreibe(id, vorlage, linien ?? bisher.linien) };
    },
    async legeAn(vorlage, linien) {
      const id = crypto.randomUUID();
      return { id, stand: schreibe(id, vorlage, linien) };
    },
    async loesche(id) {
      s?.removeItem(EIGENE_PRAEFIX + id);
    },
  };
}
