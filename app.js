const BASE = "https://fukuno.jig.jp/";
const CHUNK = 60;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = (s) => String(s).normalize("NFKC").toLowerCase();
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const state = { q: "", year: "", sort: "new", view: "grid" };
let posts = [];
let results = [];
let shown = 0;
let lastMonth = "";

// ---------- URL state ----------
const readURL = () => {
  const p = new URLSearchParams(location.search);
  state.q = p.get("q") || "";
  state.year = p.get("y") || "";
  state.sort = p.get("sort") === "old" ? "old" : "new";
  state.view = p.get("view") === "list" ? "list" : "grid";
};
const writeURL = () => {
  const p = new URLSearchParams();
  if (state.q) p.set("q", state.q);
  if (state.year) p.set("y", state.year);
  if (state.sort !== "new") p.set("sort", state.sort);
  if (state.view !== "grid") p.set("view", state.view);
  const s = p.toString();
  history.replaceState(null, "", s ? "?" + s : location.pathname);
};

// ---------- search ----------
const parseQuery = (q) => {
  const inc = [], exc = [], tags = [], extags = [];
  for (const raw of norm(q).split(/\s+/).filter(Boolean)) {
    if (raw.startsWith("-#") && raw.length > 2) extags.push(raw.slice(2));
    else if (raw.startsWith("#") && raw.length > 1) tags.push(raw.slice(1));
    else if (raw.startsWith("-") && raw.length > 1) exc.push(raw.slice(1));
    else inc.push(raw);
  }
  return { inc, exc, tags, extags };
};

const search = () => {
  const { inc, exc, tags, extags } = parseQuery(state.q);
  const r = posts.filter((p) =>
    (!state.year || p.date.startsWith(state.year)) &&
    tags.every((t) => p._tags.includes(t)) &&
    !extags.some((t) => p._tags.includes(t)) &&
    inc.every((w) => p._hay.includes(w)) &&
    !exc.some((w) => p._hay.includes(w))
  );
  if (state.sort === "old") r.reverse();
  return { r, words: [...inc, ...tags] };
};

// ---------- highlight / snippet ----------
let hlRe = null;
const hl = (s) => {
  const e = esc(s);
  return hlRe ? e.replace(hlRe, (m) => `<mark>${m}</mark>`) : e;
};
const snippet = (p, words) => {
  const t = p.text.replace(/\n+/g, " ");
  if (words.length) {
    const nt = norm(t);
    for (const w of words) {
      const i = nt.indexOf(w);
      if (i >= 0) {
        const s = Math.max(0, i - 40);
        return (s > 0 ? "…" : "") + t.slice(s, s + 160);
      }
    }
  }
  return t.slice(0, 160);
};

// ---------- render ----------
const card = (p, words) => {
  const imgs = p.imgs || (p.img ? [p.img] : []);
  const thumb = imgs.length
    ? `<div class="thumb"><img src="${esc(imgs[0])}" data-alt="${esc(imgs.slice(1).join(" "))}" crossorigin="anonymous" alt="" loading="lazy" decoding="async"></div>`
    : `<div class="thumb">一日一創</div>`;
  const tags = p.tags.slice(0, 5).map((t) => `<span class="tag" data-tag="${esc(t)}">#${hl(t)}</span>`).join("");
  return `<a class="post" href="${BASE}${p.id}" target="_blank" rel="noopener">
    ${thumb}
    <div class="body">
      <div class="meta"><time>${p.date}</time><span>#${p.id}</span></div>
      <h2>${hl(p.title)}</h2>
      <p class="snip">${hl(snippet(p, words))}</p>
      <div class="ptags">${tags}</div>
    </div>
  </a>`;
};

let curWords = [];
const renderMore = () => {
  if (shown >= results.length) return;
  const list = $("list");
  const html = [];
  const end = Math.min(results.length, shown + CHUNK);
  for (let i = shown; i < end; i++) {
    const p = results[i];
    const m = p.date.slice(0, 7);
    if (m !== lastMonth) {
      lastMonth = m;
      html.push(`<div class="month">${m.replace("-", "年")}月<small>${monthCount.get(m) || 0}件</small></div>`);
    }
    html.push(card(p, curWords));
  }
  shown = end;
  list.insertAdjacentHTML("beforeend", html.join(""));
};

let monthCount = new Map();
const render = () => {
  writeURL();
  const { r, words } = search();
  results = r;
  curWords = words;
  hlRe = words.length ? new RegExp(words.map((w) => escRe(esc(w))).sort((a, b) => b.length - a.length).join("|"), "gi") : null;
  monthCount = new Map();
  for (const p of r) {
    const m = p.date.slice(0, 7);
    monthCount.set(m, (monthCount.get(m) || 0) + 1);
  }
  shown = 0;
  lastMonth = "";
  const list = $("list");
  list.className = state.view;
  list.innerHTML = "";
  renderMore();
  renderStatus();
  renderYears();
  renderTags();
};

const renderStatus = () => {
  const filtered = state.q || state.year;
  const total = posts.length;
  let s = filtered
    ? `<b>${results.length.toLocaleString()}</b> 件 / 全 ${total.toLocaleString()} 記事`
    : `全 <b>${total.toLocaleString()}</b> 記事（${posts.at(-1)?.date} 〜 ${posts[0]?.date}）`;
  if (state.year) s += `・${state.year}年`;
  if (filtered) s += `<button id="clear">条件をクリア</button>`;
  $("status").innerHTML = s;
  $("clear")?.addEventListener("click", () => {
    state.q = ""; state.year = ""; $("q").value = ""; render();
  });
};

const renderYears = () => {
  const all = new Map(), hit = new Map();
  for (const p of posts) { const y = p.date.slice(0, 4); all.set(y, (all.get(y) || 0) + 1); }
  // year filter を除いた条件でのヒット数
  const keepYear = state.year;
  state.year = "";
  const { r } = search();
  state.year = keepYear;
  for (const p of r) { const y = p.date.slice(0, 4); hit.set(y, (hit.get(y) || 0) + 1); }
  const max = Math.max(...all.values());
  const years = [...all.keys()].sort();
  $("years").innerHTML = years.map((y) => {
    const a = all.get(y), h = hit.get(y) || 0;
    return `<button class="year${state.year === y ? " on" : ""}" data-year="${y}" title="${y}年: ${h}/${a}件">
      <span class="n">${h}</span>
      <div class="bar" style="height:${(a / max) * 56}px"><i style="height:${(h / max) * 56}px;margin-top:${((a - h) / max) * 56}px"></i></div>
      <span>${y}</span></button>`;
  }).join("");
};

const renderTags = () => {
  const cnt = new Map();
  for (const p of results) for (const t of p.tags) cnt.set(t, (cnt.get(t) || 0) + 1);
  const { tags } = parseQuery(state.q);
  const top = [...cnt].filter(([t]) => !tags.includes(norm(t))).sort((a, b) => b[1] - a[1]).slice(0, 36);
  const on = tags.map((t) => `<span class="tag on" data-tag="${esc(t)}">#${esc(t)} ✕</span>`);
  $("tags").innerHTML = on.join("") + top.map(([t, n]) => `<span class="tag" data-tag="${esc(t)}">#${esc(t)}<small>${n}</small></span>`).join("");
};

// ---------- interactions ----------
const toggleTag = (t) => {
  const key = "#" + norm(t);
  // タグは単一選択: 選んだタグだけに切り替え（選択中のタグなら解除）。通常の検索語は残す
  const parts = state.q.split(/\s+/).filter(Boolean);
  const selected = parts.some((x) => norm(x) === key);
  const words = parts.filter((x) => !(x.startsWith("#") && x.length > 1));
  if (!selected) words.push("#" + t);
  state.q = words.join(" ");
  $("q").value = state.q;
  render();
  window.scrollTo({ top: 0 });
};

const bind = () => {
  let timer;
  $("q").addEventListener("input", (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.q = e.target.value.trim(); render(); }, 150);
  });
  $("sort").addEventListener("change", (e) => { state.sort = e.target.value; render(); });
  const setView = (v) => {
    state.view = v;
    $("v-grid").classList.toggle("on", v === "grid");
    $("v-list").classList.toggle("on", v === "list");
    $("list").className = v;
    writeURL();
  };
  $("v-grid").addEventListener("click", () => setView("grid"));
  $("v-list").addEventListener("click", () => setView("list"));
  $("random").addEventListener("click", () => {
    const pool = results.length ? results : posts;
    const p = pool[Math.floor(Math.random() * pool.length)];
    if (p) window.open(BASE + p.id, "_blank", "noopener");
  });
  $("years").addEventListener("click", (e) => {
    const b = e.target.closest(".year");
    if (!b) return;
    state.year = state.year === b.dataset.year ? "" : b.dataset.year;
    render();
  });
  document.addEventListener("click", (e) => {
    const t = e.target.closest(".tag[data-tag]");
    if (!t) return;
    e.preventDefault();
    toggleTag(t.dataset.tag);
  });
  // 画像読み込み失敗時: CORS なしで再試行 → 次の候補 → 「一日一創」表示
  // (crossorigin は COEP 環境用。CORS 非対応サーバーの画像は非 COEP 環境でのみ表示)
  document.addEventListener("error", (e) => {
    const img = e.target;
    if (img.tagName !== "IMG" || !img.closest(".thumb")) return;
    const alt = (img.dataset.alt || "").split(" ").filter(Boolean);
    if (img.crossOrigin !== null) {
      img.removeAttribute("crossorigin");
      img.src = img.src;
    } else if (alt.length) {
      img.dataset.alt = alt.slice(1).join(" ");
      img.crossOrigin = "anonymous";
      img.src = alt[0];
    } else {
      const t = img.parentNode;
      img.remove();
      t.textContent = "一日一創";
    }
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement !== $("q")) { e.preventDefault(); $("q").focus(); }
  });
  new IntersectionObserver((es) => { if (es[0].isIntersecting) renderMore(); }, { rootMargin: "1200px" })
    .observe($("sentinel"));
  setView(state.view);
  $("sort").value = state.sort;
  $("q").value = state.q;
};

// ---------- main ----------
const main = async () => {
  readURL();
  try {
    const res = await fetch("data/ced.json");
    posts = await res.json();
  } catch (e) {
    $("status").textContent = "データの読み込みに失敗しました: " + e.message;
    return;
  }
  for (const p of posts) {
    p._tags = p.tags.map(norm);
    p._hay = norm(p.title + "\n" + p.tags.map((t) => "#" + t).join(" ") + "\n" + p.text);
  }
  posts.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  bind();
  render();
};
main();
