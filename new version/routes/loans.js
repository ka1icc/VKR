const express = require("express");
const { Op } = require("sequelize");
const {
  sequelize,
  Loan,
  Book,
  BookCopy,
  User,
  Fine,
  LibrarySettings,
  Author,
  Genre,
  Reservation,
} = require("../models");
const { requireAuth } = require("../middleware/auth");
const { requireRole } = require("../middleware/requireRole");
const { refreshBookCopyCounts } = require("../services/bookCopyCounts");
const { syncActiveOverdueFines } = require("../services/syncActiveOverdueFines");
const { expireReadyReservations, promoteQueueForBook } = require("../services/reservationQueue");

const router = express.Router();

router.use(requireAuth);

function overdueDays(dueDateValue, returnDateValue) {
  const due = new Date(dueDateValue);
  const ret = new Date(returnDateValue);
  due.setUTCHours(0, 0, 0, 0);
  ret.setUTCHours(0, 0, 0, 0);
  const diff = Math.round((ret.getTime() - due.getTime()) / 86400000);
  return Math.max(0, diff);
}

function addDays(date, days) {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + Number(days));
  return d;
}

const loanInclude = [
  {
    model: Book,
    as: "book",
    include: [
      { model: Author, as: "author", attributes: ["id", "last_name", "first_name", "middle_name"] },
      { model: Genre, as: "genre", attributes: ["id", "name"] },
    ],
  },
  {
    model: User,
    as: "user",
    attributes: ["id", "last_name", "first_name", "middle_name", "email", "role"],
  },
  { model: BookCopy, as: "bookCopy", attributes: ["id", "inventory_number", "status"], required: false },
  {
    model: Fine,
    as: "fines",
    attributes: ["id", "amount", "status", "fine_per_day", "days_overdue", "library_settings_id"],
    required: false,
  },
];

// Маршрут /overdue объявляем до GET /, чтобы Express не перепутал с динамическими путями
router.get("/overdue", requireRole("admin", "librarian"), async (_req, res) => {
  try {
    await syncActiveOverdueFines();

    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const todayStr = today.toISOString().slice(0, 10);

    const rows = await Loan.findAll({
      where: {
        returned_at: null,
        due_date: { [Op.lt]: todayStr },
      },
      include: loanInclude,
      order: [["due_date", "ASC"]],
    });
    return res.json(rows);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.get("/", async (req, res) => {
  try {
    await syncActiveOverdueFines();

    const where = {};
    if (req.user.role === "reader") where.user_id = req.user.id;

    const rows = await Loan.findAll({
      where,
      include: loanInclude,
      order: [["issued_at", "DESC"]],
    });
    return res.json(rows);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.post("/", requireRole("librarian"), async (req, res) => {
  const t = await sequelize.transaction();
  try {
    await expireReadyReservations(t);

    const { book_id, user_id } = req.body;
    const uid = user_id !== undefined ? Number(user_id) : 0;
    if (!uid) {
      await t.rollback();
      return res.status(400).json({ error: "Укажите user_id" });
    }
    const requestedBid = Number(book_id) || 0;
    let bid = requestedBid;

    let userReservation = await Reservation.findOne({
      where: { user_id: uid, status: "ready" },
      transaction: t,
      lock: t.LOCK.UPDATE,
      order: [
        ["expires_at", "ASC"],
        ["id", "ASC"],
      ],
    });
    if (!userReservation) {
      userReservation = await Reservation.findOne({
        where: { user_id: uid, status: "active" },
        transaction: t,
        lock: t.LOCK.UPDATE,
        order: [
          ["queue_position", "ASC"],
          ["id", "ASC"],
        ],
      });
    }

    let reservationPosition = null;
    let forceReservedBook = false;
    if (userReservation) {
      if (userReservation.status === "active") {
        const [[posRow]] = await sequelize.query(
          `
            SELECT (COUNT(*) + 1)::int AS queue_pos
            FROM reservations
            WHERE book_id = :bookId
              AND status = 'active'
              AND (
                queue_position < :queuePosition
                OR (queue_position = :queuePosition AND id < :reservationId)
              )
          `,
          {
            replacements: {
              bookId: Number(userReservation.book_id),
              queuePosition: Number(userReservation.queue_position || 0),
              reservationId: Number(userReservation.id),
            },
            transaction: t,
          }
        );
        reservationPosition = Number(posRow?.queue_pos || 0);
      } else {
        reservationPosition = null;
      }
      if (userReservation.status === "ready") {
        bid = Number(userReservation.book_id);
        forceReservedBook = true;
      } else if (userReservation.status === "active" && reservationPosition === 1) {
        bid = Number(userReservation.book_id);
        forceReservedBook = true;
      } else if (userReservation.status === "active" && reservationPosition !== 1) {
        const reservedBookId = Number(userReservation.book_id);
        if (!requestedBid || requestedBid === reservedBookId) {
          await t.rollback();
          return res.status(400).json({ error: "Очередь этого читателя ещё не наступила." });
        }
        bid = requestedBid;
      }
    }
    if (!bid) {
      await t.rollback();
      return res.status(400).json({ error: "Укажите book_id" });
    }

    const firstReady = await Reservation.findOne({
      where: { book_id: bid, status: "ready", expires_at: { [Op.gt]: new Date() } },
      transaction: t,
      lock: t.LOCK.UPDATE,
      order: [
        ["expires_at", "ASC"],
        ["id", "ASC"],
      ],
    });
    if (firstReady && Number(firstReady.user_id) !== uid) {
      await t.rollback();
      return res.status(400).json({ error: "Книга зарезервирована для другого человека!" });
    }
    const readyForUser = firstReady && Number(firstReady.user_id) === uid ? firstReady : null;
    const anyOpenForBook = await Reservation.findOne({
      where: { book_id: bid, status: { [Op.in]: ["active", "ready"] } },
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    const canBypassOpenReservations =
      Boolean(readyForUser) ||
      Boolean(
        forceReservedBook &&
          userReservation &&
          Number(userReservation.book_id) === bid &&
          Number(userReservation.user_id) === uid
      );
    if (anyOpenForBook && !canBypassOpenReservations) {
      await t.rollback();
      return res.status(400).json({ error: "Книга зарезервирована для другого человека!" });
    }
    const reservationUsed =
      readyForUser ||
      (forceReservedBook && userReservation && Number(userReservation.book_id) === bid ? userReservation : null);
    if (readyForUser && readyForUser.status !== "ready") {
      await t.rollback();
      return res.status(400).json({ error: "Бронь не готова к выдаче" });
    }
    if (readyForUser && readyForUser.expires_at && new Date(readyForUser.expires_at) <= new Date()) {
      await t.rollback();
      return res.status(400).json({ error: "Срок брони истёк, обновите страницу." });
    }

    const reader = await User.findByPk(uid, { transaction: t, lock: t.LOCK.UPDATE });
    if (!reader || reader.role !== "reader") {
      await t.rollback();
      return res.status(400).json({ error: "Выдача возможна только читателю (роль reader)" });
    }
    if (!reader.is_active) {
      await t.rollback();
      return res.status(400).json({ error: "Читатель заблокирован" });
    }

    const book = await Book.findByPk(bid, { transaction: t, lock: t.LOCK.UPDATE });
    if (!book || book.available_copies <= 0) {
      await t.rollback();
      return res.status(400).json({ error: "Нет доступных экземпляров" });
    }

    const settingsRow =
      (await LibrarySettings.findOne({ order: [["id", "DESC"]], transaction: t })) ||
      (await LibrarySettings.create({ loan_period_days: 14, reservation_hold_days: 2, fine_per_day: 50 }, { transaction: t }));

    const issued_at = new Date();
    const due = addDays(issued_at, settingsRow.loan_period_days);

    const copyCount = await BookCopy.count({ where: { book_id: bid }, transaction: t });

    let createdLoan;
    if (copyCount > 0) {
      let copy = null;
      copy = await BookCopy.findOne({
        where: { book_id: bid, status: "available" },
        transaction: t,
        lock: t.LOCK.UPDATE,
        order: [["id", "ASC"]],
      });
      if (!copy) {
        await t.rollback();
        return res.status(400).json({ error: "Нет свободного экземпляра (учёт по инвентарным номерам)" });
      }

      createdLoan = await Loan.create(
        {
          book_id: bid,
          book_copy_id: copy.id,
          user_id: uid,
          issued_at,
          due_date: due.toISOString().slice(0, 10),
        },
        { transaction: t }
      );
      await copy.update({ status: "issued" }, { transaction: t });
      await refreshBookCopyCounts(bid, t);
    } else {
      createdLoan = await Loan.create(
        {
          book_id: bid,
          book_copy_id: null,
          user_id: uid,
          issued_at,
          due_date: due.toISOString().slice(0, 10),
        },
        { transaction: t }
      );
      await book.update({ available_copies: book.available_copies - 1 }, { transaction: t });
    }

    if (reservationUsed) {
      await reservationUsed.update(
        { status: "fulfilled", expires_at: null, queue_position: null },
        { transaction: t }
      );
      await promoteQueueForBook(bid, t);
    }

    await t.commit();

    const full = await Loan.findByPk(createdLoan.id, { include: loanInclude });
    return res.status(201).json({
      ...full.get({ plain: true }),
      reservation_used: Boolean(reservationUsed),
      reserved_reader_id: reservationUsed ? uid : null,
      reservation_position: reservationPosition,
    });
  } catch (e) {
    await t.rollback();
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

async function returnLoanHandler(req, res) {
  await syncActiveOverdueFines();

  const t = await sequelize.transaction();
  try {
    await expireReadyReservations(t);
    const id = Number(req.params.id);
    if (!id) {
      await t.rollback();
      return res.status(400).json({ error: "Некорректный id" });
    }
    // FOR UPDATE через сырой SELECT: Sequelize с lock на связанных моделях даёт LEFT JOIN и ошибку PG.
    await sequelize.query(`SELECT 1 FROM loans WHERE id = :id FOR UPDATE`, {
      replacements: { id },
      transaction: t,
    });
    const loan = await Loan.findByPk(id, { transaction: t });
    if (!loan) {
      await t.rollback();
      return res.status(404).json({ error: "Выдача не найдена" });
    }
    if (loan.returned_at) {
      await t.rollback();
      return res.status(400).json({ error: "Книга уже возвращена" });
    }

    const returned_at = new Date();
    const settingsRow =
      (await LibrarySettings.findOne({ order: [["id", "DESC"]], transaction: t })) ||
      (await LibrarySettings.create({ loan_period_days: 14, reservation_hold_days: 2, fine_per_day: 50 }, { transaction: t }));

    const days_overdue = overdueDays(loan.due_date, returned_at);
    const settingsId = Number(settingsRow.id);
    const finePerDay = Number(settingsRow.fine_per_day);

    if (days_overdue > 0 && finePerDay > 0) {
      const fine = await Fine.findOne({ where: { loan_id: loan.id }, transaction: t });
      if (!fine) {
        const amount = Number((days_overdue * finePerDay).toFixed(2));
        await Fine.create(
          {
            loan_id: loan.id,
            user_id: loan.user_id,
            library_settings_id: settingsId,
            amount,
            fine_per_day: finePerDay,
            days_overdue,
            status: "unpaid",
            paid_at: null,
          },
          { transaction: t }
        );
        await t.commit();
        return res.status(400).json({
          error: "Книга просрочена: сначала оплатите начисленный штраф в разделе «Штрафы», затем повторите возврат.",
        });
      }
      if (fine.status !== "paid") {
        await t.rollback();
        return res.status(400).json({
          error: "Нельзя вернуть книгу: читатель должен сначала оплатить штраф за просрочку в разделе «Штрафы».",
        });
      }
    }

    await loan.update({ returned_at }, { transaction: t });

    if (loan.book_copy_id) {
      await sequelize.query(`SELECT 1 FROM book_copies WHERE id = :id FOR UPDATE`, {
        replacements: { id: loan.book_copy_id },
        transaction: t,
      });
      const copy = await BookCopy.findByPk(loan.book_copy_id, { transaction: t });
      if (copy && copy.status === "issued") {
        await copy.update({ status: "available" }, { transaction: t });
      }
      await refreshBookCopyCounts(loan.book_id, t);
      await promoteQueueForBook(loan.book_id, t);
    } else {
      await sequelize.query(`SELECT 1 FROM books WHERE id = :id FOR UPDATE`, {
        replacements: { id: loan.book_id },
        transaction: t,
      });
      const book = await Book.findByPk(loan.book_id, { transaction: t });
      if (book) {
        await book.update({ available_copies: book.available_copies + 1 }, { transaction: t });
      }
    }

    await t.commit();

    const full = await Loan.findByPk(loan.id, {
      include: [
        {
          model: Book,
          as: "book",
          include: [
            { model: Author, as: "author", attributes: ["id", "last_name", "first_name", "middle_name"] },
            { model: Genre, as: "genre", attributes: ["id", "name"] },
          ],
        },
        {
          model: User,
          as: "user",
          attributes: ["id", "last_name", "first_name", "middle_name", "email", "role"],
        },
        { model: Fine, as: "fines", required: false },
        {
          model: BookCopy,
          as: "bookCopy",
          attributes: ["id", "inventory_number", "status"],
          required: false,
        },
      ],
    });
    return res.json(full);
  } catch (e) {
    await t.rollback();
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
}

router.patch("/:id/return", requireRole("librarian"), returnLoanHandler);
router.post("/:id/return", requireRole("librarian"), returnLoanHandler);

module.exports = router;
