// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ereignisse wie bei EventEmitter in Node.js, soweit FLUX sie braucht.
type Hoerer = (...werte: any[]) => void;

export class Ereignisse {
  #hoerer = new Map<string, Hoerer[]>();

  on(name: string, hoerer: Hoerer): this {
    this.#hoerer.set(name, [...(this.#hoerer.get(name) ?? []), hoerer]);
    return this;
  }

  once(name: string, hoerer: Hoerer): this {
    const einmal: Hoerer = (...werte) => {
      this.off(name, einmal);
      hoerer(...werte);
    };
    return this.on(name, einmal);
  }

  off(name: string, hoerer: Hoerer): this {
    this.#hoerer.set(
      name,
      (this.#hoerer.get(name) ?? []).filter((h) => h !== hoerer),
    );
    return this;
  }

  removeListener(name: string, hoerer: Hoerer): this {
    return this.off(name, hoerer);
  }

  removeAllListeners(name?: string): this {
    if (name) this.#hoerer.delete(name);
    else this.#hoerer.clear();
    return this;
  }

  emit(name: string, ...werte: unknown[]): boolean {
    const hoerer = this.#hoerer.get(name) ?? [];
    for (const h of hoerer) h(...werte);
    return hoerer.length > 0;
  }
}

// Fehler, den jeder Versuch bekommt, ein Gerät oder das Internet zu erreichen.
export const gesperrt = (): Error =>
  Object.assign(new Error("Im Demo-Modus gibt es keine Verbindung nach außen."), { code: "EDEMO" });
