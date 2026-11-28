// 一日一創 (fukuno.jig.jp) の記事データを rensa (CBOR) から取得して data/ced.json を更新する
// usage: node tools/fetch.js [--all]
import fs from "node:fs";

const OUT = new URL("../data/ced.json", import.meta.url);
const BASE = "https://fukuno.jig.jp/";
const CONCURRENCY = 6;

// --- minimal CBOR decoder ---
const decodeCBOR = (buf) => {
  let p = 0;
  const td = new TextDecoder();
  const readLen = (ai) => {
    if (ai < 24) return ai;
    if (ai === 24) return buf[p++];
    if (ai === 25) { const v = (buf[p] << 8) | buf[p + 1]; p += 2; return v; }
    if (ai === 26) { const v = new DataView(buf.buffer, buf.byteOffset + p, 4).getUint32(0); p += 4; return v; }
    if (ai === 27) { const v = Number(new DataView(buf.buffer, buf.byteOffset + p, 8).getBigUint64(0)); p += 8; return v; }
    if (ai === 31) return -1;
    throw new Error("bad cbor len " + ai);
  };
  const item = () => {
    if (p >= buf.length) throw new Error("cbor overrun");
    const b = buf[p++];
    const mt = b >> 5, ai = b & 31;
    if (mt === 7) {
      if (ai === 20) return false;
      if (ai === 21) return true;
      if (ai === 22 || ai === 23) return null;
      if (ai === 25) { p += 2; return 0; }
      if (ai === 26) { const v = new DataView(buf.buffer, buf.byteOffset + p, 4).getFloat32(0); p += 4; return v; }
      if (ai === 27) { const v = new DataView(buf.buffer, buf.byteOffset + p, 8).getFloat64(0); p += 8; return v; }
      if (ai === 31) return Symbol.for("break");
      return undefined;
    }
    const len = readLen(ai);
    if (len > buf.length - p && (mt >= 2 && mt <= 5)) throw new Error("cbor length overrun");
    switch (mt) {
      case 0: return len;
      case 1: return -1 - len;
      case 2: case 3: {
        if (len < 0) { // indefinite
          const parts = [];
          for (;;) { const x = item(); if (x === Symbol.for("break")) break; parts.push(x); }
          return mt === 3 ? parts.join("") : parts;
        }
        const s = buf.subarray(p, p + len); p += len;
        return mt === 3 ? td.decode(s) : s;
      }
      case 4: {
        const a = [];
        if (len < 0) { for (;;) { const x = item(); if (x === Symbol.for("break")) break; a.push(x); } }
        else for (let i = 0; i < len; i++) a.push(item());
        return a;
      }
      case 5: {
        const o = {};
        const n = len < 0 ? Infinity : len;
        for (let i = 0; i < n; i++) {
          const k = item(); if (k === Symbol.for("break")) break;
          o[k] = item();
        }
        return o;
      }
      case 6: return item(); // tag: ignore
    }
  };
  return item();
};

// rensa: [[version, nonce, pubkey, signature, payload(CBOR bytes)]]
const findPost = (v) => {
  if (v instanceof Uint8Array) {
    if (v.length < 100) return null;
    try { return findPost(decodeCBOR(v)); } catch { return null; }
  }
  if (Array.isArray(v)) { for (const x of v) { const r = findPost(x); if (r) return r; } return null; }
  if (v && typeof v === "object") {
    if ("title" in v && "date" in v) return v;
    for (const x of Object.values(v)) { const r = findPost(x); if (r) return r; }
  }
  return null;
};

const htmlToText = (html) => html
  .replace(/<script[\s\S]*?<\/script>/gi, "")
  .replace(/<style[\s\S]*?<\/style>/gi, "")
  .replace(/<br\s*\/?>|<\/p>|<p>/gi, "\n")
  .replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
  .replace(/[ \t]+/g, " ")
  .replace(/\s*\n\s*/g, "\n")
  .trim();

// アクセストークンらしき文字列を伏せ字に (GitHub push protection 対策)
const redact = (s) => s
  .replace(/\b([psr]k)\.eyJ[\w-]+\.[\w-]+/g, "$1.***")
  .replace(/\b(ghp|gho|ghs|github_pat|xox[abpr])_?[A-Za-z0-9_-]{20,}/g, "$1_***")
  .replace(/\bAKIA[0-9A-Z]{16}\b/g, "AKIA***")
  .replace(/\bAIza[0-9A-Za-z_-]{35}\b/g, "AIza***");

// 本文中の画像URL候補（絶対URL化、元ブログでも404の img-service は後回し）
const imgCandidates = (id, main, html) => {
  const list = [];
  if (main) list.push(main);
  for (const m of html.matchAll(/<img[^>]+?src=["']?([^"'\s>]+)/gi)) list.push(m[1]);
  const abs = [];
  for (const u of list) {
    try {
      let a = new URL(u.replace(/&amp;/g, "&"), BASE + id).href;
      if (!/^https?:/.test(a)) continue;
      a = a.replace(/^http:\/\/(fukuno\.jig\.jp|img\.fukuno\.com|img\.sabae\.cc)\//, "https://$1/");
      if (!abs.includes(a)) abs.push(a);
    } catch { /* ignore */ }
  }
  const dead = (u) => /\/img-service\//.test(u);
  return [...abs.filter((u) => !dead(u)), ...abs.filter(dead)].slice(0, 4);
};

const fetchPost = async (id) => {
  const url = `${BASE}rensa/${Math.floor(id / 100)}/${id}.rensa`;
  for (let retry = 0; retry < 3; retry++) {
    try {
      const res = await fetch(url);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(res.status);
      const buf = new Uint8Array(await res.arrayBuffer());
      const d = findPost(decodeCBOR(buf));
      if (!d) return null;
      const body = d.body || "";
      return {
        id,
        date: String(d.date || "").slice(0, 10),
        title: redact(d.title || ""),
        tags: String(d.tags || "").split(/\s+/).filter(Boolean).map((t) => t.replace(/^#/, "")),
        imgs: imgCandidates(id, d.img, body),
        text: redact(htmlToText(body)),
      };
    } catch (e) {
      if (retry === 2) { console.error("fail", id, e.message); return undefined; }
      await new Promise((r) => setTimeout(r, 1000 * (retry + 1)));
    }
  }
};

const latestId = async () => {
  const rss = await (await fetch(BASE + "rss.xml")).text();
  const ids = [...rss.matchAll(/<guid>https:\/\/fukuno\.jig\.jp\/(\d+)<\/guid>/g)].map((m) => +m[1]);
  // 日付形式 (例: /20200118) の guid が混じるので、通常の連番IDのみ対象
  return Math.max(...ids.filter((id) => id < 1000000));
};

const main = async () => {
  const all = process.argv.includes("--all");
  const existing = !all && fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : [];
  const map = new Map(existing.map((p) => [p.id, p]));
  const maxKnown = existing.reduce((m, p) => Math.max(m, p.id), 0);
  const latest = await latestId();
  // 既存分の最新10件も再取得（直後の修正を反映）
  const from = all ? 1 : Math.max(1, maxKnown - 10);
  const ids = [];
  for (let i = from; i <= latest; i++) ids.push(i);
  console.log(`fetch ${from}..${latest} (${ids.length})`);
  let done = 0, next = 0;
  const worker = async () => {
    while (next < ids.length) {
      const id = ids[next++];
      const p = await fetchPost(id);
      if (p) map.set(id, p);
      else if (p === null) map.delete(id);
      if (++done % 200 === 0) console.log(done);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  const list = [...map.values()].sort((a, b) => b.id - a.id);
  fs.writeFileSync(OUT, JSON.stringify(list));
  console.log(`saved ${list.length} posts`);
};
if (!process.env.NO_MAIN) main();
export { fetchPost };
