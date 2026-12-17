"use strict";

const root = document.getElementById("app");
const apiBase = document.querySelector('meta[name="site44-api-origin"]').content.trim().replace(/\/+$/, "");
const sessionKey = `site44-session:${apiBase}`;
const pages = {
  overview: "Overview",
  files: "Archives",
  roster: "Roster",
  calendar: "Calendar",
  operations: "Operations",
  comms: "Comms",
  personnel: "Personnel",
  account: "My Account",
};
const pageIcons = { overview: "home", files: "folder", roster: "roster", calendar: "book", operations: "document", comms: "comms", personnel: "personnel", account: "account" };

let user = null;
let sessionToken = apiBase ? sessionStorage.getItem(sessionKey) ?? "" : "";
let metadata = { roles: [], levels: [] };
let stopPolling = () => {};
let dutyConfirmed = false;

function el(tag, className, ...children) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children.filter((child) => child != null));
  return element;
}

function icon(name, className = "") {
  const image = el("img", `icon ${className}`);
  const extension = name === "scp_logo" || name === "slashes" ? "png" : "svg";
  image.src = `icons/portal/${name}.${extension}`;
  image.alt = "";
  image.draggable = false;
  return image;
}

function link(label, href, className = "button ghost", image = "") {
  const anchor = el("a", className, image ? icon(image) : null, label);
  anchor.href = href;
  return anchor;
}

function button(label, onClick, variant = "ghost", image = "") {
  const control = el("button", `button ${variant}`, image ? icon(image) : null, label);
  control.type = "button";
  control.addEventListener("click", onClick);
  return control;
}

function input(name, type, properties = {}) {
  const control = el("input");
  Object.assign(control, { name, type }, properties);
  return control;
}

function field(label, control, image = "") {
  control.classList.add("field");
  return el("label", "field-label", el("span", "", label),
    image ? el("span", "with-icon", icon(image), control) : control);
}

function select(name, options, selected) {
  const control = el("select");
  control.name = name;
  for (const { value, label } of options) {
    const option = el("option", "", label);
    option.value = value;
    control.append(option);
  }
  if (selected != null) control.value = selected;
  return control;
}

function notice(message, error = false) {
  const status = el("p", error ? "notice form-error" : "notice", message);
  status.setAttribute("role", error ? "alert" : "status");
  return status;
}

function panel(...children) {
  return el("section", "panel chrome stack", ...children);
}

function badge(label, theme = "mint") {
  return el("span", `badge theme-${theme}`, label);
}

function clearanceBadge(level) {
  return el("span", `badge clearance-badge clearance-${level}`, clearanceLabel(level));
}

function clearanceLabel(level) {
  return level === 6 ? "Omni" : `Level ${level}`;
}

function panelTitle(title, image) {
  const heading = typeof title === "string" ? el("h2", "", title) : title;
  return el("header", "panel-title", image ? icon(image) : null, heading, icon("slashes", "slashes"));
}

function dateLabel(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString([], {
    dateStyle: "medium", timeStyle: "short",
  });
}

function roleLabel(id) {
  if (id === "foundation") return "Foundation";
  return metadata.roles.find((role) => role.id === id)?.label ?? id;
}

function accountLabel(account) {
  return account?.rosterDisplayName || account?.displayName || account?.username;
}

function branchOptions(branches) {
  return branches.map(({ id, name }) => ({ value: id, label: name ?? roleLabel(id) }));
}

function levelOptions(maximum = Infinity) {
  return metadata.levels
    .filter((level) => level <= maximum)
    .map((level) => ({ value: level, label: `Level ${level}` }));
}

function pageTitle(title, description, image = "") {
  const heading = el("h1", "", image ? icon(image) : null, title);
  heading.tabIndex = -1;
  return el("header", "view-title", heading, description ? el("p", "muted", description) : null);
}

function go(fragment) {
  const target = `#${fragment}`;
  if (location.hash === target) render();
  else location.hash = target;
}

function saveSessionToken(token) {
  if (!apiBase) return;
  sessionToken = token;
  if (token) sessionStorage.setItem(sessionKey, token);
  else sessionStorage.removeItem(sessionKey);
}

async function api(path, method = "GET", body) {
  const requestToken = sessionToken;
  const headers = {};
  const options = { method, headers, credentials: apiBase ? "omit" : "same-origin", cache: "no-store" };
  if (requestToken && path !== "/login") headers.Authorization = `Bearer ${requestToken}`;
  if (apiBase && method === "POST" && body === undefined) body = {};
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const response = await fetch(`${apiBase}/api${path}`, options);
  const data = await response.json().catch(() => ({}));
  if (response.ok) return data;
  if (response.status === 401 && path !== "/login" && requestToken === sessionToken) {
    saveSessionToken("");
    if (user) {
      user = null;
      stopPolling();
      renderLogin("Your session expired. Sign in again.");
    }
  }
  throw Object.assign(new Error(typeof data.error === "string" ? data.error : `Request failed (${response.status}).`), {
    code: data.code,
  });
}

function submitForm(form, action, label, image = "", variant = "primary") {
  const feedback = el("div", "form-feedback");
  const submit = el("button", `button ${variant}`, image ? icon(image) : null, label);
  submit.type = "submit";
  form.append(el("div", "row", submit), feedback);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const values = new FormData(form);
    submit.disabled = true;
    feedback.replaceChildren();
    try {
      const description = await action(values);
      if (description && form.isConnected) feedback.replaceChildren(notice(description));
    } catch (error) {
      if (form.isConnected) feedback.replaceChildren(notice(error.message, true));
    } finally {
      submit.disabled = false;
    }
  });
  return form;
}

function identity() {
  return el("div", "brand", icon("scp_logo", "brand-mark"),
    el("span", "brand-wordmark",
      el("span", "", "SCP FOUNDATION"), el("strong", "", "SITE-44"), icon("slashes", "slashes")));
}

function renderLogin(message = "") {
  const username = input("username", "text", { required: true, autocomplete: "username", maxLength: 40 });
  const password = input("password", "password", { required: true, autocomplete: "current-password", maxLength: 256 });
  const form = el("form", "stack", field("Username", username), field("Password", password));
  submitForm(form, async (values) => {
    const result = await api("/login", "POST", {
      username: values.get("username").trim(), password: values.get("password"),
    });
    if (apiBase && !result.token) throw new Error("The Site-44 service did not start a session.");
    saveSessionToken(result.token);
    user = result.user;
    await openDatabase();
  }, "Sign in", "lock");
  root.replaceChildren(el("main", "login-shell",
    el("section", "login-card panel chrome stack", identity(),
      pageTitle("Personnel Portal", "Sign in with your Site-44 account."),
      message ? notice(message, true) : null, form)));
}

async function loadMetadata() {
  metadata = await api("/meta");
}

async function openDatabase() {
  dutyConfirmed = false;
  const account = user;
  const card = el("section", "login-card panel chrome stack", identity(),
    pageTitle("Opening Database", "Reading your personnel record."), el("progress", ""));
  root.replaceChildren(el("main", "login-shell", card));
  try {
    const [profile] = await Promise.all([api("/roleplay"), loadMetadata(),
      new Promise(resolve => setTimeout(resolve, 480))]);
    if (user !== account) return;
    const prompts = [
      "Whose clearance is on duty today?", "Identify the operative for this rotation.",
      "Which designation should Central Dispatch recognize?", "Select the personnel record entering service.",
      "Who should the duty log expect?", "State your designation for the next incident.",
      "Who answers when the Foundation calls?", "Which assignment are you reporting under?",
      "Choose the identity for this watch.", "Whose name belongs on the mission ledger?",
      "Confirm your designation before opening the relay.", "Which duty record should Site-44 activate?",
    ];
    const branches = el("fieldset", "stack", el("legend", "", "Branches on duty"),
      ...(profile.branches.length ? profile.branches.map(branch =>
        el("label", "row", input("branches", "checkbox", {
          value: branch.id, checked: profile.selected.includes(branch.id),
        }), branch.label, branch.rank ? badge(branch.rank) : null,
        Number.isInteger(branch.clearance) ? badge(clearanceLabel(branch.clearance)) : null))
        : [el("p", "muted", "Your account has no branch assignments.")]));
    const form = el("form", "stack", branches, field("Display name",
      input("displayName", "text", { value: profile.displayName, required: true, maxLength: 80 })));
    submitForm(form, async values => {
      const saved = await api("/roleplay", "POST", {
        branches: values.getAll("branches"), displayName: values.get("displayName").trim(),
      });
      if (user !== account) return;
      user.rosterDisplayName = saved.rosterDisplayName;
      user.level = saved.level ?? user.level;
      dutyConfirmed = true;
      await render();
      if (user === account) void promptDiscordLink(account);
    }, "Report for duty");
    card.replaceChildren(identity(), pageTitle("Duty profile", prompts[Math.floor(Math.random() * prompts.length)]), form);
  } catch (error) {
    if (user === account) card.replaceChildren(identity(), notice(error.message, true),
      button("Retry", openDatabase, "primary"), button("Sign out", signOut));
  }
}

async function promptDiscordLink(account) {
  let status;
  try { status = await api("/discord-link"); }
  catch { return; }
  if (status.linked || user !== account) return;

  const heading = el("h2", "", "Your Discord is not linked!");
  const instructions = el("ol", "list", el("li", "", "Generate and copy a link code."),
    el("li", "", "In the Site-44 Discord server, run /link and paste your code into VIGIL’s form."),
    el("li", "", "Return here and select Check link."));
  const codeOutput = el("div", "stack");
  const feedback = el("div", "muted");
  feedback.setAttribute("role", "status");
  const actions = el("div", "row");
  const dialog = el("dialog", "roster-dialog panel chrome stack", heading, instructions, codeOutput, actions, feedback);
  dialog.setAttribute("aria-label", heading.textContent);
  const generate = button("Generate link code", async () => {
    generate.disabled = true;
    feedback.textContent = "";
    try {
      const result = await api("/discord-link", "POST", {});
      if (result.linked) { dialog.close(); return; }
      const code = input("link-code", "text", { value: result.code, readOnly: true });
      const copy = button("Copy code", async () => {
        try {
          await navigator.clipboard.writeText(code.value);
          feedback.textContent = "Code copied.";
        } catch {
          code.select();
          feedback.textContent = "Copy the selected code.";
        }
      });
      codeOutput.replaceChildren(field("Link code", code), copy);
      generate.textContent = "Generate new code";
      feedback.textContent = "This code expires in 10 minutes.";
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      generate.disabled = false;
    }
  }, "primary");
  const check = button("Check link", async () => {
    check.disabled = true;
    try {
      if ((await api("/discord-link")).linked) dialog.close();
      else feedback.textContent = "Still unlinked. Submit the code with /link in Discord first.";
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      check.disabled = false;
    }
  });
  const discord = link("Open Site-44 Discord", "https://discord.com/channels/1429606367357964301");
  discord.target = "_blank";
  discord.rel = "noopener noreferrer";
  actions.append(generate, discord, check, button("Maybe later", () => dialog.close()));
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  root.append(dialog);
  dialog.showModal();
}

async function signOut() {
  await api("/logout", "POST");
  saveSessionToken("");
  user = null;
  dutyConfirmed = false;
  stopPolling();
  history.replaceState(null, "", location.pathname + location.search);
  renderLogin();
}

function mountShell(page, inRecord) {
  const section = el("main", "view stack");
  section.id = "main-content";
  const navigation = el("nav", "side-nav");
  navigation.setAttribute("aria-label", "Portal");
  for (const [key, title] of Object.entries(pages)) {
    if (key === "personnel" && !user.admin) continue;
    const entry = link(title, `#${key}`, `nav-link chrome theme-${key}${key === page ? " active" : ""}`, pageIcons[key]);
    if (key === page) entry.setAttribute("aria-current", "page");
    if (key === "comms") entry.dataset.commsTotal = "";
    navigation.append(entry);
  }

  const signOutButton = button("Sign out", async () => {
    signOutButton.disabled = true;
    try {
      await signOut();
    } catch (error) {
      if (signOutButton.isConnected) section.prepend(notice(error.message, true));
    } finally {
      signOutButton.disabled = false;
    }
  }, "ghost", "close");

  const skip = link("Skip to content", "#main-content", "sr-only");
  skip.addEventListener("click", (event) => {
    event.preventDefault();
    section.querySelector("h1")?.focus();
  });
  root.replaceChildren(el("div", "shell", skip,
    el("header", "masthead chrome",
      identity(),
      el("div", "row signed-in", el("span", "session-name", accountLabel(user)),
        badge(clearanceLabel(user.level)), signOutButton)),
    el("div", "terminal chrome",
      el("aside", "sidebar", navigation, el("footer", "sidebar-id",
        icon("barcode", "barcode"), el("span", "", "SITE-44 // PERSONNEL PORTAL"))),
      el("div", `workspace theme-${page}`,
        el("div", "topbar",
          el("div", "eyebrow", "PERSONNEL PORTAL", icon("slashes", "slashes")),
          inRecord ? el("span", "muted", "ARCHIVES") : null),
        section))));
  return section;
}

function documentRow(document) {
  const item = link(document.title, `#files/${document.id}`, "");
  const published = document.status === "published";
  return el("li", "list-item chrome record-row",
    icon("document", "record-icon"),
    el("div", "record-info", item, el("span", "muted", roleLabel(document.branch)),
      el("div", "row", badge(published ? "Published" : "Draft", published ? "personnel" : "comms"))),
    clearanceBadge(document.clearance));
}

async function showOverview(view) {
  const progress = panel(panelTitle("Rank progression", "roster"), notice("Loading rank progression…"));
  const recent = panel(panelTitle("Recent files", "document"), notice("Loading files…"));
  view.replaceChildren(pageTitle("Overview", `Welcome, ${accountLabel(user)}.`),
    el("nav", "row overview-links", ...["calendar", "operations", "roster", "files", "comms", "account", ...(user.admin ? ["personnel"] : [])]
      .map(page => link(pages[page], `#${page}`, "button ghost", pageIcons[page]))), progress, recent);
  const rankData = api("/progression").then(({ branches }) => {
    progress.lastElementChild.replaceWith(branches.length ? el("div", "grid overview-grid", ...branches.map(branch => {
      const paths = branch.paths.map(path => {
        const met = path.gates.filter(gate => gate.met).length;
        const bar = el("progress", "roster-occupancy");
        bar.max = path.gates.length || 1;
        bar.value = path.gates.length ? met : 1;
        bar.setAttribute("aria-label", `Requirements complete for ${path.rank}`);
        const gates = path.gates.map(gate => el("li", "", `${gate.label} · ${gate.required === undefined ? (gate.met ? "Complete" : "Pending")
          : `${gate.current ?? "Date needed"} / ${gate.required}`}`));
        return el("section", "stack", el("div", "row", el("strong", "", `Next · ${path.rank}`),
          badge(path.ready ? "Eligible for review" : "In progress", path.ready ? "mint" : "personnel")),
          bar, gates.length ? el("ul", "list", ...gates) : null,
          path.qualification ? el("p", "muted", `${path.qualification.label} · ${path.qualification.met ? "Complete" : "Optional qualification"} (${path.qualification.weight}% weight)`) : null);
      });
      return panel(el("h3", "", link(branch.branch, `#roster/${branch.unit_id}`, "")), el("p", "muted", branch.rank ?? "No rank assigned"),
        ...paths, branch.rank && !paths.length ? el("p", "muted", "No next rank configured.") : null);
    })) : el("p", "muted", "You have no roster branch assignments."));
  }).catch(error => progress.lastElementChild.replaceWith(notice(error.message, true)));
  const fileData = api("/documents").then(({ documents }) => {
    const newest = documents.slice().sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))).slice(0, 5);
    recent.lastElementChild.replaceWith(newest.length ? el("ul", "list", ...newest.map(documentRow)) : el("p", "muted", "No files available."));
  }).catch(error => recent.lastElementChild.replaceWith(notice(error.message, true)));
  await Promise.all([rankData, fileData]);
}

function updateCommsBadges(counts, total) {
  for (const control of root.querySelectorAll("[data-comms-total], [data-comms-thread]")) {
    const count = control.dataset.commsThread ? counts.get(control.dataset.commsThread) : total;
    let badge = control.querySelector(".unread-count");
    if (!count) {
      badge?.remove();
      continue;
    }
    if (!badge) {
      badge = el("span", "unread-count");
      control.append(badge);
    }
    badge.textContent = count > 99 ? "99+" : String(count);
    badge.setAttribute("aria-label", `${count} unread`);
  }
}

async function showComms(view, refreshUnread, applyUnread) {
  const { channels } = await api("/comms/channels");
  if (!view.isConnected) return;

  const threadTitle = el("h2", "", "Choose a conversation");
  threadTitle.tabIndex = -1;
  const thread = el("div", "chat-thread", el("p", "muted", "Choose a channel or person to start."));
  thread.setAttribute("role", "log");
  thread.setAttribute("aria-label", "Messages");
  const threadStatus = el("div", "stack");
  const body = el("textarea");
  Object.assign(body, { name: "body", required: true, maxLength: 4000, rows: 2 });
  const composer = el("form", "composer stack", field("Message", body));

  let selected = null;
  let generation = 0;
  let latestRequest = 0;
  let messageKey = "";
  let activeButton = null;
  let newest = 0;
  const acknowledged = new Map();
  let marking = false;

  function atLatestMessage() {
    return thread.scrollHeight - thread.scrollTop - thread.clientHeight < 75;
  }

  async function markRead(opened = false) {
    const path = selected;
    const through = newest;
    if (!path || !through || !view.isConnected || document.hidden || (!opened && !atLatestMessage()) ||
        through <= (acknowledged.get(path) || 0) || marking) return;
    marking = true;
    try {
      const result = await api("/comms/read", "POST", { thread: "/api" + path, through });
      acknowledged.set(path, through);
      if (result.threads) applyUnread(result);
      else void refreshUnread();
    } catch {
      // Retry on the next thread refresh.
    } finally {
      marking = false;
      if (selected !== path) void markRead();
    }
  }

  thread.addEventListener("scroll", () => void markRead());

  async function refreshThread(scrollToEnd = false) {
    if (!selected || !view.isConnected || document.hidden) return;
    const active = generation;
    const request = ++latestRequest;
    try {
      const { messages } = await api(selected);
      if (active !== generation || request !== latestRequest || !view.isConnected || document.hidden) return;
      threadStatus.replaceChildren();
      const key = JSON.stringify(messages.map(({ id, author }) => [id, author]));
      const atEnd = atLatestMessage();
      newest = messages.at(-1)?.id || 0;
      if (key !== messageKey) {
        messageKey = key;
        const cards = messages.map((message) =>
          el("article", "message", el("div", "row",
            el("strong", "", message.author),
            el("time", "muted", dateLabel(message.created_at))),
          el("p", "", message.body)));
        thread.replaceChildren(...(cards.length ? cards : [el("p", "muted", "No messages yet.")]));
      }
      if (scrollToEnd || atEnd) thread.scrollTop = thread.scrollHeight;
      void markRead(scrollToEnd || atEnd);
    } catch (error) {
      if (active === generation && request === latestRequest && view.isConnected) {
        threadStatus.replaceChildren(notice(error.message, true));
      }
    }
  }

  function openThread(path, name, control, reveal) {
    if (path === selected) return;
    activeButton?.classList.remove("active");
    activeButton?.setAttribute("aria-pressed", "false");
    activeButton = control;
    control.classList.add("active");
    control.setAttribute("aria-pressed", "true");
    selected = path;
    generation += 1;
    messageKey = "";
    newest = 0;
    body.value = "";
    composer.querySelector(".form-feedback").replaceChildren();
    if (!composer.isConnected) thread.parentElement.append(composer);
    threadTitle.textContent = name;
    threadStatus.replaceChildren();
    thread.replaceChildren(el("p", "muted", "Loading messages…"));
    void refreshThread(true);
    if (reveal && window.matchMedia("(max-width: 850px)").matches) threadTitle.focus();
  }

  function threadButton(name, path, branch = "") {
    const control = button(name, (event) => openThread(path, name, control, event.isTrusted), "ghost");
    control.prepend(branch ? branchLogo(branch) : icon("book"));
    control.dataset.commsThread = "/api" + path;
    control.setAttribute("aria-pressed", String(path === selected));
    if (path === selected) {
      activeButton = control;
      control.classList.add("active");
    }
    return control;
  }

  submitForm(composer, async (values) => {
    if (!selected) return;
    const active = generation;
    try {
      await api(selected, "POST", { body: values.get("body").trim() });
    } catch (error) {
      if (active !== generation || !view.isConnected) return;
      if (error.code !== "comms_content_blocked") throw error;
      const dialog = el("dialog", "roster-dialog panel chrome stack",
        el("h2", "", "Transmission returned"), notice(error.message, true));
      dialog.setAttribute("aria-label", "Transmission returned");
      dialog.append(button("Revise message", () => dialog.close(), "primary"));
      dialog.addEventListener("close", () => { dialog.remove(); body.focus(); }, { once: true });
      view.append(dialog);
      dialog.showModal();
      return;
    }
    if (active === generation) {
      body.value = "";
      await refreshThread(true);
      body.focus();
    }
  }, "Send", "", "ghost theme-personnel");

  const channelButtons = channels.filter(({ id }) => id !== "mtf").map(({ id, name }) =>
    threadButton(name, `/comms/channels/${encodeURIComponent(id)}/messages`, id));
  const accounts = el("div", "stack");
  const query = input("q", "search", { placeholder: "Name or username", maxLength: 80 });
  const search = el("form", "stack", field("Find a person", query, "search"));
  let searchGeneration = 0;

  async function searchPeople(text) {
    const request = ++searchGeneration;
    const data = await api(`/comms/accounts?q=${encodeURIComponent(text)}`);
    if (request !== searchGeneration || !view.isConnected) return;
    const options = data.accounts.map((account) =>
      threadButton(accountLabel(account), `/comms/dm/${encodeURIComponent(account.id)}/messages`));
    accounts.replaceChildren(...(options.length ? options : [el("p", "muted", "No matching personnel.")]));
    void refreshUnread();
  }

  submitForm(search, (values) => searchPeople(values.get("q").trim()), "Find", "", "ghost theme-overview");
  view.replaceChildren(pageTitle("Comms", "Talk in an authorized channel or open a direct message.", "comms"),
    el("div", "split",
      el("aside", "panel chrome stack channel-directory",
        panelTitle("Channels", "document"), el("div", "stack channel-buttons", ...channelButtons),
        el("div", "direct-messages stack", panelTitle("Direct messages", "personnel"), search, accounts)),
      el("section", "panel chrome stack conversation", panelTitle(threadTitle, "comms"), threadStatus, thread)));
  void refreshUnread();
  searchPeople("").catch((error) => {
    if (view.isConnected && searchGeneration === 1) accounts.replaceChildren(notice(error.message, true));
  });

  const timer = window.setInterval(() => void refreshThread(), 3000);
  const refreshVisible = () => {
    if (!document.hidden) void refreshThread();
  };
  document.addEventListener("visibilitychange", refreshVisible);
  const stopUnread = stopPolling;
  stopPolling = () => {
    stopUnread();
    clearInterval(timer);
    document.removeEventListener("visibilitychange", refreshVisible);
    generation += 1;
  };
}

function accountListItem(account) {
  const details = el("div", "stack", el("strong", "", accountLabel(account)),
    el("span", "muted", account.username),
    account.roles.length ? el("span", "muted", account.roles.map(roleLabel).join(", ")) : null);
  const labels = el("div", "row", badge(`Level ${account.level}`),
    account.admin ? badge("Administrator", "personnel") : null,
    !account.active ? badge("Disabled", "error") : null,
    link("Edit", `#personnel/${account.id}`, "button ghost"));
  return el("li", "list-item chrome personnel-row", details, labels);
}

async function showPersonnel(view, id) {
  if (!user.admin) throw new Error("Administrator access required.");
  const { users } = await api("/admin/users");
  if (id) {
    const account = users.find((entry) => String(entry.id) === id);
    if (id !== "new" && !account) throw new Error("Account not found.");
    showAccountEditor(view, account);
    return;
  }
  view.replaceChildren(pageTitle("Personnel", "Manage portal accounts, clearance, and branch roles."),
    el("section", "panel chrome stack personnel-panel",
      el("div", "row", el("h2", "", "Accounts"), link("Create account", "#personnel/new", "button primary")),
      el("ul", "list", ...users.map(accountListItem))));
}

function showAccountEditor(view, account) {
  const username = input("username", "text", {
    required: true, maxLength: 40, autocomplete: "off", value: account?.username ?? "",
  });
  const displayName = input("displayName", "text", {
    required: true, maxLength: 80, autocomplete: "off", value: account?.displayName ?? "",
  });
  const password = input("password", "password", {
    required: !account, maxLength: 256, autocomplete: "new-password",
  });
  const clearance = select("level", levelOptions(), account?.level ?? 1);
  const roles = el("fieldset", "stack", el("legend", "", "Branch roles"),
    el("div", "grid", ...metadata.roles.filter(({ id }) => id !== "mtf" || account?.roles.includes("mtf")).map(({ id, label }) => el("label", "row",
      input("roles", "checkbox", { value: id, checked: account?.roles.includes(id) ?? false }), label))));
  const status = el("fieldset", "stack", el("legend", "", "Account access"),
    el("label", "row", input("active", "checkbox", { checked: account?.active ?? true }), "Account enabled"),
    el("label", "row", input("admin", "checkbox", { checked: account?.admin ?? false }), "Administrator"));
  const form = el("form", "stack",
    el("div", "grid", field("Username", username), field("Display name", displayName)),
    el("div", "grid", field(account ? "New password (optional)" : "Password", password), field("Fallback clearance", clearance)),
    roles, status);
  submitForm(form, async (values) => {
    const payload = {
      username: values.get("username").trim(), displayName: values.get("displayName").trim(),
      level: Number(values.get("level")), roles: values.getAll("roles"),
      active: values.has("active"), admin: values.has("admin"),
    };
    if (values.get("password")) payload.password = values.get("password");
    const result = account ? await api(`/admin/users/${account.id}`, "PATCH", payload)
      : await api("/admin/users", "POST", payload);
    if (result.user.id === user?.id) user = (await api("/me")).user;
    go(user?.admin ? "personnel" : "overview");
  }, account ? "Save account" : "Create account");
  view.replaceChildren(pageTitle(account ? "Edit account" : "Create account"),
    el("div", "row", link("Cancel", "#personnel")), panel(form));
}

function showOwnAccount(view) {
  const current = input("currentPassword", "password", { required: true, autocomplete: "current-password", maxLength: 256 });
  const next = input("newPassword", "password", {
    required: true, autocomplete: "new-password", maxLength: 256,
  });
  const confirmation = input("confirmPassword", "password", {
    required: true, autocomplete: "new-password", maxLength: 256,
  });
  const form = el("form", "stack", field("Current password", current), field("New password", next),
    field("Confirm new password", confirmation));
  submitForm(form, async (values) => {
    if (values.get("newPassword") !== values.get("confirmPassword")) throw new Error("The new passwords do not match.");
    const result = await api("/password", "POST", {
      currentPassword: values.get("currentPassword"), newPassword: values.get("newPassword"),
    });
    if (result.token) saveSessionToken(result.token);
    form.reset();
    return "Password changed.";
  }, "Change password", "lock", "ghost theme-overview");
  view.replaceChildren(pageTitle("My Account"),
    panel(el("h2", "", accountLabel(user)), el("p", "muted", user.username),
      el("div", "row", badge(clearanceLabel(user.level)), ...user.roles.map((role) =>
        badge(roleLabel(role), role === "site-command" ? "personnel" : role === "security" ? "comms" : "account")))),
    panel(panelTitle("Change password"), form));
  const discord = panel(panelTitle("Discord"));
  view.append(discord);
  const updateDiscord = async (method, body) => {
    const status = await api("/discord-link", method, body);
    if (!discord.isConnected) return;
    const action = document.createElement("button");
    action.type = "button";
    action.textContent = status.linked ? "Unlink Discord" : "Generate link code";
    action.onclick = async () => {
      action.disabled = true;
      try { await updateDiscord("POST", status.linked ? { unlink: true } : {}); }
      catch (error) { help.textContent = error.message; action.disabled = false; }
    };
    const help = el("p", "muted", status.linked
      ? "Your Discord account is linked."
      : "Generate a code here, then enter it with /link in Discord. Use it only on your own Discord account.");
    discord.replaceChildren(panelTitle("Discord"), help, action);
    if (status.code) discord.append(el("p", "muted", "This code expires in 10 minutes."),
      el("code", "", status.code));
  };
  updateDiscord("GET").catch(() => {
    if (discord.isConnected) discord.append(el("p", "muted", "Discord linking is unavailable."));
  });
}

async function render() {
  stopPolling();
  stopPolling = () => {};
  if (!user) {
    renderLogin();
    return;
  }
  if (!dutyConfirmed) return;
  const [requested, id, mode, category] = location.hash.slice(1).split("/");
  const page = Object.hasOwn(pages, requested) && (requested !== "personnel" || user.admin)
    ? requested : "overview";
  const view = mountShell(page, page === "files" && Boolean(id));
  let polling = false;
  let refreshPending = false;
  let counts = new Map();
  let total = 0;
  let unreadVersion = 0;
  function applyUnread(result) {
    if (!view.isConnected) return;
    unreadVersion += 1;
    counts = new Map(result.threads.map(({ route, count }) => [route, count]));
    total = result.total;
    updateCommsBadges(counts, total);
  }
  async function refreshUnread() {
    if (!view.isConnected || document.hidden) return;
    if (polling) {
      refreshPending = true;
      return;
    }
    updateCommsBadges(counts, total);
    polling = true;
    const version = unreadVersion;
    try {
      const result = await api("/comms/unread");
      if (version === unreadVersion) applyUnread(result);
    } catch {
      // Keep the last counts during a temporary outage.
    } finally {
      polling = false;
      if (refreshPending) {
        refreshPending = false;
        void refreshUnread();
      }
    }
  }
  const pollUnread = () => void refreshUnread();
  const unreadTimer = window.setInterval(pollUnread, 5000);
  document.addEventListener("visibilitychange", pollUnread);
  stopPolling = () => {
    clearInterval(unreadTimer);
    document.removeEventListener("visibilitychange", pollUnread);
  };
  pollUnread();
  view.append(notice("Loading…"));
  try {
    switch (page) {
      case "files": await showFiles(view, id, mode, category); break;
      case "roster": await showRoster(view, id, mode); break;
      case "calendar": await showCalendar(view, id, mode); break;
      case "operations": await showOperations(view, id, mode, category); break;
      case "comms": await showComms(view, refreshUnread, applyUnread); break;
      case "personnel": await showPersonnel(view, id); break;
      case "account": showOwnAccount(view); break;
      default: await showOverview(view);
    }
  } catch (error) {
    if (view.isConnected) view.replaceChildren(pageTitle(pages[page]), notice(error.message, true));
  }
}

async function initialize() {
  window.addEventListener("hashchange", render);
  root.replaceChildren(el("main", "login-shell", notice("Checking access…")));
  try {
    const result = await api("/me");
    user = result.user;
    await openDatabase();
  } catch (error) {
    user = null;
    renderLogin(error.message === "Sign in to continue." ? "" : error.message);
  }
}

void initialize();
