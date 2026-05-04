const { Op } = require("sequelize");
const { Loan, Fine, LibrarySettings } = require("../models");

function overdueDaysFromDueToDate(dueDateStr, refDate) {
  const due = new Date(dueDateStr);
  const ref = new Date(refDate);
  due.setUTCHours(0, 0, 0, 0);
  ref.setUTCHours(0, 0, 0, 0);
  const diff = Math.round((ref.getTime() - due.getTime()) / 86400000);
  return Math.max(0, diff);
}

/**
 * Для выдач «книга ещё не возвращена» и срок прошёл — создаёт/обновляет строку штрафа:
 * сумма = дней просрочки × ставка (из настроек). Пока статус unpaid — пересчитывается ежедневно.
 */
async function syncActiveOverdueFines() {
  let settingsRow = await LibrarySettings.findOne({ order: [["id", "DESC"]] });
  if (!settingsRow) {
    settingsRow = await LibrarySettings.create({ loan_period_days: 14, reservation_hold_days: 2, fine_per_day: 50 });
  }
  const settingsId = Number(settingsRow.id);
  const finePerDay = Number(settingsRow.fine_per_day);

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const todayStr = today.toISOString().slice(0, 10);

  const overdueLoans = await Loan.findAll({
    where: {
      returned_at: null,
      due_date: { [Op.lt]: todayStr },
    },
  });

  for (const loan of overdueLoans) {
    const days_overdue = overdueDaysFromDueToDate(loan.due_date, today);
    const existing = await Fine.findOne({ where: { loan_id: loan.id } });
    if (!existing) {
      if (finePerDay <= 0) continue;
      const amount = Number((days_overdue * finePerDay).toFixed(2));
      await Fine.create({
        loan_id: loan.id,
        user_id: loan.user_id,
        library_settings_id: settingsId,
        amount,
        fine_per_day: finePerDay,
        days_overdue,
        status: "unpaid",
        paid_at: null,
      });
    } else if (existing.status === "unpaid") {
      const rowFinePerDay = Number(existing.fine_per_day || 0);
      const amount = Number((days_overdue * rowFinePerDay).toFixed(2));
      await existing.update({ amount, days_overdue });
    }
  }
}

module.exports = { syncActiveOverdueFines };
