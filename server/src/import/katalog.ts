import type { KatalogFeed } from '@kursbuch/shared';
import { kennungAusName } from '../gtfs/quelle.js';

export const TRANSITOUS_VERZEICHNIS = 'https://api.transitous.org/gtfs/';

const MONATE = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** `21-Dec-2026 23:17` (UTC) → ISO; leer, wenn nicht lesbar. */
function zeit(text: string): string {
  const m = /^(\d{2})-([A-Za-z]{3})-(\d{4}) (\d{2}):(\d{2})$/.exec(text);
  const monat = m ? MONATE.indexOf(m[2]!.toLowerCase()) : -1;
  return m && monat >= 0 ? new Date(Date.UTC(Number(m[3]), monat, Number(m[1]), Number(m[4]), Number(m[5]))).toISOString() : '';
}

/**
 * Liest das Dateiverzeichnis von Transitous (eine einfache HTML-Liste): je Feed eine Datei
 * `<land>_<name>.gtfs.zip` (auch `<land>-<region>_<name>.gtfs.zip`) mit Änderungszeit und Größe.
 */
export function leseKatalog(html: string, basis = TRANSITOUS_VERZEICHNIS): KatalogFeed[] {
  const feeds: KatalogFeed[] = [];
  // Manche Länder sind nach Region unterteilt (`au-nsw_…`, `us-ca_…`); das Land ist der Teil davor.
  const zeile = /<a href="(([a-z]{2})(?:-[a-z0-9]+)?_[^"/]+?)\.gtfs\.zip">[^<]*<\/a>\s+(\S+ \S+)\s+(\d+)/gi;
  for (const m of html.matchAll(zeile)) {
    let name: string;
    try {
      name = decodeURIComponent(m[1]!);
    } catch {
      continue;
    }
    feeds.push({
      name, land: m[2]!.toLowerCase(), kennung: kennungAusName(`${name}.gtfs.zip`),
      adresse: `${basis}${m[1]}.gtfs.zip`, geaendert: zeit(m[3]!), bytes: Number(m[4]),
    });
  }
  return feeds;
}

/** Der Katalog, höchstens einmal je Stunde von Transitous geholt (dort wird um sparsamen Abruf gebeten). */
export function erstelleKatalog(o: { hole?: () => Promise<string>; jetzt?: () => number; gueltigMs?: number } = {}): () => Promise<KatalogFeed[]> {
  const hole =
    o.hole ??
    (async () => {
      const antwort = await fetch(TRANSITOUS_VERZEICHNIS, { headers: { 'User-Agent': 'gtfs-client' }, signal: AbortSignal.timeout(30_000) });
      if (!antwort.ok) throw new Error(`Transitous antwortet mit ${antwort.status}.`);
      return antwort.text();
    });
  const jetzt = o.jetzt ?? Date.now;
  const gueltigMs = o.gueltigMs ?? 3_600_000;
  let stand: { zeit: number; feeds: KatalogFeed[] } | null = null;
  let laeuft: Promise<KatalogFeed[]> | null = null;
  return () => {
    if (stand && jetzt() - stand.zeit < gueltigMs) return Promise.resolve(stand.feeds);
    laeuft ??= hole()
      .then((html) => {
        const feeds = leseKatalog(html);
        if (feeds.length === 0) throw new Error('Im Verzeichnis von Transitous wurden keine Feeds gefunden.');
        stand = { zeit: jetzt(), feeds };
        return feeds;
      })
      .finally(() => {
        laeuft = null;
      });
    return laeuft;
  };
}
