// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { gegenKennung, linienImBaum, type EditorHalt, type VorlagenAuskunft } from '../../../shared/src/index';
import { ADMIN_TEST_PASSWORT, bereiteAdminAppVor, type AdminAppFabrik } from '../../../server/src/testdaten/adminApp';
import { ladeBaum, ladeAdminVorlage, meldeAn as meldeAnApi, speichereAdminVorlage } from '../admin/adminApi';
import { meldeAn, oeffne, verbinde } from '../admin/testhilfe';
import { ladeAuskunft, ladeVorlage, sucheHalte } from './editorApi';
import { ladeTabelle } from '../api';

/** Je Test eine eigene Ablage: Die Tests ändern Vorlagen. */
let fabrik: AdminAppFabrik;
let id: string;

beforeEach(async () => {
  // jsdom kennt kein Rollen von Elementen; die Tabelle der Vorschau rollt beim Aufbau an den Anfang.
  Element.prototype.scrollTo = () => {};
  fabrik = await bereiteAdminAppVor();
  verbinde(fabrik());
  await meldeAnApi(ADMIN_TEST_PASSWORT);
  const baum = await ladeBaum();
  id = linienImBaum(baum).find((l) => l.vorlagen[0]!.ids.length === 2)!.vorlagen[0]!.ids[0]!;
});

afterEach(cleanup);

const lang = { timeout: 5000 };

type Datei = { timetable: { title: string; routeSections: { rows: { stopRef: string }[] }[] } };
const datei = async () => (await ladeVorlage(id)) as Datei;
const halteDer = (d: Datei) => d.timetable.routeSections.flatMap((a) => a.rows.map((z) => z.stopRef));
/** Namen der Halte in Reihenfolge der Datei. */
const namenDer = async (d: Datei) => ((await ladeAuskunft(d)) as VorlagenAuskunft).zeilen.map((z) => z.name);

async function oeffneEditor() {
  const nutzer = oeffne(fabrik(), `/admin/vorlagen/${id}/bearbeiten`);
  await meldeAn(nutzer, ADMIN_TEST_PASSWORT);
  await screen.findByRole('textbox', { name: /^titel$/i }, lang);
  // Die Namen der Halte kommen mit der Auskunft nach.
  await waitFor(() => expect(screen.queryAllByRole('button', { name: /^Verschieben: ./ }).length).toBeGreaterThan(1), lang);
  return nutzer;
}

const speichern = () => screen.getByRole('button', { name: /^speichern$/i }) as HTMLButtonElement;
async function speichere(nutzer: Awaited<ReturnType<typeof oeffneEditor>>) {
  await waitFor(() => expect(speichern().disabled).toBe(false), lang);
  await nutzer.click(speichern());
  await waitFor(() => expect(speichern().disabled).toBe(true), lang);
}
const griffe = () => screen.getAllByRole('button', { name: /^Verschieben: / });

test('Halt über die Suche hinzufügen und speichern', async () => {
  const vorher = halteDer(await datei());
  // Ein Halt des Fahrplans, der in der Vorlage noch nicht vorkommt.
  let neu: EditorHalt | undefined;
  for (const name of ['Friedhof', 'Gartenstadt', 'Xantener Weg', 'Durlacher Tor']) {
    neu = (await sucheHalte(name)).find((h) => !vorher.includes(h.ref));
    if (neu) break;
  }
  expect(neu).toBeDefined();

  const nutzer = await oeffneEditor();
  await nutzer.type(screen.getByRole('combobox', { name: /halt hinzufügen/i }), neu!.name.slice(0, 5));
  await nutzer.click(await screen.findByRole('option', { name: new RegExp(neu!.name) }, lang));
  await waitFor(() => expect(griffe().length).toBe(vorher.length + 1));
  await speichere(nutzer);

  expect(halteDer(await datei())).toEqual([...vorher, neu!.ref]);
});

test('Zeile umbenennen, Grundsteig wählen und einen weiteren Halt dazunehmen', async () => {
  const vorher = await datei();
  const erster = halteDer(vorher)[0]!;
  let weiterer: EditorHalt | undefined;
  for (const name of ['Friedhof', 'Gartenstadt', 'Xantener Weg']) {
    weiterer = (await sucheHalte(name)).find((h) => !halteDer(vorher).includes(h.ref));
    if (weiterer) break;
  }
  expect(weiterer).toBeDefined();

  const nutzer = await oeffneEditor();
  const zeile = griffe()[0]!.closest('li')!;
  await nutzer.click(within(zeile).getByLabelText(/^Mehr zu /));
  await nutzer.type(within(zeile).getByRole('textbox', { name: /^Name in der Tabelle/ }), 'Hbf');
  // Die Steige des Bahnhofs kommen mit der Auskunft.
  const grundsteig = within(zeile).getByRole('combobox', { name: /^Grundsteig/ }) as HTMLSelectElement;
  await waitFor(() => expect(grundsteig.options.length).toBeGreaterThan(1), lang);
  const steig = grundsteig.options[1]!.value;
  await nutzer.selectOptions(grundsteig, steig);
  await nutzer.type(within(zeile).getByRole('combobox', { name: /^Weiterer Halt/ }), weiterer!.name.slice(0, 5));
  await nutzer.click(await within(zeile).findByRole('option', { name: new RegExp(weiterer!.name) }, lang));
  await speichere(nutzer);

  const zeilen = (await datei()).timetable.routeSections.flatMap((a) => a.rows) as Record<string, unknown>[];
  expect(zeilen[0]).toMatchObject({ stopRef: erster, label: 'Hbf', basePlatform: steig, stops: [erster, weiterer!.ref] });
  // Die Vorschau zeigt den neuen Namen.
  await waitFor(() => expect(within(screen.getByRole('region', { name: /vorschau/i })).getAllByRole('rowheader')[0]!.textContent).toContain('Hbf'), lang);
});

test('Zeile mit den Tasten verschieben und rückgängig machen', async () => {
  const vorher = halteDer(await datei());
  const nutzer = await oeffneEditor();
  // Zwei Schritte nacheinander: Der Griff behält beim Verschieben den Fokus.
  griffe()[0]!.focus();
  await nutzer.keyboard('{ArrowDown}{ArrowDown}');
  await speichere(nutzer);
  const verschoben = [vorher[1]!, vorher[2]!, vorher[0]!, ...vorher.slice(3)];
  expect(halteDer(await datei())).toEqual(verschoben);

  // Ein weiterer Schritt, zurückgenommen: Es gibt nichts zu speichern.
  griffe()[2]!.focus();
  await nutzer.keyboard('{ArrowDown}');
  await waitFor(() => expect(speichern().disabled).toBe(false));
  await nutzer.keyboard('{Control>}z{/Control}');
  await waitFor(() => expect(speichern().disabled).toBe(true));
  expect(halteDer(await datei())).toEqual(verschoben);
});

test('die Vorschau zeigt die Tabelle zur letzten Änderung, auch wenn eine ältere Antwort später kommt', async () => {
  const namen = await namenDer(await datei());
  expect(namen.length).toBeGreaterThanOrEqual(4);
  const nutzer = await oeffneEditor();
  const vorschau = screen.getByRole('region', { name: /vorschau/i });
  await waitFor(() => expect(within(vorschau).getAllByText(namen[0]!).length).toBeGreaterThan(0), lang);

  // Die nächste Rechnung wird aufgehalten und erst nach der übernächsten beantwortet.
  const echt = globalThis.fetch;
  let loslassen = () => {};
  let rechnungen = 0;
  globalThis.fetch = async (ziel, optionen) => {
    const antwort = await echt(ziel, optionen);
    if (String(ziel) === '/api/tabelle' && ++rechnungen === 1) await new Promise<void>((weiter) => (loslassen = weiter));
    return antwort;
  };
  const loesche = async (name: string) => {
    const zeile = screen.getByRole('button', { name: `Verschieben: ${name}` }).closest('li')!;
    await nutzer.click(within(zeile).getByRole('button', { name: /löschen/i }));
  };
  await loesche(namen[0]!);
  await waitFor(() => expect(rechnungen).toBe(1), lang);
  await loesche(namen[1]!);
  await waitFor(() => expect(rechnungen).toBe(2), lang);
  await waitFor(() => expect(within(vorschau).queryByText(namen[1]!)).toBeNull(), lang);
  loslassen();
  await new Promise((weiter) => setTimeout(weiter, 50));

  expect(within(vorschau).queryByText(namen[1]!)).toBeNull();
  expect(within(vorschau).queryByText(namen[0]!)).toBeNull();
  expect(within(vorschau).getAllByText(namen[2]!).length).toBeGreaterThan(0);
});

test('JSON einfügen ersetzt die Vorlage erst nach bestandener Prüfung und speichert nicht von selbst', async () => {
  const alt = await datei();
  const nutzer = await oeffneEditor();
  const titel = () => screen.getByRole('textbox', { name: /^titel$/i }) as HTMLInputElement;
  await nutzer.click(screen.getByRole('button', { name: /json/i }));
  const dialog = await screen.findByRole('dialog');
  const feld = within(dialog).getByRole('textbox');

  await nutzer.clear(feld);
  await nutzer.click(feld);
  await nutzer.paste('{');
  await nutzer.click(within(dialog).getByRole('button', { name: /übernehmen/i }));
  expect(await within(dialog).findByRole('alert')).toBeTruthy();
  expect(titel().value).toBe(alt.timetable.title);

  await nutzer.clear(feld);
  await nutzer.click(feld);
  await nutzer.paste(JSON.stringify({ ...alt, timetable: { ...alt.timetable, title: 'Eingefügt' } }));
  await nutzer.click(within(dialog).getByRole('button', { name: /übernehmen/i }));
  await waitFor(() => expect(titel().value).toBe('Eingefügt'), lang);
  expect((await datei()).timetable.title).toBe(alt.timetable.title);
});

test('wurde die Vorlage inzwischen geändert, lässt sie sich nach Rückfrage überschreiben', async () => {
  const nutzer = await oeffneEditor();
  const fremd = await ladeAdminVorlage(id);
  (fremd.vorlage as Datei).timetable.title = 'Von anderswo';
  await speichereAdminVorlage(id, fremd.vorlage, fremd.stand);

  const titel = screen.getByRole('textbox', { name: /^titel$/i });
  await nutzer.clear(titel);
  await nutzer.type(titel, 'Meine Fassung');
  await nutzer.click(speichern());
  await nutzer.click(await screen.findByRole('button', { name: /überschreiben/i }, lang));
  await waitFor(async () => expect((await datei()).timetable.title).toBe('Meine Fassung'), lang);
});

test('eine Änderung während laufender Rechnung lässt die Vorschau stehen statt einen Fehler zu zeigen', async () => {
  const namen = await namenDer(await datei());
  const nutzer = await oeffneEditor();
  const vorschau = screen.getByRole('region', { name: /vorschau/i });
  await waitFor(() => expect(within(vorschau).getAllByText(namen[0]!).length).toBeGreaterThan(0), lang);

  // Wie im Browser: Eine abgebrochene Anfrage scheitert, statt zu antworten. Die erste Rechnung bleibt hängen.
  const echt = globalThis.fetch;
  let rechnungen = 0;
  globalThis.fetch = (ziel, optionen) => {
    if (String(ziel) !== '/api/tabelle') return echt(ziel, optionen);
    const haengt = ++rechnungen === 1;
    return new Promise((fertig, gescheitert) => {
      optionen?.signal?.addEventListener('abort', () => gescheitert(new DOMException('Abgebrochen', 'AbortError')));
      if (!haengt) echt(ziel, optionen).then(fertig, gescheitert);
    });
  };
  const loesche = async (name: string) => {
    const zeile = screen.getByRole('button', { name: `Verschieben: ${name}` }).closest('li')!;
    await nutzer.click(within(zeile).getByRole('button', { name: /löschen/i }));
  };
  await loesche(namen[0]!);
  await waitFor(() => expect(rechnungen).toBe(1), lang);
  await loesche(namen[1]!);
  await new Promise((weiter) => setTimeout(weiter, 50));

  expect(within(vorschau).queryByRole('alert')).toBeNull();
  expect(vorschau.getAttribute('aria-busy')).toBe('true');
  await waitFor(() => expect(within(vorschau).queryByText(namen[1]!)).toBeNull(), lang);
});

test('was während des Speicherns geändert wird, gilt danach nicht als gespeichert', async () => {
  const nutzer = await oeffneEditor();
  const titel = screen.getByRole('textbox', { name: /^titel$/i });
  await nutzer.type(titel, ' A');
  await waitFor(() => expect(speichern().disabled).toBe(false), lang);

  const echt = globalThis.fetch;
  let loslassen = () => {};
  globalThis.fetch = async (ziel, optionen) => {
    if (optionen?.method === 'PUT') await new Promise<void>((weiter) => (loslassen = weiter));
    return echt(ziel, optionen);
  };
  await nutzer.click(speichern());
  await nutzer.type(titel, ' B');
  globalThis.fetch = echt;
  loslassen();

  await waitFor(async () => expect((await datei()).timetable.title).toMatch(/ A$/), lang);
  await waitFor(() => expect(speichern().disabled).toBe(false), lang);
  await speichere(nutzer);
  expect((await datei()).timetable.title).toMatch(/ A B$/);
});

test('eine erzeugte Gegenrichtung lässt sich nach dem Anlegen in der Ausgangsvorlage eintragen', async () => {
  // Ausgangsvorlage ohne Gegenrichtung
  const anfang = await ladeAdminVorlage(id);
  const ohne = structuredClone(anfang.vorlage) as { kursbuch: Record<string, unknown> };
  delete ohne.kursbuch.gegenrichtungId;
  await speichereAdminVorlage(id, ohne, anfang.stand);
  const vorher = halteDer(await datei());

  const nutzer = await oeffneEditor();
  await nutzer.click(screen.getByRole('button', { name: /gegenrichtung erzeugen/i }));
  await waitFor(() => expect(speichern().disabled).toBe(false), lang);
  await nutzer.click(speichern());
  await nutzer.click(await screen.findByRole('button', { name: /eintragen/i }, lang));

  type MitVerweis = Datei & { kursbuch: { gegenrichtungId?: string } };
  let gegenId: string | undefined;
  await waitFor(async () => {
    gegenId = ((await datei()) as MitVerweis).kursbuch.gegenrichtungId;
    expect(gegenId).toBeTruthy();
  }, lang);
  const gegen = (await ladeVorlage(gegenId!)) as MitVerweis;
  expect(gegen.kursbuch.gegenrichtungId).toBe(id);
  expect(halteDer(gegen)).toEqual([...vorher].reverse());
});

test('zusammenhängendes Tippen ist ein einziger Rückgängig-Schritt', async () => {
  const anfang = (await datei()).timetable.title;
  const nutzer = await oeffneEditor();
  const titel = screen.getByRole('textbox', { name: /^titel$/i }) as HTMLInputElement;
  await nutzer.type(titel, ' neu');
  expect(titel.value).toBe(`${anfang} neu`);

  await nutzer.click(screen.getByRole('button', { name: 'Rückgängig' }));
  expect(titel.value).toBe(anfang);
});

test('„Speichern unter“ legt den geänderten Stand als neue Vorlage an und lässt die geöffnete unberührt', async () => {
  const alleIds = async () => linienImBaum(await ladeBaum()).flatMap((l) => l.vorlagen.flatMap((z) => z.ids));
  const vorher = await datei();
  const idsVorher = new Set(await alleIds());
  const nutzer = await oeffneEditor();

  // Eine ungespeicherte Änderung: Der erste Halt fällt weg.
  await nutzer.click(within(griffe()[0]!.closest('li')!).getByRole('button', { name: /löschen/i }));
  const unter = () => screen.getByRole('button', { name: /^speichern unter/i }) as HTMLButtonElement;
  await waitFor(() => expect(unter().disabled).toBe(false), lang);
  const frage = window.prompt;
  window.prompt = () => 'Neue Fassung';
  try {
    await nutzer.click(unter());
    // Der Editor zeigt danach die neue Vorlage: gespeichert, mit dem gewählten Titel.
    await waitFor(() => expect((screen.getByRole('textbox', { name: /^titel$/i }) as HTMLInputElement).value).toBe('Neue Fassung'), lang);
  } finally {
    window.prompt = frage;
  }

  const neue = (await alleIds()).filter((i) => !idsVorher.has(i));
  expect(neue).toHaveLength(1);
  const neu = (await ladeVorlage(neue[0]!)) as Datei;
  expect(neu.timetable.title).toBe('Neue Fassung');
  expect(halteDer(neu)).toEqual(halteDer(vorher).slice(1));
  expect(await datei()).toEqual(vorher);
  // Die Kopie gilt für beide Richtungen: Die Gegenrichtung gibt es als eigene Tabelle, ohne eigene Vorlage.
  const gegen = (await ladeVorlage(gegenKennung(neue[0]!))) as Datei;
  expect(halteDer(gegen)).toEqual(halteDer(neu).reverse());
  expect((await ladeTabelle(neue[0]!, 'mo-fr', false, false)).vorlage.gegenrichtungId).toBe(gegenKennung(neue[0]!));
  expect((await ladeTabelle(gegenKennung(neue[0]!), 'mo-fr', false, false)).vorlage.gegenrichtungId).toBe(neue[0]);
});

test('ein Teilstück einer anderen Tabelle landet an der gewählten Stelle', async () => {
  const vorher = halteDer(await datei());
  const baum = await ladeBaum();
  const gegenId = linienImBaum(baum).find((l) => l.vorlagen[0]!.ids.includes(id))!.vorlagen[0]!.ids[1]!;
  const gegen = halteDer((await ladeVorlage(gegenId)) as Datei);
  const gegenTitel = ((await ladeVorlage(gegenId)) as Datei).timetable.title;

  const nutzer = await oeffneEditor();
  // Die Stelle: unter der ersten Zeile.
  await nutzer.click(within(griffe()[0]!.closest('li')!).getByRole('button', { name: /^Unter .* einfügen$/ }));
  await nutzer.type(screen.getByRole('combobox', { name: /halte aus tabelle übernehmen/i }), gegenTitel.slice(0, 6));
  await nutzer.click((await screen.findAllByRole('option', { name: new RegExp(gegenTitel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }, lang))[0]!);
  // Erst die Auswahl des Stücks, noch keine Änderung.
  const wahl = await screen.findByRole('group', { name: /^Halte aus .* übernehmen$/ }, lang);
  expect(griffe().length).toBe(vorher.length);
  await nutzer.selectOptions(within(wahl).getByRole('combobox', { name: 'von' }), '1');
  await nutzer.selectOptions(within(wahl).getByRole('combobox', { name: 'bis' }), '2');
  await nutzer.click(within(wahl).getByRole('button', { name: /einfügen$/ }));
  await waitFor(() => expect(griffe().length).toBe(vorher.length + 2));
  await speichere(nutzer);

  expect(halteDer(await datei())).toEqual([vorher[0], gegen[1], gegen[2], ...vorher.slice(1)]);
});

test('markierte Zeilen werden gemeinsam gelöscht; der Hinweis an der Stelle nimmt es zurück', async () => {
  const vorher = halteDer(await datei());
  const nutzer = await oeffneEditor();
  const markieren = () => screen.getAllByRole('button', { name: /^Markieren: / });
  await nutzer.click(markieren()[0]!);
  await nutzer.click(markieren()[1]!);
  await nutzer.click(within(screen.getByRole('toolbar', { name: /markierte zeilen/i })).getByRole('button', { name: /löschen/i }));
  await waitFor(() => expect(griffe().length).toBe(vorher.length - 2));
  await nutzer.click(within(screen.getByRole('status')).getByRole('button', { name: /rückgängig/i }));
  await waitFor(() => expect(griffe().length).toBe(vorher.length));
  expect(screen.queryByRole('status')).toBeNull();
});

test('eine Hauptlinie unter den Signets: Nach dem Speichern trägt ihre Linie das Merkmal, die übrigen Signets stehen als Nebenlinien', async () => {
  const nutzer = await oeffneEditor();
  await nutzer.click(screen.getByRole('radio', { name: /selbst wählen/i }));
  const gewaehlt = () => within(screen.getByRole('list', { name: /gewählte signets/i })).getAllByRole('listitem');
  await nutzer.click(screen.getAllByRole('button', { name: /^Signet .+ hinzufügen$/ })[0]!);
  const anzahl = gewaehlt().length;
  // Das erste Signet ist das der eigenen Linie.
  const schalter = () => within(gewaehlt()[0]!).getByRole('button', { name: /als Hauptlinie/i });
  await nutzer.click(schalter());
  expect(schalter().getAttribute('aria-pressed')).toBe('true');
  await speichere(nutzer);

  const tabelle = await ladeTabelle(id, 'mo-fr', false, false);
  expect(tabelle.signete!.map((s) => s.neben === true)).toEqual([false, ...Array.from({ length: anzahl - 1 }, () => true)]);
  expect(tabelle.linien.filter((l) => l.haupt).map((l) => l.name)).toEqual([tabelle.signete![0]!.name]);
});

test('selbst gewählte Signets stehen nach dem Speichern in gewählter Reihenfolge in der Tabelle', async () => {
  const nutzer = await oeffneEditor();
  await nutzer.click(screen.getByRole('radio', { name: /selbst wählen/i }));
  const gewaehlt = () => within(screen.getByRole('list', { name: /gewählte signets/i })).getAllByRole('listitem');
  // Vorgabe sind die Signets der eigenen Linien; dazu kommt eine weitere Linie von den Halten der Vorlage.
  const eigene = gewaehlt().length;
  expect(eigene).toBeGreaterThan(0);
  const weitere = screen.getAllByRole('button', { name: /^Signet .+ hinzufügen$/ });
  const neu = /^Signet (.+?)( \(.*\))? hinzufügen$/.exec(weitere[0]!.getAttribute('aria-label')!)![1]!;
  await nutzer.click(weitere[0]!);
  expect(gewaehlt()).toHaveLength(eigene + 1);
  // Bis ganz nach vorn schieben.
  for (let i = 0; i < eigene; i++) await nutzer.click(within(gewaehlt()[eigene - i]!).getByRole('button', { name: /nach vorn/i }));
  await speichere(nutzer);

  const tabelle = await ladeTabelle(id, 'mo-fr', false, false);
  expect(tabelle.signete).toHaveLength(eigene + 1);
  expect(tabelle.signete![0]!.name).toBe(neu);
});

test('„alle Linien“ mit einer Ausnahme wird als Filter ohne Namensliste gespeichert', async () => {
  const nutzer = await oeffneEditor();
  const art = within(screen.getByRole('radiogroup', { name: /art der linienwahl/i }));
  await nutzer.click(art.getByRole('radio', { name: /^alle/i }));
  // Die Namen der bisher gewählten Linien dürfen nicht als Ausnahmen stehen bleiben.
  const ausgenommen = screen.getByRole('textbox', { name: /^ausgenommen/i }) as HTMLInputElement;
  expect(ausgenommen.value).toBe('');
  await nutzer.type(ausgenommen, 'SEV, N1');
  await speichere(nutzer);

  const d = (await ladeVorlage(id)) as { timetable: Record<string, unknown>; kursbuch?: Record<string, unknown> };
  expect(d.timetable).toMatchObject({ lineFilterMode: 'negative', linePrimaryText: '', lineHardExcludeText: 'SEV, N1' });
  expect(d.kursbuch ?? {}).not.toHaveProperty('routeIds');
});

test('eine Tabelle ohne Titel heißt beim Speichern nach ihrem ersten und letzten Halt', async () => {
  const namen = await namenDer(await datei());
  const nutzer = await oeffneEditor();
  const titel = screen.getByRole('textbox', { name: /^titel$/i }) as HTMLInputElement;
  await nutzer.clear(titel);
  await speichere(nutzer);

  const erwartet = `${namen[0]} – ${namen[namen.length - 1]}`;
  expect((await datei()).timetable.title).toBe(erwartet);
  expect(titel.value).toBe(erwartet);
});

test('Löschen entfernt die geöffnete Vorlage erst nach Rückfrage und führt zur Übersicht', async () => {
  const nutzer = await oeffneEditor();
  const vorhanden = async () => linienImBaum(await ladeBaum()).some((l) => l.vorlagen.some((v) => v.ids.includes(id)));
  const frage = window.confirm;
  try {
    window.confirm = () => false;
    await nutzer.click(screen.getByRole('button', { name: /^löschen$/i }));
    expect(await vorhanden()).toBe(true);

    window.confirm = () => true;
    await nutzer.click(screen.getByRole('button', { name: /^löschen$/i }));
    await waitFor(async () => expect(await vorhanden()).toBe(false), lang);
    await waitFor(() => expect(screen.queryByRole('textbox', { name: /^titel$/i })).toBeNull(), lang);
  } finally {
    window.confirm = frage;
  }
});

test('einen Anschluss anlegen, Halt wählen und speichern; Rückgängig nimmt ihn zurück', async () => {
  type MitAnschluss = { timetable: { routeSections: { rows: { rowId: string }[] }[] }; kursbuch?: { anschluesse?: { bezug: string; richtung: string; halte: { stopRef: string }[] }[] } };
  const gespeichert = async () => (await ladeVorlage(id)) as MitAnschluss;
  const halt = (await sucheHalte('Friedhof'))[0]!;

  const nutzer = await oeffneEditor();
  await nutzer.click(screen.getByRole('button', { name: /anschluss hinzufügen/i }));
  await nutzer.type(await screen.findByRole('combobox', { name: /halt für anschluss/i }), 'Fried');
  await nutzer.click(await screen.findByRole('option', { name: /Friedhof/ }, lang));
  await speichere(nutzer);

  const d = await gespeichert();
  expect(d.kursbuch?.anschluesse).toHaveLength(1);
  const leiste = d.kursbuch!.anschluesse![0]!;
  expect(leiste.halte).toEqual([{ stopRef: halt.ref }]);
  expect(d.timetable.routeSections.flatMap((a) => a.rows.map((z) => z.rowId))).toContain(leiste.bezug);

  // Zwei Schritte zurück: der Halt, dann die Leiste.
  await nutzer.click(screen.getByRole('button', { name: 'Rückgängig' }));
  await nutzer.click(screen.getByRole('button', { name: 'Rückgängig' }));
  await speichere(nutzer);
  expect((await gespeichert()).kursbuch?.anschluesse ?? []).toEqual([]);
});

test('ein Halt einer Anschlussleiste nimmt eine weitere Station auf und gibt sie wieder ab', async () => {
  type MitAnschluss = { kursbuch?: { anschluesse?: { halte: { stopRef: string; stops?: string[] }[] }[] } };
  const gespeichert = async () => ((await ladeVorlage(id)) as MitAnschluss).kursbuch!.anschluesse![0]!.halte;
  const friedhof = (await sucheHalte('Friedhof'))[0]!;
  const garten = (await sucheHalte('Gartenstadt'))[0]!;

  const nutzer = await oeffneEditor();
  await nutzer.click(screen.getByRole('button', { name: /anschluss hinzufügen/i }));
  await nutzer.type(await screen.findByRole('combobox', { name: /halt für anschluss/i }), 'Fried');
  await nutzer.click(await screen.findByRole('option', { name: /Friedhof/ }, lang));
  await nutzer.click(await screen.findByRole('button', { name: /weitere station zu .*friedhof/i }));
  await nutzer.type(await screen.findByRole('combobox', { name: /weitere station für/i }), 'Garten');
  await nutzer.click(await screen.findByRole('option', { name: /Gartenstadt/ }, lang));
  await speichere(nutzer);
  expect(await gespeichert()).toEqual([{ stopRef: friedhof.ref, stops: [friedhof.ref, garten.ref] }]);

  // Die erste Station geht: Die verbliebene trägt den Halt allein.
  await nutzer.click(screen.getByRole('button', { name: /friedhof aus dem halt nehmen/i }));
  await speichere(nutzer);
  expect(await gespeichert()).toEqual([{ stopRef: garten.ref }]);
});

test('der Gruppenknopf einer Zeile schaltet weiter: nötig, Ausschluss, aus – gespeichert wird je Stand das passende Feld', async () => {
  const nutzer = await oeffneEditor();
  const gruppen = () => screen.getAllByRole('group', { name: /^Bedienungsgruppen für / })[0]!;
  const knopf = () => within(gruppen()).getAllByRole('button')[0]!;
  const ersteZeile = async () => {
    await speichere(nutzer);
    const zeile = (await datei()).timetable.routeSections[0]!.rows[0] as { requiredInGroups?: number[]; excludedInGroups?: number[] };
    return [zeile.requiredInGroups ?? null, zeile.excludedInGroups ?? null];
  };
  await nutzer.click(knopf());
  expect(await ersteZeile()).toEqual([[1], null]);
  await nutzer.click(knopf());
  expect(knopf().getAttribute('aria-pressed')).toBe('true');
  expect(await ersteZeile()).toEqual([null, [1]]);
  await nutzer.click(knopf());
  expect(knopf().getAttribute('aria-pressed')).toBe('false');
  expect(await ersteZeile()).toEqual([null, null]);
});
