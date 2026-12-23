import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { lizenzAngabe, type Quellenangaben } from '@kursbuch/shared';
import { ladeQuellen } from '../api';
import { Hinweis } from '../komponenten/Hinweis';
import { Kopf } from '../komponenten/Kopf';
import { useSeitentitel } from '../seitentitel';
import stil from './Lizenzen.module.css';

/** Woher die Fahrplandaten stammen und unter welchen Lizenzen sie stehen. */
export function Lizenzen() {
  useSeitentitel('Datenquellen und Lizenzen');
  const [angaben, setAngaben] = useState<Quellenangaben | null>(null);
  const [fehler, setFehler] = useState(false);
  useEffect(() => {
    let aktuell = true;
    ladeQuellen().then(
      (a) => aktuell && setAngaben(a),
      () => aktuell && setFehler(true),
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
        <h1 className={stil.titel}>Datenquellen und Lizenzen</h1>
        {fehler ? (
          <Hinweis titel="Die Angaben konnten nicht geladen werden." />
        ) : (
          angaben && (
            <>
              {angaben.quellen.length === 0 ? (
                <p>Für diesen Bestand sind keine Quellen hinterlegt.</p>
              ) : (
                <>
                  <p>Dieses Kursbuch beruht auf offenen Daten der folgenden Herausgeber:</p>
                  <ul className={stil.quellen}>
                    {angaben.quellen.map((q) => {
                      const lizenz = lizenzAngabe(q);
                      return (
                        <li key={`${q.herausgeber}|${q.datensatz}`}>
                          <span className={stil.herausgeber}>{q.herausgeber}</span>
                          {q.datensatz && <span>{q.seite ? <a href={q.seite} rel="noreferrer">{q.datensatz}</a> : q.datensatz}</span>}
                          {!q.datensatz && q.seite && <a href={q.seite} rel="noreferrer">Quelle</a>}
                          <span>Lizenz: {lizenz.seite ? <a href={lizenz.seite} rel="license noreferrer">{lizenz.name}</a> : lizenz.name}</span>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
              {angaben.hinweise.map((h) => (
                <p key={h}>{h}</p>
              ))}
              <p>
                Die Daten wurden für dieses Kursbuch weiterverarbeitet: zu Tabellen zusammengestellt, Linien und Verkehrsmittel zugeordnet,
                mehrfach gelieferte Fahrten zusammengeführt. Die Herausgeber haben diese Darstellung nicht geprüft. Alle Angaben ohne Gewähr;
                verbindlich ist die Auskunft des jeweiligen Verkehrsunternehmens.
              </p>
            </>
          )
        )}
      </main>
    </>
  );
}
