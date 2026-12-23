import { expect, test } from 'vitest';
import { erstelleKatalog, leseKatalog } from './katalog.js';

const VERZEICHNIS = `<html><body><h1>Index of /out/</h1><hr><pre><a href="../">../</a>
<a href="data/">data/</a>                                              21-Dec-2026 23:17                   -
<a href="ad_Andorra-Bus.gtfs.zip">ad_Andorra-Bus.gtfs.zip</a>                            20-Dec-2026 07:51              241159
<a href="de_Verkehrsverbund-Rhein-Neckar.gtfs.zip">de_Verkehrsverbund-Rhein-Neckar.gtfs.zip</a>           21-Dec-2026 23:31            14481006
<a href="au-nsw_Sydney.gtfs.zip">au-nsw_Sydney.gtfs.zip</a>                            20-Dec-2026 07:51              500
<a href="notizen.txt">notizen.txt</a>                            20-Dec-2026 07:51              12
</pre></body></html>`;

test('Katalog von Transitous: je Feed Land, Kennung wie beim Import, Adresse, Stand und Größe; anderes bleibt draußen', () => {
  expect(leseKatalog(VERZEICHNIS)).toEqual([
    { name: 'ad_Andorra-Bus', land: 'ad', kennung: 'ad-andorra-bus', adresse: 'https://api.transitous.org/gtfs/ad_Andorra-Bus.gtfs.zip', geaendert: '2026-12-20T07:51:00.000Z', bytes: 241159 },
    {
      name: 'de_Verkehrsverbund-Rhein-Neckar', land: 'de', kennung: 'de-verkehrsverbu',
      adresse: 'https://api.transitous.org/gtfs/de_Verkehrsverbund-Rhein-Neckar.gtfs.zip', geaendert: '2026-12-21T23:31:00.000Z', bytes: 14481006,
    },
    { name: 'au-nsw_Sydney', land: 'au', kennung: 'au-nsw-sydney', adresse: 'https://api.transitous.org/gtfs/au-nsw_Sydney.gtfs.zip', geaendert: '2026-12-20T07:51:00.000Z', bytes: 500 },
  ]);
});

test('der Katalog wird innerhalb der Frist nur einmal geholt', async () => {
  let abrufe = 0;
  let zeit = 0;
  const katalog = erstelleKatalog({ hole: async () => (abrufe++, VERZEICHNIS), jetzt: () => zeit, gueltigMs: 1000 });
  await Promise.all([katalog(), katalog()]);
  await katalog();
  expect(abrufe).toBe(1);
  zeit = 2000;
  await katalog();
  expect(abrufe).toBe(2);
});
