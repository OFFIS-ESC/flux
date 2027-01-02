// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ersatz für „node:dgram“: Nachrichten im Heimnetz verschwinden.
import { Ereignisse } from "./ereignisse";

export class Socket extends Ereignisse {
  bind(): this {
    return this;
  }
  send(): void {}
  close(): void {}
  setBroadcast(): void {}
  addMembership(): void {}
}

export const createSocket = () => new Socket();
export default { Socket, createSocket };
