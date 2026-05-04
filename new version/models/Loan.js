const { DataTypes } = require("sequelize");

module.exports = (sequelize) =>
  sequelize.define(
    "Loan",
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      book_id: { type: DataTypes.INTEGER, allowNull: false },
      book_copy_id: { type: DataTypes.INTEGER, allowNull: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      issued_at: { type: DataTypes.DATE, allowNull: false },
      due_date: { type: DataTypes.DATEONLY, allowNull: false },
      returned_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: "loans",
      underscored: true,
      timestamps: false,
    }
  );
