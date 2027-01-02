// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Rahmen der Oberfläche: Menü, Kopfzeile, untere Leiste und die Zuordnung von Adresse zu Seite.

import { useCallback, useEffect, useState } from "react";
import { useLiveState } from "./rahmen/useLiveState";
import { applyFontSizes } from "./ui/fontSizes";
import { useRoute } from "./rahmen/useRoute";
import { Menu } from "./rahmen/Menu";
import { Diagram } from "./start/Diagram";
import { StoerungsBanner, Verbindung } from "./betrieb/Stoerungen";
import { Meldung, Seite, type Rueckmeldung } from "./ui/Bausteine";
import { UpdateBanner } from "./betrieb/UpdateKarte";
import { EinrichtungPage, Einstieg } from "./betrieb/EinrichtungPage";
import { RunningRuleTiles } from "./start/RunningRuleTiles";
import { VerbraucherPage } from "./strom/VerbraucherPage";
import { WpTagesverlaufPage } from "./waermepumpe/WpTagesverlaufPage";
import { WpAuswertungPage } from "./waermepumpe/WpAuswertungPage";
import { Fehlergrenze } from "./ui/Fehlergrenze";
import { WpSteuerungPage } from "./waermepumpe/WpSteuerungPage";
import { WpFahrplanPage } from "./waermepumpe/WpFahrplanPage";
import { WpEnergieflussPage } from "./waermepumpe/WpEnergieflussPage";
import { WarmwasserPage } from "./waerme/WarmwasserPage";
import { AcSpeicherPage } from "./strom/AcSpeicherPage";
import { KameraPage } from "./haus/KameraPage";
import { StatusPage } from "./betrieb/StatusPage";
import { SettingsPage } from "./strom/SettingsPage";
import { QuellenPage } from "./quellen/QuellenPage";
import { AnlagePage } from "./anlage/AnlagePage";
import { SchemaPage } from "./anlage/SchemaPage";
import { SenkenPage } from "./quellen/SenkenPage";
import { EebusPage } from "./strom/EebusPage";
import { AnomaliePage } from "./auswertung/AnomaliePage";
import { UrlaubPage } from "./regeln/UrlaubPage";
import { HeizlastPage } from "./waerme/HeizlastPage";
import { ProfilSeite } from "./strom/ProfilSeite";
import { DebugPage } from "./betrieb/DebugPage";
import { VisualisierungPage } from "./betrieb/VisualisierungPage";
import { ImportExportPage } from "./betrieb/ImportExportPage";
import { DatenverwaltungPage } from "./betrieb/DatenverwaltungPage";
import { BenachrichtigungenPage } from "./nutzer/BenachrichtigungenPage";
import { AutomatisierungPage } from "./regeln/AutomatisierungPage";
import { BrennstofftarifPage } from "./waerme/BrennstofftarifPage";
import { WaermeKnoten } from "./waerme/WaermeKnoten";
import { WaermebilanzPage } from "./waerme/WaermebilanzPage";
import { WassertarifPage } from "./wasser/WassertarifPage";
import { WasserverbrauchPage } from "./wasser/WasserverbrauchPage";
import { StromverbrauchPage } from "./strom/StromverbrauchPage";
import { StromerzeugungPage } from "./strom/StromerzeugungPage";
import { EnergySharingPage } from "./strom/EnergySharingPage";
import { HilfeKonzeptPage, HilfeKonfigurationPage, HilfeAuswertungPage } from "./hilfe/HilfePages";
import { HilfeApiPage } from "./hilfe/HilfeApiPage";
import { HilfeUeberPage } from "./hilfe/HilfeUeberPage";
import { BoersenstrompreisPage } from "./strom/BoersenstrompreisPage";
import { WetterPage } from "./auswertung/WetterPage";
import { ZugangskontrollePage } from "./haus/ZugangskontrollePage";
import { ElektroautoPage } from "./mobilitaet/ElektroautoPage";
import { SaugerPage } from "./sauger/SaugerPage";
import { SmgwPage } from "./strom/SmgwPage";
import { RueckblickPage } from "./auswertung/RueckblickPage";
import { SpritpreisePage } from "./mobilitaet/SpritpreisePage";
import { LadeortePage } from "./mobilitaet/LadeortePage";
import { LadeplanerPage } from "./mobilitaet/LadeplanerPage";
import { Anmeldung } from "./rahmen/Anmeldung";
import { ZugriffPage } from "./nutzer/ZugriffPage";
import { ProfilPage } from "./nutzer/ProfilPage";
import "./app.css";
import "./ui/ui.css";
import { darf, darfSeite, useIch } from "./rahmen/rechte";
import { AusstattungGeber } from "./rahmen/haus";
import { ausstattung } from "./rahmen/ausstattung";

// Erst die Anmeldung, dann die Oberfläche.
export default function App() {
  return (
    <Anmeldung>
      <Oberflaeche />
    </Anmeldung>
  );
}

function Oberflaeche() {
  const { state, connected, attempts } = useLiveState();
  const [route, navigate] = useRoute();
  const ich = useIch();
  const verwalter = darf("verwalten", undefined, ich);
  const [menuOpen, setMenuOpen] = useState(false);
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const schliesseMeldung = useCallback(() => setMeldung(null), []);
  useEffect(() => {
    const h = (e: Event) => setMeldung({ ok: false, text: String((e as CustomEvent).detail) });
    window.addEventListener("fluxmeldung", h);
    return () => window.removeEventListener("fluxmeldung", h);
  }, []);

  // Bei jedem Seitenwechsel an den Seitenanfang springen – sonst übernimmt die
  // neue Seite die Scroll-Position der vorherigen (fällt v.a. bei langen Seiten
  // wie den Hilfeseiten auf, die dann scheinbar „unten" beginnen).
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route]);

  // Die Zähler standen bis v822 auf einer eigenen Seite. Alte Lesezeichen und Kacheln führen zum Stromtarif.
  useEffect(() => {
    if (route === "zaehler") navigate("energiekosten");
  }, [route, navigate]);
  // Home Assistant hatte bis v823 eine eigene Seite. Jetzt ist es eine Quelle und eine Senke wie andere Systeme auch.
  useEffect(() => {
    if (route === "homeassistant") {
      window.sessionStorage.setItem("fluxSystem", "homeassistant");
      navigate("quellen");
    }
  }, [route, navigate]);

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
            Läuft der Rechner mit FLUX, und ist dieses Gerät im selben Netzwerk?
            <br />
            Nach einem Neustart dauert es etwa eine Minute. Die Seite verbindet sich dann von selbst.
          </p>
        </div>
      );
    }

    return <div className="loading">Verbinde mit FLUX…</div>;
  }

  const vorhanden = ausstattung(state);
  return (
    <AusstattungGeber a={vorhanden}>
      <div className={`app${route === "" ? " start" : " neu"}`}>
        <Menu
          route={route}
          navigate={navigate}
          connected={connected}
          stoerungen={(state.stoerungen ?? []).filter((s) => !s.stumm).length}
          open={menuOpen}
          setOpen={setMenuOpen}
        />

        <main className="content">
          <Verbindung connected={connected} stand={state.time} />
          {!darfSeite(route, ich) ? (
            <Seite titel="Kein Zugriff">
              <p>Für diese Seite fehlt dir die Berechtigung. Ein Verwalter kann sie dir in deinem Profil geben.</p>
            </Seite>
          ) : (
            <Fehlergrenze key={route}>
              {route === "" && (
                <RunningRuleTiles
                  mitte={
                    <>
                      <StoerungsBanner alle={state.stoerungen ?? []} />
                      {verwalter && <UpdateBanner navigate={navigate} />}
                      {verwalter && <Einstieg leer={!(state.sources ?? []).length} navigate={navigate} />}
                      {!vorhanden.leer && <Diagram state={state} ausstattung={vorhanden} />}
                      <WaermeKnoten brennstoffe={state.brennstoff ?? []} />
                    </>
                  }
                />
              )}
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
              {route === "waermeschema" && <SchemaPage key="waerme" art="waerme" navigate={navigate} />}
              {route === "stromschema" && <SchemaPage key="strom" art="strom" navigate={navigate} />}
              {route === "anlage" && <AnlagePage />}
              {route === "quellen" && <QuellenPage />}
              {route === "senken" && <SenkenPage />}
              {route === "eebus" && <EebusPage />}
              {route === "anomalie" && <AnomaliePage />}
              {route === "lastprofile" && <ProfilSeite state={state} />}
              {route === "debug" && <DebugPage />}
              {route === "visualisierung" && <VisualisierungPage state={state} />}
              {route === "zugriff" && <ZugriffPage />}
              {route === "profil" && <ProfilPage navigate={navigate} />}
              {route === "importexport" && <ImportExportPage />}
              {route === "datenverwaltung" && <DatenverwaltungPage />}
              {route === "benachrichtigungen" && <BenachrichtigungenPage />}
              {route === "automatisierung" && <AutomatisierungPage />}
              {route === "wasserverbrauch" && <WasserverbrauchPage />}
              {route === "stromverbrauch" && <StromverbrauchPage state={state} />}
              {route === "heizlast" && <HeizlastPage />}
              {(route === "stromerzeugung" || route === "pvanlagen") && <StromerzeugungPage />}
              {route === "boersenstrompreis" && <BoersenstrompreisPage state={state} />}
              {route === "wetter" && <WetterPage />}
              {route === "urlaub" && <UrlaubPage />}
              {route === "zugangskontrolle" && <ZugangskontrollePage />}
              {route === "elektroauto" && <ElektroautoPage />}
              {route === "saugroboter" && <SaugerPage />}
              {route === "smgw" && <SmgwPage />}
              {route === "rueckblick" && <RueckblickPage />}
              {route === "spritpreise" && <SpritpreisePage />}
              {route === "ladeorte" && <LadeortePage />}
              {route === "ladeplaner" && <LadeplanerPage />}
              {route === "energysharing" && <EnergySharingPage state={state} />}
              {route === "hilfe-konzept" && <HilfeKonzeptPage />}
              {route === "hilfe-konfiguration" && <HilfeKonfigurationPage />}
              {route === "hilfe-auswertung" && <HilfeAuswertungPage />}
              {route === "hilfe-api" && <HilfeApiPage />}
              {route === "hilfe-ueber" && <HilfeUeberPage />}
            </Fehlergrenze>
          )}
          <Meldung meldung={meldung} onZu={schliesseMeldung} />
        </main>
      </div>
    </AusstattungGeber>
  );
}
