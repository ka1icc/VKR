const { LibrarySettings } = require("../models");

const DEFAULT_LIBRARY_SETTINGS = Object.freeze({
  loan_period_days: 14,
  reservation_hold_days: 2,
  fine_per_day: 50,
});

async function getLatestLibrarySettings(options = {}) {
  const { transaction } = options;
  return await LibrarySettings.findOne({
    order: [["id", "DESC"]],
    transaction,
  });
}

async function ensureLibrarySettingsSeed(options = {}) {
  const existing = await getLatestLibrarySettings(options);
  if (existing) return existing;
  return await LibrarySettings.create(DEFAULT_LIBRARY_SETTINGS, options);
}

async function getRequiredLibrarySettings(options = {}) {
  const row = await getLatestLibrarySettings(options);
  if (row) return row;
  throw new Error("[DB] В таблице library_settings нет записей. Выполните инициализацию настроек.");
}

module.exports = {
  DEFAULT_LIBRARY_SETTINGS,
  getLatestLibrarySettings,
  ensureLibrarySettingsSeed,
  getRequiredLibrarySettings,
};
