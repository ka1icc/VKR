const OPEN = "https://openlibrary.org";

async function fetchJson(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 16000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "LibraryCatalogApp/1.0 (education; +https://openlibrary.org)",
      },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function authorPhotoUrl(photoId) {
  return `https://covers.openlibrary.org/a/id/${photoId}-M.jpg`;
}

function olidCoverFromAuthorKey(key) {
  if (!key || typeof key !== "string") return null;
  const m = key.match(/(OL\d+A)$/);
  return m ? `https://covers.openlibrary.org/a/olid/${m[1]}-M.jpg` : null;
}

const cyrillicRe = /[\u0400-\u04FF]/;

/** Варианты строки поиска: «Фамилия Имя Отчество» (как в форме) + «Имя Фамилия» и др. */
function buildAuthorSearchQueries(trimmed) {
  const out = [];
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (!parts.length) return out;

  out.push(trimmed);

  if (parts.length >= 2) {
    const [p0, p1] = parts;
    out.push(`${p1} ${p0}`);
    out.push(`${p0}, ${p1}`);
  }
  if (parts.length >= 3) {
    const [ln, fn, ...mid] = parts;
    const middle = mid.join(" ");
    out.push(`${fn} ${ln}`);
    out.push(`${fn} ${middle} ${ln}`.trim());
    out.push(`${ln} ${fn}`);
    if (middle) out.push(`${fn} ${middle} ${ln}`.trim());
  }

  if (cyrillicRe.test(trimmed)) {
    if (/толстой/i.test(trimmed) && /лев/i.test(trimmed)) {
      out.push("Leo Tolstoy", "Tolstoy");
    }
  }

  if (/turgenev/i.test(trimmed)) out.push("Ivan Turgenev", "Turgenev");
  if (/dostoyevsky|dostoevsky/i.test(trimmed)) out.push("Fyodor Dostoevsky", "Dostoevsky");
  if (/pushkin/i.test(trimmed)) out.push("Alexander Pushkin", "Pushkin");
  if (/chekhov|чехов/i.test(trimmed)) out.push("Anton Chekhov");
  if (/gogol|гоголь/i.test(trimmed)) out.push("Nikolai Gogol");

  return [...new Set(out.map((s) => s.trim()).filter(Boolean))];
}

/**
 * Подобрать URL портрета автора (Open Library: photos[] или обложка по OLID автора).
 */
async function resolveAuthorImageUrl(name) {
  const trimmed = String(name || "").trim();
  if (!trimmed) return null;

  const queries = buildAuthorSearchQueries(trimmed);
  let bestOlidCover = null;

  for (const q of queries) {
    const search = await fetchJson(`${OPEN}/search/authors.json?q=${encodeURIComponent(q)}&limit=20`);
    const docs = search?.docs || [];
    for (const doc of docs) {
      const key = doc?.key;
      if (!key) continue;
      const detail = await fetchJson(`${OPEN}${key}.json`);
      const photoId = detail?.photos?.[0];
      if (typeof photoId === "number") return authorPhotoUrl(photoId);
      const olidUrl = olidCoverFromAuthorKey(key);
      if (olidUrl && !bestOlidCover) bestOlidCover = olidUrl;
    }
  }

  return bestOlidCover;
}

module.exports = { resolveAuthorImageUrl };
