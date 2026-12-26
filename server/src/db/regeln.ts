// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Automatisierungsregeln und ihr Protokoll.

import type { AutomationRule, RuleGroup } from "../types.js";
import { db, getSetting, setSetting } from "./verbindung.js";

export function loadRules(): AutomationRule[] {
  const raw = getSetting("automationRules");
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveRules(rules: AutomationRule[]): void {
  setSetting("automationRules", JSON.stringify(rules));
}

export function loadRuleGroups(): RuleGroup[] {
  const raw = getSetting("automationRuleGroups");
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveRuleGroups(groups: RuleGroup[]): void {
  setSetting("automationRuleGroups", JSON.stringify(groups));
}

// Legt einmalig zwei vordefinierte Regeln für die Urlaubs-/Leckageüberwachung an,
// sofern sie noch nicht existieren (Prüfung anhand des Namens). Der Nutzer kann
// sie danach frei ändern oder löschen; ein gelöschter Name wird NICHT neu
// angelegt (dafür wird ein Merker gesetzt).
export function ensureUrlaubsRules(): void {
  const MARKER = "urlaubsRulesSeeded";
  if (getSetting(MARKER) === "1") return;
  setSetting(MARKER, "1");

  const groups = loadRuleGroups();
  const ensureGroup = (name: string): string => {
    let g = groups.find((x) => x.name === name);
    if (!g) {
      g = { id: "grp_" + Math.random().toString(36).slice(2, 10), name };
      groups.push(g);
    }
    return g.id;
  };
  const infoGid = ensureGroup("Informationen");
  const warnGid = ensureGroup("Warnungen");
  saveRuleGroups(groups);

  const rules = loadRules();
  const uid = () => Math.random().toString(36).slice(2, 10);

  // Regel 1: "Urlaubsmodus" – manuell start-/stoppbar, ohne Aktivierungs-
  // bedingungen und ohne Aktionen. Die Ausschaltbedingungen sind bewusst
  // widersprüchlich (Überschuss > 0 UND Überschuss < 0), sodass die Regel nie
  // von selbst endet – sie wird nur manuell beendet. Auf der Übersicht sichtbar.
  if (!rules.some((r) => r.name === "Urlaubsmodus")) {
    rules.push({
      id: "rule_" + uid(),
      name: "Urlaubsmodus",
      enabled: false,          // nicht scharf: reine manuelle Info-Regel
      groupId: infoGid,
      onWhen: { logic: "and", conditions: [] },
      offWhen: {
        logic: "and",
        conditions: [
          { id: uid(), kind: "metric", metric: "ueberschuss", op: ">", value: 0 },
          { id: uid(), kind: "metric", metric: "ueberschuss", op: "<", value: 0 },
        ],
      },
      onActions: [],
      offActions: [],
      notifyOnActivate: false,
      showOnOverview: true,
    });
  }

  // Regel 2: "Wasserverbrauch im Urlaub" – scharf. Wenn der Urlaubsmodus läuft
  // UND im laufenden Slot Wasser verbraucht wird (> 0 L), Push-Warnung.
  if (!rules.some((r) => r.name === "Wasserverbrauch im Urlaub")) {
    const urlaub = rules.find((r) => r.name === "Urlaubsmodus");
    rules.push({
      id: "rule_" + uid(),
      name: "Wasserverbrauch im Urlaub",
      enabled: true,           // scharf gestellt
      groupId: warnGid,
      onWhen: {
        logic: "and",
        conditions: [
          { id: uid(), kind: "ruleRunning", ruleId: urlaub?.id, ruleRunningExpected: true },
          { id: uid(), kind: "metric", metric: "wasserverbrauch", op: ">", value: 0 },
        ],
      },
      offWhen: { logic: "and", conditions: [] },
      onActions: [
        { type: "notify", message: "ACHTUNG - WASSERVERBRAUCH ERKANNT!" },
      ],
      offActions: [],
      notifyOnActivate: false,
      showOnOverview: false,
    });
  }
  saveRules(rules);
}
// Migration wird ans Ende der DB-Initialisierung verschoben (nach ALLEN
// CREATE-TABLE-Statements), damit auch spät angelegte Tabellen (Anomalie,
// EEBUS-Logs) als Ziel existieren und übernommen werden. Aufruf: siehe unten.

export function addRuleLog(ruleId: string, ruleName: string, event: string, result: string): void {
  db.prepare("INSERT INTO rule_log (ts, ruleId, ruleName, event, result) VALUES (?, ?, ?, ?, ?)").run(
    new Date().toISOString(),
    ruleId,
    ruleName,
    event,
    result
  );
}

export function getRuleLog(limit = 100): Array<{ ts: string; ruleId: string; ruleName: string; event: string; result: string }> {
  return db
    .prepare("SELECT ts, ruleId, ruleName, event, result FROM rule_log ORDER BY id DESC LIMIT ?")
    .all(limit) as any[];
}
