const { DataTypes } = require("sequelize");

module.exports = (sequelize) =>
  sequelize.define(
    "Genre",
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      name: { type: DataTypes.STRING(255), allowNull: false, unique: true },
    },
    {
      tableName: "genres",
      underscored: true,
      timestamps: false,
    }
  );
