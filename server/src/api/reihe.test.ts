import { expect, test } from 'vitest';
import { erstelleReihe, NichtMehrGefragt, ReiheVoll } from './reihe.js';

test('wer nicht mehr wartet, wird nicht gerechnet und belegt keinen Platz', async () => {
  const reihe = erstelleReihe({ laenge: 8, jeAnfragendem: 2 });
  const gerechnet: string[] = [];
  let wartet = true;
  const erste = reihe.anstellen(() => gerechnet.push('a'), { wer: 'x' });
  const aufgegeben = reihe.anstellen(() => gerechnet.push('b'), { wer: 'x', wartetNoch: () => wartet });
  wartet = false;
  // Der aufgegebene Platz ist wieder frei: Derselbe Anfragende darf noch einmal.
  const dritte = reihe.anstellen(() => gerechnet.push('c'), { wer: 'x' });

  await expect(aufgegeben).rejects.toBeInstanceOf(NichtMehrGefragt);
  await erste;
  await dritte;
  expect(gerechnet).toEqual(['a', 'c']);
});

test('ein Anfragender füllt die Reihe nicht allein', async () => {
  const reihe = erstelleReihe({ laenge: 8, jeAnfragendem: 2 });
  const laufend = [reihe.anstellen(() => 1, { wer: 'x' }), reihe.anstellen(() => 2, { wer: 'x' })];
  await expect(reihe.anstellen(() => 3, { wer: 'x' })).rejects.toBeInstanceOf(ReiheVoll);
  await expect(reihe.anstellen(() => 4, { wer: 'y' })).resolves.toBe(4);
  expect(await Promise.all(laufend)).toEqual([1, 2]);
});
