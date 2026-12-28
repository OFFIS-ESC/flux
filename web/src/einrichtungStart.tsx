// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { darfSeite } from "./rechte";

// Von anderen Seiten direkt zum Schritt „Liveansicht“ der Einrichtung.
let ansicht = false;
export const nimmAnsicht = (): boolean => { const x = ansicht; ansicht = false; return x; };
export const AnsichtLink = () => (darfSeite("einrichtung") ? <p>Wie das Bild mit anderen Heizungen aussieht, probierst du in der <a href="#/einrichtung" onClick={() => { ansicht = true; }}>Einrichtung</a> im Schritt „Liveansicht“ aus.</p> : null);
