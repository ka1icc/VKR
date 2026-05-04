const { Op } = require("sequelize");
const { sequelize, Reservation, BookCopy, LibrarySettings } = require("../models");
const { refreshBookCopyCounts } = require("./bookCopyCounts");

const DEFAULT_READY_TTL_DAYS = 2;

function expiresAtFromNow(days = DEFAULT_READY_TTL_DAYS) {
  return new Date(Date.now() + Number(days) * 86400_000);
}

async function getReservationHoldDays(transaction) {
  const row = await LibrarySettings.findOne({
    order: [["id", "DESC"]],
    transaction,
  });
  const days = Number(row?.reservation_hold_days ?? DEFAULT_READY_TTL_DAYS);
  return Number.isFinite(days) && days > 0 ? days : DEFAULT_READY_TTL_DAYS;
}

async function lockBookRow(bookId, transaction) {
  // Лочим строку books через сырой SELECT: это задаёт единый порядок блокировок и снижает гонки.
  await sequelize.query(`SELECT 1 FROM books WHERE id = :id FOR UPDATE`, {
    replacements: { id: bookId },
    transaction,
  });
}

async function getNextQueuePosition(bookId, transaction) {
  const count = await Reservation.count({
    where: { book_id: bookId, status: "active" },
    transaction,
  });
  return Number(count || 0) + 1;
}

async function resequenceActiveQueue(bookId, transaction) {
  const active = await Reservation.findAll({
    where: { book_id: bookId, status: "active" },
    transaction,
    lock: transaction.LOCK.UPDATE,
    skipLocked: true,
    order: [
      ["queue_position", "ASC"],
      ["id", "ASC"],
    ],
  });
  for (let i = 0; i < active.length; i += 1) {
    const nextPos = i + 1;
    if (Number(active[i].queue_position) !== nextPos) {
      await active[i].update({ queue_position: nextPos }, { transaction });
    }
  }
}

async function promoteQueueForBook(bookId, transaction) {
  await lockBookRow(bookId, transaction);
  await resequenceActiveQueue(bookId, transaction);

  const availableCopies = await BookCopy.count({
    where: { book_id: bookId, status: "available" },
    transaction,
  });
  if (availableCopies <= 0) {
    await refreshBookCopyCounts(bookId, transaction);
    return;
  }

  const next = await Reservation.findOne({
    where: { book_id: bookId, status: "active" },
    transaction,
    lock: transaction.LOCK.UPDATE,
    skipLocked: true,
    order: [
      ["queue_position", "ASC"],
      ["id", "ASC"],
    ],
  });

  if (!next) {
    await refreshBookCopyCounts(bookId, transaction);
    return;
  }

  const holdDays = await getReservationHoldDays(transaction);
  await next.update(
    {
      status: "ready",
      expires_at: expiresAtFromNow(holdDays),
      queue_position: null,
    },
    { transaction }
  );
  await resequenceActiveQueue(bookId, transaction);
  await refreshBookCopyCounts(bookId, transaction);
}

async function expireReadyReservations(transaction) {
  const now = new Date();

  // Берём готовые к выдаче, которые истекли.
  const expired = await Reservation.findAll({
    where: { status: "ready", expires_at: { [Op.lt]: now } },
    transaction,
    lock: transaction.LOCK.UPDATE,
    skipLocked: true,
    order: [["expires_at", "ASC"]],
  });
  if (!expired.length) return;

  const affectedBookIds = new Set();
  for (const r of expired) {
    affectedBookIds.add(Number(r.book_id));
    await r.update(
      { status: "expired", expires_at: null, queue_position: null },
      { transaction }
    );
  }

  for (const bookId of affectedBookIds) {
    await promoteQueueForBook(bookId, transaction);
  }
}

async function createReservationForUser(bookId, userId) {
  return await sequelize.transaction(async (t) => {
    await lockBookRow(bookId, t);
    await expireReadyReservations(t);

    // Запрещаем дубли в открытых статусах.
    const exists = await Reservation.findOne({
      where: { book_id: bookId, user_id: userId, status: { [Op.in]: ["active", "ready"] } },
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    if (exists) {
      const err = new Error("ALREADY_RESERVED");
      err.code = "ALREADY_RESERVED";
      throw err;
    }

    const availableCopies = await BookCopy.count({
      where: { book_id: bookId, status: "available" },
      transaction: t,
    });
    if (availableCopies > 0) {
      const err = new Error("COPIES_AVAILABLE");
      err.code = "COPIES_AVAILABLE";
      throw err;
    }

    // Иначе — в очередь.
    await resequenceActiveQueue(bookId, t);
    const nextPos = await getNextQueuePosition(bookId, t);
    const created = await Reservation.create(
      {
        book_id: bookId,
        user_id: userId,
        status: "active",
        queue_position: nextPos,
        expires_at: null,
      },
      { transaction: t }
    );
    return created;
  });
}

async function cancelReservationById(id, userId, { staff = false } = {}) {
  return await sequelize.transaction(async (t) => {
    const row = await Reservation.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!row) {
      const err = new Error("NOT_FOUND");
      err.code = "NOT_FOUND";
      throw err;
    }
    if (!staff && Number(row.user_id) !== Number(userId)) {
      const err = new Error("FORBIDDEN");
      err.code = "FORBIDDEN";
      throw err;
    }
    if (!["active", "ready"].includes(String(row.status))) {
      const err = new Error("NOT_CANCELLABLE");
      err.code = "NOT_CANCELLABLE";
      throw err;
    }

    const bookId = Number(row.book_id);

    await row.update({ status: "cancelled", expires_at: null, queue_position: null }, { transaction: t });
    await resequenceActiveQueue(bookId, t);
    await promoteQueueForBook(bookId, t);
    return row;
  });
}

module.exports = {
  DEFAULT_READY_TTL_DAYS,
  expiresAtFromNow,
  promoteQueueForBook,
  expireReadyReservations,
  createReservationForUser,
  cancelReservationById,
};

