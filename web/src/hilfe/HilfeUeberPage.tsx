// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// "Über FLUX" – Autoren, Lizenz, Förderhinweise/Danksagung und Zitierung.
// Die Förderlogos liegen als Assets unter web/public/foerderung/ und werden
// unter /foerderung/<datei>.png ausgeliefert. Fehlt eine Bilddatei (z.B. solange
// nur Platzhalter vorhanden sind), wird das Bild per onError ausgeblendet; die
// Textinhalte bleiben immer sichtbar.

import { FluxLogo } from "../ui/FluxLogo";
import { OffisLogo } from "../ui/OffisLogo";
import { Karte, Seite } from "../ui/Bausteine";
import { UpdateKarte } from "../betrieb/UpdateKarte";
import { useVersion } from "../rahmen/useVersion";

function FoerderLogo({ src, alt, tall }: { src: string; alt: string; tall?: boolean }) {
  return (
    <img
      className={tall ? "foerder-logo foerder-logo-tall" : "foerder-logo"}
      src={src}
      alt={alt}
      loading="lazy"
      onError={(e) => {
        (e.currentTarget as HTMLImageElement).style.display = "none";
      }}
    />
  );
}

export function HilfeUeberPage() {
  const version = useVersion();
  return (
    <Seite titel="Über FLUX">
      <Karte>
        <div className="ueber-kopf">
          <FluxLogo className="ueber-flux-logo" />
          <p className="ueber-claim">Home Energy Intelligence</p>
          <p className="ueber-sub">
            Heimenergiemanagement-System mit Schwerpunkt auf der Auswertung sämtlicher Energieflüsse eines Haushalts und
            der aktiven Steuerung angeschlossener Geräte.
            {version ? (
              <>
                {" "}
                Version <strong>{version}</strong>.
              </>
            ) : null}
          </p>
        </div>
      </Karte>

      <UpdateKarte />

      <Karte titel="Autor">
        <div className="hi-text">
          <p>
            <strong>Sven Rosinger</strong>
            <br />
            OFFIS e.V. – Institut für Informatik, Oldenburg, Germany
            <br />
            <a href="mailto:sven.rosinger@offis.de">sven.rosinger@offis.de</a>
            <br />
            ORCID:{" "}
            <a href="https://orcid.org/0009-0004-4948-3135" target="_blank" rel="noopener noreferrer">
              0009-0004-4948-3135
            </a>
          </p>
          <p>
            <strong>Beiträge (CRediT-Rollen):</strong>
          </p>
          <p>Conceptualization · Methodology · Software · Investigation · Visualization · Validation</p>
          <p className="ui-neben">
            Beiträge entsprechend der{" "}
            <a href="https://credit.niso.org/" target="_blank" rel="noopener noreferrer">
              CRediT Taxonomy
            </a>
            .
          </p>
          <div className="ueber-offis">
            <OffisLogo className="ueber-offis-logo" />
          </div>
        </div>
      </Karte>

      <Karte titel="Lizenz">
        <div className="hi-text">
          <p>
            FLUX steht unter der <strong>MIT-Lizenz</strong>. Du darfst es frei nutzen, verändern und weitergeben.
            Copyright © 2026 OFFIS e.V.
          </p>
          <p>
            Quellcode:{" "}
            <a href="https://github.com/OFFIS-ESC/flux" target="_blank" rel="noopener noreferrer">
              github.com/OFFIS-ESC/flux
            </a>
          </p>
        </div>
      </Karte>

      <Karte titel="Förderhinweis / Danksagung">
        <div className="hi-text">
          <div className="ueber-foerder-block">
            <p>
              Diese Veröffentlichung ist im Rahmen des Forschungsprogramms „Transformation des Energiesystems
              Niedersachsen" (TEN.efzn) am Energie-Forschungszentrum Niedersachsen (efzn) entstanden. Gefördert mit
              Mitteln aus zukunft.niedersachsen, dem gemeinsamen Wissenschaftsförderprogramm des Niedersächsischen
              Ministeriums für Wissenschaft und Kultur und der VolkswagenStiftung.
            </p>
            <div className="foerder-logos">
              <FoerderLogo src="foerderung/efzn.png" alt="efzn – Energie-Forschungszentrum Niedersachsen" />
              <FoerderLogo src="foerderung/zukunft-niedersachsen.png" alt="zukunft.niedersachsen" />
            </div>
          </div>

          <div className="ueber-foerder-block">
            <p>
              Diese Software wurde im Rahmen des Forschungsprojekts ENaQ2 – Betriebsoptimierung, -monitoring und
              Transfer im Energetischen Nachbarschaftsquartier Helleheide (Förderkennzeichen 03EN311) entwickelt,
              gefördert durch das Bundesministerium für Wirtschaft und Energie (BMWE) aufgrund eines Beschlusses des
              Deutschen Bundestages.
            </p>
            <div className="foerder-logos">
              <FoerderLogo
                src="foerderung/bmwe.png"
                alt="Gefördert durch das Bundesministerium für Wirtschaft und Energie aufgrund eines Beschlusses des Deutschen Bundestages"
                tall
              />
            </div>
          </div>
        </div>
      </Karte>

      <Karte titel="Zitierung">
        <div className="hi-text">
          <p>Wenn Sie FLUX in einer wissenschaftlichen Arbeit verwenden, zitieren Sie es bitte wie folgt:</p>
          <p className="ueber-zitat">
            Rosinger, S. ({new Date().getFullYear()}). <em>FLUX – Home Energy Intelligence</em> [Software]. OFFIS e.V. –
            Institut für Informatik, Oldenburg. {version ? <>Version {version}. </> : null}Zenodo.{" "}
            <a href="https://doi.org/10.5281/zenodo.25649813" target="_blank" rel="noopener noreferrer">
              https://doi.org/10.5281/zenodo.25649813
            </a>
          </p>
          <p className="ui-neben">Die DOI steht für alle Versionen und führt immer zur neuesten.</p>
          <p className="ui-neben">
            Ein maschinenlesbarer Zitationshinweis liegt dem Quellcode in der Datei <code>CITATION.cff</code> bei.
          </p>
        </div>
      </Karte>
    </Seite>
  );
}
