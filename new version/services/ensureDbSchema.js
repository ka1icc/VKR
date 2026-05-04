async function tableColumns(sequelize, table) {
  const [rows] = await sequelize.query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = :table`,
    { replacements: { table } }
  );
  return new Set(rows.map((r) => String(r.column_name).toLowerCase()));
}

async function ensureAuthorsFio(sequelize) {
  const cols = await tableColumns(sequelize, "authors");
  if (cols.has("last_name")) {
    if (cols.has("name")) {
      await sequelize.query(`ALTER TABLE authors DROP COLUMN IF EXISTS name`);
      console.log("[DB] authors: удалена устаревшая колонка name.");
    }
    return;
  }

  if (!cols.has("name")) {
    console.warn(
      "[DB] authors: нет колонки last_name и нет name — проверьте схему (schema-postgres.sql или migration-authors-fio.sql)."
    );
    return;
  }

  console.log("[DB] authors: автоматический перенос name → last_name, first_name, middle_name…");
  await sequelize.transaction(async (t) => {
    const o = { transaction: t };
    await sequelize.query(`ALTER TABLE authors ADD COLUMN IF NOT EXISTS last_name VARCHAR(255)`, o);
    await sequelize.query(`ALTER TABLE authors ADD COLUMN IF NOT EXISTS first_name VARCHAR(255)`, o);
    await sequelize.query(`ALTER TABLE authors ADD COLUMN IF NOT EXISTS middle_name VARCHAR(255)`, o);
    await sequelize.query(
      `UPDATE authors SET
        last_name = COALESCE(NULLIF(btrim(last_name), ''), NULLIF(btrim(name), ''), '?'),
        first_name = COALESCE(NULLIF(btrim(first_name), ''), ''),
        middle_name = NULLIF(btrim(middle_name), '')`,
      o
    );
    await sequelize.query(
      `UPDATE authors SET first_name = '—' WHERE btrim(COALESCE(first_name, '')) = '' AND btrim(COALESCE(last_name, '')) <> ''`,
      o
    );
    await sequelize.query(
      `UPDATE authors SET last_name = '?' WHERE btrim(COALESCE(last_name, '')) = ''`,
      o
    );
    await sequelize.query(`ALTER TABLE authors DROP COLUMN name`, o);
    await sequelize.query(`ALTER TABLE authors ALTER COLUMN last_name SET NOT NULL`, o);
    await sequelize.query(`ALTER TABLE authors ALTER COLUMN first_name SET NOT NULL`, o);
  });
  console.log("[DB] authors: готово.");
}

async function ensureUsersFio(sequelize) {
  const cols = await tableColumns(sequelize, "users");
  if (cols.has("last_name")) {
    if (cols.has("full_name")) {
      await sequelize.query(`ALTER TABLE users DROP COLUMN IF EXISTS full_name`);
      console.log("[DB] users: удалена устаревшая колонка full_name.");
    }
    return;
  }
  if (!cols.has("full_name")) {
    console.warn("[DB] users: нет full_name и нет last_name — проверьте схему.");
    return;
  }

  console.log("[DB] users: перенос full_name → last_name, first_name, middle_name…");
  await sequelize.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_name VARCHAR(120)`);
  await sequelize.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS first_name VARCHAR(120)`);
  await sequelize.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS middle_name VARCHAR(120)`);

  const [rows] = await sequelize.query(`SELECT id, full_name FROM users`);
  for (const row of rows) {
    const raw = String(row.full_name || "").trim();
    const parts = raw.split(/\s+/).filter(Boolean);
    let last_name = "?";
    let first_name = "—";
    let middle_name = null;
    if (parts.length === 1) {
      last_name = parts[0];
    } else if (parts.length === 2) {
      last_name = parts[0];
      first_name = parts[1];
    } else if (parts.length >= 3) {
      last_name = parts[0];
      first_name = parts[1];
      middle_name = parts.slice(2).join(" ") || null;
    }
    await sequelize.query(
      `UPDATE users SET last_name = :ln, first_name = :fn, middle_name = :mn WHERE id = :id`,
      { replacements: { ln: last_name, fn: first_name, mn: middle_name, id: row.id } }
    );
  }

  await sequelize.query(`ALTER TABLE users ALTER COLUMN last_name SET NOT NULL`);
  await sequelize.query(`ALTER TABLE users ALTER COLUMN first_name SET NOT NULL`);
  await sequelize.query(`ALTER TABLE users DROP COLUMN full_name`);
  console.log("[DB] users: готово.");
}

async function ensureBooksLocationCode(sequelize) {
  const cols = await tableColumns(sequelize, "books");
  if (cols.has("location_code")) return;
  console.log("[DB] books: добавление location_code (код места на полке)…");
  await sequelize.query(`
    ALTER TABLE books
    ADD COLUMN IF NOT EXISTS location_code VARCHAR(64)
  `);
  console.log("[DB] books: location_code добавлен.");
}

async function ensureLoansBookCopyId(sequelize) {
  const cols = await tableColumns(sequelize, "loans");
  if (cols.has("book_copy_id")) return;
  console.log("[DB] loans: добавление book_copy_id…");
  await sequelize.query(`
    ALTER TABLE loans
    ADD COLUMN IF NOT EXISTS book_copy_id INTEGER REFERENCES book_copies (id) ON UPDATE CASCADE ON DELETE SET NULL
  `);
  await sequelize.query(`CREATE INDEX IF NOT EXISTS idx_loans_book_copy ON loans (book_copy_id)`);
  console.log("[DB] loans: book_copy_id добавлен.");
}

async function ensureLoansSettingsUnlink(sequelize) {
  const cols = await tableColumns(sequelize, "loans");
  if (!cols.has("library_settings_id")) return;
  console.log("[DB] loans: удаление library_settings_id (настройки не должны ссылаться на выдачи)…");
  await sequelize.query(`ALTER TABLE loans DROP COLUMN IF EXISTS library_settings_id CASCADE`);
  console.log("[DB] loans: library_settings_id удалён.");
}

async function ensureLibrarySettingsReservationHoldDays(sequelize) {
  const cols = await tableColumns(sequelize, "library_settings");
  if (cols.has("reservation_hold_days")) return;
  console.log("[DB] library_settings: добавление reservation_hold_days…");
  await sequelize.query(`
    ALTER TABLE library_settings
    ADD COLUMN IF NOT EXISTS reservation_hold_days INTEGER NOT NULL DEFAULT 2
  `);
  console.log("[DB] library_settings: reservation_hold_days добавлен.");
}

async function ensureLibrarySettingsNoLegacyLibraryId(sequelize) {
  const cols = await tableColumns(sequelize, "library_settings");
  if (!cols.has("library_id")) return;
  console.log("[DB] library_settings: удаление устаревшей колонки library_id…");
  await sequelize.query(`ALTER TABLE library_settings DROP COLUMN IF EXISTS library_id CASCADE`);
  console.log("[DB] library_settings: library_id удалён.");
}

async function ensureFinesSettingsLink(sequelize) {
  const settingsCols = await tableColumns(sequelize, "library_settings");
  if (!settingsCols.has("id")) return;

  const [[latestSettings]] = await sequelize.query(`
    SELECT id
    FROM library_settings
    ORDER BY id DESC
    LIMIT 1
  `);
  let settingsId = Number(latestSettings?.id || 0);
  if (!settingsId) {
    const [created] = await sequelize.query(`
      INSERT INTO library_settings (loan_period_days, reservation_hold_days, fine_per_day)
      VALUES (14, 2, 50)
      RETURNING id
    `);
    settingsId = Number(created?.[0]?.id || 0);
  }
  if (!settingsId) return;

  const finesCols = await tableColumns(sequelize, "fines");
  if (!finesCols.has("library_settings_id")) {
    console.log("[DB] fines: добавление library_settings_id…");
    await sequelize.query(`ALTER TABLE fines ADD COLUMN IF NOT EXISTS library_settings_id INTEGER`);
  }

  await sequelize.query(
    `UPDATE fines SET library_settings_id = :settingsId WHERE library_settings_id IS NULL`,
    { replacements: { settingsId } }
  );

  await sequelize.query(`ALTER TABLE fines DROP CONSTRAINT IF EXISTS fk_fines_library_settings_id`);
  await sequelize.query(`
    ALTER TABLE fines
    ADD CONSTRAINT fk_fines_library_settings_id
    FOREIGN KEY (library_settings_id) REFERENCES library_settings (id)
    ON UPDATE CASCADE
    ON DELETE RESTRICT
  `);
  await sequelize.query(`CREATE INDEX IF NOT EXISTS idx_fines_library_settings_id ON fines (library_settings_id)`);
  await sequelize.query(`ALTER TABLE fines ALTER COLUMN library_settings_id SET NOT NULL`);
  console.log("[DB] fines: связь fines.library_settings_id -> library_settings.id готова.");
}

async function ensureBookCopiesReservedStatus(sequelize) {
  console.log("[DB] book_copies: проверка ENUM статусов (reserved)…");
  await sequelize.query(`
    DO $$
    DECLARE enum_t regtype;
    BEGIN
      SELECT a.atttypid::regtype
      INTO enum_t
      FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = 'book_copies' AND a.attname = 'status'
      LIMIT 1;

      IF enum_t IS NULL THEN
        RETURN;
      END IF;

      IF NOT EXISTS (
        SELECT 1
        FROM pg_enum e
        WHERE e.enumtypid = enum_t::oid AND e.enumlabel = 'reserved'
      ) THEN
        EXECUTE format('ALTER TYPE %s ADD VALUE %L', enum_t, 'reserved');
      END IF;
    END $$;
  `);
  console.log("[DB] book_copies: reserved — ок.");
}

async function ensureReservations(sequelize) {
  console.log("[DB] reservations: создание/обновление таблицы (очередь бронирований)…");
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS reservations (
      id SERIAL PRIMARY KEY,
      book_id INTEGER NOT NULL REFERENCES books (id) ON UPDATE CASCADE ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users (id) ON UPDATE CASCADE ON DELETE CASCADE,
      status VARCHAR(32) NOT NULL DEFAULT 'active',
      queue_position INTEGER NULL,
      expires_at TIMESTAMP WITH TIME ZONE NULL
    )
  `);
  await sequelize.query(`ALTER TABLE reservations DROP COLUMN IF EXISTS created_at CASCADE`);
  await sequelize.query(`ALTER TABLE reservations DROP COLUMN IF EXISTS fulfilled_at CASCADE`);
  await sequelize.query(`ALTER TABLE reservations DROP COLUMN IF EXISTS cancelled_at CASCADE`);

  await sequelize.query(`ALTER TABLE reservations ADD COLUMN IF NOT EXISTS queue_position INTEGER NULL`);
  await sequelize.query(`ALTER TABLE reservations ADD COLUMN IF NOT EXISTS expires_at TIMESTAMP WITH TIME ZONE NULL`);
  await sequelize.query(`ALTER TABLE reservations DROP COLUMN IF EXISTS book_copy_id CASCADE`);

  await sequelize.query(`CREATE INDEX IF NOT EXISTS idx_reservations_book_status ON reservations (book_id, status)`);
  await sequelize.query(`CREATE INDEX IF NOT EXISTS idx_reservations_user_status ON reservations (user_id, status)`);
  await sequelize.query(
    `CREATE INDEX IF NOT EXISTS idx_reservations_ready_exp ON reservations (expires_at) WHERE status = 'ready'`
  );
  await sequelize.query(
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_reservations_open_book_user ON reservations (book_id, user_id) WHERE status IN ('active','ready')`
  );
  await sequelize.query(
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_reservations_queue_pos ON reservations (book_id, queue_position) WHERE queue_position IS NOT NULL`
  );
  console.log("[DB] reservations: готово.");
}

async function ensureDropLegacyLibrariesTable(sequelize) {
  await sequelize.query(`DROP TABLE IF EXISTS libraries CASCADE`);
}

async function ensureDropIdSerialColumns(sequelize) {
  await sequelize.query(`
    DO $$
    DECLARE r RECORD;
    BEGIN
      FOR r IN
        SELECT table_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND lower(column_name) = 'id_serial'
      LOOP
        EXECUTE format('ALTER TABLE %I DROP COLUMN IF EXISTS id_serial CASCADE', r.table_name);
      END LOOP;
    END $$;
  `);
}

async function ensureDbSchema(sequelize) {
  await ensureAuthorsFio(sequelize);
  await ensureUsersFio(sequelize);
  await ensureBooksLocationCode(sequelize);
  await ensureLoansBookCopyId(sequelize);
  await ensureLoansSettingsUnlink(sequelize);
  await ensureLibrarySettingsReservationHoldDays(sequelize);
  await ensureLibrarySettingsNoLegacyLibraryId(sequelize);
  await ensureFinesSettingsLink(sequelize);
  await ensureBookCopiesReservedStatus(sequelize);
  await ensureReservations(sequelize);
  await ensureDropLegacyLibrariesTable(sequelize);
  await ensureDropIdSerialColumns(sequelize);
}

module.exports = {
  ensureDbSchema,
  ensureAuthorsFio,
  ensureUsersFio,
  ensureBooksLocationCode,
  ensureLoansBookCopyId,
  ensureLoansSettingsUnlink,
  ensureLibrarySettingsReservationHoldDays,
  ensureLibrarySettingsNoLegacyLibraryId,
  ensureFinesSettingsLink,
  ensureBookCopiesReservedStatus,
  ensureReservations,
  ensureDropLegacyLibrariesTable,
  ensureDropIdSerialColumns,
};
