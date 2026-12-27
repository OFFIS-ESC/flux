// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { useState, useEffect, type JSX } from "react";
import { OffisLogo } from "./OffisLogo";
import { FluxLogo } from "./FluxLogo";
import { useUpdate, useVersion } from "./useVersion";
import { BottomNav } from "./BottomNav";
import { DesignWahl, GroessenWahl } from "./ui/Bausteine";
import markeUrl from "./flux-marke.png";
import { darfSeite, useIch } from "./rechte";

// Menü-Knoten: ein Eintrag im Baum. Hat er `children`, ist er eine Gruppe,
// sonst eine Seite (Blatt). Die Hierarchie ist beliebig tief – Gruppen können
// Gruppen enthalten, bis hinauf zur obersten Ebene.
export type MenuNode = { id: string; label: string; hidden?: boolean; children?: MenuNode[] };
// Alt-Namen für Abwärtskompatibilität (an anderen Stellen importiert).
export type Item = MenuNode;
export type Child = MenuNode;
export type Enkel = MenuNode;
// Gespeicherte Konfiguration: dieselbe rekursive Struktur, nur dass Labels NUR
// bei benutzererstellten/umbenannten Gruppen mitgespeichert werden (sonst kommt
// die Beschriftung aus dem Programm). `children` kennzeichnet eine Gruppe.
export type MenuConfigNode = { id: string; label?: string; hidden?: boolean; children?: MenuConfigNode[] };
export type MenuConfig = MenuConfigNode[];

// Baut die Standard-Menüstruktur. Optionale (geräteabhängige) Seiten werden im
// „alle"-Modus (Menü-Editor) IMMER aufgeführt, damit die Konfiguration
// vollständig ist. Neue Standard-Seiten/-Gruppen hier eintragen.
export function buildItems(hasMarstek: boolean, hasSecuritySpy = false, hasAccessReader = false, hasEvcc = false, hasSmgw = false, alle = false, hasWarmwasser = true, hasBrennstoff = false, hasWp = true, hasWaerme = hasBrennstoff): MenuNode[] {
  // Gruppe „Strom": alles rund um Strombezug, -erzeugung, Speicher und Zähler.
  const stromKinder: MenuNode[] = [
    { id: "verbraucher", label: "Verbraucher" },
    { id: "stromverbrauch", label: "Stromverbrauch" },
    { id: "stromerzeugung", label: "Stromerzeugung" },
    { id: "boersenstrompreis", label: "Börsenstrompreis" },
    ...(alle || hasMarstek ? [{ id: "marstek", label: "Speicher" }] : []),
    { id: "energysharing", label: "Energy Sharing" },
    ...(alle || hasSmgw ? [{ id: "smgw", label: "Smart Meter Gateway" }] : []),
    { id: "energiekosten", label: "Stromtarif" },
  ];
  // Gruppe „Sicherheit": Kameras, Zugangskontrolle und Urlaubsmodus.
  const sicherheitKinder: MenuNode[] = [
    ...(alle || hasSecuritySpy ? [{ id: "kameras", label: "Kameras" }] : []),
    ...(alle || hasAccessReader ? [{ id: "zugangskontrolle", label: "Zugangskontrolle" }] : []),
    { id: "urlaub", label: "Urlaubsmodus" },
  ];
  // Gruppe „Wasser": Warmwasser, Wasserverbrauch und Wassertarif.
  const wasserKinder: MenuNode[] = [
    ...(alle || hasWarmwasser ? [{ id: "warmwasser", label: "Warmwasser" }] : []),
    { id: "wasserverbrauch", label: "Wasserverbrauch" },
    { id: "wassertarif", label: "Wassertarif" },
  ];
  // Gruppe „Mobilität": Elektroauto, Spritpreise, Ladeplaner.
  const mobilitaetKinder: MenuNode[] = [
    ...(alle || hasEvcc ? [{ id: "elektroauto", label: "Elektroauto" }] : []),
    { id: "spritpreise", label: "Spritpreise" },
    { id: "ladeplaner", label: "Ladeplaner" },
  ];

  return [
    { id: "", label: "Gesamtansicht" },
    { id: "status", label: "Status" },
    { id: "anomalie", label: "Anomalien" },
    { id: "wetter", label: "Wetter" },
    { id: "rueckblick", label: "Rückblick" },
    { id: "strom", label: "Strom", children: stromKinder },
    { id: "waermepumpe", label: "Wärme", children: [
      { id: "wp-energiefluss", label: "Liveansicht" },
      ...(alle || hasWp ? [{ id: "wp-monitoring", label: "Auswertung" }, { id: "wp-messwertverlauf", label: "Tagesverlauf" }, { id: "wp-steuerung", label: "Steuerung" }, { id: "wp-fahrplan", label: "Fahrplan" }] : []),
      ...(alle || hasWaerme ? [{ id: "waermebilanz", label: "Wärmebilanz" }] : []),
      ...(alle || hasBrennstoff ? [{ id: "brennstofftarif", label: "Brennstofftarif" }] : []),
    ] },
    { id: "mobilitaet", label: "Mobilität", children: mobilitaetKinder },
    { id: "wasser", label: "Wasser", children: wasserKinder },
    { id: "sicherheit", label: "Sicherheit", children: sicherheitKinder },
    {
      id: "einstellungen", label: "Einstellungen", children: [
        { id: "quellen", label: "Quellen" },
        { id: "pvanlagen", label: "PV-Anlagendaten und Prognosen" },
        { id: "senken", label: "Senken" },
        { id: "eebus", label: "Netzsteuerung (EEBUS)" },
        { id: "homeassistant", label: "Home Assistant" },
        { id: "lastprofile", label: "Lastprofile" },
        { id: "erzeugerprofile", label: "Erzeugerprofile" },
        { id: "visualisierung", label: "Visualisierung" },
        { id: "zugriff", label: "Zugriffsschutz" },
        { id: "importexport", label: "Import / Export" },
        { id: "datenverwaltung", label: "Daten verwalten" },
        { id: "automatisierung", label: "Automatisierungsregeln" },
        { id: "benachrichtigungen", label: "Benachrichtigungen" },
      ],
    },
    {
      id: "hilfe", label: "Hilfe", children: [
        { id: "hilfe-konzept", label: "Gesamtkonzept" },
        { id: "hilfe-konfiguration", label: "Konfiguration" },
        { id: "hilfe-auswertung", label: "Auswertung" },
        { id: "debug", label: "Debugging" },
        { id: "hilfe-api", label: "API-Endpunkte" },
        { id: "hilfe-ueber", label: "Über FLUX" },
      ],
    },
  ];
}

// ---- Indizes über die Default-Struktur (Labels, bekannte Blätter/Gruppen) ----
function indexDefaults(nodes: MenuNode[], parent: string, labels: Map<string, string>, leaves: Set<string>, groups: Set<string>, pageParent: Map<string, string>) {
  for (const n of nodes) {
    labels.set(n.id, n.label);
    if (n.children) { groups.add(n.id); indexDefaults(n.children, n.id, labels, leaves, groups, pageParent); }
    else { leaves.add(n.id); pageParent.set(n.id, parent); }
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
  for (const n of nodes) if (n.children) {
    if (n.children.some((c) => seiten.includes(c.id))) return n;
    const g = gruppeMit(n.children, seiten); if (g) return g;
  }
  return null;
}
function konfigGruppe(nodes: MenuConfigNode[], id: string): MenuConfigNode | null {
  for (const n of nodes) if (n.children) { if (n.id === id) return n; const g = konfigGruppe(n.children, id); if (g) return g; }
  return null;
}

// Ab v743 steht der Stromtarif bei den Stromseiten, der Wassertarif ist eine eigene
// Seite. Ein vorher gespeichertes Menü kennt den Wassertarif noch nicht: Dort beide
// passend einordnen, auch in selbst angelegte Gruppen. Gespeichert wird nichts, und
// nach dem nächsten Speichern im Menü-Editor gilt allein die Anordnung des Nutzers.
function ordneTarifeEin(config: MenuConfig): MenuConfig {
  if (gruppeMit([{ id: "", children: config }], ["wassertarif"])) return config;
  const c = structuredClone(config), einst = konfigGruppe(c, "einstellungen");
  const strom = konfigGruppe(c, "strom") ?? gruppeMit(c, ["stromverbrauch", "stromerzeugung", "boersenstrompreis"]);
  const i = einst?.children?.findIndex((n) => n.id === "energiekosten") ?? -1;
  if (einst?.children && strom?.children && strom !== einst && i >= 0) strom.children.push(...einst.children.splice(i, 1));
  (konfigGruppe(c, "wasser") ?? gruppeMit(c, ["wasserverbrauch"]))?.children?.push({ id: "wassertarif" });
  return c;
}

function findGroup(nodes: MenuNode[], id: string): MenuNode | null {
  for (const n of nodes) {
    if (n.id === id && n.children) return n;
    if (n.children) { const f = findGroup(n.children, id); if (f) return f; }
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
  const labels = new Map<string, string>(), leaves = new Set<string>(), groups = new Set<string>(), pageParent = new Map<string, string>();
  indexDefaults(defaults, "", labels, leaves, groups, pageParent);
  const known = new Set<string>([...leaves, ...groups]);
  const present = new Set<string>();
  collectPresent(config, known, present);

  const applyNodes = (cfgNodes: MenuConfigNode[]): MenuNode[] => {
    const out: MenuNode[] = [];
    for (const c of cfgNodes) {
      const hidden = c.hidden === true;
      const isLeaf = leaves.has(c.id);
      const isGroup = groups.has(c.id) || Array.isArray(c.children);
      if (isLeaf && !Array.isArray(c.children)) {
        if (!imEditor && hidden) continue;
        out.push({ id: c.id, label: labels.get(c.id) ?? c.id, ...(imEditor ? { hidden } : {}) });
      } else if (isGroup) {
        const label = c.label ?? labels.get(c.id) ?? (c.id === "details" ? "Details" : "Gruppe");
        const kids = applyNodes(c.children ?? []);
        if (!imEditor && hidden) continue;
        out.push({ id: c.id, label, children: kids, ...(imEditor ? { hidden } : {}) });
      }
      // Unbekannte Blatt-IDs ohne children werden verworfen (veraltet).
    }
    return out;
  };

  const result = applyNodes(config);

  // Fehlende Standard-Seiten (neu hinzugekommen) ergänzen: in ihre Default-Gruppe,
  // falls diese sichtbar vorhanden ist, sonst auf oberster Ebene.
  for (const id of leaves) {
    if (present.has(id)) continue;
    const node: MenuNode = { id, label: labels.get(id) ?? id, ...(imEditor ? { hidden: false } : {}) };
    const parentId = pageParent.get(id) ?? "";
    const grp = parentId ? findGroup(result, parentId) : null;
    if (grp && grp.children) grp.children.push(node); else result.push(node);
  }
  return result;
}

// Vorfahren-Gruppen einer aktiven Route (zum automatischen Aufklappen).
function vorfahrenVon(nodes: MenuNode[], route: string, kette: string[]): string[] | null {
  for (const n of nodes) {
    if (n.id === route) return kette;
    if (n.children) { const r = vorfahrenVon(n.children, route, [...kette, n.id]); if (r) return r; }
  }
  return null;
}

export function Menu({
  route, navigate, connected, open, setOpen,
  hasMarstek = false, hasSecuritySpy = false, hasAccessReader = false, hasEvcc = false, hasSmgw = false, hasWarmwasser = true, hasBrennstoff = false, hasWp = true, hasWaerme = false, stoerungen = 0,
}: {
  route: string; navigate: (r: string) => void; connected: boolean; open: boolean; setOpen: (o: boolean) => void;
  hasMarstek?: boolean; hasSecuritySpy?: boolean; hasAccessReader?: boolean; hasEvcc?: boolean; hasSmgw?: boolean; hasWarmwasser?: boolean; hasBrennstoff?: boolean; hasWp?: boolean; hasWaerme?: boolean; stoerungen?: number;
}) {
  const version = useVersion();
  const [update] = useUpdate();
  const defaults = buildItems(hasMarstek, hasSecuritySpy, hasAccessReader, hasEvcc, hasSmgw, false, hasWarmwasser, hasBrennstoff, hasWp, hasWaerme);
  const [menuConfig, setMenuConfig] = useState<MenuConfig | null>(null);
  useEffect(() => {
    const load = () => {
      fetch("api/menu").then((r) => r.json()).then((j) => { if (j?.ok) setMenuConfig(j.config ?? null); }).catch(() => {});
    };
    load();
    window.addEventListener("menuconfigchanged", load);
    return () => window.removeEventListener("menuconfigchanged", load);
  }, []);
  const ich = useIch();
  const erlaubt = (l: MenuNode[]): MenuNode[] => l.flatMap((n) => (n.children ? ((k) => (k.length ? [{ ...n, children: k }] : []))(erlaubt(n.children)) : darfSeite(n.id, ich) ? [n] : []));
  const ITEMS = erlaubt(applyMenuConfig(defaults, menuConfig));

  // Anfangs sind die Bereiche zugeklappt, der Bereich der offenen Seite klappt auf.
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set()
  );
  useEffect(() => {
    fetch("api/menu/expanded").then((r) => r.json()).then((j) => {
      if (j?.ok && j.gesetzt && Array.isArray(j.expanded)) setExpanded(new Set(j.expanded));
    }).catch(() => {});
  }, []);

  // Beim Navigieren alle Vorfahren-Gruppen der aktiven Seite aufklappen.
  useEffect(() => {
    const kette = vorfahrenVon(ITEMS, route, []);
    if (kette && kette.length) setExpanded((prev) => { const s = new Set(prev); for (const id of kette) s.add(id); return s; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, menuConfig]);

  const toggleGroup = (id: string) =>
    setExpanded((prev) => {
      const s = new Set(prev);
      s.has(id) ? s.delete(id) : s.add(id);
      fetch("api/menu/expanded", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ expanded: [...s] }) }).catch(() => {});
      return s;
    });

  const go = (id: string) => { navigate(id); setOpen(false); };

  // Rekursives Rendern eines Knotens (Seite oder Gruppe) in beliebiger Tiefe.
  const renderNode = (node: MenuNode, depth: number): JSX.Element => {
    const padBase = 12 + depth * 14;
    if (!node.children) {
      return (
        <a key={node.id || "home"} href={`#/${node.id}`}
          className={`sidebar-link${depth > 0 ? " sub" : ""}${depth > 1 ? " sub3" : ""}${route === node.id ? " active" : ""}`}
          style={{ paddingLeft: padBase }}
          onClick={(e) => { e.preventDefault(); go(node.id); }}>
          {node.label || "Gesamtansicht"}{node.id === "status" && stoerungen > 0 && <span className="menue-zahl" aria-label={`${stoerungen} ${stoerungen === 1 ? "Störung" : "Störungen"}`}>{stoerungen}</span>}
        </a>
      );
    }
    const isExp = expanded.has(node.id);
    const grpActive = (function enth(n: MenuNode): boolean { return (n.children || []).some((c) => c.id === route || (c.children && enth(c))); })(node);
    return (
      <div key={node.id} className={depth === 0 ? "sidebar-group" : "sidebar-subgroup"}>
        <button
          className={`${depth === 0 ? "sidebar-group-label" : "sidebar-link sub sidebar-subgroup-label"}${grpActive ? " active" : ""}`}
          style={{ paddingLeft: padBase }}
          onClick={() => toggleGroup(node.id)} aria-expanded={isExp}>
          <span>{node.label}</span>
          <span className={`caret${isExp ? " up" : ""}`}>▾</span>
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
        <button className="flux-logo-btn" onClick={() => navigate("")} title="Zur Gesamtübersicht" aria-label="Zur Gesamtübersicht">
          <img className="topbar-marke" src={markeUrl} alt="FLUX" />
        </button>
      </div>

      {open && <div className="sidebar-backdrop" onClick={() => setOpen(false)} />}

      <nav className={`sidebar${open ? " open" : ""}`}>
        <div className="sidebar-head">
          <button className="flux-logo-btn sidebar-flux-btn" onClick={() => { navigate(""); setOpen(false); }} title="Zur Gesamtübersicht" aria-label="Zur Gesamtübersicht">
            <FluxLogo className="sidebar-flux-logo" />
          </button>
          <button className="sidebar-close" aria-label="Menü schließen" onClick={() => setOpen(false)}>×</button>
        </div>

        <div className="sidebar-items">
          {ITEMS.map((it) => renderNode(it, 0))}
        </div>

        <div className="sidebar-groesse">Größe auf diesem Gerät<GroessenWahl /></div>
        <div className="sidebar-groesse">Ansicht auf diesem Gerät<DesignWahl /></div>
        {update?.verfuegbar && ich.stufe === "verwalten" && <a className="sidebar-update" href="#/hilfe-ueber" onClick={(e) => { e.preventDefault(); go("hilfe-ueber"); }}>Version {update.neueste} ist verfügbar</a>}
        {ich.name && <a className="sidebar-ich" href="#/zugriff" onClick={(e) => { e.preventDefault(); go("zugriff"); }}>Angemeldet als {ich.name}</a>}
        <div className="sidebar-footer">
          <a href="http://www.offis.de" target="_blank" rel="noopener noreferrer" className="sidebar-footer-logo" title="OFFIS – www.offis.de">
            <OffisLogo />
          </a>
          <span className={`conn footer-conn ${connected ? "ok" : "lost"}`} onClick={() => { navigate(""); setOpen(false); }} role="button" tabIndex={0} title="Zur Gesamtansicht" style={{ cursor: "pointer" }}>
            {connected ? "live" : "getrennt"}
          </span>
          {version && <span className="sidebar-footer-version">{version}</span>}
        </div>
      </nav>
      <BottomNav items={ITEMS} route={route} navigate={navigate} menuOffen={open} setMenuOffen={setOpen} />
    </>
  );
}
