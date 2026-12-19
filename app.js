import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

// ---------- data stores ----------
// Both stores expose the same async API: list, add, update, remove, removeDone.

async function createSupabaseStore() {
  const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
  const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  const table = () => db.from("todos");
  const check = ({ data, error }) => {
    if (error) throw new Error(error.message);
    return data;
  };
  return {
    label: "Saved to Supabase",
    list: async () => check(await table().select("*").order("created_at", { ascending: true })),
    add: async (title) => check(await table().insert({ title }).select().single()),
    update: async (id, patch) => check(await table().update(patch).eq("id", id).select().single()),
    remove: async (id) => check(await table().delete().eq("id", id)),
    removeDone: async () => check(await table().delete().eq("is_done", true)),
  };
}

function createLocalStore() {
  const KEY = "todos.local";
  const read = () => JSON.parse(localStorage.getItem(KEY) || "[]");
  const write = (rows) => localStorage.setItem(KEY, JSON.stringify(rows));
  return {
    label: "Local mode: saved in this browser only",
    list: async () => read(),
    add: async (title) => {
      const rows = read();
      const row = { id: Date.now(), title, is_done: false, created_at: new Date().toISOString() };
      write([...rows, row]);
      return row;
    },
    update: async (id, patch) => {
      const rows = read().map((r) => (r.id === id ? { ...r, ...patch } : r));
      write(rows);
      return rows.find((r) => r.id === id);
    },
    remove: async (id) => write(read().filter((r) => r.id !== id)),
    removeDone: async () => write(read().filter((r) => !r.is_done)),
  };
}

// ---------- UI ----------
const $ = (sel) => document.querySelector(sel);
const form = $("#add-form");
const input = $("#new-title");
const listEl = $("#list");
const emptyEl = $("#empty");
const countEl = $("#count");
const errorEl = $("#error");
const modeEl = $("#mode");

let store;
let todos = [];
let filter = "all";

function showError(err) {
  errorEl.textContent = err ? `Something went wrong: ${err.message || err}` : "";
  errorEl.hidden = !err;
}

async function run(action) {
  try {
    showError(null);
    await action();
  } catch (err) {
    console.error(err);
    showError(err);
  }
}

function render() {
  const visible = todos.filter((t) =>
    filter === "active" ? !t.is_done : filter === "done" ? t.is_done : true
  );

  listEl.replaceChildren(...visible.map(renderItem));
  emptyEl.hidden = visible.length > 0;
  emptyEl.textContent = todos.length === 0 ? "Nothing here yet." : "No to-dos match this filter.";

  const left = todos.filter((t) => !t.is_done).length;
  countEl.textContent = `${left} ${left === 1 ? "item" : "items"} left`;
  // visibility (not display) so the filter buttons don't shift when it appears
  $("#clear-done").style.visibility = todos.some((t) => t.is_done) ? "visible" : "hidden";
}

function renderItem(todo) {
  const li = document.createElement("li");
  li.className = "item" + (todo.is_done ? " done" : "");

  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = todo.is_done;
  box.setAttribute("aria-label", `Mark "${todo.title}" as ${todo.is_done ? "not done" : "done"}`);
  box.addEventListener("change", () =>
    run(async () => {
      const updated = await store.update(todo.id, { is_done: box.checked });
      replaceTodo(updated);
    })
  );

  const title = document.createElement("span");
  title.className = "title";
  title.textContent = todo.title;
  title.title = "Double-click to edit";
  title.addEventListener("dblclick", () => startEdit(title, todo));

  const del = document.createElement("button");
  del.type = "button";
  del.className = "delete";
  del.textContent = "×";
  del.setAttribute("aria-label", `Delete "${todo.title}"`);
  del.addEventListener("click", () =>
    run(async () => {
      await store.remove(todo.id);
      todos = todos.filter((t) => t.id !== todo.id);
      render();
    })
  );

  li.append(box, title, del);
  return li;
}

function startEdit(el, todo) {
  el.contentEditable = "true";
  el.focus();
  document.getSelection().selectAllChildren(el);

  let finished = false;
  const finish = (save) => {
    if (finished) return;
    finished = true;
    el.contentEditable = "false";
    const next = el.textContent.trim();
    if (!save || !next || next === todo.title) {
      el.textContent = todo.title;
      return;
    }
    run(async () => replaceTodo(await store.update(todo.id, { title: next })));
  };

  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); finish(true); }
    if (e.key === "Escape") { e.preventDefault(); finish(false); }
  });
  el.addEventListener("blur", () => finish(true), { once: true });
}

function replaceTodo(updated) {
  todos = todos.map((t) => (t.id === updated.id ? updated : t));
  render();
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const title = input.value.trim();
  if (!title) return;
  const button = form.querySelector("button");
  button.disabled = true;
  run(async () => {
    const row = await store.add(title);
    todos.push(row);
    input.value = "";
    render();
  }).finally(() => {
    button.disabled = false;
    input.focus();
  });
});

document.querySelectorAll("[data-filter]").forEach((btn) =>
  btn.addEventListener("click", () => {
    filter = btn.dataset.filter;
    document.querySelectorAll("[data-filter]").forEach((b) =>
      b.setAttribute("aria-pressed", String(b === btn))
    );
    render();
  })
);

$("#clear-done").addEventListener("click", () =>
  run(async () => {
    await store.removeDone();
    todos = todos.filter((t) => !t.is_done);
    render();
  })
);

// ---------- start ----------
run(async () => {
  store = SUPABASE_ANON_KEY ? await createSupabaseStore() : createLocalStore();
  modeEl.textContent = store.label;
  modeEl.hidden = false;
  todos = await store.list();
  render();
});
