// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Automatisierungsregeln und ihr Protokoll.

import type { AutomationRule, RuleGroup } from "../types.js";
import { db, getSetting, setSetting } from "./verbindung.js";

// Alle Regeln der Automatisierung, auch die abgeschalteten.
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

// Alle Regeln speichern.
export function saveRules(rules: AutomationRule[]): void {
  setSetting("automationRules", JSON.stringify(rules));
}

// Gruppen, in denen die Regeln angezeigt werden.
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

// Gruppen der Regeln speichern.
export function saveRuleGroups(groups: RuleGroup[]): void {
  setSetting("automationRuleGroups", JSON.stringify(groups));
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
    result,
  );
}

// Was die Regeln zuletzt getan haben, neueste zuerst.
export function getRuleLog(
  limit = 100,
): Array<{ ts: string; ruleId: string; ruleName: string; event: string; result: string }> {
  return db
    .prepare("SELECT ts, ruleId, ruleName, event, result FROM rule_log ORDER BY id DESC LIMIT ?")
    .all(limit) as any[];
}
