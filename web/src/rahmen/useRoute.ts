// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
// Minimaler Hash-Router: liest window.location.hash und aktualisiert bei
// Änderung. Routen sind einfache Strings wie "", "status", "settings".

import { useEffect, useState } from "react";
import { darfVerlassen } from "../ui/entwurf";

// Aktuelle Seite und Funktion zum Wechseln.
export function useRoute(): [string, (r: string) => void] {
  const [route, setRoute] = useState<string>(() => window.location.hash.replace(/^#\/?/, "") || "");

  useEffect(() => {
    let alt = window.location.hash;
    const onHash = () => {
      // Offener Entwurf: Bleibt der Nutzer, die alte Adresse wiederherstellen.
      if (window.location.hash !== alt && !darfVerlassen()) {
        window.history.replaceState(null, "", alt || "#/");
        return;
      }
      alt = window.location.hash;
      setRoute(alt.replace(/^#\/?/, "") || "");
    };

    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const navigate = (r: string) => {
    window.location.hash = r ? `/${r}` : "/";
  };

  return [route, navigate];
}
