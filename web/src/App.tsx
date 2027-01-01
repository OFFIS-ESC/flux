// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Rahmen der Oberfläche: Menü, Kopfzeile, untere Leiste und die Zuordnung von Adresse zu Seite.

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
import { WarmwasserPage } from "./WarmwasserPage";
import { AcSpeicherPage } from "./AcSpeicherPage";
import { KameraPage } from "./KameraPage";
import { StatusPage } from "./StatusPage";
import { SettingsPage } from "./SettingsPage";
import { QuellenPage } from "./QuellenPage";
import { AnlagePage } from "./AnlagePage";
import { SchemaPage } from "./SchemaPage";
import { SenkenPage } from "./SenkenPage";
import { EebusPage } from "./EebusPage";
import { AnomaliePage } from "./AnomaliePage";
import { UrlaubPage } from "./UrlaubPage";
import { HeizlastPage } from "./HeizlastPage";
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
import { SaugerPage } from "./SaugerPage";
import { SmgwPage } from "./SmgwPage";
import { RueckblickPage } from "./RueckblickPage";
import { SpritpreisePage } from "./SpritpreisePage";
import { LadeplanerPage } from "./LadeplanerPage";
import { Anmeldung } from "./Anmeldung";
import { ZugriffPage } from "./ZugriffPage";
import { ProfilPage } from "./ProfilPage";
import "./app.css";
import "./ui/ui.css";
import { darf, darfSeite, useIch } from "./rechte";
import { AusstattungGeber } from "./haus";
import { ausstattung } from "./ausstattung";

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
