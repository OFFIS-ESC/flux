// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Verlauf und Bewertung von Anomalien.

import type { Anomalie } from "../types.js";
import { db } from "./verbindung.js";

const ANOMALIE_LOG_MAX = 500;
const insertAnomalieStmt = db.prepare("INSERT INTO anomalie_log (ts, data) VALUES (?, ?)");

const trimAnomalieStmt = db.prepare(
  "DELETE FROM anomalie_log WHERE id NOT IN (SELECT id FROM anomalie_log ORDER BY id DESC LIMIT ?)",
);

const loadAnomalieStmt = db.prepare("SELECT data FROM anomalie_log ORDER BY id DESC LIMIT ?");

// Beendete Auffälligkeit speichern.
export function persistAnomalie(a: unknown): void {
  try {
    const ts = (a as { beendetAm?: string }).beendetAm ?? new Date().toISOString();
    insertAnomalieStmt.run(ts, JSON.stringify(a));
    trimAnomalieStmt.run(ANOMALIE_LOG_MAX);
  } catch {
    /* best-effort */
  }
}

// Letzte Auffälligkeiten, neueste zuerst.
export function loadAnomalieHistorie(limit: number): Anomalie[] {
  try {
    const rows = loadAnomalieStmt.all(Math.min(limit, ANOMALIE_LOG_MAX)) as unknown as Array<{ data: string }>;
    return rows
      .map((r) => {
        try {
          return JSON.parse(r.data);
        } catch {
          return null;
        }
      })
      .filter((x) => x != null);
  } catch {
    return [];
  }
}

const ANOMALIE_FB_MAX = 1000;
const insertAnomFbStmt = db.prepare("INSERT INTO anomalie_feedback (anom_id, ts, feedback, data) VALUES (?, ?, ?, ?)");

const trimAnomFbStmt = db.prepare(
  "DELETE FROM anomalie_feedback WHERE id NOT IN (SELECT id FROM anomalie_feedback ORDER BY id DESC LIMIT ?)",
);

const loadAnomFbStmt = db.prepare("SELECT data FROM anomalie_feedback ORDER BY id DESC LIMIT ?");
const existsAnomFbStmt = db.prepare("SELECT id FROM anomalie_feedback WHERE anom_id = ? LIMIT 1");
const updateAnomFbStmt = db.prepare("UPDATE anomalie_feedback SET feedback = ?, ts = ?, data = ? WHERE anom_id = ?");

// Rückmeldung des Nutzers speichern.
export function persistAnomalieFeedback(anomalie: any): void {
  try {
    const anomId = String(anomalie?.id ?? "");
    const rueckmeldung = String(anomalie?.feedback ?? "");
    const ts = String(anomalie?.feedbackAm ?? new Date().toISOString());
    if (!anomId || !rueckmeldung) return;
    // Falls schon ein Feedback zu dieser Anomalie existiert -> aktualisieren.
    const vorhanden = existsAnomFbStmt.get(anomId);
    if (vorhanden) {
      updateAnomFbStmt.run(rueckmeldung, ts, JSON.stringify(anomalie), anomId);
    } else {
      insertAnomFbStmt.run(anomId, ts, rueckmeldung, JSON.stringify(anomalie));
      trimAnomFbStmt.run(ANOMALIE_FB_MAX);
    }
  } catch {
    /* best-effort */
  }
}

// Letzte Rückmeldungen, neueste zuerst.
export function loadAnomalieFeedback(limit: number): Anomalie[] {
  try {
    const rows = loadAnomFbStmt.all(Math.min(limit, ANOMALIE_FB_MAX)) as unknown as Array<{ data: string }>;
    return rows
      .map((r) => {
        try {
          return JSON.parse(r.data);
        } catch {
          return null;
        }
      })
      .filter((x) => x != null);
  } catch {
    return [];
  }
}

// Feedback auf eine bereits BEENDETE Anomalie (in anomalie_log) setzen. Aktualisiert
// den Historie-Eintrag UND schreibt ins Feedback-Protokoll. Gibt true, wenn der
// Eintrag gefunden wurde.
const findAnomLogStmt = db.prepare("SELECT id, data FROM anomalie_log ORDER BY id DESC LIMIT 500");
const updateAnomLogStmt = db.prepare("UPDATE anomalie_log SET data = ? WHERE id = ?");

// Rückmeldung an der gespeicherten Auffälligkeit nachtragen. false, wenn es sie nicht mehr gibt.
export function updateAnomalieFeedback(anomId: string, feedback: string, ts: string): boolean {
  try {
    const rows = findAnomLogStmt.all() as unknown as Array<{ id: number; data: string }>;
    for (const zeile of rows) {
      let obj: any;
      try {
        obj = JSON.parse(zeile.data);
      } catch {
        continue;
      }

      if (obj?.id === anomId) {
        obj.feedback = feedback;
        obj.feedbackAm = ts;
        updateAnomLogStmt.run(JSON.stringify(obj), zeile.id);
        persistAnomalieFeedback(obj);
        return true;
      }
    }

    return false;
  } catch {
    return false;
  }
}
