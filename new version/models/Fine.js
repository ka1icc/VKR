const { DataTypes } = require("sequelize");

module.exports = (sequelize) =>
  sequelize.define(
    "Fine",
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      loan_id: { type: DataTypes.INTEGER, allowNull: false },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      library_settings_id: { type: DataTypes.INTEGER, allowNull: false },
      amount: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
      fine_per_day: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
      days_overdue: { type: DataTypes.INTEGER, allowNull: false },
      status: {
        type: DataTypes.ENUM("unpaid", "paid"),
        allowNull: false,
        defaultValue: "unpaid",
      },
      paid_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: "fines",
      underscored: true,
      timestamps: false,
    }
  );
