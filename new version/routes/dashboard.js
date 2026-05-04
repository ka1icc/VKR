const express = require("express");
const { Op } = require("sequelize");
const { Book, User, Loan, Fine } = require("../models");
const { requireAuth } = require("../middleware/auth");
const { requireRole } = require("../middleware/requireRole");

const router = express.Router();

router.get("/", requireAuth, requireRole("admin", "librarian"), async (_req, res) => {
  try {
    const booksCount = Number((await Book.sum("total_copies")) ?? 0);
    const readersCount = await User.count({ where: { role: "reader" } });
    const activeLoans = await Loan.count({ where: { returned_at: null } });

    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const overdueLoans = await Loan.count({
      where: {
        returned_at: null,
        due_date: { [Op.lt]: today.toISOString().slice(0, 10) },
      },
    });

    const unpaidFines = await Fine.sum("amount", { where: { status: "unpaid" } });
    const paidFines = await Fine.sum("amount", { where: { status: "paid" } });

    return res.json({
      booksCount,
      readersCount,
      activeLoans,
      overdueLoans,
      unpaidFinesTotal: Number(unpaidFines || 0),
      paidFinesTotal: Number(paidFines || 0),
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

module.exports = router;
