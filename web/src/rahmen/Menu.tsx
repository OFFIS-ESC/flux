// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seitliches Menü: Aufbau der Einträge, Anpassung durch den Nutzer und Anzeige.

import { useState, useEffect, type JSX } from "react";
import { OffisLogo } from "../ui/OffisLogo";
import { FluxLogo } from "../ui/FluxLogo";
import { useUpdate, useVersion } from "./useVersion";
import { BottomNav } from "./BottomNav";
import markeUrl from "../flux-marke.png";
import { darfSeite, useIch } from "./rechte";
import { meldeAb, oeffneProfil } from "../nutzer/ProfilPage";
import { useAusstattung } from "./haus";
import { SEITEN, type Ausstattung } from "./ausstattung";

// Menü-Knoten: ein Eintrag im Baum. Hat er `children`, ist er eine Gruppe,
// sonst eine Seite (Blatt). Die Hierarchie ist beliebig tief – Gruppen können
// Gruppen enthalten, bis hinauf zur obersten Ebene.
export type MenuNode = { id: string; label: string; hidden?: boolean; immer?: boolean; children?: MenuNode[] };
// Alt-Namen für Abwärtskompatibilität (an anderen Stellen importiert).
export type Item = MenuNode;
export type Child = MenuNode;
export type Enkel = MenuNode;

// Gespeicherte Konfiguration: dieselbe rekursive Struktur, nur dass Labels NUR
// bei benutzererstellten/umbenannten Gruppen mitgespeichert werden (sonst kommt
// die Beschriftung aus dem Programm). `children` kennzeichnet eine Gruppe.
export type MenuConfigNode = {
  id: string;
  label?: string;
  hidden?: boolean;
  immer?: boolean;
  children?: MenuConfigNode[];
};

export type MenuConfig = MenuConfigNode[];

// Baut die Standard-Menüstruktur. Ohne Angabe zur Ausstattung (Menü-Editor) stehen
// alle Seiten darin, sonst nur die, die zum Haus passen (siehe ausstattung.tsx),
// und solche, die der Nutzer trotzdem sehen will. Neue Standard-Seiten/-Gruppen hier eintragen.
export function buildItems(ausstattung: Ausstattung | null, immer: ReadonlySet<string> = new Set()): MenuNode[] {
  // Gruppe „Strom": alles rund um Strombezug, -erzeugung, Speicher und Zähler.
  const stromKinder: MenuNode[] = [
    { id: "stromschema", label: "Stromschema" },
    { id: "stromverbrauch", label: "Stromverbrauch" },
    { id: "verbraucher", label: "Verbraucher" },
    { id: "stromerzeugung", label: "Stromerzeugung" },
    { id: "boersenstrompreis", label: "Börsenstrompreis" },
    { id: "energysharing", label: "Energy Sharing" },
    { id: "smgw", label: "Smart Meter Gateway" },
    { id: "marstek", label: "Speicher" },
    { id: "energiekosten", label: "Stromtarif & Zähler" },
    { id: "eebus", label: "Netzsteuerung (EEBUS)" },
    { id: "rueckblick", label: "Rückblick" },
  ];

  // Gruppe „Sicherheit": Zugangskontrolle, Kameras und Urlaubsmodus.
  const sicherheitKinder: MenuNode[] = [
    { id: "zugangskontrolle", label: "Zugangskontrolle" },
    { id: "kameras", label: "Kameras" },
    { id: "urlaub", label: "Urlaubsmodus" },
  ];

  // Gruppe „Wasser": Wasserverbrauch und Wassertarif. Warmwasser steht bei der Wärme.
  const wasserKinder: MenuNode[] = [
    { id: "wasserverbrauch", label: "Wasserverbrauch" },
    { id: "wassertarif", label: "Wassertarif & Zähler" },
  ];
  // Gruppe „Mobilität": Elektroauto, Spritpreise, Ladeplaner, Ladeorte.
  const mobilitaetKinder: MenuNode[] = [
    { id: "elektroauto", label: "Elektroauto" },
    { id: "spritpreise", label: "Spritpreise" },
    { id: "ladeplaner", label: "Ladeplaner" },
    { id: "ladeorte", label: "Ladeorte" },
  ];

  const passt = (l: MenuNode[]): MenuNode[] =>
    l.flatMap((n) => {
      if (n.children) return [{ ...n, children: passt(n.children) }];
      if (!ausstattung || !SEITEN[n.id] || immer.has(n.id) || SEITEN[n.id].da(ausstattung)) return [n];
      return [];
    });

  return passt([
    { id: "", label: "Gesamtansicht" },
    { id: "status", label: "Status" },
    { id: "wetter", label: "Wetter" },
    { id: "strom", label: "Strom", children: stromKinder },
    {
      id: "waermepumpe",
      label: "Wärme",
      children: [
        { id: "waermeschema", label: "Wärmeschema" },
        { id: "wp-energiefluss", label: "Liveansicht" },
        // Die Liveansicht steht außerhalb der Gruppe, sie zeigt auch Gasheizungen und soll schnell erreichbar sein.
        {
          id: "wp",
          label: "Wärmepumpe",
          children: [
            { id: "wp-monitoring", label: "Auswertung" },
            { id: "wp-messwertverlauf", label: "Tagesverlauf" },
            { id: "wp-steuerung", label: "Steuerung" },
            { id: "wp-fahrplan", label: "Fahrplan" },
          ],
        },
        { id: "waermebilanz", label: "Wärmebilanz" },
        { id: "heizlast", label: "Heizlast" },
        { id: "warmwasser", label: "Warmwasser" },
        { id: "brennstofftarif", label: "Brennstofftarif & Zähler" },
      ],
    },
    { id: "mobilitaet", label: "Mobilität", children: mobilitaetKinder },
    { id: "wasser", label: "Wasser", children: wasserKinder },
    { id: "saugroboter", label: "Saugroboter" },
    { id: "sicherheit", label: "Sicherheit", children: sicherheitKinder },
    {
      id: "einstellungen",
      label: "Einstellungen",
      children: [
        { id: "anlage", label: "Gebäude & Anlagen" },
        { id: "quellen", label: "Quellen" },
        { id: "automatisierung", label: "Automatisierungsregeln" },
        { id: "senken", label: "Senken" },
        { id: "lastprofile", label: "Lastprofile" },
        { id: "benachrichtigungen", label: "Benachrichtigungen" },
        { id: "importexport", label: "Import / Export" },
        { id: "datenverwaltung", label: "Daten verwalten" },
        { id: "visualisierung", label: "Visualisierung" },
        { id: "zugriff", label: "Nutzer & Zugriff" },
        { id: "anomalie", label: "Anomalien" },
      ],
    },
    {
      id: "hilfe",
      label: "Hilfe",
      children: [
        { id: "hilfe-konzept", label: "Gesamtkonzept" },
        { id: "hilfe-konfiguration", label: "Konfiguration" },
        { id: "hilfe-auswertung", label: "Auswertung" },
        { id: "debug", label: "Debugging" },
        { id: "hilfe-api", label: "API-Endpunkte" },
        { id: "hilfe-ueber", label: "Über FLUX" },
      ],
    },
  ]);
}

// ---- Indizes über die Default-Struktur (Labels, bekannte Blätter/Gruppen) ----
function indexDefaults(
  nodes: MenuNode[],
  parent: string,
  labels: Map<string, string>,
  leaves: Set<string>,
  groups: Set<string>,
  pageParent: Map<string, string>,
) {
  for (const n of nodes) {
    labels.set(n.id, n.label);
    if (n.children) {
      groups.add(n.id);
      indexDefaults(n.children, n.id, labels, leaves, groups, pageParent);
    } else {
      leaves.add(n.id);
      pageParent.set(n.id, parent);
    }
  }
}

// Alle in der Konfiguration referenzierten bekannten IDs einsammeln (auch
// ausgeblendete) – damit „fehlende" Seiten nur solche sind, die wirklich nirgends
// vorkommen (neue Seiten), nicht die bewusst ausgeblendeten.
function collectPresent(cfg: MenuConfigNode[], known: Set<string>, present: Set<string>) {
  for (const c of cfg) {
    if (known.has(c.id)) present.add(c.id);
    if (Array.isArray(c.children)) collectPresent(c.children, known, present);
  }
}

// Gruppe, in der eine der Seiten direkt liegt.
function gruppeMit(nodes: MenuConfigNode[], seiten: string[]): MenuConfigNode | null {
  for (const n of nodes) {
    if (n.children) {
      if (n.children.some((c) => seiten.includes(c.id))) return n;
      const g = gruppeMit(n.children, seiten);
      if (g) return g;
    }
  }

  return null;
}

function konfigGruppe(nodes: MenuConfigNode[], id: string): MenuConfigNode | null {
  for (const n of nodes) {
    if (n.children) {
      if (n.id === id) return n;
      const g = konfigGruppe(n.children, id);
      if (g) return g;
    }
  }

  return null;
}

// Ab v743 steht der Stromtarif bei den Stromseiten, der Wassertarif ist eine eigene
// Seite. Ein vorher gespeichertes Menü kennt den Wassertarif noch nicht: Dort beide
// passend einordnen, auch in selbst angelegte Gruppen. Gespeichert wird nichts, und
// nach dem nächsten Speichern im Menü-Editor gilt allein die Anordnung des Nutzers.
function ordneTarifeEin(config: MenuConfig): MenuConfig {
  if (gruppeMit([{ id: "", children: config }], ["wassertarif"])) return config;
  const menue = structuredClone(config);
  const einst = konfigGruppe(menue, "einstellungen");
  const strom =
    konfigGruppe(menue, "strom") ?? gruppeMit(menue, ["stromverbrauch", "stromerzeugung", "boersenstrompreis"]);
  const i = einst?.children?.findIndex((n) => n.id === "energiekosten") ?? -1;
  if (einst?.children && strom?.children && strom !== einst && i >= 0) {
    strom.children.push(...einst.children.splice(i, 1));
  }
  (konfigGruppe(menue, "wasser") ?? gruppeMit(menue, ["wasserverbrauch"]))?.children?.push({ id: "wassertarif" });
  return menue;
}

function findGroup(nodes: MenuNode[], id: string): MenuNode | null {
  for (const n of nodes) {
    if (n.id === id && n.children) return n;
    if (n.children) {
      const f = findGroup(n.children, id);
      if (f) return f;
    }
  }

  return null;
}

// Wendet eine gespeicherte Konfiguration rekursiv auf die Defaults an. Labels
// stammen aus dem Programm (damit Umbenennungen in Updates greifen), außer die
// Konfiguration speichert ein eigenes Label (benutzererstellte/umbenannte
// Gruppen). Fehlende (neue) Seiten werden ergänzt, sodass nie eine verschwindet.
export function applyMenuConfig(defaults: MenuNode[], gespeichert: MenuConfig | null, imEditor = false): MenuNode[] {
  if (!gespeichert || gespeichert.length === 0) return defaults;
  const config = ordneTarifeEin(gespeichert);
  const labels = new Map<string, string>();
  const leaves = new Set<string>();
  const groups = new Set<string>();
  const pageParent = new Map<string, string>();
  indexDefaults(defaults, "", labels, leaves, groups, pageParent);
  const known = new Set<string>([...leaves, ...groups]);
  const present = new Set<string>();
  collectPresent(config, known, present);

  const applyNodes = (cfgNodes: MenuConfigNode[]): MenuNode[] => {
    const out: MenuNode[] = [];
    for (const menuepunkt of cfgNodes) {
      const hidden = menuepunkt.hidden === true;
      const isLeaf = leaves.has(menuepunkt.id);
      const isGroup = groups.has(menuepunkt.id) || Array.isArray(menuepunkt.children);
      if (isLeaf && !Array.isArray(menuepunkt.children)) {
        if (!imEditor && hidden) continue;
        out.push({
          id: menuepunkt.id,
          label: labels.get(menuepunkt.id) ?? menuepunkt.id,
          ...(imEditor ? { hidden, ...(menuepunkt.immer ? { immer: true } : {}) } : {}),
        });
      } else if (isGroup) {
        const label =
          menuepunkt.label ?? labels.get(menuepunkt.id) ?? (menuepunkt.id === "details" ? "Details" : "Gruppe");
        const kids = applyNodes(menuepunkt.children ?? []);
        if (!imEditor && hidden) continue;
        out.push({ id: menuepunkt.id, label, children: kids, ...(imEditor ? { hidden } : {}) });
      }
      // Unbekannte Blatt-IDs ohne children werden verworfen (veraltet).
    }

    return out;
  };

  const result = applyNodes(config);

  // Fehlende Standard-Seiten (neu hinzugekommen) ergänzen: in ihre Default-Gruppe,
  // falls diese sichtbar vorhanden ist, sonst in die Gruppe darüber oder auf oberster Ebene.
  const drueber = new Map<string, string>();
  (function f(l: MenuNode[], p: string) {
    for (const n of l) {
      if (n.children) {
        drueber.set(n.id, p);
        f(n.children, n.id);
      }
    }
  })(defaults, "");

  for (const id of leaves) {
    if (present.has(id)) continue;
    const node: MenuNode = { id, label: labels.get(id) ?? id, ...(imEditor ? { hidden: false } : {}) };
    let parentId = pageParent.get(id) ?? "";
    let grp = parentId ? findGroup(result, parentId) : null;
    while (!grp && parentId) {
      parentId = drueber.get(parentId) ?? "";
      grp = parentId ? findGroup(result, parentId) : null;
    }
    if (grp && grp.children) {
      grp.children.push(node);
    } else {
      result.push(node);
    }
  }

  return result;
}

// Vorfahren-Gruppen einer aktiven Route (zum automatischen Aufklappen).
function vorfahrenVon(nodes: MenuNode[], route: string, kette: string[]): string[] | null {
  for (const n of nodes) {
    if (n.id === route) return kette;
    if (n.children) {
      const r = vorfahrenVon(n.children, route, [...kette, n.id]);
      if (r) return r;
    }
  }

  return null;
}

// Menü am Rand, am Handy als Blatt über der Seite.
export function Menu({
  route,
  navigate,
  connected,
  open,
  setOpen,
  stoerungen = 0,
}: {
  route: string;
  navigate: (r: string) => void;
  connected: boolean;
  open: boolean;
  setOpen: (o: boolean) => void;
  stoerungen?: number;
}) {
  const version = useVersion();
  const [update] = useUpdate();
  const [menuConfig, setMenuConfig] = useState<MenuConfig | null>(null);
  useEffect(() => {
    const load = () => {
      fetch("api/menu")
        .then((r) => r.json())
        .then((j) => {
          if (j?.ok) setMenuConfig(j.config ?? null);
        })
        .catch(() => {});
    };

    load();
    window.addEventListener("menuconfigchanged", load);
    return () => window.removeEventListener("menuconfigchanged", load);
  }, []);

  const ausstattung = useAusstattung();
  const immer = new Set<string>();
  (function f(l: MenuConfigNode[]) {
    for (const n of l) {
      if (n.immer) immer.add(n.id);
      if (n.children) f(n.children);
    }
  })(menuConfig ?? []);

  const defaults = buildItems(ausstattung, immer);
  const ich = useIch();
  const erlaubt = (l: MenuNode[]): MenuNode[] =>
    l.flatMap((n) => {
      if (n.children) return ((k) => (k.length ? [{ ...n, children: k }] : []))(erlaubt(n.children));
      if (darfSeite(n.id, ich)) return [n];
      return [];
    });

  const ITEMS = erlaubt(applyMenuConfig(defaults, menuConfig));

  // Anfangs sind die Bereiche zugeklappt, der Bereich der offenen Seite klappt auf.
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    fetch("api/menu/expanded")
      .then((r) => r.json())
      .then((j) => {
        if (j?.ok && j.gesetzt && Array.isArray(j.expanded)) setExpanded(new Set(j.expanded));
      })
      .catch(() => {});
  }, []);

  // Beim Navigieren alle Vorfahren-Gruppen der aktiven Seite aufklappen.
  useEffect(() => {
    const kette = vorfahrenVon(ITEMS, route, []);
    if (kette && kette.length) {
      setExpanded((prev) => {
        const s = new Set(prev);
        for (const id of kette) s.add(id);
        return s;
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, menuConfig]);

  const [schmal, setSchmal] = useState(() => window.matchMedia("(max-width: 800px)").matches);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 800px)");
    const h = () => setSchmal(m.matches);
    m.addEventListener("change", h);
    return () => m.removeEventListener("change", h);
  }, []);

  const toggleGroup = (id: string) =>
    setExpanded((prev) => {
      const neu = new Set(prev);
      if (neu.has(id)) {
        neu.delete(id);
      } else {
        neu.add(id);
      }

      fetch("api/menu/expanded", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expanded: [...neu] }),
      }).catch(() => {});

      return neu;
    });

  const oeffne = (id: string) => {
    navigate(id);
    setOpen(false);
  };

  // Rekursives Rendern eines Knotens (Seite oder Gruppe) in beliebiger Tiefe.
  const renderNode = (node: MenuNode, depth: number): JSX.Element => {
    const padBase = 12 + depth * 14;
    if (!node.children) {
      return (
        <a
          key={node.id || "home"}
          href={`#/${node.id}`}
          className={`sidebar-link${depth > 0 ? " sub" : ""}${depth > 1 ? " sub3" : ""}${route === node.id ? " active" : ""}`}
          style={{ paddingLeft: padBase }}
          onClick={(e) => {
            e.preventDefault();
            oeffne(node.id);
          }}
        >
          {node.label || "Gesamtansicht"}
          {node.id === "status" && stoerungen > 0 && (
            <span className="menue-zahl" aria-label={`${stoerungen} ${stoerungen === 1 ? "Störung" : "Störungen"}`}>
              {stoerungen}
            </span>
          )}
        </a>
      );
    }

    const fest = schmal && depth > 0;
    const isExp = fest || expanded.has(node.id); // am Handy kostet eine Gruppe in der Gruppe keinen weiteren Tipp
    const grpActive = (function enth(n: MenuNode): boolean {
      return (n.children || []).some((c) => c.id === route || (c.children && enth(c)));
    })(node);

    return (
      <div key={node.id} className={depth === 0 ? "sidebar-group" : "sidebar-subgroup"}>
        <button
          className={`${depth === 0 ? "sidebar-group-label" : "sidebar-link sub sidebar-subgroup-label"}${grpActive ? " active" : ""}`}
          style={{ paddingLeft: padBase }}
          onClick={() => {
            if (!fest) toggleGroup(node.id);
          }}
          aria-expanded={isExp}
        >
          <span>{node.label}</span>
          {!fest && <span className={`caret${isExp ? " up" : ""}`}>▾</span>}
        </button>
        {isExp && (
          <div className={`sidebar-sub${depth > 0 ? " sidebar-sub3" : ""}`}>
            {node.children.map((c) => renderNode(c, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <div className="topbar">
        <button
          className="flux-logo-btn"
          onClick={() => navigate("")}
          title="Zur Gesamtübersicht"
          aria-label="Zur Gesamtübersicht"
        >
          <img className="topbar-marke" src={markeUrl} alt="FLUX" />
        </button>
      </div>

      {open && <div className="sidebar-backdrop" onClick={() => setOpen(false)} />}

      <nav className={`sidebar${open ? " open" : ""}`}>
        <div className="sidebar-head">
          <button
            className="flux-logo-btn sidebar-flux-btn"
            onClick={() => {
              navigate("");
              setOpen(false);
            }}
            title="Zur Gesamtübersicht"
            aria-label="Zur Gesamtübersicht"
          >
            <FluxLogo className="sidebar-flux-logo" />
          </button>
          <button className="sidebar-close" aria-label="Menü schließen" onClick={() => setOpen(false)}>
            ×
          </button>
        </div>

        <div className="sidebar-items">{ITEMS.map((it) => renderNode(it, 0))}</div>

        {update?.verfuegbar && ich.stufe === "verwalten" && (
          <a
            className="sidebar-update"
            href="#/hilfe-ueber"
            onClick={(e) => {
              e.preventDefault();
              oeffne("hilfe-ueber");
            }}
          >
            Version {update.neueste} ist verfügbar
          </a>
        )}
        <div className="sidebar-ich">
          <a
            href="#/profil"
            className={route === "profil" ? "aktiv" : ""}
            onClick={(e) => {
              e.preventDefault();
              oeffneProfil("");
              setOpen(false);
            }}
          >
            <span className="pr-bild" aria-hidden="true">
              {ich.name ? ich.name.trim().charAt(0).toUpperCase() : "–"}
            </span>
            <span>
              <b>{ich.name || "Ohne Anmeldung"}</b>
              <span>{ich.name ? "Mein Profil" : "Darstellung und Nutzer"}</span>
            </span>
          </a>
          {ich.name && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                void meldeAb();
              }}
            >
              Abmelden
            </button>
          )}
        </div>
        <div className="sidebar-footer">
          <a
            href="http://www.offis.de"
            target="_blank"
            rel="noopener noreferrer"
            className="sidebar-footer-logo"
            title="OFFIS – www.offis.de"
          >
            <OffisLogo />
          </a>
          <span
            className={`conn footer-conn ${connected ? "ok" : "lost"}`}
            onClick={() => {
              navigate("");
              setOpen(false);
            }}
            role="button"
            tabIndex={0}
            title="Zur Gesamtansicht"
            style={{ cursor: "pointer" }}
          >
            {connected ? "live" : "getrennt"}
          </span>
          {version && <span className="sidebar-footer-version">{version}</span>}
        </div>
      </nav>
      <BottomNav items={ITEMS} route={route} navigate={navigate} menuOffen={open} setMenuOffen={setOpen} />
    </>
  );
}
