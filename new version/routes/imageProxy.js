const express = require("express");
const { URL } = require("url");

const router = express.Router();

function isBlockedHost(hostname) {
  const h = String(hostname || "").toLowerCase();
  if (!h || h === "localhost") return true;
  if (h.endsWith(".local")) return true;
  if (h === "0.0.0.0") return true;
  const parts = h.split(".").map((x) => parseInt(x, 10));
  if (parts.length === 4 && !parts.some(Number.isNaN)) {
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
  }
  return false;
}

router.get("/", async (req, res) => {
  try {
    const raw = req.query.url;
    if (!raw || typeof raw !== "string") return res.status(400).send("missing url");
    let u;
    try {
      u = new URL(String(raw).trim());
    } catch {
      return res.status(400).send("bad url");
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") return res.status(400).send("http(s) only");
    if (isBlockedHost(u.hostname)) return res.status(403).send("host not allowed");

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    const r = await fetch(u.toString(), {
      redirect: "follow",
      signal: ctrl.signal,
      headers: { "User-Agent": "LibraryApp/1.0 (+image-proxy)" },
    });
    clearTimeout(timer);
    if (!r.ok) return res.status(502).send("upstream error");
    const ct = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!ct.startsWith("image/")) return res.status(415).send("not an image");
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 5 * 1024 * 1024) return res.status(413).send("too large");
    res.setHeader("Content-Type", ct);
    res.setHeader("Cache-Control", "public, max-age=86400");
    return res.send(buf);
  } catch (e) {
    console.error(e);
    return res.status(502).send("fetch failed");
  }
});

module.exports = router;
