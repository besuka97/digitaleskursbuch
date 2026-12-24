import cookie from '@fastify/cookie';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AdminSitzung, AdminZustand, ErzeugeAuftrag, ErzeugeErgebnis } from '@kursbuch/shared';
import type { VorlagenVerzeichnis } from '../vorlagen/verzeichnis.js';
import type { ImportDienst } from '../import/dienst.js';
import type { DatenDienst } from './daten.js';
import { datenRouten } from './datenRouten.js';
import { importRouten } from './importRouten.js';
import { vorlagenRouten } from './vorlagenRouten.js';
import type { Zugang } from './zugang.js';

export const ADMIN_COOKIE = 'kursbuch_admin';
const PRAEFIX = '/api/admin';
/** Die Anmeldung steht jedem offen und braucht nur ein Passwort. */
const ANMELDUNG_HOECHSTENS_BYTES = 4096;

export interface AdminOptionen {
  /** null = ADMIN_PASSWORT nicht gesetzt. */
  zugang: Zugang | null;
  melde: (t: string) => void;
  /** Zustand der Installation, ohne die Angabe zur Verbindung. */
  zustand: () => Omit<AdminZustand, 'https'>;
  verzeichnis: VorlagenVerzeichnis;
  /** Generator: ohne Auftrag nur fehlende Vorlagen, sonst wie verlangt (Auswahl, überschreiben). */
  erzeuge: (auftrag?: ErzeugeAuftrag) => ErzeugeErgebnis;
  /** Kennungen der Linienvorlagen, die der Generator anlegen würde; ohne Angabe gilt keine Vorlage als verwaist. */
  erzeugbar?: () => ReadonlySet<string>;
  /** Import aus der Oberfläche; ohne diese Angabe gibt es ihn nicht. */
  import?: ImportDienst;
  /** Verkehrsmittel, Quellen und eigene Linienfarben; ohne diese Angabe gibt es die Seite „Daten“ nicht. */
  daten?: DatenDienst;
}

/** Alles andere unter /api/admin verlangt eine Sitzung, auch jede später hinzukommende Route. */
const OHNE_SITZUNG = new Set([`GET ${PRAEFIX}/sitzung`, `POST ${PRAEFIX}/anmeldung`]);

function fremdeSeite(anfrage: FastifyRequest): boolean {
  const origin = anfrage.headers.origin;
  if (origin === undefined) return false;
  try {
    return new URL(origin).host !== anfrage.host;
  } catch {
    return true;
  }
}

/**
 * Kommt die Anfrage vom eigenen Rechner? Es zählt die Adresse der Verbindung selbst, nie ein Kopf eines Proxys:
 * Hinter einem Proxy auf demselben Rechner kämen sonst alle Anfragen „von hier“ (deshalb schließt `start.ts`
 * `ADMIN_OFFEN` zusammen mit `PROXY_VERTRAUEN` aus).
 */
function vonHier(anfrage: FastifyRequest): boolean {
  const adresse = anfrage.socket.remoteAddress ?? '';
  return adresse === '::1' || adresse.startsWith('127.') || adresse.startsWith('::ffff:127.');
}

/** Gilt die Anfrage als angemeldet: gültige Sitzung oder, in der Entwicklung, eine Anfrage vom eigenen Rechner. */
function angemeldet(zugang: Zugang, anfrage: FastifyRequest, token: string | undefined): boolean {
  return (zugang.offenFuerLokal && vonHier(anfrage)) || zugang.angemeldet(token);
}

/** Trägt die Anfrage eine gültige Sitzung der Verwaltung? Auch für Routen außerhalb von /api/admin. */
export function istAdmin(o: Pick<AdminOptionen, 'zugang'> | undefined, anfrage: FastifyRequest): boolean {
  if (!o?.zugang) return false;
  if (o.zugang.offenFuerLokal && vonHier(anfrage)) return true;
  // Außerhalb des Admin-Bereichs ist das Cookie-Plugin nicht geladen: den Kopf selbst lesen.
  const teil = (anfrage.headers.cookie ?? '').split(';').map((t) => t.trim()).find((t) => t.startsWith(`${ADMIN_COOKIE}=`));
  if (!teil) return false;
  try {
    return o.zugang.angemeldet(decodeURIComponent(teil.slice(ADMIN_COOKIE.length + 1)));
  } catch {
    // unlesbar kodiertes Cookie: nicht angemeldet
    return false;
  }
}

export function adminRouten(app: FastifyInstance, o: AdminOptionen): void {
  const cookieOptionen = (anfrage: FastifyRequest) =>
    ({ path: '/', httpOnly: true, sameSite: 'strict', secure: anfrage.protocol === 'https' }) as const;

  app.register(
    async (admin) => {
      await admin.register(cookie);

      admin.addHook('onRequest', async (anfrage, antwort) => {
        if (!o.zugang && anfrage.routeOptions.url !== `${PRAEFIX}/sitzung`) {
          return antwort.code(404).send({ meldung: 'Nicht gefunden.' });
        }
        if (anfrage.method !== 'GET' && fremdeSeite(anfrage)) {
          return antwort.code(403).send({ meldung: 'Anfrage von fremder Seite abgelehnt.' });
        }
      });

      admin.addHook('preHandler', async (anfrage, antwort) => {
        // HEAD legt Fastify zu jeder GET-Route selbst an; es ist so offen wie diese.
        const methode = anfrage.method === 'HEAD' ? 'GET' : anfrage.method;
        if (OHNE_SITZUNG.has(`${methode} ${anfrage.routeOptions.url}`)) return;
        if (!o.zugang || !angemeldet(o.zugang, anfrage, anfrage.cookies[ADMIN_COOKIE])) {
          return antwort.code(401).send({ meldung: 'Nicht angemeldet.' });
        }
      });

      admin.get('/sitzung', async (anfrage): Promise<AdminSitzung> => ({
        eingerichtet: o.zugang !== null,
        angemeldet: o.zugang ? angemeldet(o.zugang, anfrage, anfrage.cookies[ADMIN_COOKIE]) : false,
      }));

      admin.post('/anmeldung', { bodyLimit: ANMELDUNG_HOECHSTENS_BYTES }, async (anfrage, antwort) => {
        const passwort = (anfrage.body as { passwort?: unknown } | null | undefined)?.passwort;
        if (typeof passwort !== 'string' || passwort === '') {
          return antwort.code(400).send({ meldung: 'Bitte ein Passwort angeben.' });
        }
        const ergebnis = await o.zugang!.anmelden(passwort);
        if (ergebnis.ok) {
          return antwort.setCookie(ADMIN_COOKIE, ergebnis.token, cookieOptionen(anfrage)).code(204).send();
        }
        if (ergebnis.grund === 'falsch') return antwort.code(401).send({ meldung: 'Das Passwort ist falsch.' });
        return antwort.code(429).send({ meldung: 'Zu viele Anmeldungen. Bitte gleich noch einmal versuchen.' });
      });

      admin.get('/zustand', async (anfrage): Promise<AdminZustand> => ({
        ...o.zustand(),
        https: anfrage.protocol === 'https',
      }));

      admin.post('/abmeldung', async (anfrage, antwort) => {
        o.zugang!.abmelden(anfrage.cookies[ADMIN_COOKIE]);
        return antwort.clearCookie(ADMIN_COOKIE, cookieOptionen(anfrage)).code(204).send();
      });

      vorlagenRouten(admin, o);
      if (o.import) importRouten(admin, o.import);
      if (o.daten) datenRouten(admin, o.daten, o.melde);
    },
    { prefix: PRAEFIX },
  );
}
