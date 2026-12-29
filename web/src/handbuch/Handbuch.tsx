import { useEffect, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { Kopf } from '../komponenten/Kopf';
import { useSeitentitel } from '../seitentitel';
import { KAPITEL, type Kapitel } from './kapitel';
import stil from './Handbuch.module.css';

/** Eine Liste „Funktion – Wirkung“. */
function Liste({ zeilen }: { zeilen: [ReactNode, ReactNode][] }) {
  return (
    <dl className={stil.liste}>
      {zeilen.map(([funktion, wirkung], i) => (
        <div key={i}>
          <dt>{funktion}</dt>
          <dd>{wirkung}</dd>
        </div>
      ))}
    </dl>
  );
}

const H2 = ({ k }: { k: Kapitel }) => <h2 id={k}>{KAPITEL[k]}</h2>;
const H3 = ({ k }: { k: Kapitel }) => <h3 id={k}>{KAPITEL[k]}</h3>;
const T = ({ children }: { children: ReactNode }) => <kbd className={stil.taste}>{children}</kbd>;

/** Handbuch für den Tabelleneditor: Nachschlagewerk für alle, die Tabellen zusammenstellen. */
export default function Handbuch() {
  useSeitentitel('Handbuch: Tabellen bearbeiten');
  // Die Seite entsteht erst im Browser: Zum Kapitel aus der Adresse springt sie deshalb selbst.
  const { hash } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView();
  }, [hash]);

  return (
    <>
      <Kopf />
      <main className={stil.inhalt}>
        <p className={stil.zurueck}>
          <Link to="/eigene">← Eigene Tabellen</Link>
        </p>
        <h1 className={stil.titel}>Handbuch: Tabellen bearbeiten</h1>
        <p>
          Mit dem Tabelleneditor stellen Sie Fahrplantabellen selbst zusammen: welche Halte untereinanderstehen und welche Linien als Spalten hineingehören. Die
          Zeiten tragen Sie nicht ein; sie kommen bei jedem Aufruf aus dem Fahrplan. Dieses Handbuch nennt jede Funktion des Editors und was sie in der fertigen
          Tabelle bewirkt.
        </p>
        <p>
          Im Editor heißt die Beschreibung einer Tabelle <strong>Vorlage</strong>. Wer eine Vorlage speichert, hat damit die Tabelle.
        </p>

        <nav aria-label="Inhalt">
          <ol className={stil.verzeichnis}>
            {(Object.keys(KAPITEL) as Kapitel[]).map((k) => (
              <li key={k}>
                <a href={`#${k}`}>{KAPITEL[k]}</a>
              </li>
            ))}
          </ol>
        </nav>

        <H2 k="erste-schritte" />
        <p>Eine Tabelle entsteht in vier Schritten:</p>
        <ol>
          <li>
            Unter <Link to="/eigene">Eigene Tabellen</Link> „Neue Tabelle“ wählen und im Kopf einen Titel eintragen, üblich „Anfang – Ende“.
          </li>
          <li>
            Im ersten „Abschnitt“ die Halte suchen und hinzufügen, in der Reihenfolge der Fahrt. Sobald zwei Halte dastehen, zeigt die Vorschau die
            Tabelle.
          </li>
          <li>
            Unter „Linien“ die Linien wählen, deren Fahrten als Spalten erscheinen sollen. Der Editor schlägt die Linien vor, die an den gewählten Halten
            fahren.
          </li>
          <li>„Speichern“. Die Tabelle steht danach in der Liste der eigenen Tabellen.</li>
        </ol>
        <p>
          Schneller geht es oft auf der <Link to="/karte">Karte</Link>: Dort „Tabelle zusammenstellen“ wählen und die Stationen der Reihe nach anklicken. Die
          Tabelle, die daraus entsteht, gibt es zunächst nur in diesem Tab; „Speichern“ in ihrer Kopfleiste legt sie zu den eigenen Tabellen, wo sie sich
          weiterbearbeiten lässt.
        </p>
        <p>
          Für die Gegenrichtung genügt nach dem Speichern „Gegenrichtung erzeugen“ im <a href="#kopf">Kopf</a>: Der Editor legt dieselben Halte in umgekehrter
          Reihenfolge an.
        </p>

        <H2 k="eigene-tabellen" />
        <p>
          Eigene Tabellen liegen nur im Speicher des Browsers, in dem sie angelegt wurden. Auf einem anderen Gerät oder nach dem Löschen der Browserdaten sind
          sie nicht da; dafür gibt es die Sicherung als ZIP-Datei.
        </p>
        <Liste
          zeilen={[
            ['Neue Tabelle', 'Öffnet den Editor mit einer leeren Vorlage.'],
            ['Aus JSON einfügen', 'Legt eine Tabelle aus dem Text einer Vorlage an, etwa aus einer, die jemand weitergegeben hat.'],
            ['Alle als ZIP sichern', 'Schreibt alle eigenen Tabellen in eine Datei, zum Aufbewahren oder zum Übertragen auf ein anderes Gerät.'],
            [
              'Dateien einlesen',
              'Liest eine Sicherung (ZIP) oder einzelne Vorlagen (JSON) ein. Eine vorhandene Tabelle wird nur durch einen neueren Stand ersetzt. Dateien lassen sich auch auf die Seite ziehen.',
            ],
            ['Titel einer Tabelle', 'Öffnet die fertige Tabelle. Hat sie eine Gegenrichtung, stehen beide Richtungen in einem Eintrag.'],
            ['Bearbeiten', 'Öffnet die Tabelle im Editor.'],
            ['Ordner', 'Legt die Tabelle in einen Ordner; ein leerer Name nimmt sie wieder heraus. Ordner lassen sich in der Liste auf- und zuklappen.'],
            ['Löschen', 'Löscht die Tabelle nach Rückfrage. Sie ist danach nicht wiederherstellbar, außer aus einer Sicherung.'],
          ]}
        />
        <p>
          Lässt der Browser das Speichern nicht zu (etwa im privaten Modus), weist die Seite darauf hin. Eine Tabelle lässt sich dann bearbeiten, bleibt aber
          nur erhalten, wenn ihr Text über „JSON“ im Editor gesichert wird.
        </p>

        <H2 k="aufbau" />
        <p>
          Links steht das Formular, rechts die <strong>Vorschau</strong>: die Tabelle, wie sie mit dem jetzigen Stand aussähe, auch vor dem Speichern. Sie
          rechnet kurz nach jeder Änderung neu. Über der Vorschau wählt eine Liste die Verkehrstage, für die sie rechnet. Auf schmalen Bildschirmen stehen
          Formular und Vorschau in zwei Reitern. Die Vorschau erscheint, sobald die Vorlage zwei Halte hat.
        </p>
        <p>Das „?“ neben einer Überschrift des Formulars führt zum passenden Kapitel dieses Handbuchs.</p>

        <H2 k="kopfleiste" />
        <Liste
          zeilen={[
            ['← Eigene Tabellen', 'Zurück zur Liste. Bei ungespeicherten Änderungen fragt der Editor nach.'],
            ['Stern hinter dem Titel', 'Es gibt ungespeicherte Änderungen.'],
            [
              '⇄ Gegenrichtung bearbeiten',
              'Öffnet die Tabelle der Gegenrichtung im Editor. Erscheint, wenn eine Gegenrichtung eingetragen ist.',
            ],
            [
              <>
                ↶ ↷ (<T>Strg+Z</T>, <T>Strg+Umschalt+Z</T>)
              </>,
              'Nimmt den letzten Schritt zurück oder stellt ihn wieder her. Zusammenhängendes Tippen in einem Feld ist ein Schritt.',
            ],
            [
              'JSON',
              'Zeigt die Vorlage als Text: kopieren, als Datei speichern, Datei laden, eingefügten Text übernehmen. Übernommener Text wird erst geprüft und ersetzt dann die Vorlage im Editor; gespeichert ist er damit noch nicht.',
            ],
            ['Speichern', 'Schreibt die Vorlage. Gesperrt, solange die Vorlage Fehler hat oder nichts geändert ist.'],
            [
              'Speichern unter …',
              'Legt den jetzigen Stand unter neuem Titel als neue Tabelle an und öffnet sie. Die geöffnete Tabelle bleibt, wie sie zuletzt gespeichert war. So entsteht auch eine Kopie.',
            ],
            [
              'Adresse …',
              'Nur in der Verwaltung: ändert den Link der Tabelle (den Teil nach /tabelle/). Ein leeres Feld bildet ihn neu aus dem Titel. Erlaubt sind Kleinbuchstaben, Ziffern, Bindestriche und Punkte. Die bisherige Adresse leitet auf die neue weiter. Gesperrt, solange es ungespeicherte Änderungen gibt.',
            ],
            ['Löschen', 'Löscht die geöffnete Tabelle nach Rückfrage. Ungespeicherte Änderungen gehen mit.'],
            ['Fertige Tabelle ansehen', 'Öffnet die gespeicherte Tabelle. Erscheint nur, wenn es keine ungespeicherten Änderungen gibt.'],
            ['Handbuch', 'Öffnet dieses Handbuch in einem neuen Tab; der Editor bleibt stehen.'],
          ]}
        />
        <p>Meldungen unter der Kopfleiste:</p>
        <ul>
          <li>
            <strong>„So lässt sich die Vorlage nicht speichern“</strong> nennt, was fehlt. Bis das behoben ist, bleibt „Speichern“ gesperrt.
          </li>
          <li>
            <strong>„Die Vorlage wurde inzwischen an anderer Stelle geändert“</strong>: Dieselbe Tabelle wurde gespeichert, seit sie hier geöffnet wurde, etwa
            in einem zweiten Tab. „Neu laden“ verwirft die eigenen Änderungen, „Überschreiben“ die anderen.
          </li>
        </ul>

        <H2 k="kopf" />
        <Liste
          zeilen={[
            ['Titel', 'Überschrift der Tabelle und ihr Name in Listen, üblich „Anfang – Ende“.'],
            ['Richtung', 'Zielangabe der Tabelle; sie steht auf der Tabellenseite am Umschalter der Richtungen („→ Bad Herrenalb“).'],
            [
              'Gehört zu',
              <>
                Art der Tabelle: <strong>Tabelle einer Linie</strong>, <strong>Gesamttabelle einer Linienfamilie</strong> oder{' '}
                <strong>Gesamttabelle einer Strecke</strong>.
              </>,
            ],
            [
              'Linie übernehmen',
              'Nur bei Linientabellen. Die Suche übernimmt Bezeichnung, Verkehrsmittel, Unternehmen und Farbe einer Linie aus dem Fahrplan.',
            ],
            ['Linienbezeichnung / Bezeichnung', 'Name im Signet, etwa „S1“.'],
            ['Verkehrsmittel', '„(aus der Linie)“ übernimmt es aus dem Fahrplan.'],
            ['Unternehmen', 'Das Unternehmen, das im Kopf der Tabelle steht.'],
            [
              'Gegenrichtung',
              'Die Tabelle, zu der der Umschalter „Gegenrichtung“ führt. × entfernt den Eintrag. Der Hinweis „nennt diese nicht als ihre Gegenrichtung“ heißt: Der Verweis zurück fehlt und muss in der anderen Tabelle eingetragen werden.',
            ],
            [
              'Gegenrichtung erzeugen',
              'Legt eine neue Tabelle mit denselben Halten in umgekehrter Reihenfolge an und öffnet sie. Erst nach dem Speichern möglich. Nach dem Anlegen fragt der Editor, ob sie in der Ausgangstabelle als Gegenrichtung eingetragen werden soll.',
            ],
          ]}
        />
        <p>
          Bei eigenen Tabellen bestimmen Bezeichnung, Verkehrsmittel und Unternehmen nur Kopf und Farbe der Tabelle. In die Listen des Kursbuchs einsortiert
          werden nur die Tabellen der <a href="#verwaltung">Verwaltung</a>.
        </p>

        <H3 k="schalter" />
        <Liste
          zeilen={[
            [
              'Durchgebundene Fahrten ganz zeigen',
              'Fährt ein Fahrzeug unter anderer Liniennummer weiter (oder kommt so an), steht die ganze Fahrt in einer Spalte, auch an Halten, die sie unter der anderen Nummer bedient. Ohne den Haken endet die Spalte am Wechsel. Bei Ringlinien ohne Wirkung.',
            ],
            [
              'Ringlinie',
              'Die Zeilen nennen genau eine Runde, vom ersten Halt bis wieder zu ihm. Eine Fahrt, die über das Ende hinaus weiterfährt, steht je Runde in einer eigenen Spalte; der Halt an der Naht erscheint unten als Ankunft und oben als Abfahrt.',
            ],
            [
              'Taktverkehr zusammenfassen',
              'Wiederholen sich Fahrten mit gleichem Laufweg in gleichem Abstand, stehen nur die erste und die letzte in der Tabelle, dazwischen „alle 10 Min.“. Wechseln sich Fahrten in ungleichen Abständen ab (etwa nach 2, 5 und 3 Minuten), sind die Spalten, die sich wiederholen, eingerahmt, dazwischen steht „weiter alle 10 Min. bis“. Ein Klick darauf zeigt alle Fahrten. Wer die Tabelle liest, schaltet das mit dem Knopf „Alle Fahrten einzeln“ in der Kopfleiste um (auf schmalen Bildschirmen unter „Mehr“); die Wahl gilt für alle Tabellen.',
            ],
            [
              'Flügelungen vermuten',
              'Zwei Fahrten derselben Linie, die an gemeinsamen Halten dieselben Zeiten haben oder von denen eine an einem Halt der anderen zur selben Minute beginnt oder endet, sind als Flügelzug markiert. Jede behält ihre Spalte – außer ein Zugteil steht in der Tabelle nur auf dem gemeinsamen Abschnitt: Dann entfällt seine Spalte, und die andere Fahrt nennt ihn im Hinweis („Ab Neumünster vereint mit dem Zugteil aus Kiel Hbf“).',
            ],
            [
              'Zugnummern',
              '„zeigen“ oder „nicht zeigen“ für die Zeile der Zugnummern im Tabellenkopf. „nach Verkehrsmittel“ zeigt sie nur bei der Eisenbahn.',
            ],
            ['Führende Nullen der Zugnummern weglassen', 'Angehakt (Vorgabe) steht „510“ statt „000510“. Ohne Haken stehen die Nummern wie im Fahrplan.'],
            [
              'Gattungen',
              '„zeigen“ oder „nicht zeigen“ für die Zeile der Zuggattungen (ICE, IC, RE …) im Tabellenkopf. „nach Verkehrsmittel“ zeigt sie nur in Tabellen mit Fernverkehr.',
            ],
          ]}
        />

        <H2 k="linien" />
        <p>
          Bestimmt, welche Fahrten als Spalten in die Tabelle kommen. Es gibt zwei Arten der Wahl; der Wechsel zwischen ihnen ersetzt die bisherige Wahl.
        </p>
        <h3>Bestimmte Linien</h3>
        <Liste
          zeilen={[
            ['Gewählte Linien (Signets)', 'Nur Fahrten dieser Linien kommen in die Tabelle. × nimmt eine Linie heraus.'],
            [
              '„nur wo schneller“ (Haken an der Linie)',
              'Die Fahrten dieser Linie erscheinen nur in den Abschnitten, in denen kein anderer Zug der Tabelle schneller ist. Gedacht für langsame Linien in einer Streckentabelle.',
            ],
            [
              'Toleranz in Minuten',
              'Gehört zu „nur wo schneller“: So viel früher darf ein anderer Zug abfahren und so viel später ankommen und gilt doch als gleich schnell.',
            ],
            [
              'Linien an den Halten der Vorlage',
              'Vorschläge: Linien, die Halte der Tabelle bedienen. Zuerst stehen die Verkehrsmittel der schon gewählten Linien, darin die Linie mit den meisten Fahrten über mindestens zwei Halte der Tabelle (die Zahl steht im Tooltip); Linien ohne solche Fahrten stehen am Schluss. Ein Klick nimmt die Linie dazu.',
            ],
            [
              'Linien neu zuordnen',
              'Erscheint mit der Warnung „gewählte Routen gibt es im Fahrplan nicht mehr“, typisch nach einem Fahrplanwechsel. Ersetzt die verschwundenen Linien durch die gleichnamigen an den Halten der Tabelle.',
            ],
          ]}
        />
        <h3>Nach Liniennamen</h3>
        <Liste
          zeilen={[
            ['nur diese Linien / alle außer diesen', 'Ob die Namensliste ein- oder ausschließt.'],
            ['Liniennamen, mit Komma getrennt', 'Die Namen, auf die der Filter wirkt, etwa „S1, S11“.'],
            ['Immer ausschließen', 'Namen, die nie in die Tabelle kommen, etwa „SEV“.'],
            [
              'Nur diese Verkehrsmittel',
              'Schränkt zusätzlich auf Verkehrsmittel ein (Fernverkehr, Regionalverkehr, S-Bahn, U-Bahn/Stadtbahn, Straßenbahn, Bus …); nichts gewählt heißt alle.',
            ],
          ]}
        />
        <p>
          In beiden Fällen kommen nur Linien in die Tabelle, die mindestens einen Halt der Tabelle bedienen. Der Namensfilter folgt dem Fahrplan von selbst:
          Eine neue Linie gleichen Namens ist sofort dabei. Bestimmte Linien bleiben, wie sie gewählt wurden.
        </p>

        <H2 k="signets" />
        <p>Welche Liniensignets in der Titelleiste der Tabelle und in den Listen stehen.</p>
        <Liste
          zeilen={[
            [
              'die der Linien',
              'Vorgabe: Eine Linientabelle zeigt das Signet ihrer Linie, eine Gesamttabelle die Signets aller ihrer Linien.',
            ],
            [
              'eigene Auswahl',
              'Nur die gewählten Signets, in der gewählten Reihenfolge. ← → ordnet, × entfernt, „Weitere Linien“ nimmt dazu.',
            ],
            [
              'Hauptlinie',
              'Markiert ein gewähltes Signet als Hauptlinie der Tabelle. Sobald es Hauptlinien gibt, stehen die Signets der übrigen Linien kleiner. Bei genau einer Hauptlinie nennt die Zeile „Linie“ im Tabellenkopf nur die abweichenden Linien; die Fahrten der Hauptlinie tragen dort den Info-Kreis statt des Signets.',
            ],
          ]}
        />
        <p>
          Die Legende der Tabelle nennt weiterhin alle Linien, die fahren. Wird eine Linie unter „Linien“ abgewählt, geht auch ihr Signet.
        </p>

        <H2 k="zeilen" />
        <p>Die Zeilen der Tabelle stehen in Abschnitten. Ein Abschnitt ist ein Stück der Haltfolge, etwa ein Streckenast.</p>
        <h3>Abschnitt</h3>
        <Liste
          zeilen={[
            ['Name', 'Bezeichnung des Abschnitts im Editor; in der Tabelle steht sie nicht.'],
            ['Einrückung (0–3)', 'Rückt die Haltenamen des Abschnitts in der Tabelle ein, etwa für einen abzweigenden Ast.'],
            ['↑ ↓', 'Verschiebt den ganzen Abschnitt.'],
            ['Mit nächstem verbinden', 'Hängt die Zeilen des folgenden Abschnitts an diesen an.'],
            ['Abschnitt löschen', 'Löscht den Abschnitt samt Zeilen.'],
            ['+ Abschnitt', 'Legt unten einen leeren Abschnitt an.'],
          ]}
        />
        <h3>Halte hinzufügen</h3>
        <Liste
          zeilen={[
            [
              'Halt suchen und hinzufügen',
              'Hängt den Treffer als neue Zeile ans Ende des Abschnitts. Ein Treffer steht für den ganzen Bahnhof; bei mehreren Steigen gibt es zusätzlich jeden Steig einzeln.',
            ],
            [
              '+ zwischen den Zeilen („Hier einfügen“)',
              'Merkt die Stelle: Der nächste gesuchte Halt landet dort statt am Ende, weitere folgen dahinter.',
            ],
            [
              'Halte einer vorhandenen Tabelle übernehmen',
              'Wählt eine Tabelle und daraus ein zusammenhängendes Stück („von“ – „bis“), auf Wunsch in umgekehrter Reihenfolge, und fügt es als Zeilen ein.',
            ],
          ]}
        />
        <p>Derselbe Halt darf mehrmals stehen, etwa bei Schleifen und Stichfahrten.</p>
        <h3>Zeile</h3>
        <Liste
          zeilen={[
            [
              'Griff ⠿',
              'Ziehen verschiebt die Zeile, auch in einen anderen Abschnitt. Mit den Pfeiltasten auf dem Griff geht es ebenso; Esc bricht das Ziehen ab. Markierte Zeilen wandern gemeinsam.',
            ],
            ['↑ ↓', 'Verschiebt um eine Zeile.'],
            [
              'Markieren (Kästchen)',
              'Klick markiert die Zeile, Umschalt-Klick den Bereich bis hierher. Für markierte Zeilen erscheint oben eine Leiste (siehe unten).',
            ],
            [
              'Zeiten',
              <>
                <strong>eine Zeile:</strong> der Halt steht in einer Zeile mit einer Zeit je Fahrt. <strong>nur Ankunft</strong> / <strong>nur Abfahrt:</strong> die
                Zeile zeigt nur diese Zeit. <strong>An und Ab getrennt:</strong> zwei Zeilen für den Halt, oben Ankunft, unten Abfahrt – für Halte mit längerem
                Aufenthalt.
              </>,
            ],
            ['Linie', 'Zieht eine Trennlinie unter dieser Zeile.'],
            [
              'A, B, …',
              <>
                Siehe <a href="#bedienungsgruppen">Bedienungsgruppen</a>.
              </>,
            ],
            [
              <>
                × (<T>Entf</T>)
              </>,
              'Löscht die Zeile ohne Rückfrage. An ihrer Stelle bleibt ein Hinweis mit „Rückgängig“, solange nichts weiter geändert wird.',
            ],
          ]}
        />
        <p>Unter ⋮ je Zeile:</p>
        <Liste
          zeilen={[
            ['Name in der Tabelle', 'Ersetzt den Namen aus dem Fahrplan in der Haltespalte. Leer heißt: Name aus dem Fahrplan.'],
            [
              'Grundsteig',
              'Steht an der Zeile. Hält eine Fahrt an einem anderen Steig, steht der an ihrer Zeit. „keiner“ heißt: keine Steigangabe an der Zeile.',
            ],
            [
              'Halte dieser Zeile',
              'Eine Zeile kann mehrere Halte zusammenfassen: mehrere Steige oder benachbarte Bahnhöfe, die als ein Halt gelten sollen. × nimmt einen heraus, die Suche nimmt einen dazu. Eine Fahrt steht in der Zeile, wenn sie an einem dieser Halte hält.',
            ],
            [
              'zählt für die Reihenfolge der Spalten',
              'Die Spalten sind nach den Zeiten geordnet. Ohne den Haken bleibt diese Zeile dabei außer Acht – sinnvoll für Halte, an denen die Reihenfolge der Züge täuscht, etwa auf einem Ast.',
            ],
            ['Halt darunter einfügen', 'Wie das + unter der Zeile.'],
            [
              <>
                Duplizieren (<T>Strg+D</T>)
              </>,
              'Setzt eine Kopie der Zeile darunter.',
            ],
            ['Halt ersetzen', 'Tauscht den Halt der Zeile gegen einen gesuchten; die Einstellungen der Zeile bleiben.'],
            ['Abschnitt hier teilen', 'Macht aus dieser und den folgenden Zeilen einen neuen Abschnitt.'],
          ]}
        />
        <p>
          Tasten in einer Zeile: <T>Alt+↑</T> und <T>Alt+↓</T> verschieben, <T>Strg+D</T> dupliziert, <T>Entf</T> löscht.
        </p>
        <p>
          Zeilen, die keinen Halt nennen, sondern eine Eigenschaft der Fahrt (Zugnummer, Zuggattung, Zugname, Liniennummer, Verkehrstage, Fahrzeuge,
          Bemerkungen, „kommt von“, „weiter nach“), heißen im Editor <strong>Eigenschaftszeile</strong>. Sie lassen sich verschieben und löschen wie jede
          Zeile.
        </p>
        <h3>Leiste für markierte Zeilen</h3>
        <Liste
          zeilen={[
            ['Zeiten setzen …', 'Setzt die Zeiten-Einstellung aller markierten Zeilen.'],
            ['A, B, …', 'Schaltet die Bedienungsgruppe für alle markierten Zeilen weiter: nötig, Ausschluss (−), aus.'],
            ['Markierte löschen', 'Löscht alle markierten Zeilen; „Rückgängig“ am Hinweis holt sie zurück.'],
            ['Auswahl aufheben', 'Hebt die Markierung auf.'],
          ]}
        />

        <H3 k="bedienungsgruppen" />
        <p>Bedienungsgruppen entscheiden, welche Fahrten überhaupt eine Spalte bekommen.</p>
        <ul>
          <li>
            <strong>Ohne Gruppen</strong> erscheint jede Fahrt der gewählten Linien, die mindestens zwei Halte der Tabelle bedient.
          </li>
          <li>
            <strong>Mit Gruppen</strong> erscheint eine Fahrt, wenn sie alle Halte mindestens einer Gruppe bedient. Eine Zeile kann zu mehreren Gruppen
            gehören.
          </li>
        </ul>
        <p>
          Beispiel: Gruppe A an den Halten des Stammabschnitts lässt nur Fahrten zu, die den ganzen Stammabschnitt befahren; Kurzläufer, die nur zwei Randhalte
          berühren, fallen heraus. Eine zweite Gruppe B an den Halten eines Asts holt zusätzlich die Fahrten, die diesen Ast ganz befahren. Zur Wahl steht immer
          ein Buchstabe mehr, als schon verwendet ist.
        </p>
        <p>
          <strong>Ausschlussgruppen</strong> sind das Gegenstück: Ein zweiter Klick auf den Buchstaben macht aus „A“ ein „−A“, ein dritter schaltet die
          Gruppe wieder aus. Eine Fahrt, die in der Tabelle nur zwischen der ersten und der letzten Zeile einer Ausschlussgruppe hält, bekommt keine Spalte.
          Beispiel: „−A“ an Hamburg-Altona und Hamburg Hbf nimmt aus einer Tabelle Flensburg – Hamburg alle Züge heraus, die nur zwischen Altona und
          Hauptbahnhof unterwegs sind; die Halte dazwischen müssen nicht eigens markiert werden. „A“ und „−A“ sind verschiedene Gruppen und beeinflussen
          einander nicht.
        </p>

        <H2 k="anschluesse" />
        <p>
          Eine Anschlussleiste zeigt an einer Station der Tabelle, womit man dort ankommt oder weiterfährt: je Spalte die Zeiten der Anschlussfahrt an einigen
          weiteren Stationen, darüber ihr Liniensignet. In der Tabelle steht die Leiste kursiv und hinterlegt unmittelbar an der Station – der Zubringer über
          ihr, der Abbringer unter ihr.
        </p>
        <p>„Anschluss hinzufügen“ legt eine Leiste an der letzten Station an. Je Leiste:</p>
        <Liste
          zeilen={[
            [
              'Bezugsstation',
              'Die Station der Tabelle, an der umgestiegen wird. Wird ihre Zeile gelöscht, bleibt die Leiste mit dem Hinweis „Ohne Bezugsstation“ stehen, bis eine andere gewählt ist; die Tabelle zeigt sie so lange nicht.',
            ],
            ['Richtung', 'Zubringer (kommt hier an) oder Abbringer (fährt hier ab).'],
            ['Übergangszeit', 'So viele Minuten müssen mindestens zwischen Ankunft und Abfahrt liegen (0 bis 30, Vorgabe 3).'],
            [
              'Anschluss an anderer Station',
              'Wenn der Anschluss nicht an der Bezugsstation selbst fährt, sondern einen Fußweg entfernt (Ankunft Durlach Bahnhof, Anschluss ab Auer Straße). Die Station steht dann als eigene Zeile in der Leiste, neben der Bezugsstation. Die Übergangszeit muss den Weg einschließen.',
            ],
            [
              'Linien des Anschlusses',
              'Ein eigener Filter je Leiste, unabhängig von den Linien der Tabelle: bestimmte Linien aus der Suche oder Liniennamen mit „nur diese“ oder „alle außer diesen“, Ausschlüssen und Verkehrsmitteln.',
            ],
            [
              'Halte der Leiste',
              'Die Stationen, die die Leiste zeigt, in Fahrtrichtung des Anschlusses; höchstens 12. Ohne Halt zeigt die Tabelle die Leiste nicht. „＋“ an einem Halt nimmt eine weitere Station dazu: Die Zeile zeigt dann, wer an einer von ihnen hält – etwa wenn Stadtbahn und Bus desselben Platzes im Fahrplan getrennte Haltestellen haben. Sie heißt nach der ersten Station.',
            ],
            ['Pfeile neben dem Titel', 'Ordnen Leisten, die an derselben Stelle stehen.'],
          ]}
        />

        <H2 k="grenzen" />
        <ul>
          <li>Eine Tabelle hat höchstens 400 Zeilen in 40 Abschnitten.</li>
          <li>Eine Tabelle hat höchstens 8 Anschlussleisten mit je höchstens 12 Halten.</li>
          <li>Der Text einer Vorlage (JSON) darf höchstens 256 KiB groß sein.</li>
        </ul>

        <H2 k="verwaltung" />
        <p>
          Die Verwaltung bearbeitet mit demselben Editor die Tabellen des Kursbuchs selbst. Was dort anders ist als bei eigenen Tabellen:
        </p>
        <ul>
          <li>„Speichern“ wirkt sofort für alle: Die Tabelle ist für Fahrgäste gleich in der neuen Fassung da. „Löschen“ nimmt sie ebenso sofort weg.</li>
          <li>
            „Gehört zu“ bestimmt, wo die Tabelle steht: Linientabellen bei ihrer Linie, Familien und Strecken auf der Seite „Mehrere Linien in einer Tabelle“.
            Verkehrsmittel und Unternehmen bestimmen, worunter sie einsortiert ist. Wird die Linienbezeichnung von Hand geändert, ordnet der Server die Tabelle
            beim Speichern neu einer Linie zu.
          </li>
          <li>
            Gespeicherte Vorlagen gelten als <strong>bearbeitet</strong>: Der Import und „Neu erzeugen“ überschreiben sie nicht mehr, außer dort wird
            ausdrücklich „auch bearbeitete überschreiben“ gewählt.
          </li>
          <li>Welche Fahrt welche Gattung trägt, bestimmen die Regeln der Verwaltung.</li>
        </ul>
        <h3>Vorlagenliste</h3>
        <Liste
          zeilen={[
            ['✎', 'Öffnet die Vorlage im Editor.'],
            ['Neue Vorlage', 'Legt eine leere an; als Kopie einer vorhandenen über „Speichern unter …“ im Editor.'],
            ['Fehlende erzeugen', 'Legt für Linien ohne Vorlage die erzeugte Fassung an. Vorhandenes bleibt.'],
            [
              'Neu erzeugen …',
              'Überschreibt die gewählten Vorlagen mit der erzeugten Fassung. Bearbeitete bleiben stehen, außer „auch bearbeitete überschreiben“ ist gewählt.',
            ],
            [
              'Ausblenden / Einblenden',
              'Nimmt die Tabelle aus Listen, Suche und Aufruf, ohne sie zu löschen; wirkt immer samt Gegenrichtung.',
            ],
            [
              'Löschen',
              'Entfernt die Vorlagen; die Tabellen verschwinden für Fahrgäste sofort. „Fehlende erzeugen“ holt die erzeugte Fassung zurück, nicht die Bearbeitung.',
            ],
            ['Filter „nur bearbeitete“', 'Zeigt die Vorlagen, die der Import nicht überschreibt.'],
            ['Filter „nur verwaiste“', 'Zeigt erzeugte Vorlagen, deren Linie es in den Fahrplandaten nicht mehr gibt.'],
          ]}
        />
      </main>
    </>
  );
}
