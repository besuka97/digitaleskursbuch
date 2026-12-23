import { useEffect } from 'react';
import { useLocation, useNavigationType } from 'react-router';

// Scrollposition je Eintrag im Verlauf. Der Browser stellt sie nicht selbst wieder her, weil die Listen
// erst nach dem Seitenwechsel geladen werden und die Seite dann noch zu kurz ist.
const staende = new Map<string, number>();
/** So lange wartet die Rückkehr darauf, dass die Seite wieder lang genug ist. */
const GEDULD_MS = 3000;

function scrolle(y: number): void {
  try {
    window.scrollTo(0, y);
  } catch {
    // Umgebung ohne Scrollen (Tests)
  }
}

/** Merkt die Scrollposition jeder Seite und stellt sie beim Zurück- und Vorgehen wieder her; neue Seiten beginnen oben. */
export function useScrollMerker(): void {
  const ort = useLocation();
  const art = useNavigationType();

  useEffect(() => {
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
  }, []);

  useEffect(() => {
    const merke = () => {
      // Beim Wechsel der Seite schrumpft das Dokument, und der Browser meldet das Zurückrutschen nach oben mitunter,
      // bevor dieser Horcher abgemeldet ist (Firefox). Das gehört schon zum neuen Eintrag im Verlauf, nicht zu diesem.
      const jetzt = (window.history.state as { key?: string } | null)?.key;
      if (jetzt !== undefined && jetzt !== ort.key) return;
      staende.set(ort.key, window.scrollY);
    };
    window.addEventListener('scroll', merke, { passive: true });
    return () => window.removeEventListener('scroll', merke);
  }, [ort.key]);

  useEffect(() => {
    if (art === 'PUSH') {
      scrolle(0);
      return;
    }
    // Ersetzte Adressen (Suche, andere Verkehrstage) lassen die Seite stehen, wo sie ist.
    if (art !== 'POP') return;
    const ziel = staende.get(ort.key) ?? 0;
    if (ziel === 0) return;
    const bis = performance.now() + GEDULD_MS;
    let rahmen = 0;
    const versuche = () => {
      const hoechstens = document.documentElement.scrollHeight - window.innerHeight;
      if (hoechstens >= ziel || performance.now() > bis) {
        scrolle(Math.min(ziel, Math.max(0, hoechstens)));
        // Das eigene Scrollen soll den gemerkten Stand nicht verkürzen, falls die Seite noch wächst.
        staende.set(ort.key, ziel);
        return;
      }
      rahmen = requestAnimationFrame(versuche);
    };
    versuche();
    return () => cancelAnimationFrame(rahmen);
    // nur beim Wechsel des Verlaufseintrags
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ort.key]);
}
