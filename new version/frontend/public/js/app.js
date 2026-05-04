
const API = "/api";

const state = {
  token: localStorage.getItem("token"),
  user: null,
  section: "home",
  loanFilters: { active: true, overdue: true, returned: false },
  myLoanFilters: { active: true, overdue: true, returned: true },
  fineFilters: { paid: true, unpaid: true },
  myReservationFilters: { active: true, ready: true, fulfilled: true, cancelled: false, expired: false },
  booksFormCollapsed: false,
  authorsFormCollapsed: false,
  readerListRole: "reader",
  readerStatusFilters: { CAN_BORROW: true, RETURN_ONLY: true, HAS_DEBT: true, BANNED: true },
  reservationsRefreshTimer: null,
  librarianReservationBookId: null,
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function syncBodyRole() {
  document.body.classList.remove(
    "role-reader",
    "role-librarian",
    "role-admin",
    "role-guest",
    "layout-staff",
    "layout-portal"
  );
  if (!state.user) {
    document.body.classList.add("role-guest", "layout-portal");
  } else {
    document.body.classList.add(`role-${state.user.role}`);
    if (state.user.role === "admin" || state.user.role === "librarian") {
      document.body.classList.add("layout-staff");
    } else {
      document.body.classList.add("layout-portal");
    }
  }
}

function authHeaders() {
  const h = { "Content-Type": "application/json" };
  if (state.token) h.Authorization = `Bearer ${state.token}`;
  return h;
}

async function api(path, opts = {}) {
  const res = await fetch(`${API}${path}`, {
    ...opts,
    headers: { ...authHeaders(), ...(opts.headers || {}) },
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text };
  }
  if (!res.ok) {
    const msg = (data && data.error) || `Ошибка ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

function showSection(id) {
  state.section = id;
  if (state.reservationsRefreshTimer && id !== "reservations") {
    clearInterval(state.reservationsRefreshTimer);
    state.reservationsRefreshTimer = null;
  }
  $$(".section").forEach((s) => s.classList.add("hidden"));
  const el = document.getElementById(`section-${id}`);
  if (el) el.classList.remove("hidden");
  $$(".nav button").forEach((b) => b.classList.toggle("active", b.dataset.section === id));
}

function ensureReservationsAutoRefresh() {
  if (state.reservationsRefreshTimer) {
    clearInterval(state.reservationsRefreshTimer);
    state.reservationsRefreshTimer = null;
  }
  if (!state.user || state.section !== "reservations") return;
  state.reservationsRefreshTimer = setInterval(async () => {
    if (state.section !== "reservations") return;
    if (state.user && (state.user.role === "librarian" || state.user.role === "admin")) await renderLibrarianReservations();
    else await renderMyReservations();
  }, 5000);
}

function openModal(html, opts = {}) {
  $("#modal-body").innerHTML = html;
  const card = document.querySelector("#modal .modal-card");
  if (card) card.classList.toggle("modal-card--wide", Boolean(opts.wide));
  $("#modal").classList.remove("hidden");
}

function closeModal() {
  $("#modal").classList.add("hidden");
  $("#modal-body").innerHTML = "";
  const card = document.querySelector("#modal .modal-card");
  if (card) card.classList.remove("modal-card--wide");
}

function roleLabel(role) {
  if (role === "admin") return "Контент-менеджер";
  if (role === "librarian") return "Библиотекарь";
  return "Читатель";
}

function badgeRole(role) {
  return `<span class="badge ${role}">${roleLabel(role)}</span>`;
}

function renderNav() {
  const nav = $("#main-nav");
  const u = state.user;
  if (!u) {
    nav.innerHTML = "";
  } else if (u.role === "reader") {
    nav.innerHTML = `
      <button type="button" data-section="books">Главная</button>
      <button type="button" data-section="loans">Мои выдачи</button>
      <button type="button" data-section="reservations">Мои брони</button>
      <button type="button" data-section="fines">Штрафы</button>`;
  } else if (u.role === "librarian") {
    nav.innerHTML = `
      <button type="button" data-section="home">Главная</button>
      <button type="button" data-section="books">Книги</button>
      <button type="button" data-section="readers">Читатели</button>
      <button type="button" data-section="authors">Авторы</button>
      <button type="button" data-section="loans">Выдачи</button>
      <button type="button" data-section="reservations">Брони</button>
      <button type="button" data-section="fines">Штрафы</button>`;
  } else {
    nav.innerHTML = `
      <button type="button" data-section="home">Главная</button>
      <button type="button" data-section="books">Книги</button>
      <button type="button" data-section="authors">Авторы</button>
      <button type="button" data-section="genres">Жанры</button>
      <button type="button" data-section="readers">Читатели</button>
      <button type="button" data-section="loans">Выдачи</button>
      <button type="button" data-section="fines">Штрафы</button>
      <button type="button" data-section="settings">Настройки библиотеки</button>`;
  }

  nav.querySelectorAll("button[data-section]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const s = btn.dataset.section;
      showSection(s);
      refreshSection(s);
    });
  });
}

function renderAuthBar() {
  const bar = $("#auth-bar");
  if (!state.user) {
    bar.innerHTML = `
      <button type="button" id="btn-login">Вход</button>
      <button type="button" class="primary" id="btn-register">Регистрация</button>`;
    $("#btn-login").onclick = () =>
      openModal(`
        <h2>Вход</h2>
        <form id="form-login" class="form-grid">
          <label>Email<input name="email" type="email" required /></label>
          <label>Пароль<input name="password" type="password" required /></label>
          <button class="primary" type="submit">Войти</button>
        </form>`);
    $("#btn-register").onclick = () =>
      openModal(`
        <h2>Регистрация</h2>
        <form id="form-register" class="form-grid">
          <label>Фамилия<input name="last_name" required autocomplete="family-name" /></label>
          <label>Имя<input name="first_name" required autocomplete="given-name" /></label>
          <label>Отчество (необязательно)<input name="middle_name" autocomplete="additional-name" /></label>
          <label>Email<input name="email" type="email" required /></label>
          <label>Пароль<input name="password" type="password" minlength="6" required /></label>
          <button class="primary" type="submit">Создать аккаунт</button>
          <p class="muted">Роль будет назначена автоматически: читатель.</p>
        </form>`);
    syncBodyRole();
    return;
  }

  bar.innerHTML = `
    <span class="muted">${state.user.full_name}</span>
    ${badgeRole(state.user.role)}
    <button type="button" id="btn-logout">Выйти</button>`;
  $("#btn-logout").onclick = () => {
    state.token = null;
    state.user = null;
    if (state.reservationsRefreshTimer) {
      clearInterval(state.reservationsRefreshTimer);
      state.reservationsRefreshTimer = null;
    }
    localStorage.removeItem("token");
    $("#dashboard-cards").classList.add("hidden");
    state.section = "home";
    renderNav();
    renderAuthBar();
    syncBodyRole();
    showSection("home");
    refreshSection("home");
  };
  syncBodyRole();
}

async function loadMe() {
  if (!state.token) {
    state.user = null;
    return;
  }
  try {
    state.user = await api("/auth/me");
  } catch {
    state.token = null;
    state.user = null;
    localStorage.removeItem("token");
  }
}

function hideGuestHomeBlocks() {
  const cta = $("#guest-home-cta");
  const cat = $("#guest-home-catalog");
  if (cta) {
    cta.classList.add("hidden");
    cta.innerHTML = "";
  }
  if (cat) {
    cat.classList.add("hidden");
    cat.innerHTML = "";
  }
}

async function renderGuestHome() {
  const lead = $("#home-lead");
  const cta = $("#guest-home-cta");
  const cat = $("#guest-home-catalog");
  const dash = $("#dashboard-cards");
  if (!lead || !cat) return;
  dash.classList.add("hidden");
  if (cta) {
    cta.classList.add("hidden");
    cta.innerHTML = "";
  }
  lead.textContent =
    "Добро пожаловать в каталог библиотеки. Войдите или зарегистрируйтесь через кнопки в шапке, чтобы оформлять выдачи и видеть личный кабинет читателя.";

  const [genres, books] = await Promise.all([api("/genres"), api("/books")]);
  const displayGenres = genres.slice(0, 3);
  cat.classList.remove("hidden");
  if (!displayGenres.length) {
    cat.innerHTML = `<p class="muted">Список жанров пуст. После первого запуска сервера в базе появятся 14 базовых жанров.</p>`;
    return;
  }
  cat.innerHTML = `
    <h2 class="guest-catalog-title">Примеры из каталога по жанрам</h2>
    <div class="guest-genre-grid">
      ${displayGenres
        .map((g) => {
          const list = books.filter((b) => Number(b.genre_id) === Number(g.id));
          return `<article class="guest-genre-block">
            <h3 class="guest-genre-name">${escapeHtml(g.name)}</h3>
            ${
              list.length
                ? `<div class="books-grid books-grid--guest">
                    ${list
                      .map((b) =>
                        bookCardHtml(b, {
                          isAdmin: false,
                          isStaff: false,
                          isReaderUi: false,
                          reservation: null,
                          hideLocation: true,
                        })
                      )
                      .join("")}
                  </div>`
                : `<p class="muted">В этом жанре пока нет книг в каталоге.</p>`
            }
          </article>`;
        })
        .join("")}
    </div>`;
}

async function renderDashboard() {
  hideGuestHomeBlocks();
  const lead = $("#home-lead");
  if (lead && state.user && state.user.role !== "reader") {
    lead.textContent = "";
  }
  const box = $("#dashboard-cards");
  if (!state.user || state.user.role === "reader") {
    box.classList.add("hidden");
    return;
  }
  const d = await api("/dashboard");
  const paid = Number(d.paidFinesTotal ?? 0);
  box.classList.remove("hidden");
  box.innerHTML = `
    <div class="card"><div class="num">${d.booksCount}</div><div class="lbl">Экземпляров в каталоге</div></div>
    <div class="card"><div class="num">${d.readersCount}</div><div class="lbl">Читателей</div></div>
    <div class="card"><div class="num">${d.activeLoans}</div><div class="lbl">Активных выдач</div></div>
    <div class="card"><div class="num">${d.overdueLoans}</div><div class="lbl">Просрочено</div></div>
    <div class="card"><div class="num">${d.unpaidFinesTotal.toFixed(2)}</div><div class="lbl">Сумма неоплаченных штрафов</div></div>
    <div class="card"><div class="num">${paid.toFixed(2)}</div><div class="lbl">Оплаченная сумма штрафов</div></div>`;
}

function isHttpImageUrl(u) {
  const s = typeof u === "string" ? u.trim() : "";
  return /^https?:\/\//i.test(s);
}

function proxiedDisplaySrc(url) {
  if (!url || !isHttpImageUrl(url)) return "";
  return `${API}/image-proxy?url=${encodeURIComponent(String(url).trim())}`;
}

function bookCoverMarkup(url, title) {
  if (url && isHttpImageUrl(url)) {
    const src = proxiedDisplaySrc(url);
    return `<img src="${escapeHtml(src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />`;
  }
  const letter = escapeHtml((title || "?").trim().charAt(0).toUpperCase() || "?");
  return `<div class="book-card__ph" aria-hidden="true">${letter}</div>`;
}

function authorAvatarMarkup(url, name) {
  if (url && isHttpImageUrl(url)) {
    const src = proxiedDisplaySrc(url);
    return `<img class="author-avatar" src="${escapeHtml(src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />`;
  }
  return `<div class="author-avatar author-avatar--ph" aria-hidden="true">${escapeHtml((name || "?").trim().charAt(0).toUpperCase() || "?")}</div>`;
}

function wireBookCoverPreview(form) {
  const coverUrlEl = form.querySelector('[name="cover_url"]');
  const prev = form.querySelector("[data-book-cover-preview]");
  if (!prev) return;

  const run = () => {
    const raw = coverUrlEl?.value?.trim() || "";
    if (isHttpImageUrl(raw)) {
      prev.innerHTML = `<img src="${escapeHtml(proxiedDisplaySrc(raw))}" alt="" referrerpolicy="no-referrer" />`;
    } else {
      prev.innerHTML = `<span class="muted">Укажите прямой URL картинки обложки (http или https), либо оставьте пустым</span>`;
    }
  };
  if (coverUrlEl) coverUrlEl.addEventListener("input", run);
  run();
}

async function openBookStaffDetail(bookId) {
  const detail = await api(`/books/${bookId}`);
  const statusRu = { available: "На полке", issued: "Выдана", lost: "Списана" };
  const copyRows = (detail.copies || [])
    .map((c) => {
      const st = statusRu[c.status] || c.status;
      const loan = c.active_loan;
      const reader = loan?.reader;
      const who = reader
        ? `${escapeHtml(displayReaderName(reader))}<br/><span class="muted">${escapeHtml(reader.email || "")}</span>`
        : "—";
      const due = loan?.due_date ? escapeHtml(String(loan.due_date)) : "—";
      return `<tr>
        <td>${escapeHtml(c.inventory_number)}</td>
        <td>${escapeHtml(st)}</td>
        <td>${who}</td>
        <td>${due}</td>
      </tr>`;
    })
    .join("");
  openModal(`
    <div class="book-inventory-modal">
      <h2>${escapeHtml(detail.title)}</h2>
      <p class="muted">${escapeHtml(detail.author?.name || "")} · ${escapeHtml(detail.genre?.name || "")}</p>
      <p>Экземпляров: <strong>${detail.total_copies}</strong>, свободно: <strong>${detail.available_copies}</strong></p>
      <div class="table-wrap table-wrap--modal">
        <table>
          <thead><tr><th>Инв. №</th><th>Статус</th><th>У кого на руках</th><th>Срок возврата</th></tr></thead>
          <tbody>${copyRows || `<tr><td colspan="4" class="muted">Нет учётных экземпляров</td></tr>`}</tbody>
        </table>
      </div>
    </div>`,
    { wide: true }
  );
}

function displayReaderName(u) {
  if (!u) return "";
  const fn = u.full_name != null ? String(u.full_name).trim() : "";
  if (fn) return fn;
  const parts = [u.last_name, u.first_name, u.middle_name]
    .filter((x) => x != null && String(x).trim() !== "")
    .map((x) => String(x).trim());
  return parts.length ? parts.join(" ") : "";
}

function bookCardHtml(b, opts = {}) {
  const isAdmin = Boolean(opts.isAdmin);
  const isStaff = Boolean(opts.isStaff);
  const isReaderUi = Boolean(opts.isReaderUi);
  const hideLocation = Boolean(opts.hideLocation);
  const reservation = opts.reservation || null; // { id, status, book_id, ... }
  const reservedByMe = Boolean(reservation && (reservation.status === "active" || reservation.status === "ready"));
  const canReserve = isReaderUi && !reservedByMe && Number(b.available_copies) <= 0;
  return `
        <article class="book-card${isStaff ? " book-card--clickable" : ""}"${
          isStaff ? ` data-book-card="${b.id}" tabindex="0" role="button" aria-label="Подробнее об экземплярах"` : ""
        }>
          <div class="book-card__cover">${bookCoverMarkup(b.cover_url, b.title)}</div>
          <div class="book-card__body">
            <h3 class="book-card__title">${escapeHtml(b.title)}</h3>
            <p class="book-card__meta">
              ${authorAvatarMarkup(b.author?.image_url, b.author?.name)}
              <span>${escapeHtml(b.author?.name || "—")}</span>
            </p>
            <p class="book-card__genre muted">${escapeHtml(b.genre?.name || "")}</p>
            ${b.isbn ? `<p class="book-card__isbn muted">ISBN ${escapeHtml(b.isbn)}</p>` : ""}
            ${
              !hideLocation && b.location_code
                ? `<p class="book-card__location muted" title="Код места в зале">Место: <strong>${escapeHtml(
                    b.location_code
                  )}</strong></p>`
                : ""
            }
            <p class="book-card__stock"><strong>${b.available_copies}</strong> из ${b.total_copies} свободно</p>
            ${
              isReaderUi
                ? reservedByMe
                  ? `<div class="book-card__reserve">
                      <span class="badge ok">Забронировано</span>
                      <button type="button" class="ghost" data-cancel-reservation="${reservation.id}">Отменить</button>
                    </div>`
                  : canReserve
                    ? `<div class="book-card__reserve">
                        <button type="button" class="primary" data-reserve-book="${b.id}">Забронировать</button>
                        <span class="muted">Свободных экземпляров нет — поставим в очередь</span>
                      </div>`
                    : ""
                : ""
            }
            ${
              isAdmin
                ? `<div class="book-card__actions">
                    <button type="button" data-edit-book="${b.id}">Изменить</button>
                    <button type="button" class="danger" data-del-book="${b.id}">Удалить</button>
                  </div>`
                : ""
            }
          </div>
        </article>`;
}

function wireStaffBookCards(container) {
  if (!container) return;
  const isStaff = state.user && (state.user.role === "admin" || state.user.role === "librarian");
  if (!isStaff) return;
  container.querySelectorAll("[data-book-card]").forEach((card) => {
    const open = (e) => {
      if (e.target.closest("[data-edit-book]") || e.target.closest("[data-del-book]")) return;
      openBookStaffDetail(Number(card.dataset.bookCard));
    };
    card.addEventListener("click", open);
    card.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        open(e);
      }
    });
  });
}

function loanRowCategory(l) {
  const todayStr = new Date().toISOString().slice(0, 10);
  if (l.returned_at) return "returned";
  const due = String(l.due_date || "").slice(0, 10);
  if (due && due < todayStr) return "overdue";
  return "active";
}

async function renderBooks() {
  const heading = $("#books-section-heading");
  if (heading) {
    if (state.user && state.user.role === "reader") {
      heading.innerHTML = `<span class="title-accent">Главная</span>`;
    } else {
      heading.innerHTML = `<span class="title-accent">Книги</span> в каталоге`;
    }
  }

  const q = $("#book-search").value.trim();
  const list = await api(`/books${q ? `?q=${encodeURIComponent(q)}` : ""}`);
  const isAdmin = state.user && state.user.role === "admin";
  const isStaff = state.user && (state.user.role === "admin" || state.user.role === "librarian");
  const isReaderUi = state.user && state.user.role === "reader";

  let myActiveReservationsByBookId = new Map();
  if (isReaderUi) {
    try {
      const my = await api("/reservations/my");
      myActiveReservationsByBookId = new Map(
        (my || [])
          .filter((r) => r && (r.status === "active" || r.status === "ready") && r.book_id != null)
          .map((r) => [Number(r.book_id), r])
      );
    } catch {
      myActiveReservationsByBookId = new Map();
    }
  }

  let genreListForReader = [];
  if (isReaderUi) {
    try {
      genreListForReader = await api("/genres");
    } catch {
      genreListForReader = [];
    }
  }

  let genres = [];
  let authors = [];
  if (isAdmin) {
    try {
      [genres, authors] = await Promise.all([api("/genres"), api("/authors")]);
    } catch {
      genres = [];
      authors = [];
    }
  }

  $("#books-admin").classList.toggle("hidden", !isAdmin);
  if (isAdmin) {
    $("#books-admin").innerHTML = `
      <div class="books-admin-head">
        <h2>Добавить книгу</h2>
        <button type="button" class="ghost" id="toggle-books-admin">${state.booksFormCollapsed ? "Развернуть" : "Свернуть"}</button>
      </div>
      <div id="books-admin-body" class="${state.booksFormCollapsed ? "hidden" : ""}">
      <form id="form-book" class="form-grid form-book-admin">
        <label>Название<input name="title" required autocomplete="off" /></label>
        <label>ISBN<input name="isbn" autocomplete="off" placeholder="978… или 10 цифр" /></label>
        <label>Автор
          <select name="author_id" required>
            <option value="">— выберите —</option>
            ${authors.map((a) => `<option value="${a.id}">${escapeHtml(a.name)}</option>`).join("")}
          </select>
        </label>
        <label>Жанр
          <select name="genre_id" required>
            <option value="">— выберите —</option>
            ${genres.map((g) => `<option value="${g.id}">${escapeHtml(g.name)}</option>`).join("")}
          </select>
        </label>
        <label>Экземпляров<input name="total_copies" type="number" min="0" value="1" /></label>
        <label class="full">Код места на полке (для всех экземпляров)<input name="location_code" placeholder="напр. A-12-05 (зал–шкаф–полка)" autocomplete="off" /></label>
        <label class="full">Свой URL обложки (необязательно)<input name="cover_url" type="text" placeholder="https://… или http://…" /></label>
        <div class="full preview-block">
          <span class="preview-label">Превью обложки</span>
          <div data-book-cover-preview class="media-preview"></div>
        </div>
        <button class="primary" type="submit">Сохранить</button>
      </form>
      </div>`;
    const toggleBooks = $("#toggle-books-admin");
    const booksAdminBody = $("#books-admin-body");
    if (toggleBooks && booksAdminBody) {
      toggleBooks.onclick = () => {
        state.booksFormCollapsed = !state.booksFormCollapsed;
        booksAdminBody.classList.toggle("hidden", state.booksFormCollapsed);
        toggleBooks.textContent = state.booksFormCollapsed ? "Развернуть" : "Свернуть";
      };
    }
    const formBook = $("#form-book");
    formBook.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const body = Object.fromEntries(fd.entries());
      body.total_copies = Number(body.total_copies || 0);
      body.author_id = Number(body.author_id);
      body.genre_id = Number(body.genre_id);
      if (!body.cover_url) delete body.cover_url;
      if (!body.location_code || !String(body.location_code).trim()) delete body.location_code;
      await api("/books", { method: "POST", body: JSON.stringify(body) });
      e.target.reset();
      await renderBooks();
    };
    wireBookCoverPreview(formBook);
  }

  let booksListHtml = "";
  if (isReaderUi && genreListForReader.length && list.length) {
    const byId = new Map(genreListForReader.map((g) => [Number(g.id), { genre: g, books: [] }]));
    const orphan = [];
    for (const b of list) {
      const bucket = byId.get(Number(b.genre_id));
      if (bucket) bucket.books.push(b);
      else orphan.push(b);
    }
    const sections = [...byId.values()]
      .filter((x) => x.books.length)
      .sort((a, b) => a.genre.name.localeCompare(b.genre.name, "ru"));
    if (orphan.length) sections.push({ genre: { id: 0, name: "Другой жанр" }, books: orphan });
    booksListHtml = sections
      .map(
        ({ genre, books }) => `
      <section class="reader-catalog-genre">
        <h2 class="reader-catalog-genre__title">${escapeHtml(genre.name)}</h2>
        <div class="books-grid">${books
          .map((bk) =>
            bookCardHtml(bk, {
              isAdmin,
              isStaff,
              isReaderUi,
              reservation: isReaderUi ? myActiveReservationsByBookId.get(Number(bk.id)) : null,
            })
          )
          .join("")}</div>
      </section>`
      )
      .join("");
  } else if (isReaderUi && list.length) {
    booksListHtml = `<div class="books-grid">${list
      .map((b) =>
        bookCardHtml(b, {
          isAdmin,
          isStaff,
          isReaderUi,
          reservation: myActiveReservationsByBookId.get(Number(b.id)) || null,
        })
      )
      .join("")}</div>`;
  } else if (list.length) {
    booksListHtml = `<div class="books-grid">${list
      .map((b) => bookCardHtml(b, { isAdmin, isStaff, isReaderUi: false, reservation: null }))
      .join("")}</div>`;
  } else {
    booksListHtml = `<p class="muted">Ничего не найдено.</p>`;
  }
  $("#books-list").innerHTML = booksListHtml;

  wireStaffBookCards($("#books-list"));

  if (isReaderUi) {
    $("#books-list").querySelectorAll("[data-reserve-book]").forEach((btn) => {
      btn.onclick = async () => {
        try {
          await api("/reservations", { method: "POST", body: JSON.stringify({ book_id: Number(btn.dataset.reserveBook) }) });
        } catch (e) {
          alert((e && e.message) || String(e));
          return;
        }
        await renderBooks();
      };
    });
    $("#books-list").querySelectorAll("[data-cancel-reservation]").forEach((btn) => {
      btn.onclick = async () => {
        try {
          await api(`/reservations/${btn.dataset.cancelReservation}/cancel`, { method: "POST", body: JSON.stringify({}) });
        } catch (e) {
          alert((e && e.message) || String(e));
          return;
        }
        await renderBooks();
      };
    });
  }

  if (isAdmin) {
    $("#books-list").querySelectorAll("[data-del-book]").forEach((btn) => {
      btn.onclick = async () => {
        if (!confirm("Удалить книгу?")) return;
        await api(`/books/${btn.dataset.delBook}`, { method: "DELETE" });
        await renderBooks();
      };
    });
    $("#books-list").querySelectorAll("[data-edit-book]").forEach((btn) => {
      btn.onclick = async () => {
        const b = list.find((x) => String(x.id) === btn.dataset.editBook);
        if (!b) return;
        openModal(`
          <h2>Книга</h2>
          <p class="muted">Обложка задаётся только полем URL ниже (или остаётся без картинки).</p>
          <form id="form-book-edit" class="form-grid form-book-admin">
            <label>Название<input name="title" required autocomplete="off" /></label>
            <label>ISBN<input name="isbn" autocomplete="off" /></label>
            <label>Автор
              <select name="author_id" required>
                ${authors.map((a) => `<option value="${a.id}">${escapeHtml(a.name)}</option>`).join("")}
              </select>
            </label>
            <label>Жанр
              <select name="genre_id" required>
                ${genres.map((g) => `<option value="${g.id}">${escapeHtml(g.name)}</option>`).join("")}
              </select>
            </label>
            <label>Всего экземпляров<input name="total_copies" type="number" min="0" /></label>
            <label class="full">Код места на полке<input name="location_code" placeholder="напр. A-12-05" autocomplete="off" /></label>
            <label class="full">Свой URL обложки (необязательно)<input name="cover_url" type="text" placeholder="https://… или http://…" /></label>
            <div class="full preview-block">
              <span class="preview-label">Превью обложки</span>
              <div data-book-cover-preview class="media-preview"></div>
            </div>
            <button class="primary" type="submit">Сохранить</button>
          </form>`);
        const f = $("#form-book-edit");
        f.querySelector('[name="title"]').value = b.title;
        f.querySelector('[name="isbn"]').value = b.isbn || "";
        f.querySelector('[name="author_id"]').value = String(b.author_id);
        f.querySelector('[name="genre_id"]').value = String(b.genre_id);
        f.querySelector('[name="total_copies"]').value = String(b.total_copies);
        f.querySelector('[name="location_code"]').value = b.location_code || "";
        if (b.cover_url) f.querySelector('[name="cover_url"]').value = b.cover_url;
        wireBookCoverPreview(f);
        f.onsubmit = async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const body = Object.fromEntries(fd.entries());
          body.total_copies = Number(body.total_copies);
          body.author_id = Number(body.author_id);
          body.genre_id = Number(body.genre_id);
          if (!body.cover_url) delete body.cover_url;
          body.location_code = body.location_code && String(body.location_code).trim()
            ? String(body.location_code).trim()
            : null;
          await api(`/books/${b.id}`, { method: "PUT", body: JSON.stringify(body) });
          closeModal();
          await renderBooks();
        };
      };
    });
  }
}

function escapeHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function fioHasDigits(v) {
  return /\d/.test(String(v || ""));
}

function fmtDateOnly(val) {
  if (!val) return "—";
  const s = String(val).slice(0, 10);
  const parts = s.split("-").map(Number);
  const [y, m, d] = parts;
  if (!y || !m || !d) return escapeHtml(String(val));
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return escapeHtml(String(val));
  return dt.toLocaleDateString("ru-RU", { timeZone: "UTC" });
}

async function openAuthorBooksModal(authorId, authorName) {
  try {
    const books = await api(`/books?author_id=${encodeURIComponent(authorId)}`);
    const isStaff = state.user && (state.user.role === "admin" || state.user.role === "librarian");
    const grid = books.length
      ? `<div class="books-grid books-grid--modal">${books
          .map((b) => bookCardHtml(b, { isAdmin: false, isStaff, isReaderUi: false, reservation: null }))
          .join("")}</div>`
      : `<p class="muted">В каталоге пока нет книг этого автора.</p>`;
    openModal(
      `<div class="modal-author-books">
        <h2>${escapeHtml(authorName || "Автор")}</h2>
        ${grid}
      </div>`,
      { wide: true }
    );
    wireStaffBookCards($("#modal-body"));
  } catch (e) {
    alert(e.message || String(e));
  }
}

async function showReaderHistory(userRow) {
  if (!userRow) return;
  if (userRow.role !== "reader") {
    openModal(
      `<h2>${escapeHtml(displayReaderName(userRow) || "Пользователь")}</h2><p class="muted">История выдач и штрафов доступна только для читателей.</p>`,
      { wide: true }
    );
    return;
  }
  try {
    const data = await api(`/users/${userRow.id}/history`);
    const loansRows = (data.loans || [])
      .map((l) => {
        const title = l.book?.title || "—";
        const ret = l.returned_at ? fmtDate(l.returned_at) : "—";
        const st = l.returned_at ? "Сдано" : "На руках";
        const dueStr = fmtDateOnly(l.due_date);
        const overdue =
          !l.returned_at && String(l.due_date || "").slice(0, 10) < new Date().toISOString().slice(0, 10);
        const warn = overdue ? ` <span class="badge warn">Просрочено</span>` : "";
        return `<tr><td>${escapeHtml(title)}</td><td>${fmtDate(l.issued_at)}</td><td>${dueStr}${warn}</td><td>${ret}</td><td>${st}</td></tr>`;
      })
      .join("");
    const finesRows = (data.fines || [])
      .map(
        (f) =>
          `<tr><td>${escapeHtml(f.loan?.book?.title || "—")}</td><td>${Number(f.amount).toFixed(
            2
          )}</td><td>${f.status === "paid" ? "Оплачен" : "Не оплачен"}</td><td>${f.days_overdue}</td><td>${fmtDate(
            f.paid_at
          )}</td></tr>`
      )
      .join("");
    const name = displayReaderName(data.user) || displayReaderName(userRow);
    openModal(
      `<div class="modal-reader-history">
        <h2>${escapeHtml(name)}</h2>
        <p class="muted">${escapeHtml(data.user?.email || userRow.email || "")}</p>
        <h3 class="modal-subhead">Выдачи</h3>
        <div class="table-wrap modal-table-scroll">
          <table class="modal-data-table">
            <thead><tr><th>Книга</th><th>Выдано</th><th>Срок</th><th>Возврат</th><th>Статус</th></tr></thead>
            <tbody>${
              loansRows || `<tr><td colspan="5" class="muted">Нет записей</td></tr>`
            }</tbody>
          </table>
        </div>
        <h3 class="modal-subhead">Штрафы</h3>
        <div class="table-wrap modal-table-scroll">
          <table class="modal-data-table">
            <thead><tr><th>Книга</th><th>Сумма</th><th>Статус</th><th>Дней просрочки</th><th>Дата оплаты</th></tr></thead>
            <tbody>${finesRows || `<tr><td colspan="5" class="muted">Нет штрафов</td></tr>`}</tbody>
          </table>
        </div>
      </div>`,
      { wide: true }
    );
  } catch (e) {
    alert(e.message || String(e));
  }
}

function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

function wireAuthorImagePreview(form) {
  const ln = form.querySelector('[name="last_name"]');
  const fn = form.querySelector('[name="first_name"]');
  const mn = form.querySelector('[name="middle_name"]');
  const urlEl = form.querySelector('[name="image_url"]');
  const prev = form.querySelector("[data-author-image-preview]");
  if (!ln || !fn || !prev) return;

  const showManualIfAny = () => {
    const raw = urlEl?.value?.trim() || "";
    if (isHttpImageUrl(raw)) {
      prev.innerHTML = `<img src="${escapeHtml(proxiedDisplaySrc(raw))}" alt="" referrerpolicy="no-referrer" />`;
      return true;
    }
    return false;
  };

  const runOl = debounce(async () => {
    if (showManualIfAny()) return;
    const last_name = ln.value.trim();
    const first_name = fn.value.trim();
    const middle_name = (mn?.value || "").trim();
    if (!last_name || !first_name) {
      prev.innerHTML = `<span class="muted">Введите фамилию и имя — по ним ищем фото в Open Library</span>`;
      return;
    }
    prev.innerHTML = `<span class="muted">Загрузка…</span>`;
    try {
      const q = new URLSearchParams({ last_name, first_name });
      if (middle_name) q.set("middle_name", middle_name);
      const data = await api(`/metadata/author-image?${q}`);
      if (data.image_url && isHttpImageUrl(data.image_url)) {
        prev.innerHTML = `<img src="${escapeHtml(proxiedDisplaySrc(data.image_url.trim()))}" alt="" referrerpolicy="no-referrer" />`;
      } else {
        prev.innerHTML = `<span class="muted">Фото не найдено в Open Library — вставьте прямой URL картинки (http или https)</span>`;
      }
    } catch {
      prev.innerHTML = `<span class="muted">Не удалось загрузить превью</span>`;
    }
  }, 650);

  [ln, fn, mn].forEach((el) => el && el.addEventListener("input", () => runOl()));
  if (urlEl) {
    urlEl.addEventListener("input", () => {
      if (showManualIfAny()) return;
      runOl();
    });
  }
  runOl();
}

async function renderAuthors() {
  const aq = $("#author-search")?.value?.trim() || "";
  const rows = await api(`/authors${aq ? `?q=${encodeURIComponent(aq)}` : ""}`);
  const isAdmin = state.user && state.user.role === "admin";
  $("#authors-admin").classList.toggle("hidden", !isAdmin);
  if (isAdmin) {
    $("#authors-admin").innerHTML = `
      <div class="books-admin-head">
        <h2>Новый автор</h2>
        <button type="button" class="ghost" id="toggle-authors-admin">${state.authorsFormCollapsed ? "Развернуть" : "Свернуть"}</button>
      </div>
      <div id="authors-admin-body" class="${state.authorsFormCollapsed ? "hidden" : ""}">
      <form id="form-author" class="form-grid form-author-admin">
        <label class="full">Фамилия<input name="last_name" required autocomplete="family-name" /></label>
        <label class="full">Имя<input name="first_name" required autocomplete="given-name" /></label>
        <label class="full">Отчество (необязательно)<input name="middle_name" autocomplete="additional-name" /></label>
        <label class="full">Свой URL фото (необязательно)<input name="image_url" type="text" placeholder="https://… или http://…" /></label>
        <div class="full preview-block">
          <span class="preview-label">Превью</span>
          <div data-author-image-preview class="media-preview media-preview--round"></div>
        </div>
        <button class="primary" type="submit">Добавить</button>
      </form>
      </div>`;
    const toggleAuthors = $("#toggle-authors-admin");
    const authorsAdminBody = $("#authors-admin-body");
    if (toggleAuthors && authorsAdminBody) {
      toggleAuthors.onclick = () => {
        state.authorsFormCollapsed = !state.authorsFormCollapsed;
        authorsAdminBody.classList.toggle("hidden", state.authorsFormCollapsed);
        toggleAuthors.textContent = state.authorsFormCollapsed ? "Развернуть" : "Свернуть";
      };
    }
    const fa = $("#form-author");
    wireAuthorImagePreview(fa);
    fa.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const body = Object.fromEntries(fd.entries());
      if (!body.image_url) delete body.image_url;
      await api("/authors", { method: "POST", body: JSON.stringify(body) });
      e.target.reset();
      await renderAuthors();
    };
  }

  $("#authors-list").innerHTML = `
    <div class="authors-grid">
      ${rows
        .map(
          (a) => `
        <article class="author-card author-card--clickable" tabindex="0" role="button" data-author-books="${a.id}" aria-label="Книги автора ${escapeHtml(a.name)}">
          <div class="author-card__avatar">${authorAvatarMarkup(a.image_url, a.name)}</div>
          <div class="author-card__body">
            <h3 class="author-card__name">${escapeHtml(a.name)}</h3>
            ${
              isAdmin
                ? `<div class="author-card__actions">
                    <button type="button" class="js-edit-author" data-author-id="${a.id}">Изменить</button>
                    <button type="button" class="danger" data-del-author="${a.id}">Удалить</button>
                  </div>`
                : ""
            }
          </div>
        </article>`
        )
        .join("")}
    </div>`;

  $("#authors-list").querySelectorAll("[data-author-books]").forEach((el) => {
    el.addEventListener("click", (ev) => {
      if (ev.target.closest(".author-card__actions")) return;
      const id = el.getAttribute("data-author-books");
      const a = rows.find((x) => String(x.id) === String(id));
      openAuthorBooksModal(id, a?.name || "");
    });
  });

  if (isAdmin) {
    $("#authors-list").querySelectorAll("[data-del-author]").forEach((btn) => {
      btn.onclick = async () => {
        if (!confirm("Удалить автора?")) return;
        await api(`/authors/${btn.dataset.delAuthor}`, { method: "DELETE" });
        await renderAuthors();
      };
    });
    $("#authors-list").querySelectorAll(".js-edit-author").forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.dataset.authorId;
        const a = rows.find((x) => String(x.id) === String(id));
        if (!a) return;
        openModal(`
          <h2>Автор</h2>
          <form id="form-author-edit" class="form-grid form-author-admin">
            <label class="full">Фамилия<input name="last_name" required value="${escapeHtml(a.last_name || "")}" /></label>
            <label class="full">Имя<input name="first_name" required value="${escapeHtml(a.first_name || "")}" /></label>
            <label class="full">Отчество<input name="middle_name" value="${escapeHtml(a.middle_name || "")}" /></label>
            <label class="full">URL фото<input name="image_url" type="text" value="${escapeHtml(a.image_url || "")}" /></label>
            <div class="full preview-block">
              <span class="preview-label">Превью</span>
              <div data-author-image-preview class="media-preview media-preview--round"></div>
            </div>
            <button class="primary" type="submit">Сохранить</button>
          </form>`);
        const fe = $("#form-author-edit");
        wireAuthorImagePreview(fe);
        fe.onsubmit = async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const body = Object.fromEntries(fd.entries());
          if (!body.image_url) delete body.image_url;
          if (!body.middle_name) delete body.middle_name;
          await api(`/authors/${id}`, { method: "PUT", body: JSON.stringify(body) });
          closeModal();
          await renderAuthors();
        };
      };
    });
  }
}

async function renderGenres() {
  const rows = await api("/genres");
  $("#genres-admin").innerHTML = `
    <h2>Новый жанр</h2>
    <form id="form-genre" class="form-grid">
      <label>Название<input name="name" required /></label>
      <button class="primary" type="submit">Добавить</button>
    </form>`;
  $("#form-genre").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    await api("/genres", { method: "POST", body: JSON.stringify(Object.fromEntries(fd.entries())) });
    e.target.reset();
    await renderGenres();
  };

  $("#genres-list").innerHTML = `
    <table><thead><tr><th>Название</th><th></th></tr></thead><tbody>
      ${rows
        .map(
          (g) => `<tr><td>${escapeHtml(g.name)}</td>
        <td>
          <div class="genre-actions-row">
            <button type="button" class="ghost js-edit-genre" data-genre-id="${g.id}">Переименовать</button>
            <button type="button" class="danger" data-del-genre="${g.id}">Удалить</button>
          </div>
        </td></tr>`
        )
        .join("")}
    </tbody></table>`;

  $("#genres-list").querySelectorAll("[data-del-genre]").forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm("Удалить жанр?")) return;
      await api(`/genres/${btn.dataset.delGenre}`, { method: "DELETE" });
      await renderGenres();
    };
  });
  $("#genres-list").querySelectorAll(".js-edit-genre").forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.dataset.genreId;
      const current = rows.find((x) => String(x.id) === String(id))?.name || "";
      const name = prompt("Новое название", current);
      if (!name) return;
      await api(`/genres/${id}`, { method: "PUT", body: JSON.stringify({ name }) });
      await renderGenres();
    };
  });
}

async function renderReaders() {
  const rq = $("#reader-search")?.value?.trim() || "";
  const isAdmin = state.user && state.user.role === "admin";
  const listRole = isAdmin ? state.readerListRole || "reader" : "reader";
  const qs = new URLSearchParams({ role: listRole });
  if (rq) qs.set("q", rq);
  const rows = await api(`/users?${qs}`);
  const canBlock = state.user && (state.user.role === "admin" || state.user.role === "librarian");
  const statusFiltersEl = $("#readers-status-filters");
  const roleTabs = $("#readers-role-tabs");
  if (roleTabs) {
    if (isAdmin) {
      roleTabs.classList.remove("hidden");
      roleTabs.innerHTML = `
        <button type="button" data-readers-role="reader" class="${listRole === "reader" ? "active" : ""}">Читатели</button>
        <button type="button" data-readers-role="librarian" class="${listRole === "librarian" ? "active" : ""}">Библиотекари</button>`;
      roleTabs.querySelectorAll("[data-readers-role]").forEach((b) => {
        b.onclick = () => {
          state.readerListRole = b.dataset.readersRole;
          renderReaders();
        };
      });
    } else {
      roleTabs.classList.add("hidden");
      roleTabs.innerHTML = "";
    }
  }

  if (statusFiltersEl) {
    if (listRole === "reader") {
      const sf = state.readerStatusFilters;
      statusFiltersEl.classList.remove("hidden");
      statusFiltersEl.innerHTML = `
        <span class="loans-filters-label">Статусы:</span>
        <label class="loans-filter-opt"><input type="checkbox" data-reader-status-filter="CAN_BORROW" ${
          sf.CAN_BORROW ? "checked" : ""
        } /> Может брать</label>
        <label class="loans-filter-opt"><input type="checkbox" data-reader-status-filter="RETURN_ONLY" ${
          sf.RETURN_ONLY ? "checked" : ""
        } /> Только возврат</label>
        <label class="loans-filter-opt"><input type="checkbox" data-reader-status-filter="HAS_DEBT" ${
          sf.HAS_DEBT ? "checked" : ""
        } /> Есть задолженность</label>
        <label class="loans-filter-opt"><input type="checkbox" data-reader-status-filter="BANNED" ${
          sf.BANNED ? "checked" : ""
        } /> Забанен</label>`;
      statusFiltersEl.querySelectorAll("[data-reader-status-filter]").forEach((inp) => {
        inp.onchange = () => {
          const key = inp.dataset.readerStatusFilter;
          if (key && state.readerStatusFilters[key] !== undefined) {
            state.readerStatusFilters[key] = inp.checked;
            renderReaders();
          }
        };
      });
    } else {
      statusFiltersEl.classList.add("hidden");
      statusFiltersEl.innerHTML = "";
    }
  }

  const showActionsCol = canBlock;
  const borrowStatusLabel = (u) => {
    if (!u || u.role !== "reader") return u?.is_active ? "Активен" : "Заблокирован";
    if (!u.is_active || u.borrow_status === "BANNED") return "Забанен";
    if (u.borrow_status === "HAS_DEBT") return "Есть задолженность";
    if (u.borrow_status === "RETURN_ONLY") return "Только возврат";
    return "Может брать";
  };
  const borrowStatusBadgeClass = (u) => {
    const label = borrowStatusLabel(u);
    if (label === "Может брать") return "ok";
    if (label === "Только возврат") return "warn";
    if (label === "Есть задолженность") return "bad";
    return "bad";
  };
  const visibleRows =
    listRole === "reader"
      ? rows.filter((u) => {
          const s = String(u.borrow_status || "");
          if (s === "BANNED") return state.readerStatusFilters.BANNED;
          if (s === "HAS_DEBT") return state.readerStatusFilters.HAS_DEBT;
          if (s === "RETURN_ONLY") return state.readerStatusFilters.RETURN_ONLY;
          return state.readerStatusFilters.CAN_BORROW;
        })
      : rows;
  $("#readers-list").innerHTML = `
    <table><thead><tr><th>ФИО</th><th>Email</th>${isAdmin ? "<th>Роль</th>" : ""}<th>Статус</th>${
      showActionsCol ? "<th></th>" : ""
    }</tr></thead><tbody>
      ${visibleRows
        .map((u) => {
          const showToggle =
            canBlock &&
            u.id !== state.user?.id &&
            (u.role === "reader" || (isAdmin && listRole === "librarian"));
          return `<tr class="clickable-row" tabindex="0" data-user-id="${u.id}" data-user-role="${escapeHtml(u.role)}">
          <td>${escapeHtml(u.full_name)}</td>
          <td>${escapeHtml(u.email)}</td>
          ${
            isAdmin
              ? `<td>${badgeRole(u.role)} <button type="button" class="ghost btn-mini" data-role-readers="${u.id}" data-role="${u.role}">Роль…</button></td>`
              : ""
          }
          <td><span class="badge ${borrowStatusBadgeClass(u)}">${borrowStatusLabel(u)}</span></td>
          ${
            showActionsCol
              ? showToggle
                ? `<td><button type="button" data-toggle-user="${u.id}" data-active="${u.is_active}">${
                    u.is_active ? "Заблокировать" : "Разблокировать"
                  }</button></td>`
                : "<td></td>"
              : ""
          }
        </tr>`;
        })
        .join("")}
    </tbody></table>`;

  $("#readers-list").querySelectorAll("tr.clickable-row").forEach((tr) => {
    tr.addEventListener("click", (ev) => {
      if (ev.target.closest("button")) return;
      const id = Number(tr.dataset.userId);
      const role = tr.dataset.userRole;
      const u = visibleRows.find((x) => x.id === id);
      showReaderHistory(u || { id, role, full_name: "", email: "" });
    });
  });

  $("#readers-list").querySelectorAll("[data-toggle-user]").forEach((btn) => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      const id = btn.dataset.toggleUser;
      const active = btn.dataset.active === "true";
      await api(`/users/${id}`, { method: "PATCH", body: JSON.stringify({ is_active: !active }) });
      await renderReaders();
    };
  });

  $("#readers-list").querySelectorAll("[data-role-readers]").forEach((btn) => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      const id = btn.dataset.roleReaders;
      const role = prompt("Роль: admin | librarian | reader", btn.dataset.role);
      if (!role) return;
      if (!["admin", "librarian", "reader"].includes(role)) return alert("Некорректная роль");
      await api(`/users/${id}`, { method: "PATCH", body: JSON.stringify({ role }) });
      await renderReaders();
    };
  });
}

function loanPassesFilters(l, filters) {
  const cat = loanRowCategory(l);
  if (cat === "active") return filters.active;
  if (cat === "overdue") return filters.overdue;
  return filters.returned;
}

async function renderLoans() {
  const lib = state.user && (state.user.role === "admin" || state.user.role === "librarian");
  const readerUi = state.user && state.user.role === "reader";
  const loanOps = state.user && state.user.role === "librarian";
  const filtersEl = $("#loans-filters");
  if (filtersEl) {
    filtersEl.classList.toggle("loans-filters--compact", Boolean(readerUi && !lib));
    filtersEl.classList.toggle("hidden", !(lib || readerUi));
    if (lib || readerUi) {
      const f = lib ? state.loanFilters : state.myLoanFilters;
      filtersEl.innerHTML = `
        <span class="loans-filters-label">Показать:</span>
        <label class="loans-filter-opt"><input type="checkbox" data-loan-filter="active" ${f.active ? "checked" : ""} /> На руках</label>
        <label class="loans-filter-opt"><input type="checkbox" data-loan-filter="overdue" ${f.overdue ? "checked" : ""} /> Просрочено</label>
        <label class="loans-filter-opt"><input type="checkbox" data-loan-filter="returned" ${f.returned ? "checked" : ""} /> Возвращённые</label>`;
      filtersEl.querySelectorAll("[data-loan-filter]").forEach((inp) => {
        inp.onchange = () => {
          const key = inp.dataset.loanFilter;
          const targetFilters = lib ? state.loanFilters : state.myLoanFilters;
          if (key && targetFilters[key] !== undefined) {
            targetFilters[key] = inp.checked;
            renderLoans();
          }
        };
      });
    }
  }

  $("#loans-librarian").classList.toggle("hidden", !loanOps);

  let rows;
  try {
    rows = await api("/loans");
  } catch (e) {
    $("#loans-list").innerHTML = `<p class="muted">${escapeHtml(e.message || String(e))}</p>`;
    if (loanOps) {
      $("#loans-librarian").innerHTML = `<p class="muted">Не удалось загрузить форму выдачи.</p>`;
    }
    return;
  }

  let finePerDaySetting = 0;
  try {
    const s = await api("/settings");
    finePerDaySetting = Number(s.fine_per_day);
  } catch (_) {}

  const f = lib ? state.loanFilters : readerUi ? state.myLoanFilters : null;
  const displayRows = f ? rows.filter((l) => loanPassesFilters(l, f)) : rows;

  $("#loans-list").innerHTML = `
    <table class="loans-overview-table">
      <thead><tr><th>Книга</th><th>Инв. №</th>${lib ? "<th>Читатель</th>" : ""}<th>Выдано</th><th>Срок</th><th>Возврат</th>${
              loanOps ? "<th></th>" : ""
            }</tr></thead>
      <tbody>
        ${
          displayRows.length === 0
            ? `<tr><td colspan="${lib ? (loanOps ? 7 : 6) : 5}" class="muted">Нет записей по выбранным фильтрам.</td></tr>`
            : ""
        }
        ${displayRows
          .map((l) => {
            const todayStr = new Date().toISOString().slice(0, 10);
            const dueStr = String(l.due_date || "").slice(0, 10);
            const overdueActive = !l.returned_at && dueStr && dueStr < todayStr;
            const unpaidFine = (l.fines || []).some((x) => x.status === "unpaid");
            const returnBlocked =
              loanOps && !l.returned_at && overdueActive && unpaidFine && finePerDaySetting > 0;
            let rowClass = "";
            if (l.returned_at && unpaidFine) rowClass = "loan-row loan-row--fine-unpaid";
            else if (overdueActive) rowClass = "loan-row loan-row--overdue-active";
            else if (loanRowCategory(l) === "active") rowClass = "loan-row loan-row--active-ok";

            let dueCell = "";
            if (overdueActive) {
              let overdueHint = "";
              if (finePerDaySetting <= 0) {
                overdueHint = ` <span class="muted">Ставка штрафа 0 — возврат без оплаты</span>`;
              } else if (unpaidFine) {
                overdueHint = ` <span class="badge warn">Не оплачено</span>`;
              } else {
                overdueHint = ` <span class="badge ok">Оплачено</span>`;
              }
              dueCell = `<span class="loan-due-wrap loan-due-wrap--bad"><span class="loan-overdue-mark" title="Просрочено">⚠</span> ${fmtDateOnly(l.due_date)} <span class="badge warn">Просрочено</span>${overdueHint}</span>`;
            } else {
              dueCell = escapeHtml(fmtDateOnly(l.due_date));
            }

            const titleExtra =
              unpaidFine && l.returned_at
                ? ` <span class="badge bad" title="Не оплаченный штраф">Штраф</span>`
                : "";

            const inv = l.bookCopy?.inventory_number ? escapeHtml(l.bookCopy.inventory_number) : "—";
            const readerCell = lib ? `<td>${escapeHtml(displayReaderName(l.user))}</td>` : "";
            const issuedDisplay = readerUi ? fmtDateOnly(l.issued_at) : fmtDate(l.issued_at);
            const returnedDisplay = l.returned_at
              ? readerUi
                ? fmtDateOnly(l.returned_at)
                : fmtDate(l.returned_at)
              : "—";
            return `<tr class="${rowClass}">
              <td>${escapeHtml(l.book?.title || "")}${titleExtra}</td>
              <td>${inv}</td>
              ${readerCell}
              <td>${issuedDisplay}</td>
              <td>${dueCell}</td>
              <td>${returnedDisplay}</td>
              ${
                loanOps && !l.returned_at
                  ? returnBlocked
                    ? `<td><button type="button" class="primary" disabled title="Сначала читатель должен оплатить штраф за просрочку">Вернуть</button></td>`
                    : `<td><button type="button" class="primary" data-loan-id="${l.id}">Вернуть</button></td>`
                  : loanOps
                    ? "<td></td>"
                    : ""
              }
            </tr>`;
          })
          .join("")}
      </tbody>
    </table>`;

  $("#loans-list").querySelectorAll("[data-loan-id]").forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.dataset.loanId;
      if (!id) return;
      try {
        await api(`/loans/${id}/return`, { method: "POST", body: JSON.stringify({}) });
      } catch (e) {
        alert((e && e.message) || String(e));
        return;
      }
      await renderLoans();
      await renderBooks();
      await renderFines();
    };
  });

  if (loanOps) {
    try {
      const readers = (await api("/users?role=reader")).filter((u) => u.is_active);
      const books = await api("/books");
      let reservationReady = null;
      try {
        reservationReady = await api("/reservations/ready-for-pickup");
      } catch {
        reservationReady = null;
      }
      let reservationStats = [];
      try {
        reservationStats = await api("/reservations/stats");
      } catch {
        reservationStats = [];
      }

      const statsByBookId = new Map((reservationStats || []).map((x) => [Number(x.book_id), x]));
      const loanBooks = books.filter((b) => {
        const st = statsByBookId.get(Number(b.id));
        return Number(b.available_copies) > 0 || Number(st?.ready_size || 0) > 0 || Number(st?.queue_size || 0) > 0;
      });
      const readerOpts =
        readers.length > 0
          ? readers.map((u) => `<option value="${u.id}">${escapeHtml(displayReaderName(u))}</option>`).join("")
          : `<option value="">Нет активных читателей — зарегистрируйте читателя</option>`;
      const bookOpts =
        loanBooks.length > 0
          ? loanBooks
              .map((b) => {
                return `<option value="${b.id}">${escapeHtml(b.title)}</option>`;
              })
              .join("")
          : `<option value="">Нет книг со свободными экземплярами</option>`;

      const readyItems = (reservationReady && reservationReady.items) || [];
      const readyBlock = readyItems.length
        ? `<div class="notice notice--info">
            <h3 style="margin:0 0 8px 0">Готово к выдаче</h3>
            ${readyItems
              .map(
                (it) => `<div style="margin:8px 0">
                  <div><strong>${escapeHtml(it.book_title || "—")}</strong></div>
                  <div style="margin-top:6px">
                    ${(it.ready || [])
                      .map(
                        (r) =>
                          `<div style="display:flex; gap:10px; align-items:center; margin:4px 0">
                            <span>${escapeHtml(r.user_full_name || "—")}</span>
                            <span class="muted">до ${escapeHtml(fmtDate(r.expires_at))}</span>
                            <button type="button" class="primary" data-issue-ready data-book-id="${it.book_id}" data-user-id="${r.user_id}">Выдать</button>
                          </div>`
                      )
                      .join("")}
                  </div>
                </div>`
              )
              .join("")}
          </div>`
        : "";

      $("#loans-librarian").innerHTML = `
      <h2>Выдать книгу</h2>
      ${readyBlock}
      <form id="form-loan" class="form-grid">
        <label>Читатель
          <select name="user_id" id="loan-user-select" ${readers.length ? "required" : ""}>${readerOpts}</select>
        </label>
        <label>Книга
          <select name="book_id" id="loan-book-select" ${loanBooks.length ? "required" : ""}>${bookOpts}</select>
        </label>
        <div class="full" id="loan-reservation-hint"></div>
        <button class="primary" type="submit" ${readers.length && loanBooks.length ? "" : "disabled"}>Выдать</button>
        ${
          !readers.length || !loanBooks.length
            ? `<p class="muted">Для выдачи нужен хотя бы один активный читатель и книга со свободным экземпляром.</p>`
            : ""
        }
      </form>`;
      const formLoan = $("#form-loan");
      if (readers.length && loanBooks.length) {
        const userSel = $("#loan-user-select");
        const bookSel = $("#loan-book-select");
        const hint = $("#loan-reservation-hint");
        const submitBtn = formLoan.querySelector('button[type="submit"]');
        let forcedBookId = null;
        let forcedQueuePosition = null;
        let queuedBookId = null;
        const hasBookOption = (id) => !!bookSel.querySelector(`option[value="${String(id)}"]`);
        const appendBookOption = (id, title) => {
          if (hasBookOption(id)) return;
          const opt = document.createElement("option");
          opt.value = String(id);
          opt.textContent = `${title || "Книга"}`;
          bookSel.appendChild(opt);
        };

        $("#loans-librarian").querySelectorAll("[data-issue-ready]").forEach((btn) => {
          btn.onclick = async () => {
            const bookId = Number(btn.dataset.bookId);
            const userId = Number(btn.dataset.userId);
            if (!bookId || !userId) return;
            try {
              await api("/loans", { method: "POST", body: JSON.stringify({ book_id: bookId, user_id: userId }) });
            } catch (e) {
              alert((e && e.message) || String(e));
              return;
            }
            await renderLoans();
            await renderBooks();
            if (state.section === "reservations") await renderLibrarianReservations();
          };
        });

        const applyReservationUi = async () => {
          const userId = Number(userSel.value);
          if (!userId) return;
          try {
            const data = await api(`/reservations/next-for-user/${userId}`);
            const reservation = data?.reservation || null;
            if (reservation) {
              queuedBookId = Number(reservation.book_id);
              forcedBookId = Number(reservation.book_id);
              forcedQueuePosition = reservation.status === "active" ? Number(reservation.queue_position || 0) : null;
              appendBookOption(forcedBookId, reservation.book_title);
              bookSel.value = String(forcedBookId);
              bookSel.disabled = true;

              if (reservation.status === "active" && forcedQueuePosition !== 1) {
                forcedBookId = null;
                bookSel.disabled = false;
                submitBtn.disabled = false;
                hint.innerHTML = `<div class="notice notice--warn">
                  <strong>Очередь ещё не наступила.</strong> Для этой книги позиция читателя: ${forcedQueuePosition || "—"}.
                  Можно выдать только другую свободную книгу без брони.
                </div>`;
              } else {
                submitBtn.disabled = false;
                const badge = reservation.status === "ready" ? "Готово к выдаче" : "Позиция 1 в очереди";
                hint.innerHTML = `<div class="notice notice--info">
                  <strong>${escapeHtml(badge)}.</strong> Книга подставлена автоматически: ${escapeHtml(
                    reservation.book_title || "—"
                  )}.
                </div>`;
              }
            } else {
              forcedBookId = null;
              forcedQueuePosition = null;
              queuedBookId = null;
              bookSel.disabled = false;
              submitBtn.disabled = false;
              hint.innerHTML = `<p class="muted">У читателя нет активной брони — выберите книгу вручную.</p>`;
            }
            submitBtn.title = "";
          } catch {
            forcedBookId = null;
            forcedQueuePosition = null;
            queuedBookId = null;
            bookSel.disabled = false;
            submitBtn.disabled = false;
            submitBtn.title = "";
            hint.innerHTML = "";
          }
        };

        userSel.onchange = () => applyReservationUi();
        applyReservationUi();

        formLoan.onsubmit = async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const body = Object.fromEntries(fd.entries());
          body.book_id = Number(forcedBookId || body.book_id);
          body.user_id = Number(body.user_id);
          if (forcedQueuePosition && Number(forcedQueuePosition) !== 1 && Number(body.book_id) === Number(queuedBookId)) {
            alert("Очередь этого читателя ещё не наступила. Нельзя выдать эту забронированную книгу.");
            return;
          }
          try {
            await api("/loans", { method: "POST", body: JSON.stringify(body) });
          } catch (e2) {
            alert((e2 && e2.message) || String(e2));
            return;
          }
          await renderLoans();
          await renderBooks();
          if (state.section === "reservations") await renderLibrarianReservations();
        };
      }
    } catch (e) {
      $("#loans-librarian").innerHTML = `<p class="muted">Форма выдачи: ${escapeHtml(e.message || String(e))}</p>`;
    }
  }
}

function fmtDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return escapeHtml(String(iso));
  return d.toLocaleString("ru-RU");
}

async function renderFines() {
  let rows = [];
  try {
    rows = await api("/fines");
  } catch (e) {
    $("#fines-list").innerHTML = `<p class="muted">${escapeHtml(e.message || String(e))}</p>`;
    return;
  }
  const u = state.user;
  const staff = u && (u.role === "admin" || u.role === "librarian");
  const showPayColumn = u && u.role === "reader";
  const ff = state.fineFilters;
  const displayRows = rows.filter((f) => {
    if (f.status === "paid") return ff.paid;
    if (f.status === "unpaid") return ff.unpaid;
    return true;
  });
  $("#fines-list").innerHTML = `
    <div class="loans-filters">
      <span class="loans-filters-label">Показать:</span>
      <label class="loans-filter-opt"><input type="checkbox" data-fine-filter="unpaid" ${ff.unpaid ? "checked" : ""} /> Не оплаченные</label>
      <label class="loans-filter-opt"><input type="checkbox" data-fine-filter="paid" ${ff.paid ? "checked" : ""} /> Оплаченные</label>
    </div>
    <table>
      <thead><tr>
        ${staff ? "<th>Читатель</th>" : ""}
        <th>Книга</th>
        <th>Дней просрочки</th>
        <th>Ставка (руб./день)</th>
        <th>Сумма (руб.)</th>
        <th>Дата оплаты</th>
        <th>Статус</th>
        ${showPayColumn ? "<th></th>" : ""}
      </tr></thead>
      <tbody>
        ${displayRows
          .map((f) => {
            const title = f.loan?.book?.title || "";
            const readerName = displayReaderName(f.user);
            const canPayReader = showPayColumn && f.status === "unpaid" && f.user_id === u.id;
            const sumFormula = `${f.days_overdue} × ${Number(f.fine_per_day).toFixed(2)}`;
            const statusCell =
              f.status === "paid"
                ? `<span class="badge ok">Оплачено</span>`
                : `<span class="badge warn">Не оплачено</span>`;
            return `<tr>
              ${staff ? `<td>${escapeHtml(readerName || "—")}</td>` : ""}
              <td>${escapeHtml(title)}</td>
              <td>${f.days_overdue}</td>
              <td>${Number(f.fine_per_day).toFixed(2)}</td>
              <td title="${escapeHtml(sumFormula)}">${Number(f.amount).toFixed(2)}</td>
              <td>${fmtDate(f.paid_at)}</td>
              <td>${statusCell}</td>
              ${
                showPayColumn
                  ? `<td class="row-actions">${
                      canPayReader ? `<button type="button" class="primary" data-pay-fine="${f.id}">Оплатить</button>` : ""
                    }</td>`
                  : ""
              }
            </tr>`;
          })
          .join("") || `<tr><td colspan="${staff ? (showPayColumn ? 8 : 7) : showPayColumn ? 7 : 6}" class="muted">Нет записей по выбранным фильтрам.</td></tr>`}
      </tbody>
    </table>`;

  $("#fines-list").querySelectorAll("[data-fine-filter]").forEach((inp) => {
    inp.onchange = () => {
      const key = inp.dataset.fineFilter;
      if (key && state.fineFilters[key] !== undefined) {
        state.fineFilters[key] = inp.checked;
        renderFines();
      }
    };
  });

  $("#fines-list").querySelectorAll("[data-pay-fine]").forEach((btn) => {
    btn.onclick = async () => {
      try {
        await api(`/fines/${btn.dataset.payFine}/pay`, { method: "PATCH" });
      } catch (e) {
        alert((e && e.message) || String(e));
        return;
      }
      await renderFines();
      if (state.section === "loans") await renderLoans();
    };
  });
}

async function renderSettings() {
  const s = await api("/settings");
  $("#settings-form").innerHTML = `
    <label>Срок выдачи (дней)<input name="loan_period_days" type="number" min="1" value="${s.loan_period_days}" /></label>
    <label>Срок бронирования (дней)<input name="reservation_hold_days" type="number" min="1" value="${Number(
      s.reservation_hold_days ?? 2
    )}" /></label>
    <label>Штраф за день<input name="fine_per_day" type="number" min="0" step="0.01" value="${Number(s.fine_per_day)}" /></label>
    <button class="primary" type="submit">Сохранить</button>
    <p class="muted">Формула штрафа: дни просрочки × ставка за день. При сохранении создаётся новая версия тарифа.</p>`;
  $("#settings-form").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const btn = e.target.querySelector('button[type="submit"]');
    const body = {
      loan_period_days: Number(fd.get("loan_period_days")),
      reservation_hold_days: Number(fd.get("reservation_hold_days")),
      fine_per_day: Number(fd.get("fine_per_day")),
    };
    if (btn) btn.disabled = true;
    try {
      const saved = await api("/settings", { method: "PUT", body: JSON.stringify(body) });
      alert(saved?.unchanged ? "Изменений нет" : "Сохранено");
      await renderSettings();
    } catch (err) {
      alert((err && err.message) || "Не удалось сохранить настройки");
    } finally {
      if (btn) btn.disabled = false;
    }
  };
}

async function refreshSection(id) {
  try {
    if (id === "home" && state.user && state.user.role === "reader") {
      state.section = "books";
      showSection("books");
      await renderBooks();
      return;
    }
    if (id === "home") {
      if (!state.user) await renderGuestHome();
      else await renderDashboard();
    }
    if (id === "books") await renderBooks();
    if (id === "authors") await renderAuthors();
    if (id === "genres") await renderGenres();
    if (id === "readers") await renderReaders();
    if (id === "loans") await renderLoans();
    if (id === "reservations") {
      if (state.user && (state.user.role === "librarian" || state.user.role === "admin")) await renderLibrarianReservations();
      else await renderMyReservations();
      ensureReservationsAutoRefresh();
    }
    if (id === "fines") await renderFines();
    if (id === "settings") await renderSettings();
  } catch (e) {
    alert(e.message || String(e));
  }
}

async function renderLibrarianReservations() {
  const heading = document.querySelector("#section-reservations h1");
  const lead = document.querySelector("#section-reservations p.muted");
  if (heading) heading.innerHTML = `<span class="title-accent">Брони</span> читателей`;
  if (lead) lead.textContent = "";

  let books = [];
  try {
    books = await api("/reservations/books-with-reservations");
  } catch (e) {
    $("#reservations-list").innerHTML = `<p class="muted">${escapeHtml(e.message || String(e))}</p>`;
    return;
  }

  if (!books.length) {
    $("#reservations-list").innerHTML = `<p class="muted">Активных броней нет.</p>`;
    state.librarianReservationBookId = null;
    return;
  }

  const selectedFromState = Number(state.librarianReservationBookId || 0);
  const selectedBookId = books.some((b) => Number(b.book_id) === selectedFromState)
    ? selectedFromState
    : Number(books[0].book_id);
  state.librarianReservationBookId = selectedBookId;

  const options = books
    .map(
      (b) =>
        `<option value="${b.book_id}" ${Number(b.book_id) === selectedBookId ? "selected" : ""}>${escapeHtml(
          b.book_title || "—"
        )}</option>`
    )
    .join("");

  $("#reservations-list").innerHTML = `
    <div class="panel">
      <form id="form-reservation-book" class="form-grid">
        <label>Книга
          <select id="reservation-book-select" required>${options}</select>
        </label>
      </form>
      <div id="reservation-queue-view" class="table-wrap" style="margin-top:12px"></div>
    </div>`;

  const select = $("#reservation-book-select");
  const view = $("#reservation-queue-view");
  const renderQueue = async () => {
    const bookId = Number(select.value);
    if (!bookId) return;
    state.librarianReservationBookId = bookId;
    try {
      const data = await api(`/reservations/queue/${bookId}`);
      const ready = (data && data.ready) || [];
      const queue = (data && data.queue) || [];
      view.innerHTML = `
        <table>
          <thead><tr><th>Читатель</th><th>Статус</th><th>Позиция</th></tr></thead>
          <tbody>
            ${
              ready
                .map(
                  (r) => `<tr>
                    <td>${escapeHtml(r.user_full_name || "—")}</td>
                    <td><span class="badge ok">Готов забрать</span></td>
                    <td>—</td>
                  </tr>`
                )
                .join("") || ""
            }
            ${
              queue
                .map(
                  (r) => `<tr>
                    <td>${escapeHtml(r.user_full_name || "—")}</td>
                    <td><span class="badge warn">Ждёт</span></td>
                    <td>${Number(r.queue_position) || "—"}</td>
                  </tr>`
                )
                .join("") || ""
            }
            ${
              !ready.length && !queue.length
                ? `<tr><td colspan="3" class="muted">Очередь пуста.</td></tr>`
                : ""
            }
          </tbody>
        </table>`;
    } catch (e) {
      view.innerHTML = `<p class="muted">${escapeHtml(e.message || String(e))}</p>`;
    }
  };
  select.onchange = renderQueue;
  await renderQueue();
}

async function renderMyReservations() {
  const u = state.user;
  if (!u || u.role !== "reader") {
    const list = $("#reservations-list");
    if (list) list.innerHTML = `<p class="muted">Раздел доступен только читателю.</p>`;
    return;
  }

  const heading = document.querySelector("#section-reservations h1");
  const lead = document.querySelector("#section-reservations p.muted");
  if (heading) heading.innerHTML = `<span class="title-accent">Мои брони</span>`;
  if (lead) lead.textContent = "";

  let rows = [];
  try {
    rows = await api("/reservations/my");
  } catch (e) {
    $("#reservations-list").innerHTML = `<p class="muted">${escapeHtml(e.message || String(e))}</p>`;
    return;
  }

  const filters = state.myReservationFilters;
  const filteredRows = (rows || []).filter((r) => {
    const key = String(r?.status || "");
    if (filters[key] === undefined) return true;
    return Boolean(filters[key]);
  });

  const placeLabel = (r) => {
    if (r.status === "active") return r.queue_place ? String(r.queue_place) : "—";
    if (r.status === "ready") return "Готово к выдаче";
    if (r.status === "fulfilled") return "Выдано";
    if (r.status === "cancelled") return "Отменена";
    if (r.status === "expired") return "Истекла";
    return "—";
  };
  const statusBadge = (r) => {
    if (r.status === "ready") return `<span class="badge ok">Можно забрать</span>`;
    if (r.status === "active") return `<span class="badge warn">В очереди</span>`;
    if (r.status === "fulfilled") return `<span class="badge ok">Выдано</span>`;
    if (r.status === "cancelled") return `<span class="badge bad">Отменена</span>`;
    if (r.status === "expired") return `<span class="badge bad">Истекла</span>`;
    return `<span class="badge">${escapeHtml(String(r.status || "—"))}</span>`;
  };
  const pickupDateLabel = (r) => {
    if (r.status === "ready") {
      return r.expires_at ? `до ${escapeHtml(fmtDateOnly(r.expires_at))}` : "до истечения окна выдачи";
    }
    if (r.status === "active") {
      if (!r.estimated_ready_at) return "—";
      return `примерно ${escapeHtml(fmtDateOnly(r.estimated_ready_at))}`;
    }
    return "—";
  };
  $("#reservations-list").innerHTML = `
    <div class="loans-filters">
      <span class="loans-filters-label">Показать:</span>
      <label class="loans-filter-opt"><input type="checkbox" data-my-res-filter="active" ${filters.active ? "checked" : ""} /> В очереди</label>
      <label class="loans-filter-opt"><input type="checkbox" data-my-res-filter="ready" ${filters.ready ? "checked" : ""} /> Можно забрать</label>
      <label class="loans-filter-opt"><input type="checkbox" data-my-res-filter="fulfilled" ${
        filters.fulfilled ? "checked" : ""
      } /> Выдано</label>
      <label class="loans-filter-opt"><input type="checkbox" data-my-res-filter="cancelled" ${
        filters.cancelled ? "checked" : ""
      } /> Отменена</label>
      <label class="loans-filter-opt"><input type="checkbox" data-my-res-filter="expired" ${
        filters.expired ? "checked" : ""
      } /> Истекла</label>
    </div>
    <table>
      <thead><tr><th>Книга</th><th>Статус</th><th>Когда можно забрать</th><th>Место в очереди</th><th></th></tr></thead>
      <tbody>
        ${
          filteredRows.length
            ? filteredRows
                .map((r) => {
                  const canCancel = r.status === "active";
                  return `<tr>
                    <td>${escapeHtml(r.book?.title || "—")}</td>
                    <td>${statusBadge(r)}</td>
                    <td>${pickupDateLabel(r)}</td>
                    <td>${escapeHtml(placeLabel(r))}</td>
                    <td class="row-actions">${
                      canCancel ? `<button type="button" class="ghost" data-cancel-reservation="${r.id}">Отменить</button>` : ""
                    }</td>
                  </tr>`;
                })
                .join("")
            : `<tr><td colspan="5" class="muted">Нет записей по выбранным фильтрам.</td></tr>`
        }
      </tbody>
    </table>`;

  $("#reservations-list").querySelectorAll("[data-my-res-filter]").forEach((inp) => {
    inp.onchange = () => {
      const key = inp.dataset.myResFilter;
      if (key && state.myReservationFilters[key] !== undefined) {
        state.myReservationFilters[key] = inp.checked;
        renderMyReservations();
      }
    };
  });

  $("#reservations-list").querySelectorAll("[data-cancel-reservation]").forEach((btn) => {
    btn.onclick = async () => {
      try {
        await api(`/reservations/${btn.dataset.cancelReservation}/cancel`, { method: "POST", body: JSON.stringify({}) });
      } catch (e) {
        alert((e && e.message) || String(e));
        return;
      }
      await renderMyReservations();
      if (state.section === "books") await renderBooks();
    };
  });
}

async function bootAfterAuth() {
  if (state.user && state.user.role === "reader") state.section = "books";
  renderNav();
  renderAuthBar();
  showSection(state.section);
  await refreshSection(state.section);
}

$("#modal").addEventListener("click", (e) => {
  if (e.target.dataset.close) closeModal();
});

document.addEventListener("submit", async (e) => {
  if (e.target.id === "form-login") {
    e.preventDefault();
    try {
      const fd = new FormData(e.target);
      const body = Object.fromEntries(fd.entries());
      const data = await api("/auth/login", { method: "POST", body: JSON.stringify(body) });
      state.token = data.token;
      state.user = data.user;
      localStorage.setItem("token", state.token);
      closeModal();
      await bootAfterAuth();
    } catch (err) {
      alert(err.message || String(err));
    }
  }
  if (e.target.id === "form-register") {
    e.preventDefault();
    try {
      const fd = new FormData(e.target);
      const body = Object.fromEntries(fd.entries());
      if (fioHasDigits(body.last_name) || fioHasDigits(body.first_name) || fioHasDigits(body.middle_name || "")) {
        alert("ФИО не должно содержать цифры");
        return;
      }
      if (!body.middle_name || !String(body.middle_name).trim()) delete body.middle_name;
      const data = await api("/auth/register", { method: "POST", body: JSON.stringify(body) });
      state.token = data.token;
      state.user = data.user;
      localStorage.setItem("token", state.token);
      closeModal();
      await bootAfterAuth();
    } catch (err) {
      alert(err.message || String(err));
    }
  }
});

$("#book-search-btn").onclick = () => refreshSection("books");
$("#author-search-btn").onclick = () => refreshSection("authors");
$("#reader-search-btn").onclick = () => refreshSection("readers");
document.addEventListener("DOMContentLoaded", async () => {
  await loadMe();
  if (state.user && state.user.role === "reader") state.section = "books";
  renderNav();
  renderAuthBar();
  syncBodyRole();
  showSection(state.section);
  try {
    await refreshSection(state.section);
  } catch (e) {
    console.error(e);
  }
});
