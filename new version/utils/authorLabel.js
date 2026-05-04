
function authorDisplayName(authorLike) {
  if (!authorLike) return "";
  const parts = [authorLike.last_name, authorLike.first_name, authorLike.middle_name]
    .map((x) => (x == null ? "" : String(x).trim()))
    .filter(Boolean);
  return parts.join(" ").trim();
}

module.exports = { authorDisplayName };
