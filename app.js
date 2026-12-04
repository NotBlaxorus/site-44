"use strict";

const root = document.getElementById("app");
const apiBase = document.querySelector('meta[name="site44-api-origin"]').content.trim().replace(/\/+$/, "");
const sessionKey = `site44-session:${apiBase}`;
const pages = {
  overview: "Overview",
  files: "SCP Files",
  comms: "Comms",
  personnel: "Personnel",
  account: "My Account",
};
const pageIcons = { overview: "home", files: "folder", comms: "comms", personnel: "personnel", account: "account" };

let user = null;
let sessionToken = apiBase ? sessionStorage.getItem(sessionKey) ?? "" : "";
let metadata = { roles: [], levels: [] };
let stopPolling = () => {};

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
  throw new Error(typeof data.error === "string" ? data.error : `Request failed (${response.status}).`);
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
    await loadMetadata();
    if (!user) return;
    go("overview");
  }, "Sign in", "lock");
  root.replaceChildren(el("main", "login-shell",
    el("section", "login-card panel chrome stack", identity(),
      pageTitle("Personnel Portal", "Sign in with your Site-44 account."),
      message ? notice(message, true) : null, form)));
}

async function loadMetadata() {
  metadata = await api("/meta");
}

async function signOut() {
  await api("/logout", "POST");
  saveSessionToken("");
  user = null;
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
      el("div", "row signed-in", el("span", "session-name", user.displayName || user.username),
        badge(`Level ${user.level}`), signOutButton)),
    el("div", "terminal chrome",
      el("aside", "sidebar", navigation, el("footer", "sidebar-id",
        icon("barcode", "barcode"), el("span", "", "SITE-44 // PERSONNEL PORTAL"))),
      el("div", `workspace theme-${page}`,
        el("div", "topbar",
          el("div", "eyebrow", "PERSONNEL PORTAL", icon("slashes", "slashes")),
          inRecord ? el("span", "muted", "SCP FILES") : null),
        section))));
  return section;
}

function documentRow(document) {
  const item = link(document.title, `#files/${document.id}`, "");
  const published = document.status === "published";
  return el("li", "list-item chrome record-row",
    icon("document", "record-icon"),
    el("div", "record-info", item, el("span", "muted", roleLabel(document.branch)),
      el("div", "row", badge(`Level ${document.clearance}`), badge(published ? "Published" : "Draft", published ? "personnel" : "comms"))));
}

function overviewCard(theme, title, description, action, href) {
  return el("section", `panel chrome stack overview-card theme-${theme}`,
    el("div", "overview-card-title", icon(pageIcons[theme]), el("h2", "", title)),
    el("p", "", description), link(action, href, "button ghost"));
}

async function showOverview(view) {
  view.replaceChildren(pageTitle("Overview", `Welcome, ${user.displayName || user.username}.`),
    el("div", "grid overview-grid",
      overviewCard("files", "SCP Files", "Read records available at your clearance.", "Browse files", "#files"),
      overviewCard("comms", "Comms", "Open Foundation channels or a direct message.", "Open comms", "#comms"),
      user.admin ? overviewCard("personnel", "Personnel", "Manage accounts and branch assignments.", "Manage personnel", "#personnel")
        : overviewCard("account", "My Account", "Review your clearance and assigned roles.", "View account", "#account")),
    panel(panelTitle("Recent files", "document"), notice("Loading files…")));
  const recent = view.lastElementChild;
  try {
    const { documents } = await api("/documents");
    const newest = documents.slice().sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))).slice(0, 5);
    recent.lastElementChild.replaceWith(newest.length ? el("ul", "list", ...newest.map(documentRow)) : el("p", "muted", "No files available."));
  } catch (error) {
    recent.lastElementChild.replaceWith(notice(error.message, true));
  }
}

async function showFiles(view, id, mode) {
  const collection = await api("/documents");
  if (id === "new") {
    if (!collection.can_create) throw new Error("Your account cannot create a draft.");
    showDocumentEditor(view, null, collection.branches);
    return;
  }
  if (id) {
    if (!/^\d+$/.test(id)) throw new Error("File not found.");
    const { document } = await api(`/documents/${id}`);
    if (mode === "edit") {
      if (!document.can_edit) throw new Error("Your account cannot edit this file.");
      showDocumentEditor(view, document, collection.branches);
    } else {
      showDocument(view, document);
    }
    return;
  }

  const search = input("search", "search", { placeholder: "Search by title, branch, or status…" });
  const listing = el("div", "stack");
  const action = collection.can_create ? link("New draft", "#files/new", "button primary") : null;
  view.replaceChildren(pageTitle("SCP Files", "Browse published records and drafts available to your account."),
    el("section", "panel chrome search-panel", field("Search files", search, "search"), action), listing);
  const filter = () => {
    const term = search.value.trim().toLocaleLowerCase();
    const matches = collection.documents.filter(({ title, branch, status }) =>
      `${title} ${roleLabel(branch)} ${status}`.toLocaleLowerCase().includes(term));
    listing.replaceChildren(matches.length ? el("ul", "list", ...matches.map(documentRow))
      : el("p", "muted", term ? "No files match your search." : "No files available."));
  };
  search.addEventListener("input", filter);
  filter();
}

function showDocument(view, document) {
  const feedback = el("div", "stack");
  const actions = el("div", "row", link("Back to files", "#files", "button ghost", "back"));
  if (document.can_edit) actions.append(link("Edit file", `#files/${document.id}/edit`, "button ghost theme-personnel", "edit"));
  if (document.can_publish && document.status !== "published") {
    const publish = button("Publish file", async () => {
      publish.disabled = true;
      feedback.replaceChildren();
      try {
        const result = await api(`/documents/${document.id}/publish`, "POST");
        showDocument(view, result.document);
      } catch (error) {
        feedback.replaceChildren(notice(error.message, true));
      } finally {
        publish.disabled = false;
      }
    }, "primary");
    actions.append(publish);
  }
  view.replaceChildren(pageTitle(document.title), actions, feedback,
    el("section", "panel chrome stack record-detail",
      el("div", "row", badge(roleLabel(document.branch), "files"), badge(`Level ${document.clearance}`),
        badge(document.status === "published" ? "Published" : "Draft", document.status === "published" ? "personnel" : "comms")),
      el("p", "muted", [document.author, dateLabel(document.updated_at)].filter(Boolean).join(" · ")),
      el("pre", "document-body", document.body)));
}

function showDocumentEditor(view, document, permittedBranches) {
  const branches = permittedBranches.slice();
  if (document && !branches.some(({ id }) => id === document.branch)) {
    branches.push({ id: document.branch, name: roleLabel(document.branch) });
  }
  const title = input("title", "text", { required: true, maxLength: 160, value: document?.title ?? "" });
  const body = el("textarea");
  Object.assign(body, { name: "body", required: true, rows: 14, maxLength: 20000, value: document?.body ?? "" });
  const branch = select("branch", branchOptions(branches), document?.branch);
  const clearance = select("clearance", levelOptions(user.admin ? Infinity : user.level), document?.clearance ?? user.level);
  const form = el("form", "stack", field("Title", title),
    el("div", "grid", field("Branch", branch), field("Clearance", clearance)), field("Contents", body));
  submitForm(form, async (values) => {
    const payload = {
      title: values.get("title").trim(), body: values.get("body"),
      branch: values.get("branch"), clearance: Number(values.get("clearance")),
    };
    const result = document ? await api(`/documents/${document.id}`, "PATCH", payload)
      : await api("/documents", "POST", payload);
    go(`files/${result.document.id}`);
  }, document?.status === "published" ? "Save changes" : "Save draft");
  const back = document ? `#files/${document.id}` : "#files";
  view.replaceChildren(pageTitle(document ? "Edit file" : "New draft"),
    el("div", "row", link("Cancel", back)), panel(form));
}

async function showComms(view) {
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

  async function refreshThread(scrollToEnd = false) {
    if (!selected || !view.isConnected || document.hidden) return;
    const active = generation;
    const request = ++latestRequest;
    try {
      const { messages } = await api(selected);
      if (active !== generation || request !== latestRequest || !view.isConnected) return;
      threadStatus.replaceChildren();
      const key = messages.length ? `${messages[0].id}:${messages.at(-1).id}` : "empty";
      const atEnd = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 75;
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
    body.value = "";
    composer.querySelector(".form-feedback").replaceChildren();
    if (!composer.isConnected) thread.parentElement.append(composer);
    threadTitle.textContent = name;
    threadStatus.replaceChildren();
    thread.replaceChildren(el("p", "muted", "Loading messages…"));
    void refreshThread(true);
    if (reveal && window.matchMedia("(max-width: 850px)").matches) threadTitle.focus();
  }

  function threadButton(name, path, image = "comms") {
    const control = button(name, (event) => openThread(path, name, control, event.isTrusted), "ghost", image);
    control.setAttribute("aria-pressed", "false");
    return control;
  }

  submitForm(composer, async (values) => {
    if (!selected) return;
    const active = generation;
    try {
      await api(selected, "POST", { body: values.get("body").trim() });
    } catch (error) {
      if (active === generation) throw error;
      return;
    }
    if (active === generation) {
      body.value = "";
      await refreshThread(true);
      body.focus();
    }
  }, "Send", "", "ghost theme-personnel");

  const channelButtons = channels.map(({ id, name }) =>
    threadButton(name, `/comms/channels/${encodeURIComponent(id)}/messages`));
  const accounts = el("div", "stack");
  const query = input("q", "search", { placeholder: "Name or username", maxLength: 80 });
  const search = el("form", "stack", field("Find a person", query, "search"));
  let searchGeneration = 0;

  async function searchPeople(text) {
    const request = ++searchGeneration;
    const data = await api(`/comms/accounts?q=${encodeURIComponent(text)}`);
    if (request !== searchGeneration || !view.isConnected) return;
    const options = data.accounts.map(({ id, username, displayName }) =>
      threadButton(displayName || username, `/comms/dm/${encodeURIComponent(id)}/messages`, "book"));
    accounts.replaceChildren(...(options.length ? options : [el("p", "muted", "No matching personnel.")]));
  }

  submitForm(search, (values) => searchPeople(values.get("q").trim()), "Find", "", "ghost theme-overview");
  view.replaceChildren(pageTitle("Comms", "Talk in an authorized channel or open a direct message.", "comms"),
    el("div", "split",
      el("aside", "panel chrome stack channel-directory",
        panelTitle("Channels", "document"), el("div", "stack channel-buttons", ...channelButtons),
        el("div", "direct-messages stack", panelTitle("Direct messages", "personnel"), search, accounts)),
      el("section", "panel chrome stack conversation", panelTitle(threadTitle, "comms"), threadStatus, thread)));
  channelButtons[0]?.click();
  searchPeople("").catch((error) => {
    if (view.isConnected && searchGeneration === 1) accounts.replaceChildren(notice(error.message, true));
  });

  const timer = window.setInterval(() => void refreshThread(), 3000);
  const refreshVisible = () => {
    if (!document.hidden) void refreshThread();
  };
  document.addEventListener("visibilitychange", refreshVisible);
  stopPolling = () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", refreshVisible);
    generation += 1;
  };
}

function accountListItem(account) {
  const details = el("div", "stack", el("strong", "", account.displayName || account.username),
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
    required: !account, minLength: 8, maxLength: 256, autocomplete: "new-password",
  });
  const clearance = select("level", levelOptions(), account?.level ?? 1);
  const roles = el("fieldset", "stack", el("legend", "", "Branch roles"),
    el("div", "grid", ...metadata.roles.map(({ id, label }) => el("label", "row",
      input("roles", "checkbox", { value: id, checked: account?.roles.includes(id) ?? false }), label))));
  const status = el("fieldset", "stack", el("legend", "", "Account access"),
    el("label", "row", input("active", "checkbox", { checked: account?.active ?? true }), "Account enabled"),
    el("label", "row", input("admin", "checkbox", { checked: account?.admin ?? false }), "Administrator"));
  const form = el("form", "stack",
    el("div", "grid", field("Username", username), field("Display name", displayName)),
    el("div", "grid", field(account ? "New password (optional)" : "Password", password), field("Clearance", clearance)),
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
    if (result.user.id === user?.id) user = result.user;
    go(user?.admin ? "personnel" : "overview");
  }, account ? "Save account" : "Create account");
  view.replaceChildren(pageTitle(account ? "Edit account" : "Create account"),
    el("div", "row", link("Cancel", "#personnel")), panel(form));
}

function showOwnAccount(view) {
  const current = input("currentPassword", "password", { required: true, autocomplete: "current-password", maxLength: 256 });
  const next = input("newPassword", "password", {
    required: true, autocomplete: "new-password", minLength: 8, maxLength: 256,
  });
  const confirmation = input("confirmPassword", "password", {
    required: true, autocomplete: "new-password", minLength: 8, maxLength: 256,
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
    panel(el("h2", "", user.displayName || user.username), el("p", "muted", user.username),
      el("div", "row", badge(`Level ${user.level}`), ...user.roles.map((role) =>
        badge(roleLabel(role), role === "site-command" ? "personnel" : role === "security" ? "comms" : "account")))),
    panel(panelTitle("Change password"), form));
}

async function render() {
  stopPolling();
  stopPolling = () => {};
  if (!user) {
    renderLogin();
    return;
  }
  const [requested, id, mode] = location.hash.slice(1).split("/");
  const page = Object.hasOwn(pages, requested) && (requested !== "personnel" || user.admin)
    ? requested : "overview";
  const view = mountShell(page, page === "files" && Boolean(id));
  view.append(notice("Loading…"));
  try {
    switch (page) {
      case "files": await showFiles(view, id, mode); break;
      case "comms": await showComms(view); break;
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
    await loadMetadata();
    await render();
  } catch (error) {
    user = null;
    renderLogin(error.message === "Sign in to continue." ? "" : error.message);
  }
}

void initialize();
