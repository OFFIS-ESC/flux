// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Eine neue Installation ist vom ersten Start an geschützt. Geprüft wird das ganze Programm, nicht nur ein Teil davon.
import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const wurzel = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const NODE = ["--disable-warning=ExperimentalWarning", "--import", "tsx"];
const PORT = 3991;
const basis = `http://127.0.0.1:${PORT}`;
const neuerOrdner = () => mkdtempSync(path.join(tmpdir(), "flux-start-"));
let p: ChildProcess | null = null;

async function stoppe() {
  if (!p) return;
  const x = p;
  p = null;
  if (x.exitCode === null) {
    x.kill();
    await new Promise((ok) => x.once("exit", ok));
  }
}

async function starte(daten: string, umgebung: Record<string, string> = {}) {
  await stoppe();
  p = spawn(process.execPath, [...NODE, "src/index.ts"], {
    cwd: wurzel,
    stdio: "ignore",
    env: { ...process.env, FLUX_DATEN: daten, FLUX_PORT: String(PORT), FLUX_DEMO: "", ...umgebung },
  });

  for (let i = 0; i < 150; i++) {
    if (
      await fetch(`${basis}/api/health`).then(
        (r) => r.ok,
        () => false,
      )
    ) {
      return;
    }

    await new Promise((ok) => setTimeout(ok, 200));
  }

  throw new Error("FLUX startet nicht");
}

after(stoppe);

const ruf = async (pfad: string, body?: unknown, kopf: Record<string, string> = {}, m = body ? "POST" : "GET") => {
  const r = await fetch(basis + pfad, {
    method: m,
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...kopf },
    body: body ? JSON.stringify(body) : undefined,
  });

  return {
    s: r.status,
    j: (await r.json().catch(() => null)) as any,
    c: { Cookie: (r.headers.get("set-cookie") ?? "").split(";")[0] },
  };
};

const frage = (daten: string, sql: string, ...w: string[]) => {
  const d = new DatabaseSync(path.join(daten, "hems.db"));
  try {
    d.exec("PRAGMA busy_timeout = 5000");
    return sql.startsWith("SELECT") ? d.prepare(sql).all(...w) : d.prepare(sql).run(...w);
  } finally {
    d.close();
  }
};

test("neue Installation: mit „flux“ kommt man nur bis zum eigenen Passwort", async () => {
  const daten = neuerOrdner();
  await starte(daten);
  assert.equal((await ruf("/api/state")).s, 401);
  assert.equal((await ruf("/api/auth/status")).j.start, "flux");
  const a = await ruf("/api/auth/anmelden", { passwort: "flux" });
  assert.equal(a.s, 200);
  assert.equal((await ruf("/api/auth/status", undefined, a.c)).j.passwortAendern, true);
  for (const x of [
    "/api/state",
    "/api/sources",
    "/api/settings/export",
    "/api/auth/uebersicht",
    "/API/state",
    "/api/stream",
  ]) {
    const r = await ruf(x, undefined, a.c);
    assert.equal(r.s, 403, x);
    assert.equal(r.j.passwortAendern, true, x);
  }

  for (const [x, b] of [
    ["/api/auth/aus", { alt: "flux" }],
    ["/api/auth/schluessel", { name: "x", recht: "alles" }],
    ["/api/auth/nutzer", { name: "x", stufe: "verwalten", passwort: "lang-genug" }],
  ] as const) {
    assert.equal((await ruf(x, b, a.c)).s, 403, x);
  }

  assert.equal((await ruf("/api/auth/passwort", { neu: "flux" }, a.c)).s, 400);

  const b = await ruf("/api/auth/passwort", { neu: "mein-eigenes" }, a.c);
  assert.equal(b.s, 200);
  assert.equal((await ruf("/api/state", undefined, b.c)).s, 200);
  assert.equal((await ruf("/api/state", undefined, a.c)).s, 401);
  assert.equal((await ruf("/api/auth/anmelden", { passwort: "flux" })).s, 401);
  const st = (await ruf("/api/auth/status", undefined, b.c)).j;
  assert.equal(st.start, null);
  assert.equal(st.passwortAendern, false);

  // Vergessen: Der Befehl setzt auf das Startpasswort zurück, statt FLUX zu öffnen.
  execFileSync(process.execPath, [...NODE, "src/passwortReset.ts"], {
    cwd: wurzel,
    env: { ...process.env, FLUX_DATEN: daten },
    stdio: "pipe",
  });

  assert.equal((await ruf("/api/state", undefined, b.c)).s, 401);
  const c = await ruf("/api/auth/anmelden", { passwort: "flux" });
  assert.equal((await ruf("/api/state", undefined, c.c)).s, 403);

  // Bewusst ausgeschaltet bleibt aus, auch nach einem Neustart ohne Quellen.
  const d = await ruf("/api/auth/passwort", { neu: "noch-ein-eigenes" }, c.c);
  assert.equal((await ruf("/api/auth/aus", { alt: "noch-ein-eigenes" }, d.c)).s, 200);
  await starte(daten);
  assert.equal((await ruf("/api/state")).s, 200);
});

test("bestehende Installation ohne Passwort wird nicht ausgesperrt", async () => {
  const daten = neuerOrdner();
  await starte(daten);
  await stoppe();
  frage(daten, "DELETE FROM settings WHERE key LIKE 'zugriff%'");
  frage(
    daten,
    "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
    "sourcesConfig",
    JSON.stringify([
      { id: "x", label: "X", role: "info", url: "", enabled: false, intervalSec: 60, timeoutMs: 500, fields: [] },
    ]),
  );

  await starte(daten);
  assert.equal((await ruf("/api/state")).s, 200);
  assert.equal((await ruf("/api/auth/status")).j.aktiv, false);
});

test("als App in Home Assistant gibt es kein Startpasswort, der direkte Weg bleibt zu", async () => {
  await starte(neuerOrdner(), { FLUX_HA_APP: "1", SUPERVISOR_TOKEN: "x" });
  assert.equal((await ruf("/api/auth/status")).j.start, "seitenleiste");
  assert.equal((await ruf("/api/state")).s, 401);
  const r = await ruf("/api/auth/anmelden", { passwort: "flux" });
  assert.equal(r.s, 403);
  assert.match(r.j.error, /Seitenleiste/);
});
