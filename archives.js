"use strict";

function archivePath(branch, category) {
  return `#files/branch/${encodeURIComponent(branch)}${category ? `/${encodeURIComponent(category)}` : ""}`;
}

function archiveIcon(type, key) {
  const image = el("img", "archive-icon");
  image.src = `archives/${type}/${encodeURIComponent(key)}.svg`;
  image.alt = "";
  image.draggable = false;
  return image;
}

function branchLogo(id) {
  const image = archiveIcon("branch", id === "command" ? "site-command" : id);
  image.className = "branch-logo";
  return image;
}

function archiveCard(name, href, image, detail) {
  return link(el("span", "archive-card-copy", image,
    el("span", "stack", el("strong", "", name), detail ? el("span", "muted", detail) : null)),
    href, "archive-card panel chrome");
}

async function showFiles(view, id, mode, categoryId) {
  const collection = await api("/documents");
  const branches = collection.archive_branches;
  if (id === "new") {
    if (!collection.can_create) throw new Error("Your account cannot create a draft.");
    const branch = branches.find((entry) => entry.id === mode && entry.id !== "mtf");
    showArchiveEditor(view, null, collection, branch, branch?.categories.find((entry) => entry.id === categoryId));
    return;
  }
  if (id && id !== "branch") {
    if (!/^\d+$/.test(id)) throw new Error("File not found.");
    const { document: record } = await api(`/documents/${id}`);
    const branch = branches.find((entry) => entry.id === record.branch);
    const category = branch?.categories.find((entry) => entry.id === record.category);
    if (mode === "edit") {
      if (!record.can_edit) throw new Error("Your account cannot edit this file.");
      showArchiveEditor(view, record, collection, branch, category);
    } else showArchiveDocument(view, record, branch, category);
    return;
  }

  const branch = mode && branches.find((entry) => entry.id === mode);
  const category = categoryId && branch?.categories.find((entry) => entry.id === categoryId);
  if (id === "branch" && (!branch || (categoryId && !category))) throw new Error("Archive folder not found.");

  const cards = el("div", "archive-grid");
  if (!branch) {
    for (const entry of branches.filter(({ id: branchId }) => branchId !== "mtf")) {
      cards.append(archiveCard(entry.name, archivePath(entry.id), archiveIcon("branch", entry.id)));
    }
  } else if (!category) {
    for (const entry of branch.categories) {
      cards.append(archiveCard(entry.name, archivePath(branch.id, entry.id),
        archiveIcon("category", entry.icon), entry.description));
    }
  }

  const draftAllowed = collection.can_create && (!branch || branch.id !== "mtf" && collection.branches.some((entry) => entry.id === branch.id));
  const draftPath = `#files/new${branch ? `/${branch.id}` : ""}${category ? `/${category.id}` : ""}`;
  const search = input("search", "search", { placeholder: "Search by title, category, or status…" });
  const listing = el("div", "stack");
  listing.setAttribute("aria-live", "polite");
  const scope = collection.documents.filter((record) => (!branch || record.branch === branch.id) &&
    (!category || record.category === category.id));
  const filter = () => {
    const term = search.value.trim().toLocaleLowerCase();
    cards.hidden = Boolean(term) || Boolean(category);
    if (!category && !term) {
      listing.replaceChildren();
      return;
    }
    const matches = scope.filter((record) => {
      const archiveBranch = branches.find((entry) => entry.id === record.branch);
      const archiveCategory = archiveBranch?.categories.find((entry) => entry.id === record.category);
      const keywords = [record.title, archiveBranch?.name, archiveCategory?.name, record.status].join(" ");
      return keywords.toLocaleLowerCase().includes(term);
    });
    listing.replaceChildren(matches.length ? el("ul", "list", ...matches.map(documentRow))
      : el("p", "muted", term ? "No files match your search." : "No files available in this category."));
  };
  search.addEventListener("input", filter);
  view.replaceChildren(
    pageTitle(category?.name || branch?.name || "Archives", category?.description || (branch ? "" : "Select a branch to browse its records.")),
    ...(branch ? [el("div", "row", category
      ? link(`Back to ${branch.name}`, archivePath(branch.id), "button ghost", "back")
      : link("Back to Archives", "#files", "button ghost", "back"))] : []),
    el("section", "panel chrome search-panel", field("Search files", search, "search"),
      draftAllowed ? link("New draft", draftPath, "button primary") : null), cards, listing);
  filter();
}

function archiveSafeLink(address) {
  try {
    const url = new URL(address);
    return ["https:", "http:", "mailto:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function archiveInline(text, depth = 0) {
  const fragment = document.createDocumentFragment();
  if (depth >= 8) {
    fragment.append(text);
    return fragment;
  }
  const marks = /\\([\\`*_~\[\]()|#.>+\-])|`([^`\n]+)`|\[((?:\\.|[^\]\\\n])+)\]\(([^\s)]+)\)|(\*\*\*|\*\*|__|~~|\*|_)(?=\S)((?:\\.|[^\\])*?\S)(?<!\\)\5/g;
  const tags = { "**": "strong", "__": "u", "~~": "s", "*": "em", "_": "em" };
  let cursor = 0;
  for (const match of text.matchAll(marks)) {
    const [raw, escaped, code, label, address, mark, contents] = match;
    fragment.append(text.slice(cursor, match.index));
    if (escaped) fragment.append(escaped);
    else if (code) fragment.append(el("code", "", code));
    else if (label) {
      const href = archiveSafeLink(address);
      if (href) {
        const anchor = link(archiveInline(label, depth + 1), href, "");
        anchor.target = "_blank";
        anchor.rel = "noopener noreferrer";
        fragment.append(anchor);
      } else fragment.append(raw);
    } else {
      const inline = archiveInline(contents, depth + 1);
      fragment.append(mark === "***" ? el("strong", "", el("em", "", inline)) : el(tags[mark], "", inline));
    }
    cursor = match.index + raw.length;
  }
  fragment.append(text.slice(cursor));
  return fragment;
}

const archiveListItem = /^( *)([-+*]|\d+\.) (.*)$/;

function archiveList(lines, start) {
  const [, indent, first] = lines[start].match(archiveListItem);
  const ordered = first.endsWith(".");
  const list = el(ordered ? "ol" : "ul");
  if (ordered) list.start = Number.parseInt(first, 10) || 1;
  let index = start;
  let previous;
  while (index < lines.length) {
    const match = lines[index].match(archiveListItem);
    if (!match || match[1].length < indent.length) break;
    const [, spaces, bullet, item] = match;
    if (spaces.length > indent.length && previous) {
      const nested = archiveList(lines, index);
      previous.append(nested.list);
      index = nested.index;
      continue;
    }
    if (bullet.endsWith(".") !== ordered) break;
    const task = !ordered && item.match(/^\[([ xX])\] (.*)$/);
    previous = el("li", task ? "archive-task" : "", task
      ? el("span", "archive-check", task[1] === " " ? "☐" : "☑") : null,
    archiveInline(task ? task[2] : item));
    list.append(previous);
    index += 1;
  }
  return { list, index };
}

function archiveCells(line) {
  return line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((cell) => cell.trim());
}

function archiveCopy(text, format) {
  if (format !== "markdown") return el("div", "archive-copy archive-plain", text);
  const copy = el("div", "archive-copy");
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  let paragraph;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const heading = line.match(/^(#{1,6}) (.*)$/);
    const quoted = line.match(/^> ?(.*)$/);
    const rule = /^\s*(?:---+|\*\*\*+)\s*$/.test(line);
    const tabular = line.includes("|") && lines[index + 1]?.includes("|") &&
      archiveCells(lines[index + 1]).every((cell) => /^:?-{3,}:?$/.test(cell));
    if (!line.trim() || heading || quoted || rule || line.startsWith("```") || tabular || archiveListItem.test(line)) {
      paragraph = null;
    }
    if (!line.trim()) continue;
    if (heading) copy.append(el(`h${Math.min(6, heading[1].length + 1)}`, "", archiveInline(heading[2])));
    else if (rule) copy.append(el("hr"));
    else if (quoted) {
      const quote = el("blockquote", "", archiveInline(quoted[1]));
      while (lines[index + 1]?.startsWith(">")) {
        index += 1;
        quote.append(el("br"), archiveInline(lines[index].replace(/^> ?/, "")));
      }
      copy.append(quote);
    } else if (line.startsWith("```")) {
      const code = [];
      while (index + 1 < lines.length && !lines[index + 1].startsWith("```")) code.push(lines[++index]);
      index += 1;
      copy.append(el("pre", "", el("code", "", code.join("\n"))));
    } else if (tabular) {
      const columns = archiveCells(line);
      const row = (tag, cells) => el("tr", "", ...columns.map((_, i) => el(tag, "", archiveInline(cells[i] ?? ""))));
      const body = el("tbody");
      index += 1;
      while (lines[index + 1]?.includes("|")) body.append(row("td", archiveCells(lines[++index])));
      copy.append(el("div", "archive-table", el("table", "", el("thead", "", row("th", columns)), body)));
    } else if (archiveListItem.test(line)) {
      const { list, index: next } = archiveList(lines, index);
      copy.append(list);
      index = next - 1;
    } else {
      if (!paragraph) {
        paragraph = el("p");
        copy.append(paragraph);
      } else paragraph.append(el("br"));
      paragraph.append(archiveInline(line));
    }
  }
  return copy;
}

function archiveLetterhead(edge) {
  const image = el("img");
  image.src = "archives/letterhead.png";
  image.alt = edge === "top" ? "SCP Foundation letterhead" : "";
  image.draggable = false;
  return el("div", `archive-letterhead-${edge}-group`, el("div", "archive-page-row",
    el("div", "archive-page-cell", el("div", `archive-letterhead archive-letterhead-${edge}`, image))));
}

function archiveSheet(...children) {
  return el("article", "archive-manuscript", archiveLetterhead("top"),
    el("div", "archive-page-body", el("div", "archive-page-row", el("div", "archive-page-cell",
      el("div", "archive-sheet-content", ...children)))), archiveLetterhead("bottom"));
}

function showArchiveDocument(view, record, branch, category) {
  const feedback = el("div", "stack");
  const actions = el("div", "row", branch
    ? link(`Back to ${category?.name || branch.name}`, archivePath(branch.id, category?.id), "button ghost", "back")
    : link("Back to Archives", "#files", "button ghost", "back"));
  actions.append(button("Print", () => window.print()));
  if (record.can_edit) actions.append(link("Edit file", `#files/${record.id}/edit`, "button ghost theme-personnel", "edit"));
  if (record.can_publish && record.status !== "published") {
    const publish = button("Publish file", async () => {
      publish.disabled = true;
      feedback.replaceChildren();
      try {
        const result = await api(`/documents/${record.id}/publish`, "POST");
        if (view.isConnected) showArchiveDocument(view, result.document, branch, category);
      } catch (error) {
        feedback.replaceChildren(notice(error.message, true));
      } finally {
        publish.disabled = false;
      }
    }, "primary");
    actions.append(publish);
  }
  view.replaceChildren(pageTitle(record.title), actions, feedback,
    el("div", "row archive-metadata", badge(branch?.name || roleLabel(record.branch), "files"),
      category ? badge(category.name, "files") : null, clearanceBadge(record.clearance),
      badge(record.status === "published" ? "Published" : "Draft", record.status === "published" ? "personnel" : "comms")),
    archiveSheet(el("h2", "archive-doc-title", record.title),
      el("p", "archive-byline", [record.author, dateLabel(record.updated_at)].filter(Boolean).join(" · ")),
      archiveCopy(record.body, record.body_format)));
}

function archiveEscapePlain(text) {
  return text.replace(/[\\`*_~\[\]()|#.>+\-]/g, "\\$&");
}

function archiveWrap(prefix, suffix, placeholder) {
  return (text, start, end) => {
    const inside = text.slice(start, end) || placeholder;
    if (start >= prefix.length && text.slice(start - prefix.length, start) === prefix &&
        text.slice(end, end + suffix.length) === suffix) {
      return { start: start - prefix.length, end: end + suffix.length, text: inside, from: 0, to: inside.length };
    }
    return { start, end, text: prefix + inside + suffix, from: prefix.length, to: prefix.length + inside.length };
  };
}

function archiveLines(transform) {
  return (text, selectionStart, selectionEnd) => {
    const start = selectionStart > 0 ? text.lastIndexOf("\n", selectionStart - 1) + 1 : 0;
    const last = text.indexOf("\n", selectionEnd > selectionStart && text[selectionEnd - 1] === "\n"
      ? selectionEnd - 1 : selectionEnd);
    const end = last < 0 ? text.length : last;
    const result = text.slice(start, end).split("\n").map(transform).join("\n");
    return { start, end, text: result, from: 0, to: result.length };
  };
}

window.addEventListener("beforeprint", () => {
  document.querySelector(".archive-editor")?.dispatchEvent(new Event("archive-print"));
});

function showArchiveEditor(view, record, collection, branchContext, categoryContext) {
  const branches = collection.branches.filter(({ id }) => id !== "mtf" || record?.branch === "mtf");
  if (record && !branches.some(({ id }) => id === record.branch)) {
    branches.push({ id: record.branch, name: branchContext?.name || roleLabel(record.branch) });
  }
  const title = input("title", "text", { required: true, maxLength: 160, value: record?.title ?? "" });
  const body = el("textarea", "archive-editor-body");
  Object.assign(body, { id: "archive-editor-body", name: "body", required: true, rows: 16,
    maxLength: 20000, value: record?.body ?? "", placeholder: "Write the contents of this file…" });
  const branch = select("branch", branchOptions(branches), branchContext?.id || record?.branch);
  const category = select("category", []);
  const clearance = select("clearance", levelOptions(user.level), record?.clearance ?? user.level);
  const fillCategories = (wanted) => {
    const options = collection.archive_branches.find((entry) => entry.id === branch.value)?.categories ?? [];
    category.replaceChildren(...options.map(({ id, name }) => Object.assign(el("option", "", name), { value: id })));
    if (options.some(({ id }) => id === wanted)) category.value = wanted;
  };
  fillCategories(categoryContext?.id || record?.category);
  branch.addEventListener("change", () => fillCategories(category.value));

  const bodyLabel = el("label", "sr-only", "File contents");
  bodyLabel.htmlFor = body.id;
  const writing = el("div", "archive-editor-writing", bodyLabel, body);
  const preview = el("div", "archive-editor-preview");
  preview.hidden = true;
  const pageName = el("h2", "archive-doc-title", title.value || "Untitled draft");
  title.addEventListener("input", () => { pageName.textContent = title.value || "Untitled draft"; });
  let converted = false;
  let lastPlainText = body.value;
  const format = () => record?.body_format === "plain" && (!converted || body.value === lastPlainText) ? "plain" : "markdown";
  const redraw = () => preview.replaceChildren(archiveCopy(body.value, format()));
  const editor = el("div", "archive-editor");
  editor.addEventListener("archive-print", redraw);
  const form = el("form", "stack archive-form");
  const draftControls = el("fieldset", "stack archive-draft-controls");
  const toolFeedback = el("p", "muted archive-tool-status");
  toolFeedback.setAttribute("role", "status");
  const setPreview = (enabled) => {
    if (enabled) redraw();
    preview.hidden = !enabled;
    writing.hidden = enabled;
    previewButton.setAttribute("aria-pressed", String(enabled));
    previewButton.textContent = enabled ? "Edit contents" : "Preview";
  };
  const edit = (transform) => {
    setPreview(false);
    const { value, selectionStart, selectionEnd } = body;
    const legacy = format() === "plain";
    const source = legacy ? archiveEscapePlain(value) : value;
    const start = legacy ? archiveEscapePlain(value.slice(0, selectionStart)).length : selectionStart;
    const end = legacy ? archiveEscapePlain(value.slice(0, selectionEnd)).length : selectionEnd;
    const change = transform(source, start, end);
    const editText = legacy ? source.slice(0, change.start) + change.text + source.slice(change.end) : change.text;
    const editStart = legacy ? 0 : change.start;
    const editEnd = legacy ? value.length : change.end;
    if (value.length - (editEnd - editStart) + editText.length > body.maxLength) {
      toolFeedback.textContent = `Formatting would exceed ${body.maxLength.toLocaleString()} characters.`;
      return;
    }
    if (legacy) {
      lastPlainText = value;
      converted = true;
    }
    body.focus();
    body.setSelectionRange(editStart, editEnd);
    // Chromium keeps insertText in the text area's native undo history.
    if (!document.execCommand("insertText", false, editText) && editText !== value.slice(editStart, editEnd)) {
      body.setRangeText(editText, editStart, editEnd);
    }
    body.setSelectionRange(change.start + change.from, change.start + change.to);
    toolFeedback.textContent = "";
  };
  const history = (action) => {
    setPreview(false);
    body.focus();
    document.execCommand(action);
  };
  const tool = (short, label, action, keys) => {
    const control = button(short, action);
    control.title = label;
    control.setAttribute("aria-label", label);
    if (keys) control.setAttribute("aria-keyshortcuts", `${keys} Meta+${keys.slice(8)}`);
    control.addEventListener("mousedown", (event) => event.preventDefault());
    return control;
  };
  const bold = () => edit(archiveWrap("**", "**", "bold text"));
  const italic = () => edit(archiveWrap("_", "_", "italic text"));
  const underline = () => edit(archiveWrap("__", "__", "underlined text"));
  const strikethrough = () => edit(archiveWrap("~~", "~~", "struck text"));
  const paragraphStyles = select("paragraph-style", [
    { value: "", label: "Text style" }, { value: "normal", label: "Normal text" },
    { value: "# ", label: "Heading 1" }, { value: "## ", label: "Heading 2" }, { value: "### ", label: "Heading 3" },
  ]);
  paragraphStyles.className = "field";
  paragraphStyles.setAttribute("aria-label", "Text style");
  paragraphStyles.addEventListener("change", () => {
    const style = paragraphStyles.value;
    if (style) edit(archiveLines((line) => (style === "normal" ? "" : style) + line.replace(/^#{1,6} /, "")));
    paragraphStyles.value = "";
  });
  const list = (prefix) => edit(archiveLines((line, index) => {
    const content = line.replace(/^( *)(?:[-+*]|\d+\.) (?:\[[ xX]\] )?/, "$1");
    const indent = content.match(/^ */)[0];
    return indent + (prefix === "number" ? `${index + 1}. ` : prefix) + content.slice(indent.length);
  }));
  const url = input("url", "text", { required: true, placeholder: "https://…" });
  const urlText = input("link-text", "text", { required: true });
  const linkForm = el("form", "stack", field("Link text", urlText), field("Address", url));
  const linkDialog = el("dialog", "archive-link-dialog", el("h2", "", "Insert link"), linkForm);
  linkDialog.setAttribute("aria-label", "Insert link");
  const insert = el("button", "button primary", "Insert");
  insert.type = "submit";
  linkForm.append(el("div", "row", insert, button("Cancel", () => linkDialog.close())));
  const openLink = () => {
    setPreview(false);
    urlText.value = body.value.slice(body.selectionStart, body.selectionEnd) || "Link text";
    url.value = "";
    url.setCustomValidity("");
    linkDialog.showModal();
    url.focus();
  };
  url.addEventListener("input", () => url.setCustomValidity(""));
  linkForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const address = archiveSafeLink(url.value.trim());
    if (!address) {
      url.setCustomValidity("Enter an HTTPS, HTTP, or mailto address.");
      url.reportValidity();
      return;
    }
    linkDialog.close();
    edit((text, start, end) => {
      const label = archiveEscapePlain(urlText.value);
      const punctuation = address.replaceAll("(", "%28").replaceAll(")", "%29");
      return { start, end, text: `[${label}](${punctuation})`, from: 1, to: label.length + 1 };
    });
  });
  const block = (contents) => edit((text, start, end) => {
    const front = start && text[start - 1] !== "\n" ? "\n\n" : "";
    const tail = end < text.length && text[end] !== "\n" ? "\n\n" : "\n";
    const value = front + contents + tail;
    return { start, end, text: value, from: value.length, to: value.length };
  });
  const previewButton = button("Preview", () => setPreview(preview.hidden));
  previewButton.setAttribute("aria-pressed", "false");
  const toolbar = el("div", "archive-toolbar chrome",
    el("div", "archive-tools", tool("↶", "Undo", () => history("undo"), "Control+Z"),
      tool("↷", "Redo", () => history("redo"), "Control+Shift+Z")),
    el("div", "archive-tools", paragraphStyles, tool("B", "Bold", bold, "Control+B"),
      tool("I", "Italic", italic, "Control+I"), tool("U", "Underline", underline, "Control+U"),
      tool("S", "Strikethrough", strikethrough), tool("Link", "Insert link", openLink, "Control+K")),
    el("div", "archive-tools", tool("• List", "Bulleted list", () => list("- ")),
      tool("1. List", "Numbered list", () => list("number")), tool("☐ List", "Checklist", () => list("- [ ] ")),
      tool("Indent", "Increase list indent", () => edit(archiveLines((line) => `  ${line}`))),
      tool("Outdent", "Decrease list indent", () => edit(archiveLines((line) => line.replace(/^ {1,2}/, "")))),
      tool("Quote", "Block quote", () => edit(archiveLines((line) => `> ${line.replace(/^> ?/, "")}`))),
      tool("Code", "Inline code", () => edit(archiveWrap("`", "`", "code"))),
      tool("Rule", "Horizontal rule", () => block("---")),
      tool("Table", "Insert table", () => block("| Column 1 | Column 2 |\n| --- | --- |\n| Entry | Entry |"))),
    el("div", "archive-tools", previewButton, button("Print", () => window.print())));
  toolbar.setAttribute("role", "group");
  toolbar.setAttribute("aria-label", "Document formatting");
  form.addEventListener("keydown", (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing) return;
    const key = event.key.toLowerCase();
    if (key === "s") {
      event.preventDefault();
      if (!linkDialog.open) form.requestSubmit();
      return;
    }
    const commands = { b: bold, i: italic, u: underline, k: openLink };
    if (event.target === body && commands[key]) {
      event.preventDefault();
      commands[key]();
    }
  });
  editor.append(toolbar, toolFeedback, archiveSheet(pageName, writing, preview));
  draftControls.append(field("Title", title), el("div", "grid", field("Branch", branch),
    field("Category", category), field("Clearance", clearance)), editor);
  form.append(draftControls);
  body.addEventListener("invalid", () => setPreview(false));
  submitForm(form, async (values) => {
    const payload = {
      title: values.get("title").trim(), body: values.get("body"), body_format: format(),
      branch: values.get("branch"), category: values.get("category"), clearance: Number(values.get("clearance")),
    };
    if (record?.revision != null) payload.revision = record.revision;
    draftControls.disabled = true;
    try {
      const result = record ? await api(`/documents/${record.id}`, "PATCH", payload) : await api("/documents", "POST", payload);
      if (view.isConnected) go(`files/${result.document.id}`);
    } finally {
      draftControls.disabled = false;
    }
  }, record?.status === "published" ? "Save changes" : "Save draft");
  const back = record ? `#files/${record.id}` : branchContext ? archivePath(branchContext.id, categoryContext?.id) : "#files";
  view.replaceChildren(pageTitle(record ? "Edit file" : "New draft"),
    el("div", "row", link("Cancel", back)), panel(form), linkDialog);
}
