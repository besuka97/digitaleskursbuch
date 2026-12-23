/** Die Reihe nimmt niemanden mehr auf. */
export class ReiheVoll extends Error {}
/** Der Anfragende hat aufgegeben, bevor er an der Reihe war: Es wurde nicht gerechnet. */
export class NichtMehrGefragt extends Error {}

export interface Anstellen {
  /** Kennzeichnet den Anfragenden (etwa seine Adresse), damit einer allein die Reihe nicht füllt. */
  wer?: string;
  /** Wartet der Anfragende noch auf das Ergebnis? Fehlt die Angabe, gilt ja. */
  wartetNoch?: () => boolean;
}

export interface Reihe {
  /**
   * Führt `tun` aus, sobald alle früher Angestellten fertig sind. Lehnt mit ReiheVoll ab, wenn schon zu viele
   * warten, und mit NichtMehrGefragt, wenn der Anfragende beim Drankommen nicht mehr wartet.
   */
  anstellen<T>(tun: () => T, o?: Anstellen): Promise<T>;
}

/**
 * Lässt aufwendige Rechnungen einzeln nacheinander laufen und gibt dazwischen die Ereignisschleife frei,
 * damit andere Anfragen an die Reihe kommen. `laenge` = wie viele höchstens warten dürfen,
 * `jeAnfragendem` = wie viele davon vom selben Anfragenden. Wer nicht mehr wartet, zählt nicht mit.
 */
export function erstelleReihe(o: { laenge: number; jeAnfragendem?: number }): Reihe {
  let ende: Promise<unknown> = Promise.resolve();
  const wartend = new Set<Anstellen>();
  return {
    anstellen<T>(tun: () => T, wie: Anstellen = {}): Promise<T> {
      const gueltig = [...wartend].filter((w) => w.wartetNoch?.() !== false);
      const eigene = wie.wer === undefined ? 0 : gueltig.filter((w) => w.wer === wie.wer).length;
      if (gueltig.length >= o.laenge || eigene >= (o.jeAnfragendem ?? o.laenge)) return Promise.reject(new ReiheVoll());
      wartend.add(wie);
      const ergebnis = ende.then(
        () =>
          new Promise<T>((fertig, gescheitert) => {
            setImmediate(() => {
              wartend.delete(wie);
              try {
                if (wie.wartetNoch?.() === false) throw new NichtMehrGefragt();
                fertig(tun());
              } catch (fehler) {
                gescheitert(fehler);
              }
            });
          }),
      );
      ende = ergebnis.catch(() => {});
      return ergebnis;
    },
  };
}
