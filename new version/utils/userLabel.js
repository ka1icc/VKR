/** Склейка ФИО читателя/пользователя для отображения и поиска */
function userFullName(row) {
  const parts = [row?.last_name, row?.first_name, row?.middle_name]
    .map((s) => (s != null ? String(s).trim() : ""))
    .filter(Boolean);
  return parts.length ? parts.join(" ") : "—";
}

/** Для ответов API: Sequelize и JSON надёжнее с явной склейкой */
function userPublicJson(modelOrPlain) {
  const p = modelOrPlain && modelOrPlain.get ? modelOrPlain.get({ plain: true }) : modelOrPlain || {};
  return {
    id: p.id,
    email: p.email,
    role: p.role,
    full_name: userFullName(p),
    is_active: p.is_active,
  };
}

module.exports = { userFullName, userPublicJson };
