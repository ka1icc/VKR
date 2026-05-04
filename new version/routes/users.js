const express = require("express");
const { Op } = require("sequelize");
const { sequelize, User, Loan, Fine, Book, Author, Genre, BookCopy } = require("../models");
const { requireAuth } = require("../middleware/auth");
const { requireRole } = require("../middleware/requireRole");

const router = express.Router();

router.use(requireAuth);

const userListAttributes = ["id", "last_name", "first_name", "middle_name", "email", "role", "is_active"];

const historyLoanInclude = [
  {
    model: Book,
    as: "book",
    include: [
      { model: Author, as: "author", attributes: ["id", "last_name", "first_name", "middle_name"] },
      { model: Genre, as: "genre", attributes: ["id", "name"] },
    ],
  },
  { model: BookCopy, as: "bookCopy", attributes: ["id", "inventory_number", "status"], required: false },
];

router.get("/", requireRole("admin", "librarian"), async (req, res) => {
  try {
    const where = {};
    if (req.user.role === "librarian") {
      where.role = "reader";
    } else {
      const roleParam = req.query.role != null ? String(req.query.role).trim() : "";
      if (roleParam === "reader" || roleParam === "librarian") where.role = roleParam;
      else return res.status(400).json({ error: "Укажите role=reader или role=librarian" });
    }

    const q = req.query.q ? String(req.query.q).trim() : "";
    if (q) {
      const like = `%${q}%`;
      where[Op.or] = [
        { last_name: { [Op.iLike]: like } },
        { first_name: { [Op.iLike]: like } },
        { middle_name: { [Op.iLike]: like } },
        { email: { [Op.iLike]: like } },
      ];
    }

    const users = await User.findAll({
      where,
      attributes: userListAttributes,
      order: [["id", "ASC"]],
    });
    const plainUsers = users.map((u) => (u.get ? u.get({ plain: true }) : u));
    if (where.role !== "reader") return res.json(plainUsers);

    const userIds = plainUsers.map((u) => Number(u.id)).filter(Boolean);
    if (!userIds.length) return res.json(plainUsers);

    const [activeLoansRows] = await sequelize.query(
      `
        SELECT user_id, COUNT(*)::int AS cnt
        FROM loans
        WHERE returned_at IS NULL AND user_id IN (:userIds)
        GROUP BY user_id
      `,
      { replacements: { userIds } }
    );
    const [debtRows] = await sequelize.query(
      `
        SELECT DISTINCT l.user_id
        FROM loans l
        LEFT JOIN fines f ON f.loan_id = l.id
        WHERE l.user_id IN (:userIds)
          AND (
            (l.returned_at IS NULL AND l.due_date < CURRENT_DATE)
            OR f.status = 'unpaid'
          )
      `,
      { replacements: { userIds } }
    );

    const activeLoanCount = new Map(activeLoansRows.map((r) => [Number(r.user_id), Number(r.cnt || 0)]));
    const hasDebt = new Set(debtRows.map((r) => Number(r.user_id)));
    const enriched = plainUsers.map((u) => {
      let borrow_status = "CAN_BORROW";
      if (!u.is_active) borrow_status = "BANNED";
      else if (hasDebt.has(Number(u.id))) borrow_status = "HAS_DEBT";
      else if (Number(activeLoanCount.get(Number(u.id)) || 0) > 0) borrow_status = "RETURN_ONLY";
      return { ...u, borrow_status };
    });
    return res.json(enriched);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.get("/:id/history", requireRole("admin", "librarian"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: "Некорректный id" });
    const target = await User.findByPk(id, { attributes: userListAttributes });
    if (!target) return res.status(404).json({ error: "Пользователь не найден" });
    if (target.role !== "reader") {
      return res.status(400).json({ error: "Карточка доступна только для читателей" });
    }

    const loans = await Loan.findAll({
      where: { user_id: id },
      include: historyLoanInclude,
      order: [["issued_at", "DESC"]],
    });

    const fines = await Fine.findAll({
      where: { user_id: id },
      include: [
        {
          model: Loan,
          as: "loan",
          required: true,
          include: [
            {
              model: Book,
              as: "book",
              include: [
                { model: Author, as: "author", attributes: ["id", "last_name", "first_name", "middle_name"] },
              ],
            },
          ],
        },
      ],
      order: [["id", "DESC"]],
    });

    return res.json({ user: target, loans, fines });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.patch("/:id", requireRole("admin", "librarian"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const target = await User.findByPk(id);
    if (!target) return res.status(404).json({ error: "Пользователь не найден" });

    if (req.user.role === "librarian") {
      if (target.role !== "reader") return res.status(403).json({ error: "Можно изменять только читателей" });
      const { is_active } = req.body;
      if (typeof is_active !== "boolean") return res.status(400).json({ error: "Укажите is_active (boolean)" });
      await target.update({ is_active });
      await target.reload({ attributes: userListAttributes });
      return res.json(target);
    }

    if (id === req.user.id && (req.body.is_active !== undefined || req.body.role !== undefined)) {
      return res.status(400).json({ error: "Нельзя изменить свою роль или блокировку из панели" });
    }

    const { last_name, first_name, middle_name, role, is_active } = req.body;
    const patch = {};
    if (last_name !== undefined) patch.last_name = String(last_name).trim();
    if (first_name !== undefined) patch.first_name = String(first_name).trim();
    if (middle_name !== undefined) {
      patch.middle_name =
        middle_name === null || middle_name === "" ? null : String(middle_name).trim();
    }
    if (is_active !== undefined) patch.is_active = Boolean(is_active);
    if (role !== undefined) {
      if (!["admin", "librarian", "reader"].includes(role)) return res.status(400).json({ error: "Некорректная роль" });
      patch.role = role;
    }
    if (Object.keys(patch).length === 0) return res.status(400).json({ error: "Нет полей для обновления" });
    if (patch.last_name === "" || patch.first_name === "") {
      return res.status(400).json({ error: "Фамилия и имя не могут быть пустыми" });
    }
    await target.update(patch);
    await target.reload({ attributes: userListAttributes });
    return res.json(target);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

module.exports = router;
