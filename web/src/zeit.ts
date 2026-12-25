import type { TabellenSpalte } from '@kursbuch/shared';

/** Sekunden seit Betriebstagsbeginn → 'H:MM' (24:30 wird 0:30; eine Zeit des Vortags, etwa −0:30, wird 23:30). */
export function formatZeit(sekunden: number): string {
  const minuten = ((Math.floor(sekunden / 60) % 1440) + 1440) % 1440;
  return `${Math.floor(minuten / 60) % 24}:${String(minuten % 60).padStart(2, '0')}`;
}

/** Erste Zeit einer Spalte oder null. */
export function ersteZeit(spalte: TabellenSpalte): number | null {
  for (const z of spalte.zellen) if (typeof z === 'number') return z;
  return null;
}

/** Zeile, an der die meisten Fahrten halten: an ihr werden Uhrzeiten der Spalten verglichen. */
export function bezugsZeile(spalten: TabellenSpalte[]): number {
  const zeilen = spalten[0]?.zellen.length ?? 0;
  let beste = -1;
  let meiste = 0;
  for (let z = 0; z < zeilen; z++) {
    let n = 0;
    for (const s of spalten) if (typeof s.zellen[z] === 'number') n++;
    if (n > meiste) {
      meiste = n;
      beste = z;
    }
  }
  return beste;
}

/** Index der ersten Spalte, die an der Bezugszeile um `sekunden` oder später fährt; sonst die letzte; -1 bei leerer Tabelle. */
export function spalteZurZeit(spalten: TabellenSpalte[], sekunden: number): number {
  const zeile = bezugsZeile(spalten);
  for (let i = 0; i < spalten.length; i++) {
    const t = spalten[i].zellen[zeile];
    if (typeof t === 'number' && t >= sekunden) return i;
  }
  return spalten.length - 1;
}

/**
 * Erste Spalte je Stunde, gemessen an der Bezugszeile. Fahrten, die dort nicht halten
 * (Kurzläufer), eröffnen keine neue Stunde.
 */
export function stundenMarken(spalten: TabellenSpalte[]): { stunde: number; spalte: number }[] {
  const zeile = bezugsZeile(spalten);
  const marken: { stunde: number; spalte: number }[] = [];
  let letzte = -1;
  spalten.forEach((s, i) => {
    const t = s.zellen[zeile];
    if (typeof t !== 'number') return;
    const volle = Math.floor(t / 3600);
    if (volle > letzte) {
      marken.push({ stunde: volle % 24, spalte: i });
      letzte = volle;
    }
  });
  return marken;
}

const WOCHENTAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/** '2026-12-24' → 'Do, 24.12.2026' */
export function formatDatum(iso: string, mitWochentag = true): string {
  const d = new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))));
  const text = `${d.getUTCDate()}.${d.getUTCMonth() + 1}.${d.getUTCFullYear()}`;
  return mitWochentag ? `${WOCHENTAGE[d.getUTCDay()]}, ${text}` : text;
}

/** Heutiges Datum in Deutschland als 'YYYY-MM-DD'. */
export function heuteIso(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
}

/** Aktuelle Uhrzeit in Deutschland als Sekunden seit Mitternacht. */
export function jetztSekunden(): number {
  const teile = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
  const wert = (typ: string) => Number(teile.find((t) => t.type === typ)?.value ?? 0);
  return (wert('hour') % 24) * 3600 + wert('minute') * 60;
}

function tagNr(iso: string): number {
  return Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86_400_000;
}

/** Das Datum `tage` Tage nach (oder vor) `iso`. */
export function tagPlus(iso: string, tage: number): string {
  return new Date((tagNr(iso) + tage) * 86_400_000).toISOString().slice(0, 10);
}

/** '2026-12-24' → 'Do 24.12.' */
export function tagKurz(iso: string): string {
  const d = new Date(tagNr(iso) * 86_400_000);
  return `${WOCHENTAGE[d.getUTCDay()]} ${d.getUTCDate()}.${d.getUTCMonth() + 1}.`;
}
