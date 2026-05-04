const { DataTypes } = require("sequelize");

module.exports = (sequelize) =>
  sequelize.define(
    "Author",
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      last_name: { type: DataTypes.STRING(255), allowNull: false },
      first_name: { type: DataTypes.STRING(255), allowNull: false },
      middle_name: { type: DataTypes.STRING(255), allowNull: true },
      image_url: { type: DataTypes.TEXT, allowNull: true },
    },
    {
      tableName: "authors",
      underscored: true,
      timestamps: false,
    }
  );
