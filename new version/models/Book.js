const { DataTypes } = require("sequelize");

module.exports = (sequelize) =>
  sequelize.define(
    "Book",
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      title: { type: DataTypes.STRING(500), allowNull: false },
      author_id: { type: DataTypes.INTEGER, allowNull: false },
      genre_id: { type: DataTypes.INTEGER, allowNull: false },
      isbn: { type: DataTypes.STRING(32), allowNull: true },
      cover_url: { type: DataTypes.TEXT, allowNull: true },
      /** Общее место хранения всех экземпляров книги на стеллаже (напр. A-12-05) */
      location_code: { type: DataTypes.STRING(64), allowNull: true },
      total_copies: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      available_copies: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    },
    {
      tableName: "books",
      underscored: true,
      timestamps: false,
    }
  );
