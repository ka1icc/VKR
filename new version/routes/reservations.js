const express = require("express");
const { Reservation, Book, User, Author, Genre, sequelize } = require("../models");
const { requireAuth } = require("../middleware/auth");
const { requireRole } = require("../middleware/requireRole");
const { userFullName } = require("../utils/userLabel");
const {
  createReservationForUser,
  cancelReservationById,
  expireReadyReservations,
} = require("../services/reservationQueue");
const { getRequiredLibrarySettings } = require("../services/librarySettings");

const router = express.Router();
router.use(requireAuth);

router.get("/my", requireRole("reader"), async (req, res) => {
  try {
    await sequelize.transaction(async (t) => expireReadyReservations(t));
    const rows = await Reservation.findAll({
      where: { user_id: req.user.id },
      include: [
        {
          model: Book,
          as: "book",
          include: [
            { model: Author, as: "author", attributes: ["id", "last_name", "first_name", "middle_name"] },
            { model: Genre, as: "genre", attributes: ["id", "name"] },
          ],
        },
      ],
      order: [["id", "DESC"]],
    });

    const [queuePlaces] = await sequelize.query(
      `
        SELECT id, row_number() OVER (PARTITION BY book_id ORDER BY queue_position ASC, id ASC)::int AS queue_place
        FROM reservations
        WHERE status = 'active'
      `
    );
    const queuePlaceById = new Map(queuePlaces.map((x) => [Number(x.id), Number(x.queue_place)]));
    const list = rows.map((r) => {
      const plain = r.get ? r.get({ plain: true }) : r;
      return {
        ...plain,
        queue_place: plain.status === "active" ? Number(queuePlaceById.get(Number(plain.id)) || null) : null,
      };
    });

    const activeReservations = list.filter((r) => r.status === "active" && Number(r.book_id));
    if (activeReservations.length > 0) {
      const settingsRow = await getRequiredLibrarySettings();
      const loanPeriodDaysRaw = Number(settingsRow.loan_period_days);
      const reservationHoldDaysRaw = Number(settingsRow.reservation_hold_days);
      const loanPeriodDays = Number.isFinite(loanPeriodDaysRaw) && loanPeriodDaysRaw > 0 ? loanPeriodDaysRaw : 14;
      const reservationHoldDays =
        Number.isFinite(reservationHoldDaysRaw) && reservationHoldDaysRaw > 0 ? reservationHoldDaysRaw : 2;

      const bookIds = [...new Set(activeReservations.map((r) => Number(r.book_id)).filter(Boolean))];
      const [dueRows] = await sequelize.query(
        `
          SELECT book_id, MIN(due_date) AS min_due_date
          FROM loans
          WHERE returned_at IS NULL AND book_id IN (:bookIds)
          GROUP BY book_id
        `,
        { replacements: { bookIds } }
      );
      const dueByBookId = new Map(
        dueRows.map((x) => [Number(x.book_id), x.min_due_date])
      );

      const [queueRows] = await sequelize.query(
        `
          SELECT book_id, COUNT(*)::int AS queue_size
          FROM reservations
          WHERE status = 'active' AND book_id IN (:bookIds)
          GROUP BY book_id
        `,
        { replacements: { bookIds } }
      );
      const queueSizeByBookId = new Map(
        queueRows.map((x) => [Number(x.book_id), Number(x.queue_size || 0)])
      );

      const availableByBookId = new Map(
        list
          .filter((r) => Number(r.book_id))
          .map((r) => [Number(r.book_id), Number(r?.book?.available_copies || 0)])
      );

      for (const row of list) {
        if (row.status !== "active") continue;
        const bookId = Number(row.book_id);
        const queuePlace = Number(row.queue_place || 0);
        if (!bookId || !queuePlace) {
          row.estimated_ready_at = null;
          continue;
        }

        const queueSize = Number(queueSizeByBookId.get(bookId) || 0);
        const availableCopies = Number(availableByBookId.get(bookId) || 0);
        const earliestDueRaw = dueByBookId.get(bookId);
        let baseDate = null;

        if (availableCopies > 0 && queueSize > 0) {
          baseDate = new Date(Date.now() + reservationHoldDays * 86400_000);
        } else if (earliestDueRaw) {
          const d = new Date(earliestDueRaw);
          if (!Number.isNaN(d.getTime())) {
            d.setUTCHours(0, 0, 0, 0);
            baseDate = d;
          }
        }
        if (!baseDate) baseDate = new Date();

        if (queuePlace === 1) {
          row.estimated_ready_at = baseDate.toISOString();
          continue;
        }

        const shiftDays = (queuePlace - 1) * (loanPeriodDays + reservationHoldDays);
        row.estimated_ready_at = new Date(baseDate.getTime() + shiftDays * 86400_000).toISOString();
      }
    }

    return res.json(list);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.post("/", requireRole("reader"), async (req, res) => {
  try {
    const book_id = Number(req.body.book_id);
    if (!book_id) {
      return res.status(400).json({ error: "Укажите book_id" });
    }

    const book = await Book.findByPk(book_id);
    if (!book) {
      return res.status(404).json({ error: "Книга не найдена" });
    }

    const created = await createReservationForUser(book_id, req.user.id);
    return res.status(201).json(created);
  } catch (e) {
    console.error(e);
    if (e && e.code === "ALREADY_RESERVED") {
      return res.status(400).json({ error: "Книга уже забронирована вами (или готова к выдаче)" });
    }
    if (e && e.code === "COPIES_AVAILABLE") {
      return res.status(400).json({ error: "Экземпляры есть, идите за выдачей" });
    }
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.post("/:id/cancel", requireRole("reader"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({ error: "Некорректный id" });
    }
    const row = await cancelReservationById(id, req.user.id, { staff: false });
    return res.json(row);
  } catch (e) {
    console.error(e);
    if (e && e.code === "NOT_FOUND") return res.status(404).json({ error: "Бронь не найдена" });
    if (e && e.code === "FORBIDDEN") return res.status(403).json({ error: "Нет доступа" });
    if (e && e.code === "NOT_CANCELLABLE") return res.status(400).json({ error: "Бронь нельзя отменить" });
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.get("/stats", requireRole("admin", "librarian"), async (_req, res) => {
  try {
    await sequelize.transaction(async (t) => expireReadyReservations(t));

    const [rows] = await sequelize.query(`
      SELECT
        r.book_id,
        SUM(CASE WHEN r.status = 'active' THEN 1 ELSE 0 END)::int AS queue_size,
        SUM(CASE WHEN r.status = 'ready' THEN 1 ELSE 0 END)::int AS ready_size,
        COALESCE(
          json_agg(
            json_build_object(
              'user_id', u.id,
              'user_full_name', trim(concat_ws(' ', u.last_name, u.first_name, u.middle_name)),
              'expires_at', r.expires_at
            )
            ORDER BY r.expires_at ASC
          ) FILTER (WHERE r.status = 'ready'),
          '[]'::json
        ) AS ready_users
      FROM reservations r
      LEFT JOIN users u ON u.id = r.user_id
      GROUP BY r.book_id
    `);
    return res.json(rows);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.get("/queue/:bookId", requireRole("admin", "librarian"), async (req, res) => {
  try {
    const bookId = Number(req.params.bookId);
    if (!bookId) return res.status(400).json({ error: "Некорректный bookId" });
    await sequelize.transaction(async (t) => expireReadyReservations(t));

    const ready = await Reservation.findAll({
      where: { book_id: bookId, status: "ready" },
      include: [{ model: User, as: "user", attributes: ["id", "last_name", "first_name", "middle_name", "email"] }],
      order: [["expires_at", "ASC"]],
    });

    const active = await Reservation.findAll({
      where: { book_id: bookId, status: "active" },
      include: [{ model: User, as: "user", attributes: ["id", "last_name", "first_name", "middle_name", "email"] }],
      order: [
        ["queue_position", "ASC"],
        ["id", "ASC"],
      ],
    });

    const queueWithPlace = active.map((r, idx) => ({
      id: r.id,
      user_id: r.user_id,
      user_full_name: r.user ? userFullName(r.user.get ? r.user.get({ plain: true }) : r.user) : "—",
      queue_position: idx + 1,
    }));

    return res.json({
      book_id: bookId,
      ready: ready.map((r) => ({
        id: r.id,
        user_id: r.user_id,
        user_full_name: r.user ? userFullName(r.user.get ? r.user.get({ plain: true }) : r.user) : "—",
        expires_at: r.expires_at,
      })),
      queue: queueWithPlace,
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.get("/ready-for-pickup", requireRole("admin", "librarian"), async (_req, res) => {
  try {
    await sequelize.transaction(async (t) => expireReadyReservations(t));

    const ready = await Reservation.findAll({
      where: { status: "ready" },
      include: [
        { model: Book, as: "book", attributes: ["id", "title"] },
        { model: User, as: "user", attributes: ["id", "last_name", "first_name", "middle_name", "email"] },
      ],
      order: [
        ["book_id", "ASC"],
        ["expires_at", "ASC"],
      ],
    });

    const grouped = new Map();
    for (const r of ready) {
      const bid = Number(r.book_id);
      const bucket =
        grouped.get(bid) ||
        {
          book_id: bid,
          book_title: r.book?.title || "—",
          ready: [],
        };
      bucket.ready.push({
        reservation_id: r.id,
        user_id: r.user_id,
        user_full_name: r.user ? userFullName(r.user.get ? r.user.get({ plain: true }) : r.user) : "—",
        expires_at: r.expires_at,
      });
      grouped.set(bid, bucket);
    }

    return res.json({ items: [...grouped.values()] });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.get("/next-for-user/:userId", requireRole("admin", "librarian"), async (req, res) => {
  try {
    const userId = Number(req.params.userId);
    if (!userId) return res.status(400).json({ error: "Некорректный userId" });
    await sequelize.transaction(async (t) => expireReadyReservations(t));

    let row = await Reservation.findOne({
      where: { user_id: userId, status: "ready" },
      include: [{ model: Book, as: "book", attributes: ["id", "title"] }],
      order: [
        ["expires_at", "ASC"],
        ["id", "ASC"],
      ],
    });
    if (!row) {
      row = await Reservation.findOne({
        where: { user_id: userId, status: "active" },
        include: [{ model: Book, as: "book", attributes: ["id", "title"] }],
        order: [
          ["queue_position", "ASC"],
          ["id", "ASC"],
        ],
      });
    }
    if (!row) {
      return res.json({ reservation: null });
    }
    let queuePosition = null;
    if (row.status === "active") {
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
            bookId: Number(row.book_id),
            queuePosition: Number(row.queue_position || 0),
            reservationId: Number(row.id),
          },
        }
      );
      queuePosition = Number(posRow?.queue_pos || null);
    }

    return res.json({
      reservation: {
        id: row.id,
        user_id: row.user_id,
        book_id: row.book_id,
        book_title: row.book?.title || "—",
        status: row.status,
        queue_position: queuePosition,
        expires_at: row.expires_at,
      },
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.get("/books-with-reservations", requireRole("admin", "librarian"), async (_req, res) => {
  try {
    await sequelize.transaction(async (t) => expireReadyReservations(t));

    const [rows] = await sequelize.query(`
      SELECT b.id AS book_id, b.title AS book_title
      FROM reservations r
      JOIN books b ON b.id = r.book_id
      WHERE r.status IN ('active', 'ready')
      GROUP BY b.id, b.title
      ORDER BY b.title ASC
    `);
    return res.json(rows);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

module.exports = router;

