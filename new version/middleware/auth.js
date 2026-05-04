const jwt = require("jsonwebtoken");
const { User } = require("../models");

function getToken(req) {
  const h = req.headers.authorization;
  if (!h || !h.startsWith("Bearer ")) return null;
  return h.slice(7);
}

async function requireAuth(req, res, next) {
  try {
    const token = getToken(req);
    if (!token) return res.status(401).json({ error: "Требуется авторизация" });

    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findByPk(payload.sub);
    if (!user || !user.is_active) return res.status(401).json({ error: "Пользователь не найден или заблокирован" });

    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: "Недействительный токен" });
  }
}

function optionalAuth(req, res, next) {
  const token = getToken(req);
  if (!token) return next();
  jwt.verify(token, process.env.JWT_SECRET, async (err, payload) => {
    if (err || !payload?.sub) return next();
    try {
      const user = await User.findByPk(payload.sub);
      if (user && user.is_active) req.user = user;
    } catch {
      /* ignore */
    }
    next();
  });
}

module.exports = { requireAuth, optionalAuth, getToken };
