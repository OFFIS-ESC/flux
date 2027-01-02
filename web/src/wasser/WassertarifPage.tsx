// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Wassertarif“: Preise für Trinkwasser und Abwasser je Zeitraum.

import { ZaehlerKarten } from "../strom/ZaehlerKarten";
import { zahlText } from "../ui/chartUtils";
import { giltAm } from "../ui/KostenZeitraum";
import { useTarif, type Block } from "../strom/tarifBearbeiten";
import { Karte, Kennzahl, Kennzahlen, Seite } from "../ui/Bausteine";
import { Formular } from "../ui/Formular";

const BLOECKE: readonly Block[] = ["wasser"];

export function WassertarifPage() {
  const tarif = useTarif("Wassertarif & Zähler", BLOECKE);
  if (!tarif.bereit) return tarif.laden;
  const { zeiten, heute, zeitraum, zahl } = tarif;
  const jetzt = giltAm(zeiten.wasser, heute)!.werte;
  return (
    <Seite
      titel="Wassertarif & Zähler"
      info={
        <>
          <p>
            Mit diesen Preisen berechnet FLUX die Kosten auf der Seite <a href="#/wasserverbrauch">Wasserverbrauch</a>.
          </p>
          <p>
            Die Preise gelten je Zeitraum. Einen neuen Preis kannst du schon vorher eintragen, FLUX rechnet ab dem
            Stichtag damit.
          </p>
        </>
      }
    >
      <Kennzahlen>
        <Kennzahl
          label="Wasserpreis jetzt"
          wert={zahlText((jetzt.wasserFrischEuroM3 ?? 0) + (jetzt.wasserAbwasserEuroM3 ?? 0), 2)}
          einheit="€/m³"
          neben="Frisch- und Abwasser"
        />
        <Kennzahl label="Grundpreis jetzt" wert={zahlText(jetzt.wasserGrundpreisMonat ?? 0, 2)} einheit="€ im Monat" />
      </Kennzahlen>
      <ZaehlerKarten arten={["wasser"]} />
      <Karte titel="Preise">
        {zeitraum("wasser")}
        <Formular>
          {zahl("wasser", "wasserFrischEuroM3", "Frischwasser", "€/m³")}
          {zahl("wasser", "wasserAbwasserEuroM3", "Abwasser", "€/m³")}
          {zahl("wasser", "wasserGrundpreisMonat", "Grundpreis", "€ im Monat")}
        </Formular>
      </Karte>
      {tarif.leiste}
    </Seite>
  );
}
