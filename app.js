// The whole page. Text from Jira is only ever put on the page with textContent.
(() => {
  "use strict";
  const cfg = window.APP ?? { demo: false };
  const compact = document.body.dataset.view === "compact";
  const root = document.body.dataset.root ?? "./";
  const app = document.getElementById("app");
  const apiUrl = cfg.demo ? `${root}sample.json` : `${root}api/tasks`;
  // The compact view may sit on another site, where no cookie is sent: it takes the
  // read-only key from the address fragment (never sent to a server) instead.
  const embedKey = compact ? new URLSearchParams(location.hash.slice(1)).get("key") : null;

  const FLAGS = [
    { id: "overdue", label: "Overdue", short: "Overdue" },
    { id: "dueSoon", label: "Due soon", short: "Due soon" },
    { id: "high", label: "High priority", short: "High" },
    { id: "stale", label: "Not updated for a long time", short: "Not updated" },
  ];
  const MESSAGES = {
    jira_rejected_login: "Jira refused the saved login. The API token may have expired.",
    jira_rate_limited: "Jira is limiting requests right now.",
    jira_unavailable: "Jira did not answer.",
    not_configured: "The server is not set up yet.",
    wrong_key: "The key is wrong.",
    server_error: "The server had a problem.",
  };

  const state = { data: null, error: null, needLogin: false, loading: true, search: "", status: "", flag: "", loginError: "" };
  let password = "";
  let timer = null;

  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === false || v == null) continue;
      if (k === "class") el.className = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
    return el;
  }

  function ago(iso, nowMs = Date.now()) {
    const s = Math.max(0, Math.round((nowMs - Date.parse(iso)) / 1000));
    if (s < 60) return "just now";
    const m = Math.round(s / 60);
    if (m < 60) return `${m} min ago`;
    const hrs = Math.round(m / 60);
    if (hrs < 48) return `${hrs} h ago`;
    return `${Math.round(hrs / 24)} days ago`;
  }

  function age(seconds) {
    if (seconds < 90) return "under 2 minutes";
    const m = Math.round(seconds / 60);
    if (m < 90) return `${m} minutes`;
    const hrs = Math.round(m / 60);
    return hrs < 48 ? `${hrs} hours` : `${Math.round(hrs / 24)} days`;
  }

  function dueText(due) {
    if (!due) return "";
    const [y, m, d] = due.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  }

  async function load() {
    state.loading = true;
    try {
      const res = await fetch(apiUrl, { cache: "no-store", headers: embedKey ? { "X-Widget-Key": embedKey } : {} });
      const body = await res.json().catch(() => ({}));
      if (res.status === 401 && !embedKey && !cfg.demo) {
        state.needLogin = true;
        state.data = null;
      } else if (res.ok) {
        state.needLogin = false;
        state.data = cfg.shift ? cfg.shift(body) : body; // demo only
        state.error = null;
      } else {
        state.error = body;
        state.error.status = res.status;
      }
    } catch {
      state.error = { error: "offline" };
    }
    state.loading = false;
    render();
  }

  async function login(event) {
    event.preventDefault();
    state.loginError = "";
    try {
      const res = await fetch(`${root}api/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        password = "";
        return load();
      }
      state.loginError = body.error === "too_many_attempts" ? `Too many wrong attempts. Try again in ${Math.ceil((body.retryAfterSeconds ?? 60) / 60)} minutes.` : body.error === "not_configured" ? MESSAGES.not_configured : "Wrong password.";
    } catch {
      state.loginError = "Could not reach the server.";
    }
    render();
  }

  async function logout() {
    await fetch(`${root}api/logout`, { method: "POST" }).catch(() => {});
    state.data = null;
    state.needLogin = true;
    render();
  }

  function taskLink(t) {
    const text = [h("strong", { class: "key" }, t.key), " ", t.summary];
    if (cfg.demo || !t.key) return h("span", { class: "title", title: cfg.demo ? "Sample task: there is no Jira behind it" : null }, text);
    return h("a", { class: "title", href: `${root}go/${encodeURIComponent(t.key)}`, target: "_blank", rel: "noopener noreferrer" }, text);
  }

  function chips(t) {
    return FLAGS.filter((f) => t.flags.includes(f.id)).map((f) => h("span", { class: `chip ${f.id}` }, f.short));
  }

  function taskRow(t) {
    const meta = [t.status, t.priority, t.due && `Due ${dueText(t.due)}`, t.updated && `Updated ${ago(t.updated)}`].filter(Boolean);
    return h("li", { class: "task" }, taskLink(t), h("div", { class: "meta" }, meta.join(" · "), " ", chips(t)));
  }

  function card(title, ...body) {
    return h("section", { class: "card" }, h("h2", {}, title), ...body);
  }

  function attentionCard(data) {
    const groups = FLAGS.map((f) => {
      const items = data.tasks.filter((t) => t.flags.includes(f.id));
      const shown = items.slice(0, compact ? 3 : 5);
      return h(
        "div",
        { class: `group ${f.id}` },
        h("h3", {}, f.label, " ", h("span", { class: "count" }, String(items.length))),
        items.length ? h("ul", { class: "tasks" }, shown.map(taskRow)) : h("p", { class: "none" }, "Nothing here."),
        !compact && items.length > shown.length && h("button", { class: "link", type: "button", onclick: () => { state.flag = f.id; render(); document.getElementById("all").scrollIntoView(); } }, `Show all ${items.length}`),
      );
    });
    return card("Needs attention", h("div", { class: "groups" }, groups));
  }

  function statusCard(data) {
    const max = Math.max(1, ...data.byStatus.map((s) => s.count));
    return card(
      "By status",
      h(
        "ul",
        { class: "bars" },
        data.byStatus.map((s) => {
          const bar = h("span", { class: "bar" });
          bar.style.setProperty("--w", `${(s.count / max) * 100}%`);
          return h("li", {}, h("button", { type: "button", class: "link", onclick: () => { state.status = s.status; render(); document.getElementById("all").scrollIntoView(); } }, s.status), h("span", { class: "track" }, bar), h("span", { class: "count" }, String(s.count)));
        }),
      ),
    );
  }

  function listCard(data) {
    const rows = data.tasks.filter((t) => (!state.status || t.status === state.status) && (!state.flag || t.flags.includes(state.flag)));
    rows.sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || a.key.localeCompare(b.key, undefined, { numeric: true }));
    const search = h("input", { id: "search", type: "search", placeholder: "Search key or title", "aria-label": "Search tasks", value: state.search, autocomplete: "off" });
    search.addEventListener("input", () => {
      state.search = search.value;
      renderRows();
    });
    const status = h("select", { "aria-label": "Filter by status", onchange: (e) => { state.status = e.target.value; render(); } }, h("option", { value: "" }, "All statuses"), data.byStatus.map((s) => h("option", { value: s.status, selected: s.status === state.status }, s.status)));
    const flag = h("select", { "aria-label": "Filter by attention", onchange: (e) => { state.flag = e.target.value; render(); } }, h("option", { value: "" }, "Any task"), FLAGS.map((f) => h("option", { value: f.id, selected: f.id === state.flag }, f.label)));
    const list = h("ul", { class: "tasks", id: "rows" });
    const count = h("p", { class: "note", id: "row-count" });
    function renderRows() {
      const query = state.search.trim().toLowerCase();
      const now = rows.filter((t) => !query || `${t.key} ${t.summary}`.toLowerCase().includes(query));
      list.replaceChildren(...now.map(taskRow));
      count.textContent = now.length ? `${now.length} of ${data.tasks.length} tasks` : data.tasks.length ? "No task matches." : "No pending tasks.";
    }
    renderRows();
    const el = card("All tasks", h("div", { class: "filters" }, search, status, flag), count, list);
    el.id = "all";
    return el;
  }

  function banners(data) {
    const out = [];
    if (cfg.demo) out.push(h("p", { class: "banner demo", role: "status" }, "Sample data. These tasks are invented and nothing here is connected to Jira."));
    if (data?.stale) out.push(h("p", { class: "banner old", role: "alert" }, `Old data: ${age(data.ageSeconds ?? 0)} old. ${MESSAGES[data.error] ?? "Jira could not be reached."} Showing the last data that worked.`));
    if (data?.truncated) out.push(h("p", { class: "banner" }, "There are more tasks than the server shows. This is only the first part."));
    return out;
  }

  function header(data) {
    const when = data ? (data.stale ? `Fetched ${ago(data.fetchedAt)} (old)` : `Updated ${ago(data.fetchedAt)}`) : "";
    return h(
      "header",
      { class: "top" },
      h("h1", {}, cfg.demo ? "Jira tasks (sample)" : "Jira tasks"),
      h("span", { class: "when" }, state.loading ? "Refreshing…" : when),
      h("button", { type: "button", onclick: load, disabled: state.loading }, "Refresh"),
      !compact && !cfg.demo && h("button", { type: "button", class: "quiet", onclick: logout }, "Sign out"),
    );
  }

  function loginForm() {
    const input = h("input", { type: "password", name: "password", autocomplete: "current-password", required: true, "aria-label": "Password" });
    input.addEventListener("input", () => (password = input.value));
    return h("form", { class: "card login", onsubmit: login }, h("h1", {}, "Jira tasks"), h("label", {}, "Password", input), h("button", { type: "submit" }, "Sign in"), state.loginError && h("p", { class: "banner old", role: "alert" }, state.loginError));
  }

  function errorView(err) {
    const detail = err.error === "offline" ? "This device cannot reach the server." : MESSAGES[err.error] ?? "Something went wrong.";
    const extra = err.error === "not_configured" && err.missing ? ` Missing: ${err.missing.join(", ")}.` : "";
    return h("div", { class: "card" }, h("h2", {}, "Could not load tasks"), h("p", {}, detail + extra), h("button", { type: "button", onclick: load }, "Try again"));
  }

  function render() {
    const focusId = document.activeElement?.id;
    const caret = document.activeElement?.selectionStart;
    let view;
    if (state.needLogin) view = loginForm();
    else if (state.data) {
      const d = state.data;
      const parts = compact ? [attentionCard(d)] : [attentionCard(d), statusCard(d), listCard(d)];
      view = [header(d), banners(d), h("div", { class: "grid" }, parts)];
    } else if (state.error) view = [header(null), errorView(state.error)];
    else view = h("p", { class: "note" }, "Loading…");
    app.replaceChildren(...[view].flat(2));
    if (focusId) {
      const el = document.getElementById(focusId);
      el?.focus();
      if (caret != null) el?.setSelectionRange(caret, caret); // a redraw must not move the cursor while typing
    }
  }

  function startRefresh() {
    clearInterval(timer);
    timer = setInterval(() => document.visibilityState === "visible" && !state.needLogin && !cfg.demo && load(), 60000);
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && !state.needLogin && !cfg.demo && state.data && Date.now() - Date.parse(state.data.fetchedAt) > 60000 && load());
  }

  if ("serviceWorker" in navigator && !compact && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
  render();
  load();
  startRefresh();
})();
