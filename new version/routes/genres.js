const express = require("express");
const { Genre } = require("../models");
const { requireAuth } = require("../middleware/auth");
const { requireRole } = require("../middleware/requireRole");

const router = express.Router();

// Список жанров доступен без входа (главная страница для гостей)
router.get("/", async (_req, res) => {
  try {
    const rows = await Genre.findAll({ order: [["name", "ASC"]] });
    return res.json(rows);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.post("/", requireAuth, requireRole("admin"), async (req, res) => {
  try {
    const { name } = req.body;
    if (!name) return res.status(400).json({ error: "Укажите название жанра" });
    const row = await Genre.create({ name: String(name).trim() });
    return res.status(201).json(row);
  } catch (e) {
    if (e.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({ error: "Жанр с таким именем уже есть" });
    }
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.put("/:id", requireAuth, requireRole("admin"), async (req, res) => {
  try {
    const row = await Genre.findByPk(req.params.id);
    if (!row) return res.status(404).json({ error: "Не найдено" });
    const { name } = req.body;
    if (!name) return res.status(400).json({ error: "Укажите название" });
    await row.update({ name: String(name).trim() });
    return res.json(row);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.delete("/:id", requireAuth, requireRole("admin"), async (req, res) => {
  try {
    const row = await Genre.findByPk(req.params.id);
    if (!row) return res.status(404).json({ error: "Не найдено" });
    await row.destroy();
    return res.status(204).send();
  } catch (e) {
    console.error(e);
    return res.status(400).json({ error: "Нельзя удалить: есть связанные книги" });
  }
});

module.exports = router;
