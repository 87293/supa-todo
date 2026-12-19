import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

// ---------- data stores ----------
// Both stores expose the same async API: list, add, update, remove, removeDone.

function createSupabaseStore(db) {
  const table = () => db.from("todos");
  const check = ({ data, error }) => {
    if (error) throw new Error(error.message);
    return data;
  };
  // Row-level security limits every query to the signed-in user's own rows,
  // and user_id defaults to auth.uid() on insert.
  return {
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

// ---------- UI elements ----------
const $ = (sel) => document.querySelector(sel);
const authView = $("#auth-view");
const todoView = $("#todo-view");
const authForm = $("#auth-form");
const emailInput = $("#email");
const passwordInput = $("#password");
const authMessage = $("#auth-message");
const signOutBtn = $("#sign-out");
const form = $("#add-form");
const input = $("#new-title");
const listEl = $("#list");
const emptyEl = $("#empty");
const countEl = $("#count");
const errorEl = $("#error");
const modeEl = $("#mode");

let db = null; // Supabase client, or null in local mode
let store = null;
let currentUserId = null;
let todos = [];
let filter = "all";

function showError(err) {
  errorEl.textContent = err ? `Something went wrong: ${err.message || err}` : "";
  errorEl.hidden = !err;
}

function showAuthMessage(text) {
  authMessage.textContent = text || "";
  authMessage.hidden = !text;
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

// ---------- to-do list ----------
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

async function loadTodos() {
  todos = await store.list();
  render();
}

// ---------- signing in and out ----------
function showSignedOut() {
  currentUserId = null;
  todos = [];
  todoView.hidden = true;
  authView.hidden = false;
  signOutBtn.hidden = true;
  modeEl.hidden = true;
}

function showSignedIn(user) {
  authView.hidden = true;
  todoView.hidden = false;
  signOutBtn.hidden = false;
  modeEl.textContent = user.email;
  modeEl.hidden = false;
  passwordInput.value = "";
  showAuthMessage(null);
  if (user.id !== currentUserId) {
    currentUserId = user.id;
    run(loadTodos);
  }
}

function setAuthBusy(busy) {
  authForm.querySelectorAll("button").forEach((b) => (b.disabled = busy));
}

function friendlyAuthError(error) {
  const msg = error.message || String(error);
  if (/invalid login credentials/i.test(msg)) return "Wrong email or password.";
  if (/email not confirmed/i.test(msg)) return "Confirm your email first: open the link we sent you, then sign in.";
  if (/already registered/i.test(msg)) return "That email already has an account. Sign in instead.";
  return msg;
}

async function authAction(action) {
  showError(null);
  showAuthMessage(null);
  if (!authForm.reportValidity()) return;
  setAuthBusy(true);
  try {
    await action(emailInput.value.trim(), passwordInput.value);
  } catch (err) {
    showError({ message: friendlyAuthError(err) });
  } finally {
    setAuthBusy(false);
  }
}

authForm.addEventListener("submit", (e) => {
  e.preventDefault();
  authAction(async (email, password) => {
    const { error } = await db.auth.signInWithPassword({ email, password });
    if (error) throw error;
  });
});

$("#sign-up").addEventListener("click", () =>
  authAction(async (email, password) => {
    const { data, error } = await db.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: location.origin + location.pathname },
    });
    if (error) throw error;
    // With email confirmation on, Supabase returns no session until the link is opened.
    // An existing confirmed address also comes back with no identities and no session.
    if (!data.session) {
      passwordInput.value = "";
      showAuthMessage(`Almost done: we sent a confirmation link to ${email}. Open it, then sign in here.`);
    }
  })
);

signOutBtn.addEventListener("click", () =>
  run(async () => {
    const { error } = await db.auth.signOut();
    if (error) throw error;
  })
);

// ---------- start ----------
async function start() {
  if (!SUPABASE_ANON_KEY) {
    // Local mode: no Supabase, no sign-in, to-dos stay in this browser.
    store = createLocalStore();
    modeEl.textContent = "Local mode: saved in this browser only";
    modeEl.hidden = false;
    todoView.hidden = false;
    await run(loadTodos);
    return;
  }

  const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
  db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  store = createSupabaseStore(db);

  // Don't await Supabase calls inside this callback; defer them instead.
  db.auth.onAuthStateChange((_event, session) => {
    setTimeout(() => (session ? showSignedIn(session.user) : showSignedOut()), 0);
  });
}

start().catch((err) => {
  console.error(err);
  showError(err);
});
