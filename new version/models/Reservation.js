const { DataTypes } = require("sequelize");

module.exports = (sequelize) =>
  sequelize.define(
    "Reservation",
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      book_id: { type: DataTypes.INTEGER, allowNull: false },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      status: { type: DataTypes.STRING(32), allowNull: false, defaultValue: "active" }, // active | ready | expired | fulfilled | cancelled
      queue_position: { type: DataTypes.INTEGER, allowNull: true },
      expires_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: "reservations",
      underscored: true,
      timestamps: false,
    }
  );

