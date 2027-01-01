// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zugang zur Datenbank. Die Teile liegen im Ordner db/. Die Reihenfolge hier ist wichtig:
// Zuerst müssen die Tabellen da sein, dann läuft die Übernahme aus einer älteren Datenbank.

import { db } from "./db/verbindung.js";

export default db;
export { schliesse, getSettingRaw, setSettingRaw } from "./db/verbindung.js";

export {
  FONT_SIZE_DEFAULTS,
  loadSettings,
  saveSettings,
  saveSetting,
  loadNotifySettings,
  type NtfyChannel,
  type NotifyRouting,
  loadNtfyChannels,
  saveNtfyChannels,
  loadNotifyRouting,
  saveNotifyRouting,
  saveNotifySettings,
  loadStromtarifPerioden,
  loadModul1Perioden,
  loadModul3Perioden,
  loadWasserPerioden,
  loadBrennstoffPerioden,
  saveBrennstoffPerioden,
  saveStromtarifPerioden,
  saveModul1Perioden,
  saveModul3Perioden,
  saveWasserPerioden,
  effectiveSettings,
} from "./db/einstellungen.js";

export {
  LOG_LEVELS,
  type LogLevelName,
  LOG_LEVEL_NAME,
  type LogEntry,
  getLogMinLevel,
  setLogMinLevel,
  persistEebusLog,
  loadEebusLog,
  clearEebusLogPersisted,
  addLog,
  nimmLogFehler,
  getLogs,
  getLogCounts,
  clearLogs,
} from "./db/protokoll.js";

export { loadRules, saveRules, loadRuleGroups, saveRuleGroups, addRuleLog, getRuleLog } from "./db/regeln.js";

export {
  loadSources,
  saveSources,
  loadRooms,
  saveRooms,
  loadAbnehmer,
  saveAbnehmer,
  loadCustomProfiles,
  saveCustomProfiles,
} from "./db/quellen.js";

export { type OldDbImportResult, getOldDbImportResult } from "./db/uebernahme.js";

export {
  persistAnomalie,
  loadAnomalieHistorie,
  persistAnomalieFeedback,
  loadAnomalieFeedback,
  updateAnomalieFeedback,
} from "./db/anomalien.js";

export { loadSinks, saveSinks } from "./db/senken.js";
export { loadBauplan, saveBauplan, deleteBauplan } from "./db/bauplan.js";

export {
  getReset,
  setReset,
  getDayReset,
  setDayReset,
  getLastDailyTrigger,
  setLastDailyTrigger,
  getNamedMarker,
  setNamedMarker,
  getRuleActiveState,
  setRuleActiveState,
  getInitDone,
  setInitDone,
} from "./db/merker.js";

export {
  addWaermeViertelstunde,
  getWaermeViertelstunden,
  getLetzterWaermeStand,
  saveWasserStand,
  addWasserViertelstunde,
  setWasserViertelstunde,
  getWasserViertelstunden,
  getLetzterWasserStand,
  getWasserTagesverbrauch,
} from "./db/wasser.js";

export {
  addBrennstoff,
  getBrennstoffVs,
  getBrennstoffTage,
  getBrennstoffStand,
  setBrennstoffStand,
  getAblesungen,
  saveAblesung,
  deleteAblesung,
  getLieferungen,
  saveLieferung,
  deleteLieferung,
  getErsterBrennstoffTag,
  getTagesmittelTemperatur,
  type Lieferung,
} from "./db/brennstoff.js";

export {
  upsertHistory,
  getHistory,
  getDaysWithVierteldataButNoHistory,
  cleanupLeereWpKpiTage,
  getWpDataTage,
  getWpKpiFehlendeTage,
  getViertelstundenTage,
  rebuildHistoryFromViertelstunden,
  getAllHistory,
  getHistoryByDate,
  clearHistory,
  deleteHistoryMonth,
  clearDrosselungen,
  clearDrosselungenForSource,
} from "./db/tageswerte.js";

export {
  saveSpotpreise,
  getSpotpreise,
  getSpotpreisDates,
  getSpotpreisLatest,
  getAllSpotpreise,
} from "./db/spotpreise.js";

export {
  saveViertelstunde,
  getViertelstundenSummen,
  dayBounds,
  getViertelstunden,
  getAutarkieStrahlung,
  getLadestunden,
  saveSharingViertelstunde,
  getSharingViertelstunden,
  getSharingDates,
  getSharingQuellen,
  saveConsumerViertelstunde,
  getConsumerViertelstunden,
  getConsumerDaySums,
  getConsumerTagesSummen,
  getConsumerBuckets,
  savePvViertelstunde,
  getPvViertelstunden,
  getPvTagesSummen,
  getConsumerViertelstundenAlle,
  getPvViertelstundenAlle,
} from "./db/viertelstunden.js";

export {
  saveDeviceDataSmart,
  wpSourceId,
  tankSourceId,
  wpIds,
  getWpPower,
  getWpLatest,
  getWpPowerLatest,
  getWpData,
  getWpLabels,
  getWpPrefs,
  saveWpPrefs,
  saveWarmwasser,
  getWarmwasser,
  getLatestWarmwasser,
  saveWpKpiTag,
  updateWpKpiPumpe,
  updateWpKpiHz,
  wpTageOhneHz,
  getWpKpiTag,
  updateWpKpiAussenTemp,
  getWpKpiRange,
} from "./db/waermepumpe.js";

export {
  saveDeviceData,
  getDeviceData,
  getDeviceDataLabels,
  getDeviceStunden,
  addAccessLog,
  getAccessLog,
  addPushLog,
  getPushLog,
  type PushEintrag,
  addHeishaLog,
  getHeishaLog,
  saveWpProfile,
  getWpProfiles,
  getWpProfile,
  deleteWpProfile,
  type WpScheduleEntry,
  getWpSchedule,
  setWpSchedule,
  saveVehiclePos,
  getVehiclePos,
  saveFuelPrice,
  getFuelHistory,
  migrateFuelHistory,
  updateLetztesAccessResult,
  loadAccessEntries,
  saveAccessEntries,
} from "./db/geraete.js";

export {
  type WetterStundeRow,
  saveWetterStunden,
  getWetterStunden,
  getWetterTagKennzahlen,
  type PvPrognoseAnlage,
  savePvPrognoseAnlage,
  loadPvPrognoseTag,
  listPvPrognoseZeitpunkte,
  loadPvPrognoseTagStand,
  listPvPrognosen,
} from "./db/prognose.js";

export { saveReinigung, getReinigungen, letzteReinigung, type Reinigung } from "./db/sauger.js";
export { saveCo2, getCo2Uebersicht, getCo2Tag, getCo2Summe } from "./db/co2.js";
