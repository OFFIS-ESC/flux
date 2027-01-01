// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Kleine Nachbauten der REST-Schnittstellen von ioBroker und openHAB für Tests, nach deren Quelltext
// (iobroker.rest-api 4.3, openhab-core ItemResource).

import http from "node:http";

const lausche = (f: (req: http.IncomingMessage, url: URL, body: string, res: http.ServerResponse) => void, port = 0) =>
  new Promise<http.Server>((ok) => {
    const s = http.createServer((req, res) => {
      let b = "";
      req.on("data", (d) => (b += d));
      req.on("end", () => f(req, new URL(req.url!, "http://x"), b, res));
    });

    s.listen(port, "127.0.0.1", () => ok(s));
  });

const js = (res: http.ServerResponse, code: number, j?: unknown) => {
  res.writeHead(code, { "Content-Type": "application/json" });
  res.end(j === undefined ? "" : JSON.stringify(j));
};

const passt = (f: string, id: string) => new RegExp(`^${f.replace(/[.+]/g, "\\$&").replace(/\*/g, ".*")}$`).test(id);

export async function ioBroker(x: { passwort?: string; bulk?: boolean; port?: number } = {}) {
  const punkt = (name: string, type: string, role: string, unit?: string, o: object = {}) => ({
    type: "state",
    common: { name, type, role, unit, read: true, write: false, ...o },
  });

  const objekte: Record<string, any> = {
    "system.adapter.rest-api.0": { type: "instance", common: { installedVersion: "4.3.1" } },
    "system.adapter.admin.0.alive": punkt("alive", "boolean", "indicator.state"),
    "enum.rooms.wohnen": {
      _id: "enum.rooms.wohnen",
      type: "enum",
      common: { name: { de: "Wohnzimmer", en: "Living" }, members: ["hm-rpc.0.ABC", "shelly.0.SHEM-3#485519#1"] },
    },
    "shelly.0.SHEM-3#485519#1": { type: "device", common: { name: "Stromzähler" } },
    "shelly.0.SHEM-3#485519#1.Total.InstantPower": punkt("Leistung", "number", "value.power", "W"),
    "shelly.0.SHEM-3#485519#1.Total.Bezug": punkt("Bezug gesamt", "number", "value.energy", "Wh"),
    "shelly.0.SHEM-3#485519#1.Total.Einspeisung": punkt("Einspeisung gesamt", "number", "value.energy", "Wh"),
    "shelly.0.SHEM-3#485519#1.Total.Heute": punkt("Bezug heute", "number", "value.energy", "Wh"),
    "sonoff.0.Pumpe": { type: "channel", common: { name: "Umwälzpumpe" } },
    "sonoff.0.Pumpe.POWER": punkt("Schalter", "boolean", "switch", undefined, { write: true }),
    "sonoff.0.Pumpe.Leistung": punkt("Leistung", "number", "value.power", "W"),
    "hm-rpc.0.ABC": { type: "device", common: { name: "Thermostat" } },
    "hm-rpc.0.ABC.1": { type: "channel", common: { name: "Thermostat:1" } },
    "hm-rpc.0.ABC.1.IST": punkt("Ist", "number", "value.temperature", "°C"),
    "hm-rpc.0.ABC.1.SOLL": punkt("Soll", "number", "level.temperature", "°C", { write: true }),
    "hm-rpc.0.JAL": { type: "device", common: { name: "Jalousie Süd" } },
    "hm-rpc.0.JAL.1.LEVEL": punkt("Level", "number", "level.blind", "%", { write: true, min: 0, max: 100 }),
    "hm-rpc.0.JAL.1.STOP": punkt("Stop", "boolean", "button.stop.blind", undefined, { write: true }),
    "hue.0.Lampe": { type: "channel", common: { name: "Stehlampe" } },
    "hue.0.Lampe.bri": punkt("Helligkeit", "number", "level.dimmer", "%", { write: true, min: 0, max: 100 }),
    "hm-rpc.0.FENSTER.1.STATE": punkt("Küchenfenster", "boolean", "sensor.window"),
    "hm-rpc.0.TUER.1.STATE": punkt("Haustür Schloss", "boolean", "switch", undefined, { write: true }),
    "hm-rpc.0.TUER.1.LOCK": punkt("Riegel", "boolean", "switch.lock", undefined, { write: true }),
  };

  const werte: Record<string, any> = {};
  const setze = (id: string, val: unknown, ack = true, q = 0) => {
    werte[id] = { val, ack, ts: Math.max(Date.now(), (werte[id]?.ts ?? 0) + 1), q };
  };

  for (const [id, v] of Object.entries({
    "shelly.0.SHEM-3#485519#1.Total.InstantPower": 1250,
    "shelly.0.SHEM-3#485519#1.Total.Bezug": 4200000,
    "shelly.0.SHEM-3#485519#1.Total.Einspeisung": 900000,
    "shelly.0.SHEM-3#485519#1.Total.Heute": 3300,
    "sonoff.0.Pumpe.POWER": false,
    "sonoff.0.Pumpe.Leistung": 45,
    "hm-rpc.0.ABC.1.IST": 21.4,
    "hm-rpc.0.ABC.1.SOLL": 22,
    "hm-rpc.0.JAL.1.LEVEL": 100,
    "hue.0.Lampe.bri": 40,
    "hm-rpc.0.FENSTER.1.STATE": true,
    "hm-rpc.0.TUER.1.STATE": false,
    "hm-rpc.0.TUER.1.LOCK": false,
  })) {
    setze(id, v);
  }

  const schreiben: Array<{ id: string; val: any; ack: boolean }> = [];
  const server = await lausche((req, url, body, res) => {
    if (x.passwort && req.headers.authorization !== `Basic ${Buffer.from(`flux:${x.passwort}`).toString("base64")}`) {
      return js(res, 401, { error: "Invalid password or user name: system.user.flux" });
    }
    const p = url.pathname;
    const m = req.method;
    const j = body ? JSON.parse(body) : null;
    if (p === "/v1/objects") {
      return js(
        res,
        200,
        Object.fromEntries(
          Object.entries(objekte).filter(
            ([id, o]) => passt(url.searchParams.get("filter") ?? "*", id) && o.type === url.searchParams.get("type"),
          ),
        ),
      );
    }

    if (p === "/v1/states" && m === "GET") {
      return js(
        res,
        200,
        Object.fromEntries(Object.entries(werte).filter(([id]) => passt(url.searchParams.get("filter") ?? "*", id))),
      );
    }

    if (p === "/v1/states" && m === "PATCH") {
      if (x.bulk === false) return js(res, 404, { error: "not found" });
      for (const s of j) {
        schreiben.push(s);
        setze(s.id, s.val, s.ack, s.q);
      }
      return js(res, 200, []);
    }

    const teil = /^\/v1\/(state|object)\/(.+)$/.exec(p);
    if (!teil) return js(res, 404, { error: "not found" });
    const ids = teil[2].split(",").map(decodeURIComponent);
    if (teil[1] === "object") {
      if (m === "PUT") {
        objekte[ids[0]] = j;
        return js(res, 200, j);
      }
      if (!objekte[ids[0]]) return js(res, 404, { error: "object not found" });
      delete objekte[ids[0]];
      delete werte[ids[0]];
      return js(res, 200, {});
    }

    if (ids.some((i) => !objekte[i])) return js(res, 404, { error: "ID not found" });
    if (m === "PATCH") {
      schreiben.push({ id: ids[0], ...j });
      setze(ids[0], j.val, j.ack, j.q);
      return js(res, 200, { val: j.val, id: ids[0] });
    }

    const l = ids.map((id) => ({ ...werte[id], id }));
    js(res, 200, l.length === 1 ? l[0] : l);
  }, x.port);

  return { server, objekte, werte, setze, schreiben, adresse: `127.0.0.1:${(server.address() as any).port}` };
}

export async function openHab(x: { token?: string; port?: number } = {}) {
  const item = (
    name: string,
    type: string,
    state: string,
    label: string,
    tags: string[] = [],
    punkt?: string,
    mehr: object = {},
  ) => ({
    name,
    type,
    state,
    label,
    tags,
    groupNames: [],
    editable: true,
    ...(punkt ? { metadata: { semantics: { value: "Point", config: { isPointOf: punkt } } } } : {}),
    ...mehr,
  });

  const items: any[] = [
    {
      ...item("Wohnzimmer", "Group", "NULL", "Wohnzimmer", ["LivingRoom"]),
      metadata: { semantics: { value: "Location_Indoor_Room_LivingRoom", config: {} } },
    },
    {
      ...item("PVAnlage", "Group", "NULL", "PV-Anlage Süd", ["Inverter"]),
      metadata: { semantics: { value: "Equipment_Inverter", config: {} } },
    },
    {
      ...item("Heizung", "Group", "NULL", "Heizkörper", ["RadiatorControl"]),
      metadata: { semantics: { value: "Equipment_RadiatorControl", config: { hasLocation: "Wohnzimmer" } } },
    },
    {
      ...item("Haustuer", "Group", "NULL", "Haustür", ["Lock"]),
      metadata: { semantics: { value: "Equipment_Lock", config: {} } },
    },
    item("PV_Leistung", "Number:Power", "3.2 kW", "Leistung", ["Measurement", "Power"], "PVAnlage"),
    item("PV_Ertrag", "Number:Energy", "12345 kWh", "Ertrag gesamt", ["Measurement", "Energy"], "PVAnlage"),
    item("Heizung_Ist", "Number:Temperature", "20.5 °C", "Ist", ["Measurement", "Temperature"], "Heizung"),
    item("Heizung_Soll", "Number:Temperature", "21 °C", "Soll", ["Setpoint", "Temperature"], "Heizung"),
    item("Alt_Leistung", "Number", "88", "Alter Zähler", [], undefined, { stateDescription: { pattern: "%.0f W" } }),
    item("Pumpe", "Switch", "OFF", "Gartenpumpe"),
    item("Rollladen", "Rollershutter", "30", "Rollladen Bad"),
    item("Lampe", "Dimmer", "0", "Deckenlampe"),
    item("Fenster", "Contact", "OPEN", "Fenster Bad"),
    item("Tuer_Auf", "Switch", "OFF", "Öffnen", [], "Haustuer"),
    item("Leer", "Number:Power", "NULL", "Leerer Wert"),
  ];

  const befehle: Array<[string, string]> = [];
  const stroeme = new Set<http.ServerResponse>();
  const server = await lausche((req, url, body, res) => {
    const admin = !x.token || req.headers.authorization === `Bearer ${x.token}`;
    const m = req.method;
    const teil = /^\/rest\/items\/(\w+)(\/state)?$/.exec(url.pathname);
    const i = teil && items.find((y) => y.name === teil[1]);
    if (url.pathname === "/rest/") return js(res, 200, { runtimeInfo: { version: "5.1.0" } });
    if (url.pathname === "/rest/events") {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(":\n\n");
      stroeme.add(res);
      return;
    }

    if (url.pathname === "/rest/items") {
      const f = url.searchParams.get("fields")?.split(",");
      return js(
        res,
        200,
        items.map((y) => (f ? Object.fromEntries(f.filter((k) => k in y).map((k) => [k, y[k]])) : y)),
      );
    }

    if (!teil) return js(res, 404, { error: { message: "not found" } });
    if (teil[2] && m === "PUT") {
      if (!i) return js(res, 404);
      i.state = body;
      return js(res, 202);
    }

    if (m === "POST") {
      if (!i) return js(res, 404);
      befehle.push([i.name, body]);
      i.state = body === "UP" ? "0" : body === "DOWN" ? "100" : body;
      return js(res, 200);
    }

    if (!admin) return js(res, 401, { error: { message: "Authentication required" } });
    if (m === "PUT") {
      const j = JSON.parse(body);
      if (j.name !== teil[1]) return js(res, 400);
      if (i) {
        Object.assign(i, j);
      } else {
        items.push({ state: "NULL", ...j });
      }

      return js(res, i ? 200 : 201, j);
    }

    if (m === "DELETE") {
      if (!i) return js(res, 404);
      items.splice(items.indexOf(i), 1);
      return js(res, 200);
    }

    js(res, 405);
  }, x.port);

  const melde = (name: string, value: string) => {
    for (const s of stroeme) {
      s.write(
        `event: message\ndata: ${JSON.stringify({ topic: `openhab/items/${name}/command`, payload: JSON.stringify({ type: "OnOff", value }), type: "ItemCommandEvent" })}\n\n`,
      );
    }
  };

  return { server, items, befehle, melde, stroeme, adresse: `127.0.0.1:${(server.address() as any).port}` };
}
