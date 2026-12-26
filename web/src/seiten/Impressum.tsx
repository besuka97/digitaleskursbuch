import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ladeImpressum } from '../api';
import { Kopf } from '../komponenten/Kopf';
import { useSeitentitel } from '../seitentitel';
import stil from './Lizenzen.module.css';

/**
 * Wer die Seite betreibt und was mit Daten geschieht. Das Impressum hinterlegt der Betreiber im Datenordner;
 * der Abschnitt zum Datenschutz beschreibt, was die Anwendung selbst tut.
 */
export function Impressum() {
  useSeitentitel('Impressum und Datenschutz');
  // undefined: wird geladen; null: keines hinterlegt
  const [impressum, setImpressum] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let aktuell = true;
    ladeImpressum().then(
      (text) => aktuell && setImpressum(text),
      () => aktuell && setImpressum(null),
    );
    return () => {
      aktuell = false;
    };
  }, []);

  return (
    <>
      <Kopf />
      <main className={stil.inhalt}>
        <p className={stil.zurueck}>
          <Link to="/">← Startseite</Link>
        </p>
        <h1 className={stil.titel}>Impressum</h1>
        {impressum === null && <p>Für diese Seite ist kein Impressum hinterlegt.</p>}
        {impressum && <p className={stil.frei}>{impressum}</p>}

        <h2 className={stil.titel}>Datenschutz</h2>
        <p>
          Dieses Kursbuch kommt ohne Benutzerkonten, ohne Werbung und ohne Auswertung des Nutzungsverhaltens aus. Über Besucherinnen und Besucher
          speichert der Server nur das Zugriffsprotokoll, das unter „Verbindungsdaten“ beschrieben ist.
        </p>
        <h3>Eigene Tabellen</h3>
        <p>
          Eigene Tabellen liegen ausschließlich im Speicher Ihres Browsers auf Ihrem Gerät. Der Server speichert sie nicht. Damit die Fahrzeiten
          erscheinen, schickt der Browser die Zusammenstellung (Halte und Linien) an den Server; der berechnet daraus die Tabelle und verwirft die
          Anfrage danach. Wer den Browserspeicher löscht, löscht auch die eigenen Tabellen; sichern lassen sie sich über die JSON-Ansicht.
        </p>
        <h3>Einstellungen</h3>
        <p>
          Schriftgröße, eingeklappte Bereiche und ähnliche Einstellungen merkt sich ebenfalls nur der Browser. Cookies setzt die Seite für
          Besucher nicht; nur die Anmeldung an der Verwaltung verwendet eines.
        </p>
        <h3>Karte</h3>
        <p>
          Die Seite „Karte“ lädt ihr Kartenbild von OpenFreeMap (tiles.openfreemap.org). Dabei erfährt dieser Dienst die IP-Adresse des
          abrufenden Geräts und den betrachteten Ausschnitt. Wer die Karte nicht öffnet, löst keinen solchen Abruf aus.
        </p>
        <h3>Verbindungsdaten</h3>
        <p>
          Wie bei jedem Abruf einer Internetseite erfährt der Server die IP-Adresse des abrufenden Geräts. Der Webserver schreibt jeden Abruf in
          ein Zugriffsprotokoll: IP-Adresse, Zeitpunkt, abgerufene Adresse, Ergebnis und Größe der Antwort, die Seite, von der der Abruf kam,
          und die Kennung des Browsers. Das Protokoll dient dazu, Störungen und Missbrauch zu erkennen und den Betrieb zu sichern (berechtigtes
          Interesse, Art. 6 Abs. 1 Buchst. f DSGVO). Es wird nicht mit anderen Daten zusammengeführt, nicht zur Auswertung des
          Nutzungsverhaltens verwendet und nach 14 Tagen gelöscht.
        </p>
        <p>
          Die Anwendung selbst führt kein weiteres Protokoll; sie hält die IP-Adresse nur kurz im Arbeitsspeicher, um gleichzeitige Berechnungen
          zu begrenzen. Schriften und alle anderen Bestandteile der Seite kommen von diesem Server, es werden keine Inhalte von Dritten
          nachgeladen.
        </p>
        <h3>Fehler melden</h3>
        <p>
          „Fehler melden“ öffnet eine E-Mail in Ihrem eigenen Mailprogramm; die Seite selbst verschickt nichts. Was Sie schreiben, und Ihre
          E-Mail-Adresse, erhält der Betreiber erst, wenn Sie die E-Mail absenden. Sie wird nur zur Bearbeitung des Hinweises verwendet.
        </p>
      </main>
    </>
  );
}
