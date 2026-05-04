require("dotenv").config();
const path = require("path");
const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const { sequelize, LibrarySettings, User, Genre } = require("./models");
const { ensureDbSchema } = require("./services/ensureDbSchema");

const DEFAULT_GENRES = [
  "Роман",
  "Повесть",
  "Рассказ",
  "Поэзия",
  "Драма",
  "Фантастика",
  "Детектив",
  "Приключения",
  "История",
  "Наука",
  "Биография",
  "Философия",
  "Психология",
  "Детская литература",
];

const authRoutes = require("./routes/auth");
const usersRoutes = require("./routes/users");
const booksRoutes = require("./routes/books");
const authorsRoutes = require("./routes/authors");
const genresRoutes = require("./routes/genres");
const loansRoutes = require("./routes/loans");
const finesRoutes = require("./routes/fines");
const settingsRoutes = require("./routes/settings");
const dashboardRoutes = require("./routes/dashboard");
const bookCopiesRoutes = require("./routes/bookCopies");
const metadataRoutes = require("./routes/metadata");
const imageProxyRoutes = require("./routes/imageProxy");
const reservationsRoutes = require("./routes/reservations");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

app.use("/api/auth", authRoutes);
app.use("/api/users", usersRoutes);
app.use("/api/books", booksRoutes);
app.use("/api/authors", authorsRoutes);
app.use("/api/genres", genresRoutes);
app.use("/api/loans", loansRoutes);
app.use("/api/fines", finesRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/book-copies", bookCopiesRoutes);
app.use("/api/metadata", metadataRoutes);
app.use("/api/image-proxy", imageProxyRoutes);
app.use("/api/reservations", reservationsRoutes);

app.use(express.static(path.join(__dirname, "frontend", "public")));

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "frontend", "public", "index.html"));
});

async function bootstrap() {
  if (process.env.SYNC_DB === "true") {
    await sequelize.sync({ alter: process.env.SYNC_ALTER === "true" });
    console.log("Sequelize sync выполнен (SYNC_DB=true)");
  }

  const settingsCount = await LibrarySettings.count();
  if (settingsCount === 0) {
    await LibrarySettings.create({ loan_period_days: 14, reservation_hold_days: 2, fine_per_day: 50 });
    console.log("Созданы настройки библиотеки по умолчанию");
  }

  await ensureDbSchema(sequelize);

  for (const name of DEFAULT_GENRES) {
    await Genre.findOrCreate({ where: { name } });
  }

  const adminEmail = process.env.BOOTSTRAP_ADMIN_EMAIL;
  const adminPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (adminEmail && adminPassword) {
    const exists = await User.findOne({ where: { email: adminEmail.toLowerCase() } });
    if (!exists) {
      const password_hash = await bcrypt.hash(String(adminPassword), 10);
      await User.create({
        last_name: "Администратор",
        first_name: "Системы",
        middle_name: null,
        email: adminEmail.toLowerCase().trim(),
        password_hash,
        role: "admin",
        is_active: true,
      });
      console.log("Создан учётный запись администратора из BOOTSTRAP_ADMIN_*");
    }
  }
}

async function start() {
  try {
    if (!process.env.DATABASE_URL) {
      throw new Error("Не задана переменная окружения DATABASE_URL");
    }
    if (!process.env.JWT_SECRET) {
      throw new Error("Не задана переменная окружения JWT_SECRET");
    }

    await sequelize.authenticate();
    await bootstrap();

    app.listen(PORT, () => {
      console.log(`Сервер: http://localhost:${PORT}`);
    });
  } catch (e) {
    console.error("Не удалось запустить сервер:", e.message);
    process.exit(1);
  }
}

start();
