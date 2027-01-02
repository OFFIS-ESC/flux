// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ersatz für „mqtt“: Der Client bleibt getrennt.
import { Ereignisse, gesperrt } from "./ereignisse";

class Client extends Ereignisse {
  connected = false;
  subscribe(): void {}
  unsubscribe(): void {}
  publish(...werte: unknown[]): void {
    const fertig = werte.at(-1);
    if (typeof fertig === "function") setTimeout(() => fertig(gesperrt()));
  }
  end(): this {
    return this;
  }
}

export const connect = () => new Client();
export default { connect };
