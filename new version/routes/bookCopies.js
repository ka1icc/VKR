const express = require("express");
const { BookCopy, Book } = require("../models");
const { requireAuth } = require("../middleware/auth");
const { requireRole } = require("../middleware/requireRole");
const { refreshBookCopyCounts } = require("../services/bookCopyCounts");

const router = express.Router();
router.use(requireAuth);

router.patch("/:id", requireRole("admin", "librarian"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { status } = req.body;
    if (!["available", "reserved", "issued", "lost"].includes(status)) {
      return res.status(400).json({ error: "status: available | reserved | issued | lost" });
    }
    const copy = await BookCopy.findByPk(id);
    if (!copy) return res.status(404).json({ error: "Экземпляр не найден" });

    if (status === "lost" && copy.status === "issued") {
      return res.status(400).json({ error: "Нельзя списать потерянным выданный экземпляр (сначала возврат)" });
    }
    if (status === "reserved") {
      return res.status(400).json({ error: "Статус reserved ставится только системой бронирований." });
    }

    await copy.update({ status });
    await refreshBookCopyCounts(copy.book_id, null);
    const book = await Book.findByPk(copy.book_id);
    return res.json({ copy, book });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

module.exports = router;
