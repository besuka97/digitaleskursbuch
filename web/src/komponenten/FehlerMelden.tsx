import { useEffect, useState, type MouseEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { ladeImpressum, ladeUebersicht } from '../api';

/**
 * Link „Fehler melden“: öffnet eine E-Mail an den Betreiber, in der die Seite schon steht – wer einen falschen Halt
 * oder eine fehlende Fahrt sieht, muss nicht beschreiben, wo. Die Adresse ist die erste im Impressum und wird erst
 * beim Klick von dort geholt: Sie steht in keiner Seite und keiner weiteren Antwort des Servers, wo sie jemand
 * einsammeln könnte. Ohne Adresse führt der Link zum Impressum; ohne Impressum erscheint er nicht.
 */
export function FehlerMelden({ className }: { className?: string }) {
  const navigiere = useNavigate();
  const [impressum, setImpressum] = useState(false);
  useEffect(() => {
    let aktuell = true;
    ladeUebersicht().then(
      (u) => aktuell && setImpressum(u.impressum),
      () => {},
    );
    return () => {
      aktuell = false;
    };
  }, []);
  if (!impressum) return null;
  const melde = async (e: MouseEvent) => {
    // Mit Strg oder Mitteltaste bleibt es der gewöhnliche Link zum Impressum.
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    // Titel und Adresse der Seite, wie sie beim Klick sind: Auswahl und Ansicht ändern beide.
    const betreff = `Fehler im Fahrplan: ${document.title}`;
    const text = `Seite: ${window.location.href}\n\nWas stimmt nicht?\n`;
    const adresse = /[^\s<>()"',;:]+@[^\s<>()"',;:]+\.[a-z]{2,}/i.exec((await ladeImpressum().catch(() => null)) ?? '')?.[0];
    if (adresse) window.location.href = `mailto:${adresse}?subject=${encodeURIComponent(betreff)}&body=${encodeURIComponent(text)}`;
    else navigiere('/impressum');
  };
  return (
    <Link className={className} to="/impressum" onClick={melde}>
      Fehler melden
    </Link>
  );
}
