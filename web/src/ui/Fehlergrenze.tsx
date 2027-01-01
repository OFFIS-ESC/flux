// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
// Fängt Fehler beim Zeichnen einer Seite ab. Ohne sie würde ein Fehler auf einer
// Seite die gesamte Oberfläche samt Menü leeren.

import { Component, type ReactNode } from "react";

export class Fehlergrenze extends Component<{ children: ReactNode }, { fehler: string | null }> {
  state = { fehler: null as string | null };
  static getDerivedStateFromError(e: unknown) {
    return { fehler: e instanceof Error ? e.message : String(e) };
  }
  componentDidCatch(e: unknown) {
    console.error("Seite konnte nicht angezeigt werden:", e);
    window.dispatchEvent(new CustomEvent("fluxseitenfehler", { detail: e }));
  }
  render() {
    if (this.state.fehler == null) return this.props.children;
    return (
      <div className="ui-seite">
        <section className="ui-karte">
          <h2 className="ui-karte-titel">Diese Seite kann gerade nicht angezeigt werden</h2>
          <p>
            Steuerung und Aufzeichnung laufen auf dem Server weiter. Das Menü und alle anderen Seiten funktionieren.
          </p>
          <p className="ui-neben">Meldung: {this.state.fehler}</p>
          <button type="button" className="ui-btn" onClick={() => this.setState({ fehler: null })}>
            Erneut versuchen
          </button>
        </section>
      </div>
    );
  }
}
