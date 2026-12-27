#!/usr/bin/env node
// Buy List — a household shopping list. Zero dependencies, one JSON file.
import { createServer } from "node:http";
import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { join } from "node:path";

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR || "/data";
const DATA_FILE = join(DATA_DIR, "items.json");
const API_KEY = process.env.API_KEY || "";

let items = [];
let writeChain = Promise.resolve();

async function load() {
  try {
    const raw = await readFile(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw);
    items = Array.isArray(parsed) ? parsed : [];
  } catch {
    items = [];
  }
}

function save() {
  // Serialise writes and write atomically so a crash can never truncate the list.
  writeChain = writeChain.then(async () => {
    await mkdir(DATA_DIR, { recursive: true });
    const tmp = DATA_FILE + ".tmp";
    await writeFile(tmp, JSON.stringify(items, null, 1));
    await rename(tmp, DATA_FILE);
  });
  return writeChain;
}

function keyOk(req) {
  if (!API_KEY) return false;
  const h = req.headers.authorization || "";
  const given = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  const a = Buffer.from(given);
  const b = Buffer.from(API_KEY);
  return a.length === b.length && timingSafeEqual(a, b);
}

const clean = (v, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        req.destroy();
        resolve(null);
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        // HTML form post
        const params = new URLSearchParams(text);
        resolve(Object.fromEntries(params));
      }
    });
    req.on("error", () => resolve(null));
  });
}

function addItem({ name, note, qty, addedBy }) {
  const item = {
    id: randomUUID(),
    name: clean(name, 120),
    note: clean(note, 200),
    qty: clean(qty, 40),
    addedBy: clean(addedBy, 40) || "someone",
    createdAt: new Date().toISOString(),
    boughtAt: null,
    boughtBy: null,
  };
  items.push(item);
  return item;
}

const esc = (s) =>
  String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function timeAgo(iso) {
  const ms = Date.now() - new Date(iso).getTime();
  const m = Math.round(ms / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h > 1 ? "s" : ""} ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

function renderList() {
  const open = items.filter((i) => !i.boughtAt).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const done = items.filter((i) => i.boughtAt).sort((a, b) => b.boughtAt.localeCompare(a.boughtAt)).slice(0, 12);

  const card = (i, isDone) => `
      <li class="item${isDone ? " done" : ""}" data-id="${esc(i.id)}">
        <form method="post" action="/toggle" class="toggle-form">
          <input type="hidden" name="id" value="${esc(i.id)}">
          <button type="submit" class="check" aria-label="${isDone ? "Put back on the list" : "Mark as bought"}: ${esc(i.name)}">
            <span class="tick" aria-hidden="true">${isDone ? "&#10003;" : ""}</span>
          </button>
        </form>
        <div class="body">
          <p class="name">${esc(i.name)}${i.qty ? ` <span class="qty">${esc(i.qty)}</span>` : ""}</p>
          ${i.note ? `<p class="note">${esc(i.note)}</p>` : ""}
          <p class="meta">${isDone ? `bought ${esc(timeAgo(i.boughtAt))}` : `added ${esc(timeAgo(i.createdAt))} by ${esc(i.addedBy)}`}</p>
        </div>
      </li>`;

  const openHtml = open.length
    ? `<ul class="list">${open.map((i) => card(i, false)).join("")}</ul>`
    : `<p class="empty">Nothing to buy right now.</p>`;

  const doneHtml = done.length
    ? `<h2 class="section">Already bought</h2><ul class="list">${done.map((i) => card(i, true)).join("")}</ul>`
    : "";

  return `
    <p class="count" aria-live="polite">${open.length === 0 ? "List is clear" : open.length === 1 ? "1 thing to buy" : `${open.length} things to buy`}</p>
    ${openHtml}
    ${doneHtml}`;
}

function page() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#F6F1E7">
<title>What to buy</title>
<style>
  :root {
    --bg: #F6F1E7;
    --surface: #FFFCF5;
    --ink: #241F18;
    --muted: #6B6355;
    --line: #E3DACA;
    --accent: #B45309;
    --accent-ink: #FFFFFF;
    --ok: #3F6B45;
    --shadow: 0 1px 2px rgba(36, 31, 24, .06), 0 8px 24px rgba(36, 31, 24, .05);
  }
  * { box-sizing: border-box; }
  html { -webkit-text-size-adjust: 100%; }
  body {
    margin: 0; background: var(--bg); color: var(--ink);
    font: 20px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    padding: 0 0 64px;
  }
  .wrap { max-width: 680px; margin: 0 auto; padding: 28px 20px 0; }
  header.top { padding: 8px 0 20px; }
  h1 { font-size: 34px; line-height: 1.15; margin: 0 0 6px; letter-spacing: -0.01em; }
  .sub { color: #5E5648; font-size: 18px; margin: 0; }
  form.add {
    display: flex; gap: 12px; margin: 8px 0 26px; flex-wrap: wrap; align-items: flex-end;
  }
  .field-group { flex: 1 1 320px; display: flex; flex-direction: column; }
  form.add input[type=text] {
    width: 100%; min-height: 64px; font-size: 22px; padding: 0 18px;
    border: 2px solid var(--line); border-radius: 14px; background: var(--surface); color: var(--ink);
  }
  form.add input[type=text]::placeholder { color: #9A9182; }
  form.add input[type=text]:focus { border-color: var(--accent); outline: 3px solid rgba(180, 83, 9, .18); outline-offset: 1px; }
  button.primary {
    min-height: 64px; padding: 0 28px; font-size: 21px; font-weight: 600; border-radius: 14px;
    border: none; background: var(--accent); color: var(--accent-ink); cursor: pointer; flex: 1 0 120px;
  }
  button.primary:hover { background: #9A4707; }
  button.primary:focus-visible, .check:focus-visible, button.link:focus-visible { outline: 3px solid rgba(180, 83, 9, .45); outline-offset: 2px; }
  .count { font-size: 17px; text-transform: uppercase; letter-spacing: .07em; color: #5E5648; margin: 0 0 12px; font-weight: 600; }
  .field-label { display: block; font-size: 18px; color: #5E5648; margin: 0 0 8px; font-weight: 600; }
  ul.list { list-style: none; margin: 0; padding: 0; }
  li.item {
    display: flex; gap: 16px; align-items: flex-start;
    background: var(--surface); border: 1px solid var(--line); border-radius: 16px;
    padding: 18px; margin-bottom: 12px; box-shadow: var(--shadow);
  }
  li.item.done { background: #FAF7F0; box-shadow: none; }
  .toggle-form { margin: 0; }
  .check {
    width: 64px; height: 64px; border-radius: 16px; border: 3px solid #B7AA90; background: var(--surface);
    display: grid; place-items: center; cursor: pointer; flex: 0 0 auto; padding: 0;
  }
  .check:hover { border-color: var(--accent); }
  .tick { font-size: 30px; line-height: 1; color: var(--ok); font-weight: 700; }
  li.item.done .check { border-color: var(--ok); background: #EDF3EC; }
  .body { min-width: 0; flex: 1 1 auto; }
  p.name { margin: 2px 0 0; font-size: 26px; line-height: 1.3; font-weight: 600; overflow-wrap: anywhere; }
  li.item.done p.name { color: #8A8172; text-decoration: line-through; text-decoration-thickness: 2px; }
  .qty { font-size: 18px; font-weight: 500; color: var(--muted); }
  p.note { margin: 4px 0 0; font-size: 18px; color: var(--muted); overflow-wrap: anywhere; }
  p.meta { margin: 8px 0 0; font-size: 17px; color: #6B6355; }
  p.empty { background: var(--surface); border: 1px dashed var(--line); border-radius: 16px; padding: 28px; text-align: center; color: var(--muted); margin: 0; }
  h2.section { font-size: 17px; text-transform: uppercase; letter-spacing: .07em; color: #5E5648; margin: 34px 0 12px; font-weight: 600; }
  footer { margin-top: 40px; color: #6B6355; font-size: 17px; }
  @media (prefers-reduced-motion: no-preference) {
    li.item { transition: border-color .16s ease, background .16s ease; }
  }
</style>
</head>
<body>
  <div class="wrap">
    <header class="top">
      <h1>What to buy</h1>
      <p class="sub">One list for the whole house. Tick something off when it is bought.</p>
    </header>

    <form class="add" method="post" action="/add" aria-label="Add something to buy">
      <div class="field-group">
        <label class="field-label" for="new-item">Add something to the list</label>
        <input type="text" name="name" id="new-item" placeholder="Type what you need..." autocomplete="off" enterkeyhint="done" maxlength="120" required>
      </div>
      <button class="primary" type="submit">Add</button>
    </form>

    <main id="list">${renderList()}</main>

    <footer>
      <p>Anyone in the house can add or tick off. The list updates by itself, no need to refresh.</p>
    </footer>
  </div>

<script>
  // Progressive enhancement: the page works with plain form posts, this keeps it quiet and live.
  async function refresh() {
    try {
      const r = await fetch("/api/items", { headers: { accept: "application/json" } });
      if (!r.ok) return;
      const data = await r.json();
      const open = data.items.filter(i => !i.boughtAt).length;
      const label = open === 0 ? "List is clear" : open === 1 ? "1 thing to buy" : open + " things to buy";
      const current = document.querySelector(".count");
      if (current && current.textContent.trim() !== label) {
        location.reload();
      }
    } catch {}
  }
  // Tapping anywhere on a card ticks it off — the button still works with JS off.
  document.addEventListener("click", (e) => {
    const li = e.target.closest("li.item");
    if (!li || e.target.closest("button")) return;
    const form = li.querySelector("form.toggle-form");
    if (form) form.submit();
  });
  setInterval(refresh, 8000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
</script>
</body>
</html>`;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const path = url.pathname;
  const send = (code, body, type = "text/html; charset=utf-8", extra = {}) => {
    res.writeHead(code, { "content-type": type, "cache-control": "no-store", ...extra });
    res.end(body);
  };

  if (path === "/healthz") return send(200, "ok", "text/plain; charset=utf-8");

  if (req.method === "GET" && path === "/") return send(200, page());

  if (req.method === "GET" && path === "/api/items") {
    const wantBought = url.searchParams.get("bought");
    let out = items;
    if (wantBought === "0") out = items.filter((i) => !i.boughtAt);
    if (wantBought === "1") out = items.filter((i) => i.boughtAt);
    return send(200, JSON.stringify({ items: out }), "application/json; charset=utf-8");
  }

  if (req.method === "POST" && path === "/api/items") {
    if (!keyOk(req)) return send(401, JSON.stringify({ error: "unauthorized" }), "application/json; charset=utf-8");
    const body = await readBody(req);
    if (!body) return send(400, JSON.stringify({ error: "bad body" }), "application/json; charset=utf-8");

    if (Array.isArray(body.items)) {
      const created = body.items
        .map((x) => (typeof x === "string" ? addItem({ name: x }) : addItem(x || {})))
        .filter((i) => i.name);
      await save();
      return send(201, JSON.stringify({ created }), "application/json; charset=utf-8");
    }

    const item = addItem(body);
    if (!item.name) return send(400, JSON.stringify({ error: "name is required" }), "application/json; charset=utf-8");
    await save();
    return send(201, JSON.stringify({ item }), "application/json; charset=utf-8");
  }

  const one = path.match(/^\/api\/items\/([0-9a-f-]{36})$/i);
  if (one && req.method === "PATCH") {
    if (!keyOk(req)) return send(401, JSON.stringify({ error: "unauthorized" }), "application/json; charset=utf-8");
    const item = items.find((i) => i.id === one[1]);
    if (!item) return send(404, JSON.stringify({ error: "not found" }), "application/json; charset=utf-8");
    const body = (await readBody(req)) || {};
    if (typeof body.name === "string" && body.name.trim()) item.name = clean(body.name, 120);
    if (typeof body.note === "string") item.note = clean(body.note, 200);
    if (typeof body.qty === "string") item.qty = clean(body.qty, 40);
    if (typeof body.bought === "boolean") {
      item.boughtAt = body.bought ? new Date().toISOString() : null;
      item.boughtBy = body.bought ? clean(body.by, 40) || "someone" : null;
    }
    await save();
    return send(200, JSON.stringify({ item }), "application/json; charset=utf-8");
  }

  if (one && req.method === "DELETE") {
    if (!keyOk(req)) return send(401, JSON.stringify({ error: "unauthorized" }), "application/json; charset=utf-8");
    const before = items.length;
    items = items.filter((i) => i.id !== one[1]);
    if (items.length === before) return send(404, JSON.stringify({ error: "not found" }), "application/json; charset=utf-8");
    await save();
    return send(204, "");
  }

  if (req.method === "POST" && path === "/add") {
    const body = (await readBody(req)) || {};
    const item = addItem({ name: body.name, note: body.note, qty: body.qty, addedBy: body.addedBy });
    if (item.name) await save();
    return send(303, "", "text/plain; charset=utf-8", { location: "/" });
  }

  if (req.method === "POST" && path === "/toggle") {
    const body = (await readBody(req)) || {};
    const item = items.find((i) => i.id === body.id);
    if (item) {
      item.boughtAt = item.boughtAt ? null : new Date().toISOString();
      item.boughtBy = item.boughtAt ? "the house" : null;
      await save();
    }
    return send(303, "", "text/plain; charset=utf-8", { location: "/" });
  }

  return send(404, "Not found", "text/plain; charset=utf-8");
});

await load();
server.listen(PORT, "0.0.0.0", () => {
  console.log(`buy-list listening on ${PORT}, ${items.length} item(s) loaded`);
});
