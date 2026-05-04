const express = require("express");
const { LibrarySettings } = require("../models");
const { requireAuth } = require("../middleware/auth");
const { requireRole } = require("../middleware/requireRole");

const router = express.Router();

router.get("/", requireAuth, async (_req, res) => {
  try {
    let row = await LibrarySettings.findOne({ order: [["id", "DESC"]] });
    if (!row) {
      row = await LibrarySettings.create({ loan_period_days: 14, reservation_hold_days: 2, fine_per_day: 50 });
    }
    return res.json(row);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.put("/", requireAuth, requireRole("admin"), async (req, res) => {
  try {
    const { loan_period_days, reservation_hold_days, fine_per_day } = req.body;
    const current =
      (await LibrarySettings.findOne({ order: [["id", "DESC"]] })) ||
      (await LibrarySettings.create({ loan_period_days: 14, reservation_hold_days: 2, fine_per_day: 50 }));

    const next = {
      loan_period_days: Number(current.loan_period_days),
      reservation_hold_days: Number(current.reservation_hold_days ?? 2),
      fine_per_day: Number(current.fine_per_day),
    };

    if (loan_period_days !== undefined) {
      const v = Number(loan_period_days);
      if (Number.isNaN(v) || v < 1) return res.status(400).json({ error: "loan_period_days должно быть >= 1" });
      next.loan_period_days = v;
    }
    if (reservation_hold_days !== undefined) {
      const v = Number(reservation_hold_days);
      if (Number.isNaN(v) || v < 1) return res.status(400).json({ error: "reservation_hold_days должно быть >= 1" });
      next.reservation_hold_days = v;
    }
    if (fine_per_day !== undefined) {
      const v = Number(fine_per_day);
      if (Number.isNaN(v) || v < 0) return res.status(400).json({ error: "Некорректное fine_per_day" });
      next.fine_per_day = v;
    }

    if (
      next.loan_period_days === Number(current.loan_period_days) &&
      next.reservation_hold_days === Number(current.reservation_hold_days ?? 2) &&
      next.fine_per_day === Number(current.fine_per_day)
    ) {
      return res.json({ ...current.get({ plain: true }), unchanged: true });
    }

    const created = await LibrarySettings.create(next);
    return res.json(created);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

module.exports = router;
