const express = require("express");
const { Op } = require("sequelize");
const { sequelize, Book, BookCopy, Author, Genre, Loan, User } = require("../models");
const { requireAuth, optionalAuth } = require("../middleware/auth");
const { requireRole } = require("../middleware/requireRole");
const { refreshBookCopyCounts } = require("../services/bookCopyCounts");
const { userFullName } = require("../utils/userLabel");

const router = express.Router();

function nextInventoryNumber(bookId, index1Based) {
  return `B-${bookId}-${String(index1Based).padStart(4, "0")}`;
}

async function syncCopiesToTargetTotal(bookId, targetTotal, transaction) {
  const copies = await BookCopy.findAll({
    where: { book_id: bookId },
    transaction,
    lock: transaction.LOCK.UPDATE,
    order: [["id", "DESC"]],
  });
  const n = copies.length;
  if (targetTotal > n) {
    for (let i = n + 1; i <= targetTotal; i++) {
      await BookCopy.create(
        {
          book_id: bookId,
          inventory_number: nextInventoryNumber(bookId, i),
          status: "available",
        },
        { transaction }
      );
    }
  } else if (targetTotal < n) {
    const remove = n - targetTotal;
    const removable = copies.filter((c) => c.status === "available");
    if (removable.length < remove) {
      const err = new Error("INSUFFICIENT_AVAILABLE_COPIES_TO_REMOVE");
      err.code = "INSUFFICIENT_AVAILABLE_COPIES_TO_REMOVE";
      throw err;
    }
    for (let i = 0; i < remove; i++) {
      await removable[i].destroy({ transaction });
    }
  }
  await refreshBookCopyCounts(bookId, transaction);
}

router.get("/", optionalAuth, async (req, res) => {
  try {
    const q = req.query.q ? String(req.query.q).trim() : "";
    const authorId = req.query.author_id != null ? Number(req.query.author_id) : 0;
    const like = `%${q}%`;
    const escLike = sequelize.escape(like);
    const parts = [];
    if (authorId) parts.push({ author_id: authorId });
    if (q) {
      parts.push({
        [Op.or]: [
          { title: { [Op.iLike]: like } },
          { isbn: { [Op.iLike]: like } },
          { location_code: { [Op.iLike]: like } },
          sequelize.literal(
            `EXISTS (SELECT 1 FROM genres AS g WHERE g.id = "Book"."genre_id" AND g.name ILIKE ${escLike})`
          ),
          sequelize.literal(
            `EXISTS (SELECT 1 FROM authors AS a WHERE a.id = "Book"."author_id" AND trim(concat_ws(' ', a.last_name, a.first_name, a.middle_name)) ILIKE ${escLike})`
          ),
        ],
      });
    }
    const where = parts.length === 0 ? {} : parts.length === 1 ? parts[0] : { [Op.and]: parts };

    const rows = await Book.findAll({
      where,
      include: [
        { model: Author, as: "author", attributes: ["id", "last_name", "first_name", "middle_name", "image_url"] },
        { model: Genre, as: "genre", attributes: ["id", "name"] },
      ],
      order: [["title", "ASC"]],
    });
    return res.json(rows);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.get("/:id/copies", requireAuth, requireRole("admin", "librarian"), async (req, res) => {
  try {
    const bookId = Number(req.params.id);
    if (!bookId) return res.status(400).json({ error: "Некорректный id" });
    const book = await Book.findByPk(bookId);
    if (!book) return res.status(404).json({ error: "Не найдено" });
    const rows = await BookCopy.findAll({
      where: { book_id: bookId },
      order: [["inventory_number", "ASC"]],
    });
    return res.json(rows);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.get("/:id", optionalAuth, async (req, res) => {
  try {
    if (req.params.id === "copies") return res.status(404).json({ error: "Не найдено" });
    const row = await Book.findByPk(req.params.id, {
      include: [
        { model: Author, as: "author", attributes: ["id", "last_name", "first_name", "middle_name", "image_url"] },
        { model: Genre, as: "genre", attributes: ["id", "name"] },
        {
          model: BookCopy,
          as: "copies",
          attributes: ["id", "inventory_number", "status"],
          required: false,
        },
      ],
    });
    if (!row) return res.status(404).json({ error: "Не найдено" });

    const staff = req.user && ["admin", "librarian"].includes(req.user.role);
    const plain = row.get({ plain: true });
    if (staff && plain.copies?.length) {
      const issuedIds = plain.copies.filter((c) => c.status === "issued").map((c) => c.id);
      if (issuedIds.length) {
        const activeLoans = await Loan.findAll({
          where: { book_copy_id: { [Op.in]: issuedIds }, returned_at: null },
          include: [
            { model: User, as: "user", attributes: ["id", "last_name", "first_name", "middle_name", "email"] },
          ],
        });
        const byCopy = new Map(activeLoans.map((l) => [l.book_copy_id, l]));
        plain.copies = plain.copies.map((c) => {
          const loan = byCopy.get(c.id);
          if (!loan) return { ...c, active_loan: null };
          return {
            ...c,
            active_loan: {
              id: loan.id,
              issued_at: loan.issued_at,
              due_date: loan.due_date,
              reader: loan.user
                ? {
                    id: loan.user.id,
                    full_name: userFullName(loan.user.get ? loan.user.get({ plain: true }) : loan.user),
                    email: loan.user.email,
                  }
                : null,
            },
          };
        });
      }
    }
    return res.json(plain);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.post("/", requireAuth, requireRole("admin"), async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const { title, author_id, genre_id, isbn, total_copies, cover_url: coverUrlBody, location_code } = req.body;
    if (!title || !author_id || !genre_id) {
      await t.rollback();
      return res.status(400).json({ error: "Укажите title, author_id, genre_id" });
    }
    const trimmedTitle = String(title).trim();
    const isbnVal = isbn ? String(isbn).trim() : null;
    const cover_url =
      coverUrlBody !== undefined && coverUrlBody !== null && String(coverUrlBody).trim() !== ""
        ? String(coverUrlBody).trim()
        : null;
    const loc =
      location_code !== undefined && location_code !== null && String(location_code).trim() !== ""
        ? String(location_code).trim()
        : null;
    const tc = Number(total_copies) >= 0 ? Number(total_copies) : 0;
    const row = await Book.create(
      {
        title: trimmedTitle,
        author_id: Number(author_id),
        genre_id: Number(genre_id),
        isbn: isbnVal,
        cover_url,
        location_code: loc,
        total_copies: 0,
        available_copies: 0,
      },
      { transaction: t }
    );

    if (tc > 0) {
      for (let i = 1; i <= tc; i++) {
        await BookCopy.create(
          {
            book_id: row.id,
            inventory_number: nextInventoryNumber(row.id, i),
            status: "available",
          },
          { transaction: t }
        );
      }
      await refreshBookCopyCounts(row.id, t);
    }

    await t.commit();

    const withRel = await Book.findByPk(row.id, {
      include: [
        { model: Author, as: "author", attributes: ["id", "last_name", "first_name", "middle_name", "image_url"] },
        { model: Genre, as: "genre", attributes: ["id", "name"] },
      ],
    });
    return res.status(201).json(withRel);
  } catch (e) {
    await t.rollback();
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.put("/:id", requireAuth, requireRole("admin"), async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const row = await Book.findByPk(req.params.id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!row) {
      await t.rollback();
      return res.status(404).json({ error: "Не найдено" });
    }

    const { title, author_id, genre_id, isbn, total_copies, cover_url: coverUrlBody, location_code } = req.body;
    const patch = {};
    if (title !== undefined) patch.title = String(title).trim();
    if (author_id !== undefined) patch.author_id = Number(author_id);
    if (genre_id !== undefined) patch.genre_id = Number(genre_id);
    if (isbn !== undefined) patch.isbn = isbn ? String(isbn).trim() : null;

    if (coverUrlBody !== undefined) {
      patch.cover_url =
        coverUrlBody === null || coverUrlBody === "" ? null : String(coverUrlBody).trim();
    }
    if (location_code !== undefined) {
      patch.location_code =
        location_code === null || location_code === "" ? null : String(location_code).trim();
    }

    await row.update(patch, { transaction: t });

    if (total_copies !== undefined) {
      const tc = Number(total_copies);
      if (Number.isNaN(tc) || tc < 0) {
        await t.rollback();
        return res.status(400).json({ error: "Некорректное total_copies" });
      }
      const copyCount = await BookCopy.count({ where: { book_id: row.id }, transaction: t });
      if (copyCount === 0 && tc > 0) {
        for (let i = 1; i <= tc; i++) {
          await BookCopy.create(
            {
              book_id: row.id,
              inventory_number: nextInventoryNumber(row.id, i),
              status: "available",
            },
            { transaction: t }
          );
        }
        await refreshBookCopyCounts(row.id, t);
      } else if (copyCount > 0) {
        try {
          await syncCopiesToTargetTotal(row.id, tc, t);
        } catch (err) {
          await t.rollback();
          if (err.code === "INSUFFICIENT_AVAILABLE_COPIES_TO_REMOVE") {
            return res.status(400).json({
              error: "Нельзя уменьшить число экземпляров: удалите только свободные позиции или верните книги",
            });
          }
          throw err;
        }
      } else {
        await row.update({ total_copies: tc, available_copies: tc }, { transaction: t });
      }
    }

    await t.commit();

    const withRel = await Book.findByPk(row.id, {
      include: [
        { model: Author, as: "author", attributes: ["id", "last_name", "first_name", "middle_name", "image_url"] },
        { model: Genre, as: "genre", attributes: ["id", "name"] },
      ],
    });
    return res.json(withRel);
  } catch (e) {
    await t.rollback();
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.delete("/:id", requireAuth, requireRole("admin"), async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const row = await Book.findByPk(req.params.id, { transaction: t });
    if (!row) {
      await t.rollback();
      return res.status(404).json({ error: "Не найдено" });
    }
    await BookCopy.destroy({ where: { book_id: row.id }, transaction: t });
    await row.destroy({ transaction: t });
    await t.commit();
    return res.status(204).send();
  } catch (e) {
    await t.rollback();
    console.error(e);
    return res.status(400).json({ error: "Нельзя удалить: есть выдачи" });
  }
});

module.exports = router;
