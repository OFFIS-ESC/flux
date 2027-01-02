// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Was die Seite „Netzsteuerung“ vom Server bekommt und dort speichert.
import type { Wechselrichter, WrAnlage } from "./LppWechselrichter";

export interface Grenze {
  aktiv: boolean;
  wert: number;
  dauerSek: number | null;
  gesetztAm: string | null;
  gueltigBis: string | null;
}

interface Ausfall {
  wert: number;
  dauerSek: number;
}

export interface EeKonfig {
  enabled: boolean;
  steuerboxSki: string;
  eigenerSki: string;
  lpcFailsafe: Ausfall;
  lppFailsafe: Ausfall;
}

export interface EeStand extends Omit<EeKonfig, "steuerboxSki" | "eigenerSki"> {
  steuerboxSki: string | null;
  eigenerSki: string | null;
  verbunden: boolean;
  letzterKontakt: string | null;
  heartbeatOk: boolean;
  letzterHeartbeat: string | null;
  lpc: Grenze;
  lpp: Grenze;
  failsafeAktiv: boolean;
}

export interface LpcKonfig {
  enabled: boolean;
  steuve: Array<{ id: string; name: string; sourceId: string }>;
  warnschwelleProzent: number;
}

export interface LpcStatus {
  limitAktiv: boolean;
  limitW: number;
  summeW: number;
  auslastungProzent: number;
  status: string;
  ausAnlage: boolean;
  mindestAusAnlage: boolean;
  einzel: Array<{ id: string; name: string; leistungW: number; gemessen?: boolean }>;
  anzahlSteuVe: number;
  berechnetesLimitW: number;
  berechnetFormel: string;
  abweichungBerechnetW: number | null;
}

export interface LppKonfig {
  enabled: boolean;
  scharf: boolean;
  inverter: Wechselrichter[];
  persistent: boolean;
  reserveW: number;
  regelIntervalSek: number;
}

export interface Entwurf {
  ee: EeKonfig;
  lpc: LpcKonfig;
  lpp: LppKonfig;
}

export interface Daten extends Entwurf {
  box: boolean;
  nurHier: Array<{ id: string; name: string; sourceId: string; teil?: string }>;
  wrAnlage: Record<string, WrAnlage>;
  begrenzt: Array<{ id: string; name: string; inListe: boolean }>;
  stand: EeStand;
  lpcStatus: LpcStatus;
  lpcLog: any[];
  lppLog: any[];
  regel: { limitAktiv: boolean; limitW: number; sollProzent: Record<string, number> };
  log: Array<{ ts: string; useCase: string; art: string; text: string }>;
  helfer: { laeuft: boolean; ownSki?: string; remoteSki?: string; connected?: boolean };
}
