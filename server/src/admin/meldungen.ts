import type { AdminMeldung } from '@kursbuch/shared';

export interface Meldungen {
  melde(text: string): void;
  /** Neueste zuerst. */
  liste(): AdminMeldung[];
}

/** Hält die jüngsten Meldungen des Servers für die Verwaltung und gibt sie weiterhin aus. */
export function erstelleMeldungen(o: { hoechstens?: number; jetzt?: () => number; ausgabe?: (t: string) => void } = {}): Meldungen {
  const hoechstens = o.hoechstens ?? 200;
  const jetzt = o.jetzt ?? Date.now;
  const ausgabe = o.ausgabe ?? console.log;
  const puffer: AdminMeldung[] = [];

  return {
    melde(text) {
      ausgabe(text);
      puffer.unshift({ zeit: new Date(jetzt()).toISOString(), text });
      if (puffer.length > hoechstens) puffer.pop();
    },
    liste: () => [...puffer],
  };
}
