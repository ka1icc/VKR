const express = require("express");
const { Fine, Loan, LibrarySettings, Book, Author, User } = require("../models");
const { syncActiveOverdueFines } = require("../services/syncActiveOverdueFines");
const { requireAuth } = require("../middleware/auth");
const { requireRole } = require("../middleware/requireRole");

const router = express.Router();

router.use(requireAuth);

router.get("/", async (req, res) => {
  try {
    await syncActiveOverdueFines();

    const where = {};
    if (req.user.role === "reader") where.user_id = req.user.id;

    const rows = await Fine.findAll({
      where,
      include: [
        {
          model: User,
          as: "user",
          attributes: ["id", "last_name", "first_name", "middle_name", "email"],
        },
        {
          model: Loan,
          as: "loan",
          required: true,
          include: [
            {
              model: Book,
              as: "book",
              required: false,
              include: [
                {
                  model: Author,
                  as: "author",
                  attributes: ["id", "last_name", "first_name", "middle_name", "image_url"],
                },
              ],
            },
          ],
        },
      ],
      order: [["id", "DESC"]],
    });
    return res.json(rows);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.patch("/:id/pay", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const fine = await Fine.findByPk(id, { include: [{ association: "loan" }] });
    if (!fine) return res.status(404).json({ error: "Штраф не найден" });

    if (req.user.role !== "reader") {
      return res.status(403).json({ error: "Оплатить штраф может только читатель со своего аккаунта" });
    }
    if (fine.user_id !== req.user.id) {
      return res.status(403).json({ error: "Нельзя оплатить чужой штраф" });
    }
    if (fine.status === "paid") {
      return res.status(400).json({ error: "Уже оплачено" });
    }

    await fine.update({ status: "paid", paid_at: new Date() });
    return res.json(fine);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.post("/from-loan/:loanId", requireRole("admin", "librarian"), async (req, res) => {
  try {
    const loanId = Number(req.params.loanId);
    const loan = await Loan.findByPk(loanId);
    if (!loan || !loan.returned_at) {
      return res.status(400).json({ error: "Нужна завершённая выдача (с датой возврата)" });
    }
    const existing = await Fine.findOne({ where: { loan_id: loanId } });
    if (existing) return res.status(409).json({ error: "Штраф по этой выдаче уже есть" });

    const settingsRow =
      (await LibrarySettings.findOne({ order: [["id", "DESC"]] })) ||
      (await LibrarySettings.create({ loan_period_days: 14, reservation_hold_days: 2, fine_per_day: 50 }));
    const settingsId = Number(settingsRow.id);
    const finePerDay = Number(settingsRow?.fine_per_day ?? 50);

    const due = new Date(loan.due_date);
    const ret = new Date(loan.returned_at);
    due.setUTCHours(0, 0, 0, 0);
    ret.setUTCHours(0, 0, 0, 0);
    const days_overdue = Math.max(0, Math.round((ret - due) / 86400000));
    const amount = Number((days_overdue * finePerDay).toFixed(2));
    if (days_overdue <= 0 || amount <= 0) {
      return res.status(400).json({ error: "Просрочки по этой выдаче нет" });
    }

    const fine = await Fine.create({
      loan_id: loan.id,
      user_id: loan.user_id,
      library_settings_id: settingsId,
      amount,
      fine_per_day: finePerDay,
      days_overdue,
      status: "unpaid",
      paid_at: null,
    });
    return res.status(201).json(fine);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

module.exports = router;
