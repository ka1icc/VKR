const express = require("express");
const { Op } = require("sequelize");
const { Author, Book, Genre } = require("../models");
const { requireAuth } = require("../middleware/auth");
const { requireRole } = require("../middleware/requireRole");
const { resolveAuthorImageUrl } = require("../services/openLibrary");
const { authorDisplayName } = require("../utils/authorLabel");

const router = express.Router();

function parseAuthorBody(body) {
  const last_name = body.last_name != null ? String(body.last_name).trim() : "";
  const first_name = body.first_name != null ? String(body.first_name).trim() : "";
  const middle_name =
    body.middle_name != null && String(body.middle_name).trim() !== ""
      ? String(body.middle_name).trim()
      : null;
  return { last_name, first_name, middle_name };
}

router.get("/", requireAuth, async (req, res) => {
  try {
    const q = req.query.q ? String(req.query.q).trim() : "";
    const where = q
      ? {
          [Op.or]: [
            { last_name: { [Op.iLike]: `%${q}%` } },
            { first_name: { [Op.iLike]: `%${q}%` } },
            { middle_name: { [Op.iLike]: `%${q}%` } },
          ],
        }
      : {};
    const rows = await Author.findAll({
      where,
      order: [
        ["last_name", "ASC"],
        ["first_name", "ASC"],
        ["middle_name", "ASC"],
      ],
    });
    return res.json(rows);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.get("/:id/books", requireAuth, async (req, res) => {
  try {
    const authorId = Number(req.params.id);
    if (!authorId) return res.status(400).json({ error: "Некорректный id" });
    const author = await Author.findByPk(authorId);
    if (!author) return res.status(404).json({ error: "Не найдено" });
    const books = await Book.findAll({
      where: { author_id: authorId },
      include: [{ model: Genre, as: "genre", attributes: ["id", "name"] }],
      order: [["title", "ASC"]],
    });
    return res.json({ author, books });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.post("/", requireAuth, requireRole("admin"), async (req, res) => {
  try {
    const { last_name, first_name, middle_name } = parseAuthorBody(req.body);
    const { image_url: imageUrlBody } = req.body;
    if (!last_name || !first_name) {
      return res.status(400).json({ error: "Укажите фамилию и имя автора" });
    }
    const searchName = authorDisplayName({ last_name, first_name, middle_name });
    let image_url =
      imageUrlBody !== undefined && imageUrlBody !== null && String(imageUrlBody).trim() !== ""
        ? String(imageUrlBody).trim()
        : null;
    if (!image_url) image_url = await resolveAuthorImageUrl(searchName);
    const row = await Author.create({ last_name, first_name, middle_name, image_url });
    return res.status(201).json(row);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.put("/:id", requireAuth, requireRole("admin"), async (req, res) => {
  try {
    const row = await Author.findByPk(req.params.id);
    if (!row) return res.status(404).json({ error: "Не найдено" });
    const { last_name, first_name, middle_name } = parseAuthorBody(req.body);
    const { image_url: imageUrlBody } = req.body;
    if (!last_name || !first_name) return res.status(400).json({ error: "Укажите фамилию и имя" });
    const nextSearch = authorDisplayName({ last_name, first_name, middle_name });
    const prevSearch = authorDisplayName(row);
    let nextImage = row.image_url;
    if (imageUrlBody !== undefined) {
      nextImage =
        imageUrlBody === null || imageUrlBody === "" ? null : String(imageUrlBody).trim();
    } else if (nextSearch !== prevSearch) {
      nextImage = await resolveAuthorImageUrl(nextSearch);
    }
    await row.update({ last_name, first_name, middle_name, image_url: nextImage });
    return res.json(row);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.delete("/:id", requireAuth, requireRole("admin"), async (req, res) => {
  try {
    const row = await Author.findByPk(req.params.id);
    if (!row) return res.status(404).json({ error: "Не найдено" });
    await row.destroy();
    return res.status(204).send();
  } catch (e) {
    console.error(e);
    return res.status(400).json({ error: "Нельзя удалить: есть связанные книги" });
  }
});

module.exports = router;
