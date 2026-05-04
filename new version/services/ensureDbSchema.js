const REQUIRED_SCHEMA = {
  authors: ["id", "last_name", "first_name", "middle_name"],
  users: ["id", "last_name", "first_name", "middle_name", "email", "password_hash", "role", "is_active"],
  books: ["id", "title", "author_id", "genre_id", "location_code", "total_copies", "available_copies"],
  book_copies: ["id", "book_id", "inventory_number", "status"],
  loans: ["id", "book_id", "book_copy_id", "user_id", "issued_at", "due_date", "returned_at"],
  fines: ["id", "loan_id", "user_id", "library_settings_id", "amount", "fine_per_day", "days_overdue", "status"],
  library_settings: ["id", "loan_period_days", "reservation_hold_days", "fine_per_day"],
  reservations: ["id", "book_id", "user_id", "status", "queue_position", "expires_at"],
};

async function tableColumns(sequelize, table) {
  const [rows] = await sequelize.query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = :table`,
    { replacements: { table } }
  );
  return new Set(rows.map((r) => String(r.column_name).toLowerCase()));
}

async function assertSchemaTable(sequelize, table, requiredColumns) {
  const cols = await tableColumns(sequelize, table);
  if (cols.size === 0) {
    throw new Error(`[DB] Отсутствует обязательная таблица: ${table}`);
  }
  const missing = requiredColumns.filter((name) => !cols.has(name));
  if (missing.length > 0) {
    throw new Error(`[DB] Таблица ${table} неактуальна. Не хватает колонок: ${missing.join(", ")}`);
  }
}

async function ensureDbSchema(sequelize) {
  for (const [table, requiredColumns] of Object.entries(REQUIRED_SCHEMA)) {
    await assertSchemaTable(sequelize, table, requiredColumns);
  }
  console.log("[DB] Проверка схемы: актуальная структура подтверждена.");
}

module.exports = { ensureDbSchema };
