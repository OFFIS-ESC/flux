// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { useCallback, useEffect, useState } from "react";
import { useLiveState } from "./useLiveState";
import { applyFontSizes } from "./fontSizes";
import { useRoute } from "./useRoute";
import { Menu } from "./Menu";
import { Diagram } from "./Diagram";
import { StoerungsBanner, Verbindung } from "./Stoerungen";
import { Meldung, Seite, type Rueckmeldung } from "./ui/Bausteine";
import { UpdateBanner } from "./UpdateKarte";
import { EinrichtungPage, Einstieg } from "./EinrichtungPage";
import { RunningRuleTiles } from "./RunningRuleTiles";
import { VerbraucherPage } from "./VerbraucherPage";
import { WpTagesverlaufPage } from "./WpTagesverlaufPage";
import { WpAuswertungPage } from "./WpAuswertungPage";
import { Fehlergrenze } from "./ui/Fehlergrenze";
import { WpSteuerungPage } from "./WpSteuerungPage";
import { WpFahrplanPage } from "./WpFahrplanPage";
import { WpEnergieflussPage } from "./WpEnergieflussPage";
import { wwArt } from "./quellenModell";
import { WarmwasserPage } from "./WarmwasserPage";
import { AcSpeicherPage } from "./AcSpeicherPage";
import { KameraPage } from "./KameraPage";
import { StatusPage } from "./StatusPage";
import { SettingsPage } from "./SettingsPage";
import { QuellenPage } from "./QuellenPage";
import { PvAnlagenPage } from "./PvAnlagenPage";
import { SenkenPage } from "./SenkenPage";
import { EebusPage } from "./EebusPage";
import { HomeAssistantPage } from "./HomeAssistantPage";
import { AnomaliePage } from "./AnomaliePage";
import { UrlaubPage } from "./UrlaubPage";
import { ProfilSeite } from "./ProfilSeite";
import { DebugPage } from "./DebugPage";
import { VisualisierungPage } from "./VisualisierungPage";
import { ImportExportPage } from "./ImportExportPage";
import { DatenverwaltungPage } from "./DatenverwaltungPage";
import { BenachrichtigungenPage } from "./BenachrichtigungenPage";
import { AutomatisierungPage } from "./AutomatisierungPage";
import { BrennstofftarifPage } from "./BrennstofftarifPage";
import { WaermeKnoten } from "./WaermeKnoten";
import { WaermebilanzPage } from "./WaermebilanzPage";
import { WassertarifPage } from "./WassertarifPage";
import { WasserverbrauchPage } from "./WasserverbrauchPage";
import { StromverbrauchPage } from "./StromverbrauchPage";
import { StromerzeugungPage } from "./StromerzeugungPage";
import { EnergySharingPage } from "./EnergySharingPage";
import { HilfeKonzeptPage, HilfeKonfigurationPage, HilfeAuswertungPage } from "./HilfePages";
import { HilfeApiPage } from "./HilfeApiPage";
import { HilfeUeberPage } from "./HilfeUeberPage";
import { BoersenstrompreisPage } from "./BoersenstrompreisPage";
import { WetterPage } from "./WetterPage";
import { ZugangskontrollePage } from "./ZugangskontrollePage";
import { ElektroautoPage } from "./ElektroautoPage";
import { SmgwPage } from "./SmgwPage";
import { RueckblickPage } from "./RueckblickPage";
import { SpritpreisePage } from "./SpritpreisePage";
import { LadeplanerPage } from "./LadeplanerPage";
import { Anmeldung } from "./Anmeldung";
import { ZugriffPage } from "./ZugriffPage";
import "./app.css";
import "./ui/ui.css";
import { darf, darfSeite, useIch } from "./rechte";

export default function App() { return <Anmeldung><Oberflaeche /></Anmeldung>; }

function Oberflaeche() {
  const { state, connected, attempts } = useLiveState();
  const [route, navigate] = useRoute(), ich = useIch(), verwalter = darf("verwalten", undefined, ich);
  const [menuOpen, setMenuOpen] = useState(false);
  const [m, setM] = useState<Rueckmeldung | null>(null);
  const zu = useCallback(() => setM(null), []);
  useEffect(() => { const h = (e: Event) => setM({ ok: false, text: String((e as CustomEvent).detail) }); window.addEventListener("fluxmeldung", h); return () => window.removeEventListener("fluxmeldung", h); }, []);

  // Bei jedem Seitenwechsel an den Seitenanfang springen – sonst übernimmt die
  // neue Seite die Scroll-Position der vorherigen (fällt v.a. bei langen Seiten
  // wie den Hilfeseiten auf, die dann scheinbar „unten" beginnen).
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route]);

  // Konfigurierte Schriftgrößen als CSS-Variablen anwenden, sobald die Settings
  // vorliegen oder sich ändern (Desktop auf :root, Mobil via Media-Query).
  useEffect(() => {
    if (state?.settings?.fontSizes) applyFontSizes(state.settings.fontSizes);
  }, [state?.settings?.fontSizes]);

  if (!state) {
    if (attempts >= 2) {
      return (
        <div className="loading">
          <p style={{ color: "var(--c-warnung)" }}>FLUX ist nicht erreichbar.</p>
          <p style={{ fontSize: 15, color: "var(--g-neben)" }}>
            Läuft der Rechner mit FLUX, und ist dieses Gerät im selben Netzwerk?<br />
            Nach einem Neustart dauert es etwa eine Minute. Die Seite verbindet sich dann von selbst.
          </p>
        </div>
      );
    }
    return <div className="loading">Verbinde mit FLUX…</div>;
  }

  const waerme = (state.sources ?? []).filter((s) => s.enabled).map((s) => (s.role === "brennstoff" ? "brennstoff" : wwArt({ id: s.key, label: s.label, deviceType: s.deviceType, wwArt: s.wwArt }))).filter((a) => a !== "nein");
  return (
    <div className={`app${route === "" ? " start" : " neu"}`}>
      <Menu
        route={route}
        navigate={navigate}
        connected={connected}
        stoerungen={(state.stoerungen ?? []).filter((s) => !s.stumm).length}
        open={menuOpen}
        setOpen={setMenuOpen}
        hasMarstek={(state.sources ?? []).some((s) => (s.role === "acBattery" || s.role === "dcBattery") && s.enabled)}
        hasSecuritySpy={(state.sources ?? []).some((s) => s.role === "securitySpy" && s.enabled)}
        hasAccessReader={(state.sources ?? []).some((s) => s.role === "accessReader" && s.enabled)}
        hasEvcc={(state.sources ?? []).some((s) => s.role === "evcc" && s.enabled)}
        hasWarmwasser={(state.sources ?? []).some((s) => s.enabled && (s.role === "waterTank" || wwArt({ id: s.key, label: s.label, deviceType: s.deviceType, wwArt: s.wwArt }) !== "nein"))}
        hasBrennstoff={(state.sources ?? []).some((s) => s.role === "brennstoff" && s.enabled)}
        hasWp={!(state.sources ?? []).length || waerme.includes("wp")}
        hasWaerme={waerme.length > 0}
        hasSmgw={(state.sources ?? []).some((s) => s.role === "smgw" && s.enabled)}
      />

      <main className="content">
        <Verbindung connected={connected} stand={state.time} />
        {!darfSeite(route, ich) ? <Seite titel="Kein Zugriff"><p>Für diese Seite fehlt dir die Berechtigung. Ein Verwalter kann sie dir unter „Zugriffsschutz“ geben.</p></Seite> : <Fehlergrenze key={route}>
        {route === "" && <><StoerungsBanner alle={state.stoerungen ?? []} />{verwalter && <UpdateBanner navigate={navigate} />}{verwalter && <Einstieg leer={!(state.sources ?? []).length} navigate={navigate} />}<Diagram state={state} /><WaermeKnoten l={state.brennstoff ?? []} /><RunningRuleTiles /></>}
        {route === "verbraucher" && <VerbraucherPage state={state} />}
        {route === "wp-energiefluss" && <WpEnergieflussPage />}
        {(route === "wp-monitoring" || route === "waermepumpe") && <WpAuswertungPage />}
        {route === "wp-messwertverlauf" && <WpTagesverlaufPage />}
        {route === "wp-fahrplan" && <WpFahrplanPage />}
        {(route === "wp-steuerung" || route === "waermepumpe-steuerung") && <WpSteuerungPage />}
        {route === "warmwasser" && <WarmwasserPage />}
        {route === "marstek" && <AcSpeicherPage />}
        {route === "kameras" && <KameraPage />}
        {route === "status" && <StatusPage state={state} />}
        {route === "waermebilanz" && <WaermebilanzPage />}
        {route === "brennstofftarif" && <BrennstofftarifPage />}
        {route === "wassertarif" && <WassertarifPage />}
        {route === "energiekosten" && <SettingsPage state={state} />}
        {route === "einrichtung" && <EinrichtungPage navigate={navigate} />}
        {route === "quellen" && <QuellenPage />}
        {route === "pvanlagen" && <PvAnlagenPage />}
        {route === "senken" && <SenkenPage />}
        {route === "eebus" && <EebusPage />}
        {route === "homeassistant" && <HomeAssistantPage />}
        {route === "anomalie" && <AnomaliePage />}
        {route === "lastprofile" && <ProfilSeite key="last" art="last" state={state} />}
        {route === "erzeugerprofile" && <ProfilSeite key="erzeugung" art="erzeugung" state={state} />}
        {route === "debug" && <DebugPage />}
        {route === "visualisierung" && <VisualisierungPage state={state} />}
        {route === "zugriff" && <ZugriffPage />}
        {route === "importexport" && <ImportExportPage />}
        {route === "datenverwaltung" && <DatenverwaltungPage />}
        {route === "benachrichtigungen" && <BenachrichtigungenPage />}
        {route === "automatisierung" && <AutomatisierungPage />}
        {route === "wasserverbrauch" && <WasserverbrauchPage />}
        {route === "stromverbrauch" && <StromverbrauchPage state={state} />}
        {route === "stromerzeugung" && <StromerzeugungPage />}
        {route === "boersenstrompreis" && <BoersenstrompreisPage state={state} />}
        {route === "wetter" && <WetterPage />}
        {route === "urlaub" && <UrlaubPage />}
        {route === "zugangskontrolle" && <ZugangskontrollePage />}
        {route === "elektroauto" && <ElektroautoPage />}
        {route === "smgw" && <SmgwPage />}
        {route === "rueckblick" && <RueckblickPage />}
        {route === "spritpreise" && <SpritpreisePage />}
        {route === "ladeplaner" && <LadeplanerPage />}
        {route === "energysharing" && <EnergySharingPage state={state} />}
        {route === "hilfe-konzept" && <HilfeKonzeptPage />}
        {route === "hilfe-konfiguration" && <HilfeKonfigurationPage />}
        {route === "hilfe-auswertung" && <HilfeAuswertungPage />}
        {route === "hilfe-api" && <HilfeApiPage />}
        {route === "hilfe-ueber" && <HilfeUeberPage />}
        </Fehlergrenze>}
        <Meldung m={m} onZu={zu} />
      </main>
    </div>
  );
}
