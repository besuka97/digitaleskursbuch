/**
 * ZIP-Archive lesen und schreiben, soweit die Sicherung der eigenen Tabellen es braucht: Geschrieben wird
 * unkomprimiert, gelesen werden unkomprimierte und mit Deflate gepackte Einträge (ein Archiv, das unterwegs neu
 * gepackt wurde). Kein ZIP64, keine Verschlüsselung.
 */

export interface ZipEintrag {
  name: string;
  inhalt: Uint8Array;
}

const CRC_TAFEL = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(daten: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of daten) c = CRC_TAFEL[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function schreibeZip(eintraege: ZipEintrag[], jetzt = new Date()): Uint8Array {
  const zeit = (jetzt.getHours() << 11) | (jetzt.getMinutes() << 5) | (jetzt.getSeconds() >> 1);
  const datum = (Math.max(0, jetzt.getFullYear() - 1980) << 9) | ((jetzt.getMonth() + 1) << 5) | jetzt.getDate();
  const teile: Uint8Array[] = [];
  const verzeichnis: Uint8Array[] = [];
  let ort = 0;
  for (const e of eintraege) {
    const name = new TextEncoder().encode(e.name);
    const pruefsumme = crc32(e.inhalt);
    // Gemeinsamer Teil beider Köpfe: Version, Merker (Namen in UTF-8), Verfahren 0, Zeit, Prüfsumme, Größen, Namenslänge.
    const felder = (kopf: DataView, ab: number) => {
      kopf.setUint16(ab, 20, true);
      kopf.setUint16(ab + 2, 0x0800, true);
      kopf.setUint16(ab + 4, 0, true);
      kopf.setUint16(ab + 6, zeit, true);
      kopf.setUint16(ab + 8, datum, true);
      kopf.setUint32(ab + 10, pruefsumme, true);
      kopf.setUint32(ab + 14, e.inhalt.length, true);
      kopf.setUint32(ab + 18, e.inhalt.length, true);
      kopf.setUint16(ab + 22, name.length, true);
    };
    const lokal = new Uint8Array(30 + name.length);
    const l = new DataView(lokal.buffer);
    l.setUint32(0, 0x04034b50, true);
    felder(l, 4);
    lokal.set(name, 30);
    const zentral = new Uint8Array(46 + name.length);
    const z = new DataView(zentral.buffer);
    z.setUint32(0, 0x02014b50, true);
    z.setUint16(4, 20, true);
    felder(z, 6);
    z.setUint32(42, ort, true);
    zentral.set(name, 46);
    teile.push(lokal, e.inhalt);
    verzeichnis.push(zentral);
    ort += lokal.length + e.inhalt.length;
  }
  const laenge = verzeichnis.reduce((n, v) => n + v.length, 0);
  const ende = new Uint8Array(22);
  const d = new DataView(ende.buffer);
  d.setUint32(0, 0x06054b50, true);
  d.setUint16(8, eintraege.length, true);
  d.setUint16(10, eintraege.length, true);
  d.setUint32(12, laenge, true);
  d.setUint32(16, ort, true);
  const alles = new Uint8Array(ort + laenge + 22);
  let i = 0;
  for (const t of [...teile, ...verzeichnis, ende]) {
    alles.set(t, i);
    i += t.length;
  }
  return alles;
}

async function entpacke(daten: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new Error('Dieser Browser kann gepackte ZIP-Dateien nicht lesen.');
  const strom = new Blob([daten as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(strom).arrayBuffer());
}

/** Liest die Dateien eines Archivs (ohne Ordnereinträge). Wirft mit einer Meldung für den Nutzer. */
export async function liesZip(daten: Uint8Array): Promise<ZipEintrag[]> {
  const d = new DataView(daten.buffer, daten.byteOffset, daten.byteLength);
  let ende = -1;
  for (let i = daten.length - 22; i >= Math.max(0, daten.length - 22 - 0xffff); i--) {
    if (d.getUint32(i, true) === 0x06054b50) {
      ende = i;
      break;
    }
  }
  if (ende < 0) throw new Error('Das ist keine ZIP-Datei.');
  const anzahl = d.getUint16(ende + 10, true);
  let ort = d.getUint32(ende + 16, true);
  const eintraege: ZipEintrag[] = [];
  for (let n = 0; n < anzahl; n++) {
    if (ort + 46 > daten.length || d.getUint32(ort, true) !== 0x02014b50) throw new Error('Die ZIP-Datei ist beschädigt.');
    const verfahren = d.getUint16(ort + 10, true);
    const gepackt = d.getUint32(ort + 20, true);
    const namenLaenge = d.getUint16(ort + 28, true);
    const lokal = d.getUint32(ort + 42, true);
    const name = new TextDecoder().decode(daten.subarray(ort + 46, ort + 46 + namenLaenge));
    ort += 46 + namenLaenge + d.getUint16(ort + 30, true) + d.getUint16(ort + 32, true);
    if (name.endsWith('/')) continue;
    if (lokal + 30 > daten.length || d.getUint32(lokal, true) !== 0x04034b50) throw new Error('Die ZIP-Datei ist beschädigt.');
    const anfang = lokal + 30 + d.getUint16(lokal + 26, true) + d.getUint16(lokal + 28, true);
    const roh = daten.subarray(anfang, anfang + gepackt);
    if (verfahren !== 0 && verfahren !== 8) throw new Error(`„${name}“ ist mit einem Verfahren gepackt, das hier nicht gelesen werden kann.`);
    eintraege.push({ name, inhalt: verfahren === 0 ? roh : await entpacke(roh) });
  }
  return eintraege;
}
