// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Update-Pakete unterschreiben, damit FLUX nur echte Versionen einspielt.
//
//   node signieren.mjs neu            einmalig: Schlüsselpaar anlegen
//   node signieren.mjs PAKET.zip ...  unterschreiben (macht GitHub bei der Veröffentlichung)
//
// Der geheime Schlüssel steht nie im Repository. GitHub bekommt ihn als "Secret" mit dem
// Namen FLUX_SIGNATUR. Geprüft wird in server/src/signatur.ts.

import { execFileSync } from "node:child_process";
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HIER = path.dirname(fileURLToPath(import.meta.url));
const LISTE = path.join(HIER, "server", "src", "signaturSchluessel.ts");
const bekannte = () => [...fs.readFileSync(LISTE, "utf8").matchAll(/^\s*"([A-Za-z0-9+/=]{60})",/gm)].map((m) => m[1]);
const oeffentlich = (k) => createPublicKey(k).export({ format: "der", type: "spki" }).toString("base64");

const abbruch = (t) => {
  console.error(`FEHLER: ${t}`);
  process.exit(1);
};

export function unterschreibe(zip, version, geheim) {
  let e = zip.length - 22;
  while (e >= 0 && !(zip.readUInt32LE(e) === 0x06054b50 && zip.readUInt16LE(e + 20) === zip.length - e - 22)) e--;
  if (e < 0) throw new Error("Das ist keine ZIP-Datei.");
  const roh = Buffer.concat([zip.subarray(0, e + 20), Buffer.alloc(2)]);
  const s = createHash("sha256").update(roh).digest("hex");
  const kommentar = Buffer.from(
    `FLUX-SIGNATUR ${version} ${sign(null, Buffer.from(`FLUX-Paket\n${version}\n${s}`), geheim).toString("base64")}`,
  );
  roh.writeUInt16LE(kommentar.length, e + 20);
  return Buffer.concat([roh, kommentar]);
}

function neu() {
  const ablage = path.join(os.homedir(), "FLUX-Signaturschluessel.txt");
  if (fs.existsSync(ablage)) {
    abbruch(
      `Es gibt schon einen Schlüssel: ${ablage}\nSoll er ersetzt werden, benenne die Datei vorher um. Der alte öffentliche Schlüssel bleibt gültig, bis du ihn aus server/src/signaturSchluessel.ts entfernst.`,
    );
  }

  const { privateKey } = generateKeyPairSync("ed25519");
  const geheim = privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
  fs.writeFileSync(ablage, geheim, { mode: 0o600, flag: "wx" });
  fs.writeFileSync(
    LISTE,
    fs
      .readFileSync(LISTE, "utf8")
      .replace(/^\];/m, `  "${oeffentlich(privateKey)}", // seit ${new Date().toISOString().slice(0, 10)}\n];`),
  );

  let kopiert = false;
  if (process.platform === "darwin") {
    try {
      execFileSync("pbcopy", { input: geheim });
      kopiert = true;
    } catch {
      /* dann eben von Hand */
    }
  }

  console.log(`Der Schlüssel ist angelegt.

1. ${kopiert ? "Der geheime Schlüssel liegt in der Zwischenablage." : `Den geheimen Schlüssel findest du in ${ablage}.`} Trage ihn auf GitHub ein:
   https://github.com/OFFIS-ESC/flux/settings/secrets/actions/new
   Name: FLUX_SIGNATUR
2. Übertrage die Änderung an server/src/signaturSchluessel.ts nach GitHub. Sie ist öffentlich.
3. Hebe ${ablage} sicher auf, zum Beispiel im Passwortspeicher, und lösche die Datei dann.
   Wer den Schlüssel hat, kann Pakete im Namen von FLUX unterschreiben. Gib ihn nie weiter.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dateien = process.argv.slice(2);
  if (dateien[0] === "neu") {
    neu();
  } else if (!dateien.length) {
    abbruch("Aufruf: node signieren.mjs neu  oder  node signieren.mjs PAKET.zip ...");
  } else if (!bekannte().length) {
    console.log(
      "::warning::Es ist noch kein Signaturschlüssel eingerichtet, die Pakete bleiben unsigniert (siehe CONTRIBUTING.md).",
    );
  } else {
    if (!process.env.FLUX_SIGNATUR) {
      abbruch("Das Secret FLUX_SIGNATUR fehlt. Ohne Unterschrift würde FLUX diese Version nicht einspielen.");
    }
    let k;
    try {
      k = createPrivateKey({
        key: Buffer.from(process.env.FLUX_SIGNATUR.trim(), "base64"),
        format: "der",
        type: "pkcs8",
      });
    } catch {
      abbruch("Das Secret FLUX_SIGNATUR ist kein gültiger Schlüssel.");
    }

    if (!bekannte().includes(oeffentlich(k))) {
      abbruch("Das Secret FLUX_SIGNATUR passt zu keinem Schlüssel in server/src/signaturSchluessel.ts.");
    }
    const version = /APP_VERSION *= *"(v\d+)"/.exec(
      fs.readFileSync(path.join(HIER, "server", "src", "version.ts"), "utf8"),
    )?.[1];
    if (!version) abbruch("Keine Version gefunden.");
    for (const d of dateien) {
      fs.writeFileSync(d, unterschreibe(fs.readFileSync(d), version, k));
      console.log(`Unterschrieben: ${d}`);
    }
  }
}
