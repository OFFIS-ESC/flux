// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wasserzähler auswerten.

import * as db from "../db.js";
import { viertelstundenEnde } from "./viertelstunden.js";

// Letzter bekannter Wasserzählerstand (m³), im Speicher gehalten; beim ersten
// Wert wird nur initialisiert (kein Verbrauch gebucht).
let lastWasserStand: number | null = null;

// Zuletzt IN DIE DB GESCHRIEBENER Stand (m³). Dient dazu, den Zählerstand nur
// dann zu persistieren, wenn er sich tatsächlich geändert hat – sonst entstünde
// bei jedem Poll (z. B. alle paar Sekunden) ein neuer Datensatz, obwohl sich der
// Stand über lange Zeit nicht bewegt. Wird beim Start aus der DB vorbelegt,
// damit nach einem Neustart kein unnötiger Duplikat-Stand geschrieben wird.
let lastGespeicherterWasserStand: number | null = (() => {
  const r = db.getLetzterWasserStand();
  return r ? r.stand : null;
})();

// Verarbeitet einen neuen Zählerstand: Differenz zum letzten Stand als Liter in
// die aktuelle Viertelstunde buchen und den Stand protokollieren. `laufend` ist derselbe Stand,
// über Zählerwechsel hinweg weitergezählt (zaehler.ts).
export function verarbeiteWasserstand(standM3: number, laufend = standM3): void {
  // Zählerstand nur speichern, wenn er sich gegenüber dem zuletzt gespeicherten
  // Wert geändert hat. Der Wasserzähler bewegt sich nur bei tatsächlichem
  // Verbrauch; ein unveränderter Stand muss nicht bei jedem Poll erneut in die
  // Zeitreihe geschrieben werden (das würde die Tabelle unnötig aufblähen).
  if (lastGespeicherterWasserStand == null || standM3 !== lastGespeicherterWasserStand) {
    const nowIso = new Date().toISOString();
    db.saveWasserStand(nowIso, standM3);
    lastGespeicherterWasserStand = standM3;
  }

  if (lastWasserStand == null) {
    lastWasserStand = laufend;
    return;
  }
  const deltaM3 = laufend - lastWasserStand;
  lastWasserStand = laufend;
  // Nur plausible positive Differenzen buchen (Zählerrücksprung/Fehler ignorieren).
  if (deltaM3 <= 0 || deltaM3 > 5) return; // >5 m³ in einem Intervall = unplausibel
  const liter = deltaM3 * 1000;
  entnahmeLiter = (wasserLaeuft() ? entnahmeLiter : 0) + liter;
  letzterZuwachs = Date.now();
  const slotEnd = viertelstundenEnde(new Date());
  db.addWasserViertelstunde(slotEnd, liter);
  // Live-Wasserverbrauch des aktuellen Viertelstunden-Slots mitführen (für die
  // Automatisierungs-Metrik "wasserverbrauch", z.B. Leckageüberwachung im
  // Urlaub). Bei Slotwechsel auf den neuen Zuwachs zurücksetzen.
  if (slotEnd !== wasserSlotKey) {
    wasserSlotKey = slotEnd;
    wasserSlotLiter = 0;
  }
  wasserSlotLiter += liter;
}

// Läuft gerade Wasser? Ja, wenn der Zähler in den letzten drei Minuten weitergezählt hat.
let letzterZuwachs = 0,
  entnahmeLiter = 0;

// Ist der Wasserzähler in den letzten drei Minuten gestiegen?
export const wasserLaeuft = (): boolean => Date.now() - letzterZuwachs < 180_000;

// Letzter Zuwachs und die Liter der laufenden Entnahme.
export const letzteEntnahme = (): { zuletztMs: number; liter: number } => ({
  zuletztMs: letzterZuwachs,
  liter: entnahmeLiter,
});

// Liter im aktuell laufenden Viertelstunden-Slot (Live-Wasserverbrauch).
let wasserSlotLiter = 0;
let wasserSlotKey = "";

// Liter in der laufenden Viertelstunde.
export function getWasserSlotLiter(): number {
  // Bei Slotwechsel ohne neuen Zählerstand ist der alte Slotwert nicht mehr
  // aktuell -> 0 zurückgeben, sobald der Slot gewechselt hat.
  const nowSlot = viertelstundenEnde(new Date());
  if (nowSlot !== wasserSlotKey) return 0;
  return wasserSlotLiter;
}
