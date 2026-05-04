const { Sequelize } = require("sequelize");
const process = require("process");

const env = process.env.NODE_ENV || "development";
const config = require("../config/database.js")[env];

const sequelize = new Sequelize(process.env.DATABASE_URL, {
  dialect: "postgres",
  logging: config.logging === false ? false : console.log,
});

const User = require("./User")(sequelize);
const Author = require("./Author")(sequelize);
const Genre = require("./Genre")(sequelize);
const Book = require("./Book")(sequelize);
const BookCopy = require("./BookCopy")(sequelize);
const Loan = require("./Loan")(sequelize);
const Fine = require("./Fine")(sequelize);
const LibrarySettings = require("./LibrarySettings")(sequelize);
const Reservation = require("./Reservation")(sequelize);
const { authorDisplayName } = require("../utils/authorLabel");
const { userFullName } = require("../utils/userLabel");

function patchUserFullName(user) {
  if (!user || !user.dataValues) return;
  user.dataValues.full_name = userFullName(user.dataValues);
}

function patchAuthorName(author) {
  if (!author || !author.dataValues) return;
  author.dataValues.name = authorDisplayName(author.dataValues) || "—";
}

Author.addHook("afterFind", (rows) => {
  if (rows == null) return;
  const list = Array.isArray(rows) ? rows : [rows];
  for (const a of list) patchAuthorName(a);
});

Book.addHook("afterFind", (rows) => {
  if (rows == null) return;
  const list = Array.isArray(rows) ? rows : [rows];
  for (const b of list) patchAuthorName(b?.author);
});

Loan.addHook("afterFind", (rows) => {
  if (rows == null) return;
  const list = Array.isArray(rows) ? rows : [rows];
  for (const l of list) patchAuthorName(l?.book?.author);
});

Fine.addHook("afterFind", (rows) => {
  if (rows == null) return;
  const list = Array.isArray(rows) ? rows : [rows];
  for (const f of list) {
    patchAuthorName(f?.loan?.book?.author);
    patchUserFullName(f?.user);
  }
});

User.addHook("afterFind", (rows) => {
  if (rows == null) return;
  const list = Array.isArray(rows) ? rows : [rows];
  for (const u of list) patchUserFullName(u);
});

Author.hasMany(Book, { foreignKey: "author_id", as: "books" });
Book.belongsTo(Author, { foreignKey: "author_id", as: "author" });

Genre.hasMany(Book, { foreignKey: "genre_id", as: "books" });
Book.belongsTo(Genre, { foreignKey: "genre_id", as: "genre" });

Book.hasMany(BookCopy, { foreignKey: "book_id", as: "copies", onDelete: "CASCADE" });
BookCopy.belongsTo(Book, { foreignKey: "book_id", as: "book" });

Book.hasMany(Loan, { foreignKey: "book_id", as: "loans" });
Loan.belongsTo(Book, { foreignKey: "book_id", as: "book" });

User.hasMany(Loan, { foreignKey: "user_id", as: "loans" });
Loan.belongsTo(User, { foreignKey: "user_id", as: "user" });

Loan.belongsTo(BookCopy, { foreignKey: "book_copy_id", as: "bookCopy" });

Loan.hasMany(Fine, { foreignKey: "loan_id", as: "fines" });
Fine.belongsTo(Loan, { foreignKey: "loan_id", as: "loan" });

User.hasMany(Fine, { foreignKey: "user_id", as: "fines" });
Fine.belongsTo(User, { foreignKey: "user_id", as: "user" });

LibrarySettings.hasMany(Fine, { foreignKey: "library_settings_id", as: "fines" });
Fine.belongsTo(LibrarySettings, { foreignKey: "library_settings_id", as: "librarySettings" });

Book.hasMany(Reservation, { foreignKey: "book_id", as: "reservations" });
Reservation.belongsTo(Book, { foreignKey: "book_id", as: "book" });

User.hasMany(Reservation, { foreignKey: "user_id", as: "reservations" });
Reservation.belongsTo(User, { foreignKey: "user_id", as: "user" });

module.exports = {
  sequelize,
  User,
  Author,
  Genre,
  Book,
  BookCopy,
  Loan,
  Fine,
  LibrarySettings,
  Reservation,
};
