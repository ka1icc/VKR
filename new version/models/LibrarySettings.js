const { DataTypes } = require("sequelize");

module.exports = (sequelize) =>
  sequelize.define(
    "LibrarySettings",
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      loan_period_days: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 14 },
      reservation_hold_days: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 2 },
      fine_per_day: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 50.0 },
    },
    {
      tableName: "library_settings",
      underscored: true,
      timestamps: false,
    }
  );
