import { Component, type ReactNode } from 'react';
import { Hinweis } from './Hinweis';
import { Kopf } from './Kopf';

interface Props {
  /** Pfad der Seite: Mit dem Wechsel auf eine andere Seite ist der Fehler vergessen. */
  ort: string;
  children: ReactNode;
}

/**
 * Fängt Fehler beim Zeichnen einer Seite: Statt einer leeren Seite steht da, was los ist, und ein Weg weiter. Das
 * trifft auch den Fall, dass nach einem neuen Stand der Anwendung ein nachgeladener Teil nicht mehr zu holen ist.
 */
export class Fehlergrenze extends Component<Props, { fehler: boolean; ort: string }> {
  state = { fehler: false, ort: this.props.ort };

  static getDerivedStateFromError() {
    return { fehler: true };
  }

  static getDerivedStateFromProps(props: Props, state: { fehler: boolean; ort: string }) {
    return props.ort === state.ort ? null : { fehler: false, ort: props.ort };
  }

  render() {
    if (!this.state.fehler) return this.props.children;
    return (
      <>
        <Kopf />
        <Hinweis titel="Diese Seite lässt sich gerade nicht anzeigen." zurStartseite>
          <p>
            <button type="button" onClick={() => window.location.reload()}>
              Seite neu laden
            </button>
          </p>
        </Hinweis>
      </>
    );
  }
}
