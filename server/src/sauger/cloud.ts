// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zugang zur Cloud von Dreame und Mova: Anmeldung, Geräteliste, Messwerte, Befehle, Reinigungsverlauf und
// Kartendateien. Der Roboter hat keine offene Schnittstelle im Heimnetz, deshalb führt der Weg über den Hersteller.
// Ablauf nach github.com/didiervanuffelen/Homey.Mova (MIT, Copyright (c) 2026 Didier) und
// github.com/Tasshack/dreame-vacuum (MIT, Copyright (c) 2022 Tasshack).
import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import { createHash } from "node:crypto";
import { APP_VERSION } from "../version.js";
import { NichtErreichbar } from "./antrieb.js";

export type Marke = "mova" | "dreame";

export interface Konto {
  marke: Marke;
  region: string;
  nutzer: string;
  passwort: string;
}

export interface CloudGeraet {
  did: string;
  name: string;
  modell: string;
  domain: string;
  uid: string;
  online: boolean;
}

export interface Ergebnis {
  siid: number;
  piid: number;
  code?: number;
  value?: unknown;
}

export const REGIONEN: Array<[string, string]> = [
  ["eu", "Europa"],
  ["us", "Amerika"],
  ["sg", "Asien (Singapur)"],
  ["cn", "China"],
  ["kr", "Korea"],
  ["ru", "Russland"],
];

const HAUS: Record<Marke, { domain: string; mandant: string; app: string }> = {
  mova: { domain: "iot.mova-tech.com", mandant: "000002", app: "MOVAhome" },
  dreame: { domain: "iot.dreame.tech", mandant: "000000", app: "Dreamehome" },
};

const CLIENT = "Basic ZHJlYW1lX2FwcHYxOkFQXmR2QHpAU1FZVnhOODg=";
const SALZ = "RAylYC%fmSKp7%Tq";
const ZEIT_MS = 15_000;
const SPERRE_MS = 30 * 60_000;

// Fehler bei der Anmeldung. Danach ruht der Zugang eine Weile, damit der Hersteller das Konto nicht sperrt.
export class Anmeldefehler extends Error {}

export class Cloud {
  private token = "";
  private erneuern = "";
  private bis = 0;
  private uid = "";
  private nr = Math.floor(Date.now() / 1000) % 100000;
  private gesperrtBis = 0;
  private grund = "";
  private laufend: Promise<void> | null = null;
  constructor(readonly konto: Konto) {}
  private get basis(): string {
    return `https://${this.konto.region}.${HAUS[this.konto.marke].domain}:13267`;
  }
  private async hole(pfad: string, art: string, inhalt: string, token?: string): Promise<any> {
    let antwort: Response;
    try {
      antwort = await fetch(this.basis + pfad, {
        method: "POST",
        signal: AbortSignal.timeout(ZEIT_MS),
        body: inhalt,
        headers: {
          Accept: "*/*",
          "Content-Type": art,
          "User-Agent": `FLUX/${APP_VERSION}`,
          Authorization: CLIENT,
          "Tenant-Id": HAUS[this.konto.marke].mandant,
          ...(token ? { "Dreame-Auth": token } : {}),
        },
      });
    } catch (e: any) {
      throw new Error(
        e?.name === "TimeoutError"
          ? "Die Cloud des Herstellers antwortet nicht"
          : "Die Cloud des Herstellers ist nicht erreichbar",
        { cause: e },
      );
    }

    const text = await antwort.text();
    let daten: any = null;
    try {
      daten = text ? JSON.parse(text) : null;
    } catch {
      /* keine JSON-Antwort */
    }

    if (!antwort.ok) {
      throw Object.assign(
        new Error(
          `Die Cloud des Herstellers meldet Fehler ${antwort.status}${daten?.msg || daten?.error_description ? `: ${String(daten.error_description ?? daten.msg).slice(0, 120)}` : ""}`,
        ),
        { status: antwort.status },
      );
    }

    return daten;
  }
  private async melde(was: Record<string, string>): Promise<void> {
    const antwort = await this.hole(
      "/dreame-auth/oauth/token",
      "application/x-www-form-urlencoded",
      new URLSearchParams({ platform: "IOS", scope: "all", ...was }).toString(),
    );

    const daten = antwort?.access_token ? antwort : (antwort?.data ?? {});
    if (!daten.access_token) {
      throw Object.assign(new Error(String(antwort?.error_description ?? antwort?.msg ?? "keine Freigabe erhalten")), {
        status: 401,
      });
    }

    this.token = daten.access_token;
    this.erneuern = daten.refresh_token ?? "";
    this.uid = String(daten.uid ?? this.uid);
    this.bis = Date.now() + (Number(daten.expires_in) || 3600) * 1000;
  }
  // Anmelden oder die Anmeldung verlängern. Gleichzeitige Aufrufe teilen sich einen Versuch.
  private anmelden(): Promise<void> {
    return (this.laufend ??= this.meldeAn().finally(() => {
      this.laufend = null;
    }));
  }
  private async meldeAn(): Promise<void> {
    if (this.token && Date.now() < this.bis - 60_000) return;
    if (Date.now() < this.gesperrtBis) throw new Anmeldefehler(this.grund);
    if (!this.konto.nutzer || !this.konto.passwort) throw new Anmeldefehler("E-Mail oder Passwort fehlt");
    if (this.erneuern) {
      const t = this.erneuern;
      this.erneuern = "";
      try {
        return await this.melde({ grant_type: "refresh_token", refresh_token: t });
      } catch {
        /* dann mit Passwort */
      }
    }

    try {
      await this.melde({
        grant_type: "password",
        username: this.konto.nutzer,
        password: createHash("md5")
          .update(this.konto.passwort + SALZ, "utf8")
          .digest("hex"),
        type: "account",
      });
    } catch (e: any) {
      if (!(e?.status >= 400 && e.status < 500)) throw e;
      this.gesperrtBis = Date.now() + SPERRE_MS;
      this.grund = `Anmeldung abgelehnt (${String(e.message).slice(0, 140)}). Prüfe E-Mail, Passwort und Region. Wer sich in der App ${HAUS[this.konto.marke].app} mit Apple oder Google anmeldet, legt dort zuerst ein Passwort fest. FLUX versucht es in 30 Minuten erneut, nach einer Änderung sofort.`;
      throw new Anmeldefehler(this.grund);
    }
  }
  private async frage(pfad: string, daten: unknown): Promise<any> {
    await this.anmelden();
    try {
      return await this.hole(pfad, "application/json", JSON.stringify(daten), this.token);
    } catch (e: any) {
      if (e?.status !== 401) throw e;
      this.bis = 0;
      await this.anmelden();
      return this.hole(pfad, "application/json", JSON.stringify(daten), this.token);
    }
  }
  // Alle Saugroboter des Kontos.
  async geraete(): Promise<CloudGeraet[]> {
    const antwort = await this.frage("/dreame-user-iot/iotuserbind/device/listV2", { page: 1, pageSize: 100 });
    const eintraege =
      antwort?.data?.page?.records ??
      antwort?.data?.records ??
      antwort?.data?.list ??
      (Array.isArray(antwort?.data) ? antwort.data : []);
    return (eintraege as any[])
      .filter((g) => g?.did && /\.vacuum\./.test(String(g.model)))
      .map((g) => ({
        did: String(g.did),
        name: String(g.customName || g.deviceInfo?.displayName || g.model),
        modell: String(g.model),
        domain: String(g.bindDomain ?? ""),
        uid: String(g.masterUid ?? this.uid),
        online: g.online !== false,
      }));
  }
  private async sende(geraet: CloudGeraet, method: string, params: unknown): Promise<any> {
    const id = ++this.nr;
    const antwort = await this.frage(
      `/dreame-iot-com-${(geraet.domain || this.konto.region).split(".")[0]}/device/sendCommand`,
      {
        did: geraet.did,
        id,
        data: { did: geraet.did, id, method, params },
      },
    );

    if (antwort?.code === 80001) throw new NichtErreichbar("Der Roboter ist offline");
    if (antwort?.code) {
      throw new Error(
        `Der Roboter hat den Befehl abgelehnt (${antwort.code}${antwort.msg ? `, ${String(antwort.msg).slice(0, 80)}` : ""})`,
      );
    }

    return antwort?.data ?? antwort;
  }
  // Messwerte lesen. Was das Gerät nicht kennt, fehlt in der Antwort.
  async lies(g: CloudGeraet, l: ReadonlyArray<readonly [number, number]>): Promise<Ergebnis[]> {
    const d = await this.sende(
      g,
      "get_properties",
      l.map(([siid, piid]) => ({ did: g.did, siid, piid })),
    );

    const r = Array.isArray(d) ? d : (d?.result ?? []);
    return (r as Ergebnis[]).filter((x) => x && !x.code && x.value != null);
  }
  // Einstellungen schreiben.
  async setze(geraet: CloudGeraet, werte: Array<{ siid: number; piid: number; value: unknown }>): Promise<void> {
    const daten = await this.sende(
      geraet,
      "set_properties",
      werte.map((x) => ({ did: geraet.did, ...x })),
    );

    const ergebnisse = Array.isArray(daten) ? daten : (daten?.result ?? []);
    const ergebnis = (ergebnisse as Ergebnis[]).find((x) => x?.code);
    if (ergebnis)
      throw new Error(`Der Roboter hat die Einstellung ${ergebnis.siid}.${ergebnis.piid} abgelehnt (${ergebnis.code})`);
  }
  // Befehl auslösen, auf Wunsch mit Angaben.
  async tue(
    g: CloudGeraet,
    [siid, aiid]: readonly [number, number],
    ein: Array<{ piid: number; value: unknown }> = [],
  ): Promise<Array<{ piid: number; value: unknown }>> {
    const d = await this.sende(g, "action", { did: g.did, siid, aiid, in: ein });
    const r = d?.result ?? d;
    if (r?.code) throw new Error(`Der Roboter hat den Befehl abgelehnt (${r.code})`);
    return r?.out ?? [];
  }
  // Abgeschlossene Reinigungen ab einem Zeitpunkt (Unix-Sekunden), neueste zuerst.
  async verlauf(geraet: CloudGeraet, seit: number, anzahl = 50): Promise<any[]> {
    const antwort = await this.frage("/dreame-user-iot/iotstatus/history", {
      uid: geraet.uid || this.uid,
      did: geraet.did,
      from: seit || 1687019188,
      limit: anzahl,
      siid: "4",
      eiid: "1",
      region: this.konto.region,
      type: 3,
    });

    return Array.isArray(antwort?.data?.list) ? antwort.data.list : [];
  }
  // Datei aus dem Speicher des Herstellers, etwa eine Karte.
  async datei(geraet: CloudGeraet, name: string): Promise<Buffer> {
    let grund = "keine Adresse erhalten";
    for (const pfad of ["getDownloadUrl", "getOss1dDownloadUrl"]) {
      try {
        const antwort = await this.frage(`/dreame-user-iot/iotfile/${pfad}`, {
          did: geraet.did,
          uid: geraet.uid || this.uid,
          model: geraet.modell,
          filename: name,
          region: this.konto.region,
        });

        const adresse =
          typeof antwort?.data === "string" ? antwort.data : (antwort?.data?.url ?? antwort?.data?.downloadUrl);
        if (typeof adresse !== "string" || !/^https:\/\//.test(adresse)) continue;
        const abruf = await fetch(adresse, { signal: AbortSignal.timeout(ZEIT_MS) });
        if (abruf.ok) return Buffer.from(await abruf.arrayBuffer());
        grund = `Fehler ${abruf.status}`;
      } catch (e) {
        if (e instanceof Anmeldefehler) throw e;
        grund = meldungVon(e);
      }
    }

    throw new Error(`Die Karte konnte nicht geladen werden (${grund})`);
  }
}
