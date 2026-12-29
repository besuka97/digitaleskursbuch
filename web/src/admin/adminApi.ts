import type { AdminLinie, LinienErgebnis, SystemAuswahl, SystemStand, SystemVorgabe, SystemVorschau, SystemVorschlag, VerkehrsmittelId, AdminDaten, EigeneLinienfarbe, GattungsProbe, GattungsRegel, Quellenangaben, VerkehrsmittelErgebnis, VerkehrsmittelVorgabe, AdminFeed, AdminImport, AdminSitzung, AdminVorlagenBaum, AdminZustand, ErzeugeAuftrag, ErzeugeErgebnis, GesamtArt, ImportOptionen, KatalogFeed } from '@kursbuch/shared';
import { ApiFehler, hole, rufe } from '../api';

const abmeldeHoerer = new Set<() => void>();

/** `hoerer` wird gerufen, wenn eine Anfrage ohne gültige Sitzung war; gibt die Abbestellung zurück. */
export function beiAbmeldung(hoerer: () => void): () => void {
  abmeldeHoerer.add(hoerer);
  return () => {
    abmeldeHoerer.delete(hoerer);
  };
}

/** Für alle Anfragen, die eine Anmeldung voraussetzen: ein 401 führt zur Anmeldung. */
async function geschuetzt<T>(anfrage: Promise<T>): Promise<T> {
  try {
    return await anfrage;
  } catch (fehler) {
    if (fehler instanceof ApiFehler && fehler.status === 401) abmeldeHoerer.forEach((h) => h());
    throw fehler;
  }
}

const SITZUNG_DABEI: RequestInit = { credentials: 'same-origin' };

function senden(koerper: unknown): RequestInit {
  return { ...SITZUNG_DABEI, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(koerper) };
}

export function ladeSitzung(): Promise<AdminSitzung> {
  return hole<AdminSitzung>('/api/admin/sitzung', SITZUNG_DABEI);
}

/** Ein 401 heißt hier „falsches Passwort“ und läuft deshalb nicht über `geschuetzt`. */
export async function meldeAn(passwort: string): Promise<void> {
  await rufe('/api/admin/anmeldung', senden({ passwort }));
}

export async function meldeAb(): Promise<void> {
  // Leeres Objekt: Fastify lehnt einen leeren Körper mit Content-Type JSON ab.
  await geschuetzt(rufe('/api/admin/abmeldung', senden({})));
}

export function ladeZustand(signal?: AbortSignal): Promise<AdminZustand> {
  return geschuetzt(hole<AdminZustand>('/api/admin/zustand', { ...SITZUNG_DABEI, signal }));
}

export function ladeBaum(signal?: AbortSignal): Promise<AdminVorlagenBaum> {
  return geschuetzt(hole<AdminVorlagenBaum>('/api/admin/vorlagen', { ...SITZUNG_DABEI, signal }));
}

export function blendeAus(ids: string[]): Promise<{ geaendert: number }> {
  return geschuetzt(hole<{ geaendert: number }>('/api/admin/vorlagen/ausblenden', senden({ ids })));
}

export function blendeEin(ids: string[]): Promise<{ geaendert: number }> {
  return geschuetzt(hole<{ geaendert: number }>('/api/admin/vorlagen/einblenden', senden({ ids })));
}

export function setzeErstNachFreigabe(erstNachFreigabe: GesamtArt[]): Promise<{ geaendert: number }> {
  return geschuetzt(hole<{ geaendert: number }>('/api/admin/vorlagen/einstellungen', senden({ erstNachFreigabe })));
}

/** Ohne Auftrag entstehen nur fehlende Vorlagen. */
export function erzeugeVorlagen(auftrag: ErzeugeAuftrag = {}): Promise<ErzeugeErgebnis> {
  return geschuetzt(hole<ErzeugeErgebnis>('/api/admin/vorlagen/erzeugen', senden(auftrag)));
}

export function loescheVorlagen(ids: string[]): Promise<{ geloescht: number }> {
  return geschuetzt(hole<{ geloescht: number }>('/api/admin/vorlagen/loeschen', senden({ ids })));
}

export function ladeAdminVorlage(id: string): Promise<{ vorlage: unknown; stand: string }> {
  return geschuetzt(hole<{ vorlage: unknown; stand: string }>(`/api/admin/vorlagen/${encodeURIComponent(id)}`, SITZUNG_DABEI));
}

export function speichereAdminVorlage(id: string, vorlage: unknown, stand: string): Promise<{ stand: string }> {
  return geschuetzt(hole<{ stand: string }>(`/api/admin/vorlagen/${encodeURIComponent(id)}`, { ...senden({ vorlage, stand }), method: 'PUT' }));
}

/** Gibt der Vorlage eine neue Adresse: wie gewünscht, ohne Wunsch neu aus dem Titel. Die alte leitet weiter. */
export function benenneAdminVorlageUm(id: string, adresse: string | null): Promise<{ id: string }> {
  return geschuetzt(hole<{ id: string }>(`/api/admin/vorlagen/${encodeURIComponent(id)}/adresse`, senden({ adresse })));
}

export function legeAdminVorlageAn(vorlage: unknown): Promise<{ id: string; stand: string }> {
  return geschuetzt(hole<{ id: string; stand: string }>('/api/admin/vorlagen', senden({ vorlage })));
}

export function ladeImport(signal?: AbortSignal): Promise<AdminImport> {
  return geschuetzt(hole<AdminImport>('/api/admin/import', { ...SITZUNG_DABEI, signal }));
}

export async function setzeFeeds(feeds: AdminFeed[]): Promise<AdminFeed[]> {
  return (await geschuetzt(hole<{ feeds: AdminFeed[] }>('/api/admin/import/feeds', { ...senden({ feeds }), method: 'PUT' }))).feeds;
}

export function starteImport(optionen: ImportOptionen): Promise<AdminImport> {
  return geschuetzt(hole<AdminImport>('/api/admin/import/start', senden(optionen)));
}

export async function ladeKatalog(): Promise<KatalogFeed[]> {
  return (await geschuetzt(hole<{ feeds: KatalogFeed[] }>('/api/admin/import/katalog', SITZUNG_DABEI))).feeds;
}

/** Lädt eine ZIP-Datei hoch und liefert die Quelle, unter der sie in die Feed-Liste kommt. */
export async function ladeFeedHoch(kennung: string, datei: Blob): Promise<string> {
  const antwort = await geschuetzt(
    hole<{ quelle: string }>(`/api/admin/import/upload/${encodeURIComponent(kennung)}`, {
      ...SITZUNG_DABEI, method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: datei,
    }),
  );
  return antwort.quelle;
}

export function ladeDaten(signal?: AbortSignal): Promise<AdminDaten> {
  return geschuetzt(hole<AdminDaten>('/api/admin/daten', { ...SITZUNG_DABEI, signal }));
}

const ersetze = (koerper: unknown): RequestInit => ({ ...senden(koerper), method: 'PUT' });

export function speichereVerkehrsmittel(korrekturen: VerkehrsmittelVorgabe[]): Promise<VerkehrsmittelErgebnis> {
  return geschuetzt(hole<VerkehrsmittelErgebnis>('/api/admin/daten/verkehrsmittel', ersetze({ korrekturen })));
}

export function sucheAdminLinien(suche: string): Promise<AdminLinie[]> {
  return geschuetzt(hole<AdminLinie[]>(`/api/admin/daten/linien?${new URLSearchParams({ suche })}`, SITZUNG_DABEI));
}

export function stufeLinienUm(linien: number[], verkehrsmittel: VerkehrsmittelId): Promise<LinienErgebnis> {
  return geschuetzt(hole<LinienErgebnis>('/api/admin/daten/linien/umstufen', senden({ linien, verkehrsmittel })));
}

export function fuehreLinienZusammen(bleibt: number, linien: number[]): Promise<LinienErgebnis> {
  return geschuetzt(hole<LinienErgebnis>('/api/admin/daten/linien/zusammenfuehren', senden({ bleibt, linien })));
}

export async function speichereGattungen(regeln: GattungsRegel[]): Promise<GattungsRegel[]> {
  return (await geschuetzt(hole<{ regeln: GattungsRegel[] }>('/api/admin/daten/gattungen', ersetze({ regeln })))).regeln;
}

/** Welche der Regeln entscheidet über die Fahrten dieser Linie oder Zugnummer? Speichert nichts. */
export function probiereGattungen(regeln: GattungsRegel[], suche: string): Promise<GattungsProbe> {
  return geschuetzt(hole<GattungsProbe>('/api/admin/daten/gattungen/probe', senden({ regeln, suche })));
}

export async function speichereLinienfarben(linien: EigeneLinienfarbe[]): Promise<EigeneLinienfarbe[]> {
  return (await geschuetzt(hole<{ linien: EigeneLinienfarbe[] }>('/api/admin/daten/linienfarben', ersetze({ linien })))).linien;
}

export function speichereSysteme(systeme: SystemVorgabe[]): Promise<SystemStand[]> {
  return geschuetzt(hole<SystemStand[]>('/api/admin/daten/systeme', ersetze({ systeme })));
}

/** Welche Linien träfe ein System mit dieser Auswahl? Speichert nichts. */
export function ladeSystemVorschau(auswahl: SystemAuswahl[]): Promise<SystemVorschau> {
  return geschuetzt(hole<SystemVorschau>('/api/admin/daten/systeme/vorschau', senden({ auswahl })));
}

export function ladeSystemVorschlaege(f: { verkehrsmittel?: VerkehrsmittelId; suche?: string }, signal?: AbortSignal): Promise<SystemVorschlag[]> {
  const p = new URLSearchParams();
  if (f.verkehrsmittel) p.set('verkehrsmittel', f.verkehrsmittel);
  if (f.suche) p.set('suche', f.suche);
  return geschuetzt(hole<SystemVorschlag[]>(`/api/admin/daten/systeme/vorschlaege?${p}`, { ...SITZUNG_DABEI, signal }));
}

export function speichereQuellen(angaben: Quellenangaben): Promise<Quellenangaben> {
  return geschuetzt(hole<Quellenangaben>('/api/admin/daten/quellen', ersetze(angaben)));
}
