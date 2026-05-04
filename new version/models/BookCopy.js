const { DataTypes } = require("sequelize");

module.exports = (sequelize) =>
  sequelize.define(
    "BookCopy",
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      book_id: { type: DataTypes.INTEGER, allowNull: false },
      inventory_number: { type: DataTypes.STRING(64), allowNull: false },
      status: {
        type: DataTypes.ENUM("available", "reserved", "issued", "lost"),
        allowNull: false,
        defaultValue: "available",
      },
    },
    {
      tableName: "book_copies",
      underscored: true,
      timestamps: false,
      indexes: [{ unique: true, fields: ["inventory_number"] }],
    }
  );
