// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ersatz für „node:net“: Verbindungen zu Geräten schlagen fehl.
import { Ereignisse, gesperrt } from "./ereignisse";

export class Socket extends Ereignisse {
  connect(): this {
    setTimeout(() => this.emit("error", gesperrt()));
    return this;
  }
  setTimeout(): this {
    return this;
  }
  destroy(): void {}
  end(): void {}
}

export const createConnection = () => new Socket().connect();
export const createServer = () =>
  Object.assign(new Ereignisse(), {
    listen() {
      return this;
    },
    close: () => {},
  });
export default { Socket, createConnection, connect: createConnection, createServer };
