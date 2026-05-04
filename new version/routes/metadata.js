const express = require("express");
const { requireAuth } = require("../middleware/auth");
const { resolveAuthorImageUrl } = require("../services/openLibrary");
const { authorDisplayName } = require("../utils/authorLabel");

const router = express.Router();

router.get("/author-image", requireAuth, async (req, res) => {
  try {
    const fromParts = authorDisplayName({
      last_name: req.query.last_name,
      first_name: req.query.first_name,
      middle_name: req.query.middle_name,
    });
    const name = req.query.name != null ? String(req.query.name).trim() : "";
    const q = fromParts || name;
    if (!q) return res.status(400).json({ error: "Укажите name или last_name/first_name[/middle_name]" });
    const image_url = await resolveAuthorImageUrl(q);
    return res.json({ image_url });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

module.exports = router;
