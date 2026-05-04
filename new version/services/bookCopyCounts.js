const { Book, BookCopy } = require("../models");

/**
 * Если у книги есть строки book_copies — пересчитывает total_copies / available_copies с них.
 * Иначе не трогает книгу (режим без экземпляров / старые данные).
 */
async function refreshBookCopyCounts(bookId, transaction) {
  const total = await BookCopy.count({ where: { book_id: bookId }, transaction });
  if (total === 0) return;
  const available = await BookCopy.count({
    where: { book_id: bookId, status: "available" },
    transaction,
  });
  await Book.update(
    { total_copies: total, available_copies: available },
    { where: { id: bookId }, transaction }
  );
}

module.exports = { refreshBookCopyCounts };
