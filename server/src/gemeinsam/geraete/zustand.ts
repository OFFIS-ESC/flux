// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Messwerte und Zustände der Geräte, so wie der Server sie liest und an die Oberfläche weitergibt.
// Fehlt ein Feld, hat das Gerät den Wert nicht gemeldet.

// Leuchte oder Sensor an einer Hue-Bridge.
export interface HueSubDevice {
  serviceId: string; // rid des Dienstes (light/motion/…), stabil
  deviceId: string; // rid des physischen Geräts (owner)
  name: string; // Anzeigename (aus der Hue-App)
  kind: HueKind; // Art des Untergeräts
  room?: string; // Raumname, falls zuordenbar
  // Zustandswerte je nach Art (nur die belegten sind gesetzt):
  on?: boolean; // light: an/aus
  brightness?: number; // light: 0..100
  hatDimmen?: boolean; // light: unterstützt Helligkeit?
  hatFarbe?: boolean; // light: unterstützt Farbe (xy)?
  colorX?: number; // light: aktuelle Farbe X (CIE xy)
  colorY?: number; // light: aktuelle Farbe Y (CIE xy)
  motion?: boolean | null; // motion: Bewegung erkannt (null = ungültig/kein Wert)
  temperature?: number; // temperature: °C
  lightLevel?: number; // light_level: Rohwert (lux-ähnlich, Hue-Skala)
  batteryLevel?: number; // device_power: 0..100
  reachable?: boolean; // aus zigbee_connectivity (status "connected")
  unreachable?: boolean; // seit Karenzzeit unerreichbar -> als "aus" gewertet
  enabled?: boolean; // Sensor aktiviert?
}

// Art eines Hue-Geräts.
export type HueKind =
  "light" | "motion" | "temperature" | "light_level" | "device_power" | "button" | "contact" | "other";

// Datenpunkt eines Homematic-Geräts oder einer Gruppe.
export interface HubSubDevice {
  id: string; // stabile ID (CCU: ise_id des Datenpunkts; HCU: dev:ch:dp)
  channelId: string; // ID des Kanals
  name: string; // Anzeigename (Gerät/Kanal)
  room?: string; // Raum, falls zuordenbar
  kind: HubKind; // abgeleitete Art (switch/sensor/climate/shutter/...)
  datapoint: string; // Name des Datenpunkts (z. B. STATE, LEVEL, shutterLevel)
  wert: number | boolean | string | null; // aktueller Wert
  einheit?: string; // Einheit, falls vorhanden
  schaltbar?: boolean; // kann dieser Datenpunkt gesetzt werden?
  // Für Funktionsgruppen (HCU): kennzeichnet, dass dies eine Gruppe ist, die als
  // Einheit angesteuert wird (nicht ein Einzelgerät).
  istGruppe?: boolean;
  gruppenId?: string; // groupId für Gruppen-Schaltbefehle
  geraetId?: string; // Gerät, zu dem der Wert gehört, wenn der Name dafür nicht eindeutig ist (Home Assistant)
}

// Art eines Homematic-Datenpunkts.
export type HubKind =
  | "switch"
  | "dimmer"
  | "shutter"
  | "contact"
  | "motion"
  | "temperature"
  | "humidity"
  | "climate"
  | "valve"
  | "button"
  | "lock"
  | "sonstiges"; // valve: Öffnung eines Heizkörperventils

// Klimaanlage.
export interface AcState {
  ok: boolean;
  error?: string;
  power?: boolean;
  mode?: string;
  temp?: number;
  roomTemp?: number;
  fan?: string;
  vane?: string;
  wideVane?: string;
  action?: string; // z.B. "cooling", "heating", "off", "idle"
  compressorFrequency?: number;
}

// Lüftungsanlage.
export interface ValloxState {
  ok: boolean;
  error?: string;
  on?: boolean;
  speed?: number;
  mode?: string;
  heating?: boolean;
  fault?: boolean;
  serviceNeeded?: boolean;
  tempOutside?: number;
  tempInside?: number;
  tempIncoming?: number;
  tempExhaust?: number;
  heatTarget?: number;
}

// 3D-Drucker.
export interface PrusaState {
  ok: boolean;
  error?: string;
  // Drucker
  state?: string; // z.B. "PRINTING", "OPERATIONAL", "IDLE"
  tempNozzle?: number; // Düsentemperatur
  tempNozzleTarget?: number;
  tempBed?: number; // Betttemperatur
  tempBedTarget?: number;
  axisX?: number;
  axisY?: number;
  axisZ?: number;
  flow?: number; // %
  speed?: number; // %
  fanHotend?: number;
  fanPrint?: number;
  // Job
  jobAktiv?: boolean;
  jobDatei?: string; // Dateiname
  jobFortschritt?: number; // %
  jobRestzeitSek?: number; // geschätzte Restzeit
  jobDruckzeitSek?: number; // bisher gedruckt
  // Version
  firmware?: string;
  hostname?: string;
}

// Luftsensor.
export interface AirState {
  ok: boolean;
  error?: string;
  pm25?: number; // µg/m³
  pm10?: number; // µg/m³
  temperature?: number; // °C
  pressure?: number; // hPa
  messTs?: number; // Unix-Zeitstempel der Messung
  // Systemstatus
  systemOk?: boolean;
  uptimeSek?: number;
  bmp085?: boolean; // Drucksensor vorhanden/ok
  sds011?: boolean; // Feinstaubsensor vorhanden/ok
  sdsWarmup?: boolean; // Feinstaubsensor in Aufwärmphase
  lastSdsAge?: number; // Sekunden seit letzter Feinstaub-Messung
}

// Wallbox an evcc.
export interface EvccState {
  ok: boolean;
  error?: string;
  // Loadpoint-Status
  title?: string; // Ladepunkt-Name
  mode?: string; // neu: "off" | "smart" | "now"; alt: "off"/"pv"/"minpv"/"now"
  alwaysCharge?: string; // neue API: "off" | "on" | "once" ("Dauerhaft laden")
  neueModusApi?: boolean; // true, wenn evcc das neue Modus-Schema nutzt (alwaysCharge vorhanden)
  connected?: boolean; // Fahrzeug verbunden?
  charging?: boolean; // lädt gerade?
  chargePower?: number; // aktuelle Ladeleistung (W)
  chargedEnergy?: number; // in dieser Sitzung geladen (Wh)
  sessionEnergy?: number; // Sitzungsenergie (Wh)
  vehicleSoc?: number; // Fahrzeug-Ladestand (%)
  vehicleRange?: number; // Reichweite (km)
  vehicleTitle?: string; // Fahrzeugname
  limitSoc?: number; // Ladelimit (%)
  phasesActive?: number; // aktive Phasen
  phasesConfigured?: number; // konfigurierte Phasen (0=auto, 1, 3)
  phasesEnabled?: number; // tatsächlich aktivierte Phasen
  phasen1p3p?: boolean; // Wallbox kann zwischen 1- und 3-phasig umschalten
  minCurrent?: number; // A
  maxCurrent?: number; // A
  chargeDuration?: number; // Ladedauer (s)
  chargeRemainingDuration?: number; // Restdauer (s)
  nurLesen?: boolean; // Wallbox aus Home Assistant: Werte ja, Steuerung nein
  statusBekannt?: boolean; // false: ob ein Auto angesteckt ist, meldet die Wallbox nicht
}

// Preise einer Tankstelle.
export interface FuelPreise {
  ok: boolean;
  e5?: number | null; // Euro/Liter (oder null = führt die Sorte nicht)
  e10?: number | null;
  diesel?: number | null;
  status?: string; // "open" | "closed" | "no prices"
  stationName?: string; // Name/Ort der Tankstelle (aus detail.php, gecacht)
  error?: string;
}

// Gerät in einer Liste der API: dazu Quelle und Name.
export type MitQuelle<T> = T & { sourceId: string; label?: string };

export type HueGeraet = MitQuelle<HueSubDevice>;
export type HomematicWert = MitQuelle<HubSubDevice>;
export type Klimaanlage = MitQuelle<AcState>;
export type Lueftung = MitQuelle<ValloxState>;
export type Luftsensor = MitQuelle<AirState>;
export type Wallbox = MitQuelle<EvccState>;
export type Tankstelle = MitQuelle<FuelPreise>;

// Drucker in der API, samt Schalter seiner Stromversorgung.
export type DruckerStand = MitQuelle<PrusaState> & { switchSourceId?: string; switchState?: boolean | null };

// Wärmepumpe mit den Werten der letzten 15 Minuten.
export interface WpStand {
  vorhanden: true;
  aktuell: boolean; // gibt es Werte aus den letzten 15 Minuten?
  id: string;
  label: string;
  modus: "heizen" | "warmwasser" | "enteisung" | "kuehlen" | "aus";
  laeuft: boolean;
  elektrischW: number | null;
  waermeW: number | null;
  vorlaufC: number | null;
  ruecklaufC: number | null;
  ts: string | null;
}

// Antwort von /api/wp/live: die erste Wärmepumpe, weitere daneben.
export type WpLive = (WpStand & { weitere?: WpStand[] }) | { vorhanden: false; weitere?: undefined };
