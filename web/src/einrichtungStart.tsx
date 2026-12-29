// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { darfSeite } from "./rechte";

// Von anderen Seiten direkt zur Vorschau der Liveansicht in den Ersten Schritten.
let ansicht = false, weiter = false;
export const nimmAnsicht = (): boolean => { const x = ansicht; ansicht = false; return x; };
export const AnsichtLink = () => (darfSeite("einrichtung") ? <p>Wie das Bild mit anderen Heizungen aussieht, probierst du in den <a href="#/einrichtung" onClick={() => { ansicht = true; }}>Ersten Schritten</a> bei „Heizung“ aus.</p> : null);
// Nach den Ersten Schritten geht es unter „Gebäude & Anlagen“ dort weiter, wo noch etwas fehlt.
export const merkeWeiter = (): void => { weiter = true; };
export const nimmWeiter = (): boolean => { const x = weiter; weiter = false; return x; };
