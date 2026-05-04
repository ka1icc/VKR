const { DataTypes } = require("sequelize");

module.exports = (sequelize) =>
  sequelize.define(
    "User",
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      last_name: { type: DataTypes.STRING(120), allowNull: false },
      first_name: { type: DataTypes.STRING(120), allowNull: false },
      middle_name: { type: DataTypes.STRING(120), allowNull: true },
      email: { type: DataTypes.STRING(255), allowNull: false, unique: true },
      password_hash: { type: DataTypes.STRING(255), allowNull: false },
      role: {
        type: DataTypes.ENUM("admin", "librarian", "reader"),
        allowNull: false,
        defaultValue: "reader",
      },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      tableName: "users",
      underscored: true,
      timestamps: false,
    }
  );
