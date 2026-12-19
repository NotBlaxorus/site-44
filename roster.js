"use strict";

function rosterOrder(a, b) {
  return a.position - b.position || a.name.localeCompare(b.name) || a.id - b.id;
}

function rosterSectionLink(label, path, active) {
  const item = link(label, path, `button ghost${active ? " active" : ""}`);
  if (active) item.setAttribute("aria-current", "page");
  return item;
}

function rosterText(label, name, value = "", required = false, maxLength = 80) {
  return field(label, input(name, "text", { value, required, maxLength }));
}

function rosterNumber(label, name, value, min = 0, required = false) {
  return field(label, input(name, "number", { value: value ?? "", min, max: 10000, required, step: 1 }));
}

const securityRankIcons = {
  private: "private", pvt: "private", "private first class": "pfc", pfc: "pfc", specialist: "spc", spc: "spc",
  "lance corporal": "lcpl", lcpl: "lcpl", corporal: "cpl", cpl: "cpl", sergeant: "sgt", sgt: "sgt",
  "staff sergeant": "ssgt", ssgt: "ssgt", "sergeant first class": "sfc", sfc: "sfc", "master sergeant": "msgt", msgt: "msgt",
  lieutenant: "lt", lt: "lt", captain: "captain", capt: "captain", cpt: "captain", major: "major", maj: "major",
};
const ethicsRankIcons = {
  chairman: "chairman", ecchm: "chairman", "senior liaison": "senior-liaison", srecl: "senior-liaison",
  liaison: "liaison", ecl: "liaison", "junior liaison": "junior-liaison", jrecl: "junior-liaison",
};
const mosIcons = new Map([
  ["JNCO Cadre", "jnco-cadre"], ["Basic Officer Leader Course (BOLC)", "basic-officer-leader-course"],
  ["Gamemaster", "gamemaster"], ["Advanced Designated Marksman (ADM)", "advanced-designated-marksman"],
  ["Machine Gunner Course", "machine-gunner-course"], ["TIER-1 Basic Combat Medic (68W)", "68w-medic-tier-1"],
  ["Urban Breaching Course", "urban-breaching-course"], ["Sniper School", "sniper-school"],
  ["88M Motor Transport Operator", "88m-motor-transport-operator"], ["Navigator Cadre (NC)", "navigator-cadre"],
  ["Heavy Anti-armor Weapons Crewman (11H)", "11h-heavy-anti-armor"], ["Grenadier Certification", "grenadier-certification"],
  ["Light Anti-armor Weapons Crewman (11L)", "11l-light-anti-armor"], ["Reconnaissance Training (RTAP)", "reconnaissance-training"],
  ["Combat Engineer (12B)", "12b-combat-engineer"], ["TIER-2 Advanced Combat Medic (68W)", "68w-medic-tier-2"],
  ["TIER-3 Senior Combat Medic (68W)", "68w-medic-tier-3"], ["TIER-4 Surgical Combat Medic (68W)", "68w-medic-tier-4"],
]);

function mosIcon(name) {
  const key = mosIcons.get(name);
  if (!key) return null;
  const image = archiveIcon("mos", key);
  image.className = "roster-mos-icon";
  return image;
}

async function showRoster(view, section, detail) {
  let data = await api("/roster");
  let resultMessage = "";
  const legacyGrouping = (entry) => entry?.account_branch === "mtf";
  const unit = () => data.units.find((entry) => String(entry.id) === section && !legacyGrouping(entry));
  const rankById = (id) => data.ranks.find((rank) => rank.id === id);
  const unitById = (id) => data.units.find((entry) => entry.id === id);
  const personById = (id) => data.people.find((person) => person.id === id);
  const assignmentsFor = (person) => data.assignments.filter((assignment) => assignment.user_id === person.id);
  const additionalRanks = () => data.people.flatMap(person => Object.values(person.branch_ranks ?? {})
    .map(rank_id => ({ user_id: person.id, rank_id })));
  const assignedTo = (rank) => [...data.assignments, ...additionalRanks()]
    .filter((assignment) => assignment.rank_id === rank.id);
  const localRanks = (entry) => data.ranks.filter((rank) => rank.unit_id === entry.id).sort(rosterOrder);
  const children = (parent) => data.units.filter((entry) => entry.parent_id === parent)
    .flatMap((entry) => legacyGrouping(entry) ? children(entry.id) : [entry]).sort(rosterOrder);
  const unitPath = (entry) => {
    const path = [];
    for (let current = entry; current && !path.includes(current); current = unitById(current.parent_id)) path.unshift(current);
    return path;
  };
  const fullUnitName = (entry) => unitPath(entry).filter((ancestor) => !legacyGrouping(ancestor)).map(({ name }) => name).join(" / ");
  const rankBranch = (rank) => {
    const path = unitPath(unitById(rank?.unit_id));
    return unitById(rank?.branch_unit_id) ?? path.findLast(unit => unit.account_branch) ?? path[0];
  };
  const rankLabel = (rank) => [fullUnitName(unitById(rank.unit_id)), rank.name].filter(Boolean).join(" / ");
  const canManageMembers = () => data.can_manage || Boolean(data.managed_branches?.length);
  const memberBranches = person => data.units.filter(unit => unit.account_branch && !legacyGrouping(unit) && person.rank_branch_ids?.includes(unit.id));
  const canReview = (id) => (data.promotion_branches ?? []).includes(id);
  const readyFor = (id) => (data.promotion_ready ?? []).filter((entry) => entry.unit_id === id);
  function promotionBadge(person, branch) {
    const ready = readyFor(branch).find((entry) => entry.user_id === person);
    return ready ? badge("Promotion ready", "mint") : null;
  }
  function rankIcon(rank) {
    const branch = rankBranch(rank)?.account_branch;
    for (const value of [rank.abbr, rank.name]) {
      const tag = value.trim().toLowerCase().replace(/[‐‑‒–—−]/g, "-");
      let type = "security-rank";
      let key = Object.hasOwn(securityRankIcons, tag) && securityRankIcons[tag];
      if (branch === "ethics" && Object.hasOwn(ethicsRankIcons, tag)) {
        type = "ethics-rank";
        key = ethicsRankIcons[tag];
      }
      if (branch === "site-command") {
        const council = tag.match(/^[o0]5-(1[01]|[1-9])$/);
        if (council || ["sd", "site director", "asd", "assistant site director"].includes(tag)) {
          type = "command-rank";
          key = council ? `o5-${council[1]}` : (tag === "sd" || tag === "site director" ? "site-director" : "assistant-site-director");
        }
      }
      if (key) {
        const image = archiveIcon(type, key);
        image.className = "roster-rank-icon";
        return image;
      }
    }
    return null;
  }
  const rankEligible = (person, rank, explicit = false) => {
    const branch = rankBranch(rank);
    return person?.rank_branch_ids?.includes(branch?.id) || (explicit && !branch?.account_branch);
  };
  const availableSlots = (rank) => rank.capacity === null ? Infinity : Math.max(0, rank.capacity - assignedTo(rank).length);
  const activeUnassigned = () => {
    const assigned = new Set(data.assignments.map(({ user_id }) => user_id));
    return data.people.filter((person) => person.active && !assigned.has(person.id));
  };

  function editDialog(title, controls, label, payload, message, redirect) {
    const form = el("form", "stack", ...controls);
    const heading = el("h2", "", title);
    const dialog = el("dialog", "roster-dialog panel chrome stack", heading, form);
    dialog.setAttribute("aria-label", title);
    submitForm(form, async (values) => {
      const updated = await api("/roster", "POST", payload(values));
      if (!view.isConnected) return;
      data = updated;
      dialog.close();
      if (redirect) go(redirect);
      else {
        resultMessage = message;
        paint();
        view.querySelector("h1")?.focus();
      }
    }, label);
    const submit = form.querySelector('button[type="submit"]');
    submit.parentElement.append(button("Cancel", () => { if (!submit.disabled) dialog.close(); }));
    dialog.addEventListener("cancel", (event) => { if (submit.disabled) event.preventDefault(); });
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    view.append(dialog);
    dialog.showModal();
  }

  function confirmRoster(title, description, label, payload, message, redirect) {
    editDialog(title, [el("p", "muted", description)], label, () => payload, message, redirect);
  }

  function unitEditor(entry, parent) {
    const canBeParent = data.units.filter((option) => (!legacyGrouping(option) || option.id === entry?.parent_id) &&
      (!entry || !unitPath(option).includes(entry)))
      .sort((a, b) => fullUnitName(a).localeCompare(fullUnitName(b)));
    const parentSelect = select("parent_id", [{ value: "", label: "None (top-level branch)" },
      ...canBeParent.map((option) => ({ value: option.id, label: fullUnitName(option) || "Existing parent" }))], entry?.parent_id ?? parent?.id ?? "");
    const neighbors = children(entry?.parent_id ?? parent?.id ?? null);
    editDialog(entry ? "Edit unit" : parent ? "Add unit" : "New branch", [
      rosterText("Name", "name", entry?.name, true, 96), rosterText("Abbreviation", "abbr", entry?.abbr, false, 24),
      field("Parent unit", parentSelect), rosterNumber("Display order", "position", entry?.position ?? Math.min(10000, (neighbors.at(-1)?.position ?? -1) + 1), 0, true),
    ], "Save unit", (values) => ({
      action: "save_unit", id: entry?.id, name: values.get("name").trim(), abbr: values.get("abbr").trim(),
      position: Number(values.get("position")), parent_id: values.get("parent_id") ? Number(values.get("parent_id")) : null,
    }), entry ? "Unit updated." : "Unit created.");
  }

  function rankEditor(entry, rank) {
    const options = rank && assignedTo(rank).length ? [entry] : data.units.filter((option) => !legacyGrouping(option));
    const unitSelect = select("unit_id", options.slice().sort((a, b) => fullUnitName(a).localeCompare(fullUnitName(b)))
      .map((option) => ({ value: option.id, label: fullUnitName(option) })), rank?.unit_id ?? entry.id);
    const siblings = localRanks(entry);
    editDialog(rank ? "Edit rank" : "Add rank", [
      rosterText("Name", "name", rank?.name, true, 96), rosterText("Abbreviation", "abbr", rank?.abbr, false, 24),
      field("Unit", unitSelect), rosterNumber("Slots (blank for unlimited)", "capacity", rank?.capacity, 1),
      rosterNumber("Display order", "position", rank?.position ?? Math.min(10000, (siblings.at(-1)?.position ?? -1) + 1), 0, true),
    ], "Save rank", (values) => ({
      action: "save_rank", id: rank?.id, unit_id: Number(values.get("unit_id")), name: values.get("name").trim(),
      abbr: values.get("abbr").trim(), position: Number(values.get("position")),
      capacity: values.get("capacity") === "" ? null : Number(values.get("capacity")),
    }), rank ? "Rank updated." : "Rank created.");
  }

  function rankSelect(name, initial, include = () => true) {
    const choices = data.ranks.filter((rank) => (rank.id === initial || !legacyGrouping(unitById(rank.unit_id))) && include(rank)).sort((a, b) => {
      const pathOrder = fullUnitName(unitById(a.unit_id)).localeCompare(fullUnitName(unitById(b.unit_id)));
      return pathOrder || rosterOrder(a, b);
    });
    const control = select(name, [{ value: "", label: "Choose a rank…" }, ...choices.map((rank) => ({
      value: rank.id, label: rankLabel(rank),
    }))], initial ?? "");
    control.required = true;
    return control;
  }

  function signedRequirements(assignment, transition) {
    return data.signoffs.filter((record) => record.assignment_id === assignment.id && record.transition_id === transition.id);
  }

  function promotionProgress(assignment, transition) {
    const completed = signedRequirements(assignment, transition);
    const pending = transition.requirements.filter((requirement) => !completed.some((record) => record.requirement === requirement));
    const due = Date.parse(assignment.assigned_at) + transition.min_days * 86400000;
    const days = Math.max(0, Math.ceil((due - Date.now()) / 86400000));
    return { completed, pending, days };
  }

  function assignmentUnavailable(title, message, person) {
    const accounts = person ? link("Manage account", `#personnel/${person.id}`, "button ghost") :
      link("View unassigned accounts", "#roster/unassigned", "button ghost");
    const dialog = el("dialog", "roster-dialog panel chrome stack", el("h2", "", title), notice(message));
    dialog.setAttribute("aria-label", title);
    dialog.append(el("div", "row", accounts, button("Close", () => dialog.close())));
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    accounts.addEventListener("click", () => dialog.close());
    view.append(dialog);
    dialog.showModal();
  }

  function assignmentEditor({ person, target, assignment, move = false }) {
    const assignmentLabel = move ? "Move assignment" : assignment ? "Edit assignment" : "Assign person";
    if (person && target && target.id !== assignment?.rank_id && !rankEligible(person, target, true)) {
      assignmentUnavailable(assignmentLabel, "This account needs the destination branch in Personnel before it can move to this rank.", person);
      return;
    }
    const eligiblePeople = person ? [] : activeUnassigned().filter((entry) => target && rankEligible(entry, target, true))
      .sort((a, b) => accountLabel(a).localeCompare(accountLabel(b)));
    if (!person && !eligiblePeople.length) {
      assignmentUnavailable(assignmentLabel, "No active unassigned accounts are eligible for this rank.");
      return;
    }
    const userSelect = select("user_id", person ? [] : [
      { value: "", label: "Choose an account…" },
      ...eligiblePeople.map((entry) => ({ value: entry.id, label: `${entry.displayName || entry.username} (${entry.username})` })),
    ], "");
    userSelect.required = true;
    const rankControl = target ? null : rankSelect("rank_id", null,
      (rank) => rank.id !== assignment?.rank_id && rankEligible(person, rank));
    if (rankControl?.options.length === 1) {
      assignmentUnavailable(assignmentLabel, person.rank_branch_ids?.length ?
        "There are no available rank choices in this account's eligible branches." :
        "Add a branch role for this account in Personnel before choosing a rank here.", person);
      return;
    }
    const hint = el("p", "muted roster-hint");
    const showHint = () => {
      const destination = target ?? rankById(Number(rankControl.value));
      if (!destination) { hint.textContent = ""; return; }
      const rule = assignment && data.transitions.find(({ from_rank_id, to_rank_id }) =>
        from_rank_id === assignment.rank_id && to_rank_id === destination.id);
      const pending = rule && promotionProgress(assignment, rule);
      const slots = availableSlots(destination);
      const lines = [];
      if (destination.id !== assignment?.rank_id && slots !== Infinity) lines.push(`${slots} open ${slots === 1 ? "slot" : "slots"}.`);
      if (pending?.pending.length) lines.push(`${pending.pending.length} promotion ${pending.pending.length === 1 ? "requirement needs" : "requirements need"} sign-off.`);
      if (pending?.days) lines.push(`${pending.days} ${pending.days === 1 ? "day" : "days"} remaining in current rank.`);
      hint.textContent = lines.join(" ");
    };
    showHint();
    rankControl?.addEventListener("change", showHint);
    editDialog(assignmentLabel, [
      person ? el("p", "", accountLabel(person)) : field("Person", userSelect),
      target ? el("p", "muted", rankLabel(target)) : field("Rank", rankControl),
      hint, rosterText("Position (optional)", "billet", assignment?.billet, false, 96),
      rosterText("Callsign (optional)", "callsign", assignment?.callsign, false, 24),
    ], "Save assignment", (values) => ({
      action: "assign", user_id: person?.id ?? Number(values.get("user_id")),
      rank_id: target?.id ?? Number(values.get("rank_id")), callsign: values.get("callsign").trim(), billet: values.get("billet").trim(),
    }), move ? "Assignment moved." : "Assignment saved.");
  }

  function transitionEditor(transition) {
    const from = rankSelect("from_rank_id", transition?.from_rank_id);
    const to = rankSelect("to_rank_id", transition?.to_rank_id);
    const requirements = el("textarea");
    Object.assign(requirements, { name: "requirements", rows: 5, value: transition?.requirements.join("\n") ?? "" });
    editDialog(transition ? "Edit promotion path" : "Add promotion path", [
      field("Current rank", from), field("Promotion rank", to), rosterNumber("Minimum days in rank", "min_days", transition?.min_days ?? 0, 0, true),
      field("Requirements (one per line)", requirements),
    ], "Save promotion path", (values) => ({
      action: "save_transition", id: transition?.id, from_rank_id: Number(values.get("from_rank_id")),
      to_rank_id: Number(values.get("to_rank_id")), min_days: Number(values.get("min_days")),
      requirements: values.get("requirements").split(/\r?\n/).map((line) => line.trim()).filter(Boolean),
    }), transition ? "Promotion path updated." : "Promotion path created.");
  }

  function unitTree(parentId) {
    const level = el("ul", "roster-unit-tree");
    for (const entry of children(parentId)) {
      const selected = unit()?.id === entry.id;
      const component = link(el("span", "roster-branch-content",
        entry.account_branch ? branchLogo(entry.account_branch) : null, el("span", "", entry.name),
        canReview(entry.id) && readyFor(entry.id).length ? badge(String(readyFor(entry.id).length), "mint") : null), `#roster/${entry.id}`,
        `roster-unit-link${selected ? " current" : ""}`);
      if (selected) component.setAttribute("aria-current", "page");
      if (parentId !== null && entry.abbr) component.prepend(el("span", "roster-unit-code", entry.abbr));
      const descendants = unitTree(entry.id);
      level.append(el("li", "", component, descendants.childElementCount ? descendants : null));
    }
    return level;
  }

  function strength(ranks) {
    return {
      filled: ranks.reduce((count, rank) => count + assignedTo(rank).length, 0),
      open: ranks.reduce((count, rank) => count + (rank.capacity === null ? 0 : availableSlots(rank)), 0),
      unlimited: ranks.filter((rank) => rank.capacity === null).length,
    };
  }

  function strengthSummary(ranks) {
    const counts = strength(ranks);
    const metric = (value, label) => el("div", "roster-metric", el("strong", "", String(value)), el("span", "muted", label));
    return el("div", "roster-metrics", metric(counts.filled, "Assigned"), metric(counts.open, "Vacant slots"),
      metric(counts.unlimited, "Unlimited ranks"));
  }

  function branchCard(entry, topLevel = false) {
    const applicable = data.ranks.filter((rank) => unitPath(unitById(rank.unit_id)).includes(entry));
    const { filled, open, unlimited } = strength(applicable);
    const mark = entry.account_branch ? branchLogo(entry.account_branch) :
      !topLevel && entry.abbr ? el("span", "roster-branch-mark", entry.abbr) : null;
    return link(el("span", "roster-branch-content", mark,
      el("span", "stack", el("strong", "", entry.name), canReview(entry.id) ? el("span", "", `${readyFor(entry.id).length} promotion ready`) : null, el("span", "muted",
        `${filled} assigned · ${open} vacant${unlimited ? ` · ${unlimited} unlimited` : ""}`))),
      `#roster/${entry.id}`, "roster-branch-card panel chrome");
  }

  function personLink(personId, name = accountLabel(personById(personId))) {
    return link(name ?? `Account #${personId}`, `#roster/person/${personId}`, "roster-person-link");
  }

  function rosterTable(headers, rows) {
    const heading = el("tr", "", ...headers.map((name) => {
      const cell = el("th", "", name);
      cell.scope = "col";
      return cell;
    }));
    const scroll = el("div", "roster-table-scroll", el("table", "roster-table", el("thead", "", heading), el("tbody", "", ...rows)));
    scroll.tabIndex = 0;
    scroll.setAttribute("role", "region");
    scroll.setAttribute("aria-label", "Roster entries");
    return scroll;
  }

  function rosterRow(cells) {
    return el("tr", "", ...cells.map((value) => el("td", "", value)));
  }

  function rankPanel(entry, rank) {
    const assigned = assignedTo(rank).sort((a, b) => (accountLabel(personById(a.user_id)) || "").localeCompare(accountLabel(personById(b.user_id)) || ""));
    const vacancies = availableSlots(rank);
    const occupancy = rank.capacity === null ? `${assigned.length} assigned · Unlimited slots` : `${assigned.length} / ${rank.capacity} filled`;
    const indicator = rank.capacity === null ? null : el("progress", "roster-occupancy");
    if (indicator) {
      indicator.max = Math.max(1, rank.capacity);
      indicator.value = assigned.length;
      indicator.setAttribute("aria-label", `${rank.name} occupancy. ${occupancy}`);
    }
    const row = (assignment) => {
      const entry = rosterRow([el("span", "row", personLink(assignment.user_id),
        promotionBadge(assignment.user_id, rankBranch(rank)?.id)), assignment.billet || "—", assignment.callsign || "—"]);
      if (assignment.id && data.can_manage && personById(assignment.user_id)?.active) {
        const person = entry.querySelector("a");
        person.draggable = true;
        person.addEventListener("dragstart", (event) => {
          event.dataTransfer.setData("application/x-site44-assignment", String(assignment.id));
          event.dataTransfer.effectAllowed = "move";
        });
      }
      return entry;
    };
    const peopleTable = assigned.length ? rosterTable(["Person", "Position", "Callsign"], assigned.map(row)) :
      el("p", "muted", "No personnel assigned.");
    const head = el("div", "roster-rank-head",
      el("div", "stack", el("div", "row", rankIcon(rank), el("h3", "", rank.name), rank.abbr ? badge(rank.abbr, "roster") : null),
        el("div", "row", el("span", "muted", occupancy), vacancies > 0 && vacancies !== Infinity ? badge(`${vacancies} vacant`, "mint") :
          vacancies === 0 ? badge("Full", "personnel") : null), indicator),
      data.can_manage ? el("div", "row roster-actions",
        vacancies > 0 ? button("Assign person", () => assignmentEditor({ target: rank }), "primary") : null,
        button("Edit rank", () => rankEditor(entry, rank)),
        assigned.length === 0 ? button("Remove rank", () => confirmRoster("Remove rank", `Remove ${rank.name} from ${entry.name}?`, "Remove rank",
          { action: "delete_rank", id: rank.id }, "Rank removed."), "ghost theme-error") : null) : null);
    if (data.can_manage && vacancies > 0) {
      head.addEventListener("dragover", (event) => {
        if (!event.dataTransfer.types.includes("application/x-site44-assignment")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        head.classList.add("roster-drop-ready");
      });
      head.addEventListener("dragleave", (event) => {
        if (!head.contains(event.relatedTarget)) head.classList.remove("roster-drop-ready");
      });
      head.addEventListener("drop", (event) => {
        head.classList.remove("roster-drop-ready");
        const key = event.dataTransfer.getData("application/x-site44-assignment");
        if (!key) return;
        event.preventDefault();
        const assignment = data.assignments.find((entry) => String(entry.id) === key);
        const person = assignment && personById(assignment.user_id);
        if (person?.active && assignment.rank_id !== rank.id) assignmentEditor({ person, assignment, target: rank, move: true });
      });
    }
    return el("section", "roster-rank stack", head, peopleTable);
  }

  function organization() {
    const entry = unit();
    if (!entry) {
      const roots = children(null);
      return panel(panelTitle("Organization", "roster"), strengthSummary(data.ranks), roots.length
        ? el("div", "roster-branch-grid", ...roots.map((entry) => branchCard(entry, true))) : el("p", "muted", "No branches have been added."));
    }
    const ranks = localRanks(entry);
    const subunits = children(entry.id);
    const parents = unitPath(entry).slice(0, -1).filter((parent) => !legacyGrouping(parent));
    const breadcrumb = el("nav", "row roster-breadcrumb", link("Organization", "#roster", ""));
    breadcrumb.setAttribute("aria-label", "Unit path");
    for (const ancestor of parents) breadcrumb.append(el("span", "muted", "/"), link(ancestor.name, `#roster/${ancestor.id}`, ""));
    breadcrumb.append(el("span", "muted", "/"), el("span", "", entry.name));
    const region = el("div", "stack roster-unit-view",
      panel(breadcrumb, panelTitle(entry.name, "book"), strengthSummary(ranks),
        data.can_manage ? el("div", "row roster-actions", button("Add unit", () => unitEditor(null, entry)),
          button("Add rank", () => rankEditor(entry, null), "primary"), button("Edit unit", () => unitEditor(entry)),
          !ranks.length && !subunits.length ? button("Remove unit", () => confirmRoster("Remove unit", `Remove ${entry.name} from the roster?`, "Remove unit",
            { action: "delete_unit", id: entry.id }, "Unit removed.", parents.length ? `roster/${parents.at(-1).id}` : "roster"), "ghost theme-error") : null) : null));
    if (canReview(entry.id)) {
      const ready = readyFor(entry.id);
      region.append(panel(panelTitle(`Promotion ready (${ready.length})`, "personnel"), ready.length
        ? rosterTable(["Person", "Current rank", "Eligible promotion"], ready.map(member =>
          rosterRow([personLink(member.user_id), member.rank, el("span", "row", badge(member.target, "mint"))])))
        : el("p", "muted", "No personnel are currently eligible for promotion.")));
    }
    if (subunits.length) region.append(panel(panelTitle("Subunits", "folder"), el("div", "roster-branch-grid", ...subunits.map((child) => branchCard(child)))));
    const rankOrder = select("rank-order", [{ value: "descending", label: "Highest rank first" }, { value: "ascending", label: "Lowest rank first" }]);
    const rankList = el("div", "stack");
    const sortRanks = () => rankList.replaceChildren(...(rankOrder.value === "descending" ? ranks.slice().reverse() : ranks)
      .map((rank) => rankPanel(entry, rank)));
    rankOrder.addEventListener("change", sortRanks);
    sortRanks();
    region.append(panel(panelTitle("Ranks and slots", "personnel"), ranks.length ? field("Sort ranks", rankOrder) : null,
      ranks.length ? rankList : el("p", "muted", "No ranks have been added to this unit.")));
    return region;
  }

  function peopleDirectory(onlyUnassigned) {
    const search = input("q", "search", { placeholder: "Name, username, or callsign…" });
    const records = el("div", "stack");
    const count = el("p", "muted roster-result-count");
    count.setAttribute("role", "status");
    const byPerson = new Map();
    for (const record of [...data.assignments, ...additionalRanks()]) {
      const rank = rankById(record.rank_id);
      if (!rank) continue;
      const placements = byPerson.get(record.user_id) ?? [];
      placements.push({ record, rank, branch: rankBranch(rank), unit: unitById(rank.unit_id) });
      byPerson.set(record.user_id, placements);
    }
    const command = placement => Number(placement.branch?.account_branch === "site-command");
    const compareRank = (a, b) => command(b) - command(a) || b.rank.position - a.rank.position;
    const normalize = value => value.normalize("NFD").replace(/\p{M}/gu, "").replace(/[‐‑‒–—−]/g, "-").toLocaleLowerCase();
    const candidates = data.people.flatMap(person => {
      const placements = byPerson.get(person.id) ?? [];
      if (onlyUnassigned === Boolean(placements.length)) return [];
      // Primary assignments come first and win ties.
      const highest = placements.reduce((best, item) => !best || compareRank(item, best) < 0 ? item : best, null);
      const active = accountLabel(person) ?? person.displayName;
      const name = active === person.displayName ? active : active.replace(/^\[[^\]]+\]\s+/, "");
      const searchable = normalize([active, person.username, person.displayName, ...(person.mos ?? []),
        ...placements.flatMap(({ rank, record, unit }) => [rank.name, rank.abbr, record.callsign, record.billet, fullUnitName(unit)])].join(" "));
      return [{ person, highest, name, searchable }];
    });
    const choices = (label, values) => [{ value: "", label }, ...values.sort((a, b) => a.label.localeCompare(b.label))];
    const branches = new Map(candidates.flatMap(({ highest }) => highest?.branch ? [[highest.branch.id, highest.branch.name]] : []));
    const branchFilter = select("member-branch", choices("All branches", Array.from(branches, ([value, label]) => ({ value, label }))), "");
    const ranks = new Set(candidates.flatMap(({ highest }) => highest ? [highest.rank.name] : []));
    const rankFilter = select("member-rank", choices("All ranks", Array.from(ranks, label => ({ value: label, label }))), "");
    const mosFilter = select("member-mos", choices("All qualifications", (data.mos_options ?? []).map(label => ({ value: label, label }))), "");
    const order = select("member-order", [
      { value: "highest", label: "Highest rank first" }, { value: "lowest", label: "Lowest rank first" },
      { value: "name", label: "Name (A–Z)" }, { value: "unit", label: "Branch (A–Z)" },
    ], "highest");
    const refresh = () => {
      const terms = normalize(search.value.trim()).split(/\s+/);
      const matching = candidates.filter(({ person, highest, searchable }) => terms.every(term => searchable.includes(term)) &&
        (!branchFilter.value || String(highest?.branch?.id) === branchFilter.value) &&
        (!rankFilter.value || highest?.rank.name === rankFilter.value) &&
        (!mosFilter.value || person.mos?.includes(mosFilter.value)));
      matching.sort((a, b) => {
        const nameOrder = a.name.localeCompare(b.name);
        if (onlyUnassigned || order.value === "name") return nameOrder;
        const branchOrder = order.value === "unit" ? (a.highest.branch?.name ?? "").localeCompare(b.highest.branch?.name ?? "") : 0;
        const rankOrder = compareRank(a.highest, b.highest) * (order.value === "lowest" ? -1 : 1);
        return branchOrder || rankOrder || nameOrder;
      });
      const rows = matching.map(({ person, highest, name }) => {
        const account = person.username ? el("span", "muted", person.username) : null;
        const personCell = el("div", "stack roster-table-person", personLink(person.id, name), account,
          !person.active ? badge("Disabled", "error") : null);
        if (!highest) return rosterRow([personCell,
          person.active && data.ranks.length && canManageMembers() ? button("Assign person", () => manageMember(person), "primary") : "—"]);
        const { rank, record, branch } = highest;
        return rosterRow([personCell, el("span", "row", rankIcon(rank), rank.name, promotionBadge(person.id, branch?.id)), person.leadership?.[branch?.account_branch] || record.billet || "—",
          branch && !legacyGrouping(branch) ? link(el("span", "roster-branch-content",
            branch.account_branch ? branchLogo(branch.account_branch) : null, branch.name), `#roster/${branch.id}`, "") : "—",
          record.callsign || "—"]);
      });
      count.textContent = `${matching.length} of ${candidates.length} shown`;
      const headers = onlyUnassigned ? ["Person", "Action"] : ["Person", "Rank", "Position", "Branch", "Callsign"];
      records.replaceChildren(rows.length ? rosterTable(headers, rows) : el("p", "muted", candidates.length ? "No matching personnel." :
        onlyUnassigned ? "All accounts have a roster assignment." : "No personnel have been assigned."));
    };
    const filters = [branchFilter, rankFilter, mosFilter];
    search.addEventListener("input", refresh);
    for (const control of [...filters, order]) control.addEventListener("change", refresh);
    const clear = button("Clear filters", () => {
      search.value = "";
      for (const control of filters) control.value = "";
      order.value = "highest";
      refresh();
      search.focus();
    });
    refresh();
    return panel(panelTitle(onlyUnassigned ? "Unassigned accounts" : "Assigned personnel", "personnel"),
      onlyUnassigned && !data.ranks.length ? notice("Add a rank before assigning personnel.") : null,
      el("div", "row roster-directory-search", field("Search personnel", search, "search"),
        onlyUnassigned ? (data.can_manage ? link("Create account", "#personnel/new", "button ghost") : null) : field("Sort personnel", order)),
      !onlyUnassigned ? el("div", "row roster-directory-search", field("Branch", branchFilter),
        field("Rank", rankFilter), field("MOS", mosFilter), clear) : null, count, records);
  }

  function historyList(records) {
    if (!records.length) return el("p", "muted", "No roster activity has been recorded.");
    const verbs = { assign: "Assigned", move: "Moved", unassign: "Unassigned", profile: "Updated assignment", sign_off: "Signed off", revoke_sign_off: "Revoked sign-off" };
    return el("ol", "list roster-history", ...records.map((record) => {
      const person = personById(record.user_id);
      const actor = accountLabel(personById(record.actor_id)) ?? (record.actor_id ? `Account #${record.actor_id}` : "System");
      const from = record.from_rank_name || rankById(record.from_rank_id)?.name;
      const to = record.to_rank_name || rankById(record.to_rank_id)?.name;
      const summary = [from && to && from !== to ? `${from} → ${to}` : to || from,
        record.billet, record.callsign, record.requirement].filter(Boolean).join(" · ");
      return el("li", "list-item chrome stack", el("div", "row roster-history-title",
        el("strong", "", verbs[record.action] ?? record.action.replaceAll("_", " ")),
        person ? personLink(person.id) : el("span", "", `Account #${record.user_id}`)),
        summary ? el("span", "", summary) : null, el("span", "muted", `${dateLabel(record.at)} · ${actor}`));
    }));
  }

  function promotionChecklist(person, assignment, transition) {
    const destination = rankById(transition.to_rank_id);
    if (!destination) return null;
    const { completed, pending, days } = promotionProgress(assignment, transition);
    const full = availableSlots(destination) === 0;
    const eligible = rankEligible(person, destination, true);
    const ready = eligible && !pending.length && !days && !full;
    const signed = (requirement) => completed.find((record) => record.requirement === requirement);
    const sourceBranch = rankBranch(rankById(assignment.rank_id))?.account_branch;
    const showProgress = data.can_manage || data.managed_branches?.includes(sourceBranch);
    const requirements = transition.requirements.map((requirement) => {
      const signoff = signed(requirement);
      const action = signoff ? "revoke_sign_off" : "sign_off";
      const label = signoff ? "Revoke sign-off" : "Sign off";
      const details = signoff ? [accountLabel(personById(signoff.actor_id)), dateLabel(signoff.at)].filter(Boolean).join(" · ") : null;
      return el("li", "roster-checklist-item", el("div", "stack", el("span", "", requirement),
        showProgress ? el("div", "row", badge(signoff ? "Signed off" : "Pending", signoff ? "mint" : "personnel"),
          details ? el("span", "muted", details) : null) : null),
        showProgress && person.active ? button(label, () => confirmRoster(label, `${requirement} · ${accountLabel(person)}`, label,
          { action, assignment_id: assignment.id, transition_id: transition.id, requirement },
          signoff ? "Sign-off revoked." : "Requirement signed off.")) : null);
    });
    return el("section", "stack roster-progression", el("div", "row", el("h3", "", destination.name),
      showProgress ? badge(ready ? "Eligible" : "Pending", ready ? "mint" : "personnel") : null),
      el("span", "muted", rankLabel(destination)),
      transition.min_days ? el("p", "", showProgress ? (days ? `${days} ${days === 1 ? "day" : "days"} remaining in the current rank.` :
        `Minimum ${transition.min_days} days in rank completed.`) : `Minimum days in rank: ${transition.min_days}`) : null,
      showProgress && full ? el("p", "muted", "The destination rank is full.") : null,
      showProgress && !eligible ? el("p", "muted", "The account needs the destination branch in Personnel.") : null,
      requirements.length ? el("ul", "list", ...requirements) : el("p", "muted", "No qualification checklist for this path."),
      showProgress && ready && person.active ? button("Promote", () => confirmRoster("Promote", `Move ${accountLabel(person)} to ${rankLabel(destination)}?`, "Promote", {
        action: data.can_manage ? "assign" : "manage_member", source_branch: sourceBranch, user_id: person.id, rank_id: destination.id, callsign: assignment.callsign, billet: assignment.billet,
      }, "Promotion recorded."), "primary") : null);
  }

  function leadershipControls(person) {
    const current = Object.keys(person.leadership ?? {})[0] ?? "";
    const enabled = input("branch_leader", "checkbox", { checked: Boolean(current) });
    const choices = data.units.filter(unit => unit.account_branch && !legacyGrouping(unit));
    const branch = select("leader_branch", [{ value: "", label: "Choose a branch" },
      ...choices.map(unit => ({ value: unit.account_branch, label: unit.name }))], current);
    const picker = el("div", "", field("What branch?", branch));
    const update = () => {
      picker.hidden = !enabled.checked;
      branch.disabled = !enabled.checked;
      branch.required = enabled.checked;
    };
    enabled.addEventListener("change", update);
    update();
    return { current, enabled, branch, controls: [el("label", "row", enabled, "This member is a branch leader"), picker],
      value: () => enabled.checked ? branch.value : "" };
  }

  function leadershipEditor(person) {
    const leader = leadershipControls(person);
    editDialog("Branch leadership", leader.controls, "Save leadership", () => ({
      action: "set_branch_leader", user_id: person.id, branch: leader.value(),
    }), "Leadership updated.");
  }

  function manageMember(person) {
    const branches = memberBranches(person);
    const primary = assignmentsFor(person)[0];
    const primaryBranch = rankBranch(rankById(primary?.rank_id))?.account_branch;
    const source = select("source_branch", branches.length ? branches.map(unit => ({ value: unit.account_branch, label: unit.name })) : [{ value: "", label: "Unassigned" }], primaryBranch ?? branches[0]?.account_branch ?? "");
    const destination = select("destination_branch", [], "");
    const rank = select("rank_id", [], "");
    const callsign = input("callsign", "text", { value: primary?.callsign ?? "", maxLength: 24 });
    const billet = input("billet", "text", { value: primary?.billet ?? "", maxLength: 96 });
    const leader = data.can_manage ? leadershipControls(person) : null;
    const update = () => {
      const origin = source.value;
      const target = destination.value || origin;
      const choices = data.ranks.filter(entry => rankBranch(entry)?.account_branch === target &&
        (target !== origin || data.can_manage || data.managed_branches?.includes(origin)));
      const current = origin === primaryBranch ? primary?.rank_id : person.branch_ranks?.[origin];
      const preferred = target === origin && choices.some(entry => entry.id === current) ? current : "";
      rank.replaceChildren(el("option", "", target === origin ? "Keep current assignment" : "Choose destination rank"), ...choices.map(entry => el("option", "", rankLabel(entry))));
      rank.options[0].value = "";
      choices.forEach((entry, index) => { rank.options[index + 1].value = entry.id; });
      rank.value = preferred;
      rank.required = target !== origin;
      const primaryEdit = !primary || origin === primaryBranch || !origin;
      callsign.disabled = billet.disabled = !primaryEdit;
    };
    const updateDestination = () => {
      destination.replaceChildren(el("option", "", "Keep current branch"),
        ...data.units.filter(unit => unit.account_branch && !legacyGrouping(unit) && unit.account_branch !== source.value)
          .map(unit => { const option = el("option", "", unit.name); option.value = unit.account_branch; return option; }));
      destination.options[0].value = "";
      destination.value = "";
      update();
    };
    source.addEventListener("change", updateDestination);
    destination.addEventListener("change", update);
    updateDestination();
    editDialog("Edit or transfer member", [field("Current branch", source), field("Transfer to branch (optional)", destination), field("Destination rank", rank), field("Callsign", callsign), field("Position", billet), ...(leader?.controls ?? [])], "Save member", values => {
      const leaderChanged = leader && leader.value() !== leader.current;
      const rankId = values.get("rank_id");
      const originalRank = source.value === primaryBranch ? primary?.rank_id : person.branch_ranks?.[source.value];
      const assignmentChanged = rankId && (Boolean(destination.value) || Number(rankId) !== originalRank || (values.has("callsign") && (callsign.value !== (primary?.callsign ?? "") || billet.value !== (primary?.billet ?? ""))));
      if (leaderChanged && !assignmentChanged) return { action: "set_branch_leader", user_id: person.id, branch: leader.value() };
      return {
        action: "manage_member", user_id: person.id, source_branch: source.value, rank_id: rankId ? Number(rankId) : null,
        ...(values.has("callsign") ? { callsign: callsign.value, billet: billet.value } : {}),
        ...(leaderChanged ? { leader_branch: leader.value() } : {}),
      };
    }, "Member updated.");
  }

  function qualificationEditor(person) {
    const primary = assignmentsFor(person)[0];
    const primaryRank = rankById(primary?.rank_id);
    const primaryBranch = rankBranch(primaryRank);
    const branches = data.units.filter(unit => unit.account_branch && !legacyGrouping(unit)
      && (person.rank_branch_ids ?? person.qualification_branch_ids)?.includes(unit.id));
    const fields = branches.map(unit => {
      const rank = select("rank-" + unit.account_branch, [
      ...(unit === primaryBranch ? [] : [{ value: "", label: "Unranked" }]),
      ...data.ranks.filter(rank => rankBranch(rank) === unit).sort(rosterOrder)
        .map(rank => ({ value: rank.id, label: rankLabel(rank) })),
      ], unit === primaryBranch ? primaryRank.id : person.branch_ranks?.[unit.account_branch] ?? "");
      const assigned = unit === primaryBranch ? Date.parse(primary.assigned_at) :
        (person.branch_rank_dates?.[unit.account_branch] ?? NaN) * 1000;
      const date = input("grade-date-" + unit.account_branch, "date", { max: new Date().toISOString().slice(0, 10) });
      return el("fieldset", "stack", el("legend", "", unit.name), field("Rank", rank),
        field("Set time-in-grade start date (optional)", date),
        el("p", "muted", Number.isFinite(assigned) ? `Recorded grade date · ${new Date(assigned).toISOString().slice(0, 10)}` :
          "A recorded grade date is required to track time in grade."));
    });
    const qualifications = el("fieldset", "stack", el("legend", "", "MOS and qualifications"),
      ...(data.mos_options ?? []).map(name => el("label", "row", input("mos", "checkbox", {
        value: name, checked: person.mos.includes(name),
      }), mosIcon(name), name)));
    editDialog("Edit personnel qualifications", [...fields, qualifications], "Save qualifications", values => ({
      action: "save_qualifications", user_id: person.id, mos: values.getAll("mos"),
      branch_ranks: Object.fromEntries(branches.flatMap(unit => {
        const rank = values.get("rank-" + unit.account_branch);
        return rank ? [[unit.account_branch, Number(rank)]] : [];
      })),
      rank_dates: Object.fromEntries(branches.flatMap(unit => {
        const date = values.get("grade-date-" + unit.account_branch);
        return date && values.get("rank-" + unit.account_branch) ? [[unit.account_branch, Date.parse(date) / 1000]] : [];
      })),
    }), "Personnel qualifications saved.");
  }

  function personProfile(person) {
    const assigned = assignmentsFor(person);
    const content = el("div", "stack", panel(panelTitle(accountLabel(person), "personnel"),
      el("div", "row", person.username ? el("span", "muted", person.username) : null,
        !person.active ? badge("Disabled", "error") : null,
        data.can_manage ? link("Manage account", `#personnel/${person.id}`, "button ghost") : null,
        data.can_manage && person.active ? button("Branch leader", () => leadershipEditor(person), "ghost") : null,
        canManageMembers() && person.active ? button("Edit or transfer member", () => manageMember(person), "primary") : null,
        data.can_manage && person.active && !assigned.length && data.ranks.length
          ? button("Assign person", () => assignmentEditor({ person }), "primary") : null),
      assigned.length ? null : el("p", "muted", "This account has no roster assignment."),
      ...Object.entries(person.leadership ?? {}).map(([branch, position]) => badge(`${data.units.find(unit => unit.account_branch === branch)?.name ?? branch} · ${position}`, "mint"))));
    const extraRanks = Object.values(person.branch_ranks ?? {}).map(rankById).filter(Boolean);
    content.append(panel(panelTitle("MOS and qualifications", "document"),
      person.mos?.length ? el("ul", "list roster-mos-list", ...person.mos.map(name => el("li", "row", mosIcon(name), name)))
        : el("p", "muted", "No qualifications recorded."),
      extraRanks.length ? el("div", "stack", ...extraRanks.map(rank =>
        el("div", "row", rankIcon(rank), el("span", "", rankLabel(rank))))) : null,
      data.can_manage && person.active && data.mos_options
        ? button("Edit qualifications and branch ranks", () => qualificationEditor(person), "ghost") : null));
    for (const assignment of assigned) {
      const rank = rankById(assignment.rank_id);
      if (!rank) continue;
      const entry = unitById(rank.unit_id);
      const details = el("dl", "roster-fields");
      for (const [label, value] of [
        ["Rank", el("span", "row", rankIcon(rank), rank.name)], ["Unit", entry && !legacyGrouping(entry) ? link(fullUnitName(entry), `#roster/${entry.id}`, "") : "—"],
        ["Position", assignment.billet || "—"], ["Callsign", assignment.callsign || "—"], ["Assigned", dateLabel(assignment.assigned_at)],
      ]) details.append(el("div", "", el("dt", "muted", label), el("dd", "", value)));
      content.append(panel(panelTitle("Current assignment", "book"), details, data.can_manage ? el("div", "row roster-actions",
        person.active ? button("Edit assignment", () => assignmentEditor({ person, target: rank, assignment })) : null,
        person.active && data.ranks.length > 1 ? button("Move assignment", () => assignmentEditor({ person, assignment, move: true })) : null,
        button("Remove assignment", () => confirmRoster("Remove assignment", `Remove ${accountLabel(person)} from ${rankLabel(rank)}?`, "Remove assignment",
          { action: "unassign", id: assignment.id }, "Assignment removed."), "ghost theme-error")) : null));
      const transitions = data.transitions.filter(({ from_rank_id }) => from_rank_id === rank.id);
      content.append(panel(panelTitle("Promotion requirements", "document"), transitions.length
        ? el("div", "stack", ...transitions.map((entry) => promotionChecklist(person, assignment, entry)))
        : el("p", "muted", "No promotion path has been configured from this rank.")));
    }
    if (data.can_manage) content.append(panel(panelTitle("Assignment history", "document"), historyList(data.history.filter((record) => record.user_id === person.id))));
    return content;
  }

  function promotionCatalog() {
    const paths = data.transitions.map((transition) => {
      const from = rankById(transition.from_rank_id);
      const to = rankById(transition.to_rank_id);
      if (!from || !to) return null;
      return el("li", "list-item chrome stack roster-path", el("h3", "", `${from.name} → ${to.name}`),
        el("p", "muted", `${rankLabel(from)} → ${rankLabel(to)}`),
        transition.min_days ? el("p", "", `Minimum days in rank: ${transition.min_days}`) : null,
        transition.requirements.length ? el("ul", "roster-requirements", ...transition.requirements.map((requirement) => el("li", "", requirement))) :
          el("p", "muted", "No qualification checklist."),
        data.can_manage ? el("div", "row", button("Edit promotion path", () => transitionEditor(transition)),
          button("Remove promotion path", () => confirmRoster("Remove promotion path", `Remove the path from ${from.name} to ${to.name}?`, "Remove promotion path",
            { action: "delete_transition", id: transition.id }, "Promotion path removed."), "ghost theme-error")) : null);
    });
    return panel(panelTitle("Promotion paths", "document"),
      data.can_manage && data.ranks.length > 1 ? button("Add promotion path", () => transitionEditor(null), "primary") : null,
      paths.length ? el("ul", "list", ...paths) : el("p", "muted", "No promotion paths have been configured."));
  }

  function paint() {
    if (!view.isConnected) return;
    user.rosterDisplayName = personById(user.id)?.rosterDisplayName || user.displayName;
    root.querySelector(".session-name").textContent = accountLabel(user);
    const targetUnit = unit();
    const unassigned = activeUnassigned().length;
    const viewingOrganization = section === undefined || Boolean(targetUnit);
    const activePerson = section === "person" ? data.people.find((entry) => String(entry.id) === detail) : null;
    const tree = unitTree(null);
    const structure = panel(panelTitle("Branches", "folder"), tree.childElementCount ? tree : el("p", "muted", "No branches available."),
      data.can_manage ? button("New branch", () => unitEditor(null, null), "primary") : null);
    structure.classList.add("roster-structure");
    const tabs = el("nav", "row roster-nav", rosterSectionLink("Organization", "#roster", viewingOrganization),
      rosterSectionLink("Assigned personnel", "#roster/people", section === "people" || section === "person"),
      canManageMembers() ? rosterSectionLink(`Unassigned (${unassigned})`, "#roster/unassigned", section === "unassigned") : null,
      rosterSectionLink("Promotions", "#roster/promotions", section === "promotions"),
      data.can_manage ? rosterSectionLink("History", "#roster/history", section === "history") : null);
    tabs.setAttribute("aria-label", "Roster views");
    let content;
    if (viewingOrganization) content = organization();
    else if (section === "people") content = peopleDirectory(false);
    else if (section === "unassigned" && canManageMembers()) content = peopleDirectory(true);
    else if (section === "person" && activePerson) content = personProfile(activePerson);
    else if (section === "promotions") content = promotionCatalog();
    else if (section === "history" && data.can_manage) content = panel(panelTitle("Roster history", "document"), historyList(data.history));
    else content = notice("Roster entry not found.", true);
    view.replaceChildren(pageTitle("Roster", "Browse the Site-44 organization, staffing, and promotion paths.", "roster"), tabs,
      el("div", "stack", resultMessage ? notice(resultMessage) : null), el("div", "roster-layout", structure, content));
  }

  paint();
}
