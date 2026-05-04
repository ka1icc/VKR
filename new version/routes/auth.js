const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { User } = require("../models");
const { requireAuth } = require("../middleware/auth");
const { userPublicJson } = require("../utils/userLabel");

const router = express.Router();

function hasDigits(value) {
  return /\d/.test(String(value || ""));
}

function signUser(user) {
  return jwt.sign({ sub: user.id, role: user.role, email: user.email }, process.env.JWT_SECRET, {
    expiresIn: "7d",
  });
}

router.post("/register", async (req, res) => {
  try {
    const { last_name, first_name, middle_name, email, password } = req.body;
    const ln = last_name != null ? String(last_name).trim() : "";
    const fn = first_name != null ? String(first_name).trim() : "";
    const mn =
      middle_name === undefined || middle_name === null || String(middle_name).trim() === ""
        ? null
        : String(middle_name).trim();
    if (!ln || !fn || !email || !password) {
      return res.status(400).json({ error: "Укажите фамилию, имя, email и пароль" });
    }
    if (hasDigits(ln) || hasDigits(fn) || (mn && hasDigits(mn))) {
      return res.status(400).json({ error: "ФИО не должно содержать цифры" });
    }
    const exists = await User.findOne({ where: { email: String(email).toLowerCase() } });
    if (exists) return res.status(409).json({ error: "Email уже зарегистрирован" });

    const password_hash = await bcrypt.hash(String(password), 10);
    const user = await User.create({
      last_name: ln,
      first_name: fn,
      middle_name: mn,
      email: String(email).toLowerCase().trim(),
      password_hash,
      role: "reader",
      is_active: true,
    });

    await user.reload();
    const token = signUser(user);
    return res.status(201).json({
      token,
      user: userPublicJson(user),
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: "Укажите email и пароль" });

    const user = await User.findOne({ where: { email: String(email).toLowerCase().trim() } });
    if (!user || !(await bcrypt.compare(String(password), user.password_hash))) {
      return res.status(401).json({ error: "Неверный email или пароль" });
    }
    if (!user.is_active) return res.status(403).json({ error: "Учётная запись заблокирована" });

    const token = signUser(user);
    return res.json({
      token,
      user: userPublicJson(user),
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

router.get("/me", requireAuth, (req, res) => {
  return res.json(userPublicJson(req.user));
});

module.exports = router;
