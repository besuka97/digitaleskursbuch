import { ApiFehler } from '../api';
import { linienImBaum } from '@kursbuch/shared';
import { benenneAdminVorlageUm, ladeBaum, ladeAdminVorlage, legeAdminVorlageAn, loescheVorlagen, speichereAdminVorlage } from '../admin/adminApi';
import { StandVeraltet, type Ablage } from './ablage';
import { inUmschlag } from './modell';

/** Vorlagen des Servers, über die Verwaltung. */
export const adminAblage: Ablage = {
  art: 'admin',
  pfadListe: '/admin/vorlagen',
  pfadTabelle: (id) => `/tabelle/${encodeURIComponent(id)}`,
  pfadEditor: (id) => `/admin/vorlagen/${encodeURIComponent(id)}/bearbeiten`,
  pfadNeu: (von) => `/admin/vorlagen/neu${von ? `?von=${encodeURIComponent(von)}` : ''}`,
  async liste() {
    const baum = await ladeBaum();
    const gesehen = new Map<string, string>();
    for (const linie of linienImBaum(baum)) {
      for (const zeile of linie.vorlagen) {
        zeile.ids.forEach((id, i) => {
          if (!gesehen.has(id)) gesehen.set(id, `${linie.name} ${zeile.titel}${i === 1 ? ' (Gegenrichtung)' : ''}`);
        });
      }
    }
    return [...gesehen].map(([id, titel]) => ({ id, titel }));
  },
  async lade(id) {
    const { vorlage, stand } = await ladeAdminVorlage(id);
    return { vorlage: inUmschlag(vorlage), stand };
  },
  async speichere(id, vorlage, stand) {
    try {
      return await speichereAdminVorlage(id, vorlage, stand);
    } catch (fehler) {
      if (fehler instanceof ApiFehler && fehler.status === 409) throw new StandVeraltet();
      throw fehler;
    }
  },
  legeAn: (vorlage) => legeAdminVorlageAn(vorlage),
  async loesche(id) {
    await loescheVorlagen([id]);
  },
  benenneUm: (id, adresse) => benenneAdminVorlageUm(id, adresse),
};
