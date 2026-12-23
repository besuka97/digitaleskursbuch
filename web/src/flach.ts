import { useEffect } from 'react';

/** Handy im Querformat: wenig Höhe, Bedienung mit dem Finger. */
const ABFRAGE = '(orientation: landscape) and (pointer: coarse) and (max-height: 34rem)';

/**
 * Tabellenseite auf dem Handy im Querformat: Die Kopfleiste gehört dort zur Seite und lässt sich wegschieben.
 * Erst dieses Verschieben der ganzen Seite erlaubt es dem Browser, seine Adressleiste einzuklappen; eine Tabelle,
 * die nur in sich läuft, hält sie fest. Solange die Kopfleiste zu sehen ist, läuft die Tabelle deshalb senkrecht
 * nicht in sich (`data-tabelle-vorlauf`), und der Finger schiebt die Seite. Die Regeln dazu stehen in den
 * Stilen der Seite und der Tabelle unter `html[data-tabelle-flach]`.
 */
export function useFlacheTabelle(leiste: HTMLElement | null): void {
  useEffect(() => {
    if (!leiste || typeof window.matchMedia !== 'function') return;
    const abfrage = window.matchMedia(ABFRAGE);
    const wurzel = document.documentElement;
    const raeume = () => {
      delete wurzel.dataset.tabelleFlach;
      delete wurzel.dataset.tabelleVorlauf;
      wurzel.style.removeProperty('--leiste-hoehe');
    };
    const stelle = () => {
      if (!abfrage.matches) return raeume();
      const hoehe = leiste.offsetHeight;
      wurzel.dataset.tabelleFlach = '';
      wurzel.style.setProperty('--leiste-hoehe', `${hoehe}px`);
      if (window.scrollY >= hoehe - 2) delete wurzel.dataset.tabelleVorlauf;
      else wurzel.dataset.tabelleVorlauf = '';
    };
    stelle();
    abfrage.addEventListener('change', stelle);
    window.addEventListener('scroll', stelle, { passive: true });
    window.addEventListener('resize', stelle);
    return () => {
      abfrage.removeEventListener('change', stelle);
      window.removeEventListener('scroll', stelle);
      window.removeEventListener('resize', stelle);
      raeume();
    };
  }, [leiste]);
}
