// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ladestand des Elektroautos, gleich auf der Seite „Elektroauto“ und in der Kachel.

export interface FahrzeugKurz {
  ok: boolean;
  soc?: number | null;
  rangeKm?: number | null;
  limitSoc?: number | null;
}

interface Ladepunkt {
  vehicleSoc?: number;
  vehicleRange?: number;
  limitSoc?: number;
}

// evcc meldet 0 %, wenn es den Ladestand nicht kennt, auch bei angestecktem Auto. Dann gilt der Wert des Fahrzeugs. Das
// geht nur bei genau einer Wallbox und einem Fahrzeug, sonst stünde womöglich der Stand eines anderen Autos da.
export function ladestand(
  d: Ladepunkt | undefined,
  wallboxen: number,
  fahrzeuge: FahrzeugKurz[],
): { soc: number | null; reichweite: number | null; ziel: number | null; vomAuto: boolean } {
  const fz = wallboxen === 1 && fahrzeuge.length === 1 && fahrzeuge[0].ok ? fahrzeuge[0] : null;
  const vonEvcc = d?.vehicleSoc != null && d.vehicleSoc > 0;
  const vomAuto = !vonEvcc && fz?.soc != null;
  const ziel = d?.limitSoc || (vomAuto ? fz!.limitSoc : null);
  return {
    soc: vomAuto ? fz!.soc! : vonEvcc ? d!.vehicleSoc! : null,
    reichweite: (vomAuto ? fz!.rangeKm : d?.vehicleRange) ?? null,
    ziel: ziel && ziel > 0 ? ziel : null,
    vomAuto,
  };
}
