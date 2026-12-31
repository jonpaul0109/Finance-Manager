/**
 * Pestaña "Activos": dinero prestado (me deben), pólizas / depósitos a
 * plazo, inversiones y otros activos.
 *
 * Stores:
 *  - assets: un registro por activo (asset_type = LENT | POLICY | INVESTMENT | OTHER)
 *  - asset_movements: cobros de préstamos, aportes / retiros / cambios de
 *    valor de inversiones (movement_type = COBRO | APORTE | RETIRO | VALOR)
 *
 * Estos registros NO mueven el saldo de tus cuentas bancarias: son un
 * control aparte de lo que tenés afuera.
 */

const ASSET_TYPE_LABELS = {
  LENT: "Dinero prestado (me deben)",
  POLICY: "Póliza / depósito a plazo",
  INVESTMENT: "Inversión",
  OTHER: "Otro activo",
};
const ASSET_TYPE_ICONS = { LENT: "🤝", POLICY: "📄", INVESTMENT: "📈", OTHER: "📦" };
const INVESTMENT_KIND_LABELS = {
  FONDO: "Fondo de inversión", ACCIONES: "Acciones / bolsa", CRIPTO: "Criptomonedas",
  NEGOCIO: "Negocio / emprendimiento", INMUEBLE: "Bien inmueble / terreno", OTRO: "Otro",
};
const MOVEMENT_TYPE_LABELS = { COBRO: "Cobro", AUMENTO: "Aumento de la deuda", APORTE: "Aporte", RETIRO: "Retiro", VALOR: "Actualización de valor" };

// ---------------------------------------------------------------------
// Cálculos
// ---------------------------------------------------------------------
function movementsOf(asset, movements) {
  return (movements || []).filter((m) => m.asset_id === asset.id)
    .sort((a, b) => (a.movement_date || "").localeCompare(b.movement_date || "") || (a.id - b.id));
}

function addDays(dateStr, n) {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + n);
  return fmtDate(d);
}

// Préstamo que hice: total a cobrar (capital + interés acordado), cobrado y pendiente.
function lentStatus(asset, movements) {
  const mv = movementsOf(asset, movements);
  const increases = round2(mv.filter((m) => m.movement_type === "AUMENTO").reduce((s, m) => s + m.amount, 0));
  const total = round2((asset.amount || 0) + (asset.interest_amount || 0) + increases);
  const collected = round2(mv.filter((m) => m.movement_type === "COBRO").reduce((s, m) => s + m.amount, 0));
  const pending = round2(Math.max(0, total - collected));
  return { total, increases, collected, pending, done: pending <= 0.01 };
}

// Póliza: interés simple con base 360 días (la usual en bancos de Ecuador).
function policyStatus(asset, today) {
  const days = Math.max(1, parseInt(asset.term_days, 10) || 1);
  const dueDate = asset.start_date ? addDays(asset.start_date, days) : null;
  const interest = round2((asset.amount || 0) * ((asset.interest_rate || 0) / 100) * days / 360);
  const retention = round2(interest * ((asset.retention_pct || 0) / 100));
  const netInterest = round2(interest - retention);
  const atMaturity = round2((asset.amount || 0) + netInterest);
  const daysLeft = dueDate ? daysUntil(dueDate, today || new Date()) : null;
  let status = asset.status || "VIGENTE";
  if (status === "VIGENTE" && daysLeft !== null && daysLeft < 0) status = "VENCIDA";
  return { days, dueDate, interest, retention, netInterest, atMaturity, daysLeft, status, active: status === "VIGENTE" || status === "VENCIDA" };
}
const POLICY_STATUS_LABELS = { VIGENTE: "Vigente", VENCIDA: "Vencida (por cobrar)", COBRADA: "Cobrada", RENOVADA: "Renovada" };

// Inversión: lo que pusiste neto (inicial + aportes − retiros) vs. valor actual.
function investmentStatus(asset, movements) {
  let invested = asset.amount || 0, value = asset.amount || 0, lastValueDate = asset.start_date;
  movementsOf(asset, movements).forEach((m) => {
    if (m.movement_type === "APORTE") { invested += m.amount; value += m.amount; }
    else if (m.movement_type === "RETIRO") { invested -= m.amount; value -= m.amount; }
    else if (m.movement_type === "VALOR") { value = m.amount; lastValueDate = m.movement_date; }
  });
  invested = round2(invested); value = round2(Math.max(0, value));
  const gain = round2(value - invested);
  const gainPct = invested > 0 ? round2((gain / invested) * 100) : 0;
  return { invested, value, gain, gainPct, lastValueDate, closed: asset.status === "CERRADA" };
}

// Valor de cada activo que cuenta para el patrimonio.
function assetCurrentValue(asset, movements, today) {
  if (asset.asset_type === "LENT") return lentStatus(asset, movements).pending;
  if (asset.asset_type === "POLICY") { const p = policyStatus(asset, today); return p.active ? (asset.amount || 0) : 0; }
  if (asset.asset_type === "INVESTMENT") { const s = investmentStatus(asset, movements); return s.closed ? 0 : s.value; }
  return asset.status === "CERRADA" ? 0 : (asset.amount || 0);
}

function computeAssetsSummary(assets, movements, today) {
  const out = { LENT: 0, POLICY: 0, INVESTMENT: 0, OTHER: 0, total: 0 };
  (assets || []).forEach((a) => {
    const v = assetCurrentValue(a, movements, today);
    out[a.asset_type] = round2((out[a.asset_type] || 0) + v);
    out.total = round2(out.total + v);
  });
  return out;
}

// Para "Próximos vencimientos" del Inicio: pólizas que vencen y cobros esperados.
function computeAssetUpcoming(assets, movements, today) {
  today = today || new Date();
  const out = [];
  (assets || []).forEach((a) => {
    if (a.asset_type === "POLICY") {
      const p = policyStatus(a, today);
      if (p.active && p.dueDate && p.daysLeft <= 30) {
        out.push({ name: a.asset_name, detail: `Vence póliza: recibís ${money(p.atMaturity)}`, date: p.dueDate, daysLabel: daysLabel(p.daysLeft), kind: "policy", refId: a.id });
      }
    } else if (a.asset_type === "LENT" && a.due_date) {
      const s = lentStatus(a, movements);
      const d = daysUntil(a.due_date, today);
      if (!s.done && d <= 30) {
        out.push({ name: a.asset_name, detail: `Por cobrar: ${money(s.pending)}`, date: a.due_date, daysLabel: d < 0 ? `Atrasado ${Math.abs(d)} día(s)` : daysLabel(d), kind: "lent", refId: a.id });
      }
    }
  });
  return out;
}

// ---------------------------------------------------------------------
// Formularios
// ---------------------------------------------------------------------
function assetForm(state, existing) {
  existing = existing || {};
  const form = el("form", { class: "modal-form" });
  const typeSelect = el("select", { id: "as-type" }, Object.entries(ASSET_TYPE_LABELS).map(([v, l]) =>
    el("option", { value: v, text: l, ...((existing.asset_type || "LENT") === v ? { selected: "selected" } : {}) })));
  if (existing.id) typeSelect.setAttribute("disabled", "disabled");
  form.appendChild(field("Tipo", typeSelect));
  const box = el("div");
  form.appendChild(box);

  function draw() {
    box.innerHTML = "";
    const t = typeSelect.value;
    if (t === "LENT") {
      box.appendChild(field("¿A quién le prestaste?", textInput("as-name", existing.asset_name, "Ej: Juan Pérez")));
      box.appendChild(field("Monto prestado", numberInput("as-amount", existing.amount ?? "", 0)));
      box.appendChild(field("Fecha del préstamo", dateInput("as-start", existing.start_date)));
      box.appendChild(field("Interés acordado en $ (0 si no hay)", numberInput("as-interest-amt", existing.interest_amount ?? 0, 0)));
      box.appendChild(field("Fecha esperada de cobro (opcional)", el("input", { type: "date", id: "as-due", value: existing.due_date || "" })));
    } else if (t === "POLICY") {
      box.appendChild(field("Nombre", textInput("as-name", existing.asset_name, "Ej: Póliza Banco Pichincha")));
      box.appendChild(field("Institución", textInput("as-inst", existing.institution, "Ej: Banco Pichincha")));
      box.appendChild(field("Capital", numberInput("as-amount", existing.amount ?? "", 0)));
      box.appendChild(field("Tasa de interés anual (%)", numberInput("as-rate", existing.interest_rate ?? "", 0)));
      box.appendChild(field("Fecha de inicio", dateInput("as-start", existing.start_date)));
      box.appendChild(field("Plazo en días", numberInput("as-term", existing.term_days ?? 180, 1, "1")));
      box.appendChild(field("Retención sobre el interés (%) (0 si no aplica)", numberInput("as-ret", existing.retention_pct ?? 0, 0)));
      box.appendChild(el("p", { class: "muted", text: "El interés se calcula simple, con base de 360 días: capital × tasa × días ÷ 360." }));
    } else if (t === "INVESTMENT") {
      box.appendChild(field("Nombre", textInput("as-name", existing.asset_name, "Ej: Fondo Futuro")));
      box.appendChild(field("Tipo de inversión", el("select", { id: "as-kind" }, Object.entries(INVESTMENT_KIND_LABELS).map(([v, l]) =>
        el("option", { value: v, text: l, ...(existing.investment_kind === v ? { selected: "selected" } : {}) })))));
      box.appendChild(field("Institución / plataforma (opcional)", textInput("as-inst", existing.institution, "")));
      box.appendChild(field("Monto invertido inicial", numberInput("as-amount", existing.amount ?? "", 0)));
      box.appendChild(field("Fecha", dateInput("as-start", existing.start_date)));
      if (!existing.id) box.appendChild(el("p", { class: "muted", text: "Después podés registrar aportes, retiros y actualizar el valor actual." }));
    } else {
      box.appendChild(field("Nombre", textInput("as-name", existing.asset_name, "Ej: Moto, equipo, terreno")));
      box.appendChild(field("Valor estimado", numberInput("as-amount", existing.amount ?? "", 0)));
      box.appendChild(field("Fecha", dateInput("as-start", existing.start_date)));
    }
    box.appendChild(field("Nota (opcional)", textInput("as-notes", existing.notes, "")));
  }
  typeSelect.addEventListener("change", draw);
  draw();

  form.appendChild(el("button", { type: "submit", class: "btn btn-primary btn-lg", text: existing.id ? "Guardar cambios" : "Agregar" }));

  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const t = typeSelect.value;
    const v = (id) => { const e = document.getElementById(id); return e ? e.value : ""; };
    const name = v("as-name").trim();
    const amount = parseFloat(v("as-amount"));
    const start = v("as-start");
    if (!name) { alert("Escribí un nombre."); return; }
    if (isNaN(amount) || amount <= 0) { alert("El monto debe ser mayor a 0."); return; }
    if (!start) { alert("Elegí la fecha."); return; }
    const record = {
      ...existing, asset_type: t, asset_name: name, amount: round2(amount), start_date: start,
      notes: v("as-notes").trim(), user_id: window.__userId,
      created_at: existing.created_at || nowIso(), updated_at: nowIso(),
    };
    if (t === "LENT") {
      record.interest_amount = round2(parseFloat(v("as-interest-amt")) || 0);
      record.due_date = v("as-due") || null;
    } else if (t === "POLICY") {
      const rate = parseFloat(v("as-rate")), term = parseInt(v("as-term"), 10);
      if (isNaN(rate) || rate < 0) { alert("Revisá la tasa de interés."); return; }
      if (isNaN(term) || term < 1) { alert("El plazo debe ser de al menos 1 día."); return; }
      record.institution = v("as-inst").trim();
      record.interest_rate = rate; record.term_days = term;
      record.retention_pct = parseFloat(v("as-ret")) || 0;
      record.status = existing.status || "VIGENTE";
    } else if (t === "INVESTMENT") {
      record.investment_kind = v("as-kind"); record.institution = v("as-inst").trim();
      record.status = existing.status || "ACTIVA";
    } else {
      record.status = existing.status || "ACTIVA";
    }
    await FinDB.put("assets", record);
    closeModal();
    window.refreshApp();
  });
  return form;
}

// Cobro de un préstamo, o aporte / retiro / valor actual de una inversión.
function assetMovementForm(state, asset, movementType) {
  const form = el("form", { class: "modal-form" });
  let hint = "";
  if (movementType === "COBRO") hint = `Pendiente por cobrar: ${money(lentStatus(asset, state.assetMovements).pending)}`;
  if (movementType === "AUMENTO") hint = `Hoy te debe ${money(lentStatus(asset, state.assetMovements).pending)}. Escribí cuánto sube la deuda (otro préstamo, intereses, mora, etc.); en la nota podés poner el motivo.`;
  if (movementType === "VALOR") hint = `Valor registrado hoy: ${money(investmentStatus(asset, state.assetMovements).value)}. Escribí cuánto vale ahora la inversión.`;
  if (hint) form.appendChild(el("p", { class: "muted", text: hint }));
  form.appendChild(field(movementType === "VALOR" ? "Valor actual" : "Monto", numberInput("am-amount", "", 0)));
  form.appendChild(field("Fecha", dateInput("am-date", todayStr())));
  form.appendChild(field("Nota (opcional)", textInput("am-notes", "", "")));
  form.appendChild(el("button", { type: "submit", class: "btn btn-primary btn-lg", text: "Guardar" }));
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const amount = parseFloat(document.getElementById("am-amount").value);
    if (isNaN(amount) || amount < 0 || (movementType !== "VALOR" && amount === 0)) { alert("Revisá el monto."); return; }
    if (movementType === "RETIRO") {
      const s = investmentStatus(asset, state.assetMovements);
      if (amount > s.value + 0.01) { alert(`No podés retirar más que el valor actual (${money(s.value)}).`); return; }
    }
    await FinDB.put("asset_movements", {
      asset_id: asset.id, movement_type: movementType, amount: round2(amount),
      movement_date: document.getElementById("am-date").value || todayStr(),
      notes: document.getElementById("am-notes").value.trim(), created_at: nowIso(),
    });
    closeModal();
    window.refreshApp();
  });
  return form;
}

async function deleteAsset(state, asset) {
  if (!confirm(`¿Eliminar "${asset.asset_name}" y su historial? Esto no se puede deshacer.`)) return;
  for (const m of movementsOf(asset, state.assetMovements)) await FinDB.remove("asset_movements", m.id);
  await FinDB.remove("assets", asset.id);
  window.refreshApp();
}

async function setAssetStatus(asset, status) {
  await FinDB.put("assets", { ...asset, status, updated_at: nowIso() });
  window.refreshApp();
}

// Renueva una póliza al vencer: la actual queda "Renovada" y se crea otra
// desde la fecha de vencimiento, con el mismo plazo y tasa.
async function renewPolicy(asset) {
  const p = policyStatus(asset);
  const capitalize = confirm(
    `Renovar "${asset.asset_name}" desde ${p.dueDate}.\n\n` +
    `Aceptar: renovar con capital + interés (${money(p.atMaturity)}).\n` +
    `Cancelar: renovar solo el capital (${money(asset.amount)}) y cobrar el interés.`);
  const copy = { ...asset };
  delete copy.id;
  await FinDB.put("assets", { ...asset, status: "RENOVADA", updated_at: nowIso() });
  await FinDB.put("assets", {
    ...copy, amount: capitalize ? p.atMaturity : asset.amount, start_date: p.dueDate,
    status: "VIGENTE", renewed_from: asset.id, created_at: nowIso(), updated_at: nowIso(),
  });
  window.refreshApp();
}

// ---------------------------------------------------------------------
// Vista
// ---------------------------------------------------------------------
function assetHistory(asset, state) {
  const box = el("div", { class: "detail-view" });
  const mv = movementsOf(asset, state.assetMovements);
  if (!mv.length) { box.appendChild(el("p", { class: "muted", text: "Todavía no hay movimientos." })); return box; }
  const list = el("div", { class: "detail-block" });
  mv.forEach((m) => {
    list.appendChild(el("div", { class: "detail-row" }, [
      el("span", { text: `${m.movement_date} · ${MOVEMENT_TYPE_LABELS[m.movement_type]}${m.notes ? " · " + m.notes : ""}` }),
      el("strong", { text: money(m.amount) }),
      el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "🗑", title: "Eliminar movimiento",
        onclick: async () => {
          if (!confirm("¿Eliminar este movimiento?")) return;
          await FinDB.remove("asset_movements", m.id);
          closeModal(); window.refreshApp();
        } }),
    ]));
  });
  box.appendChild(list);
  return box;
}

function assetCard(asset, state) {
  const info = [el("strong", { text: `${ASSET_TYPE_ICONS[asset.asset_type]} ${asset.asset_name}` })];
  const actions = [];
  const btn = (text, onclick, cls) => el("button", { type: "button", class: `btn ${cls || "btn-secondary"} btn-sm`, text, onclick });
  let finished = false;

  if (asset.asset_type === "LENT") {
    const s = lentStatus(asset, state.assetMovements);
    finished = s.done;
    info.push(el("span", { class: s.done ? "amount-positive" : "amount-neutral", text: s.done ? "Cobrado completo" : `Te deben: ${money(s.pending)}` }));
    info.push(el("span", { class: "muted", text: `Prestado ${money(asset.amount)} el ${asset.start_date}` + (asset.interest_amount ? ` + interés ${money(asset.interest_amount)}` : "") +
      (s.increases ? ` + aumentos ${money(s.increases)}` : "") + ` · total ${money(s.total)} · cobrado ${money(s.collected)}` }));
    if (asset.due_date && !s.done) {
      const d = daysUntil(asset.due_date);
      info.push(el("span", { class: d < 0 ? "amount-negative" : "muted", text: `Cobro esperado: ${asset.due_date} · ${d < 0 ? `atrasado ${Math.abs(d)} día(s)` : daysLabel(d)}` }));
    }
    if (!s.done) actions.push(btn("Registrar cobro", () => openModal(`Cobro de ${asset.asset_name}`, assetMovementForm(state, asset, "COBRO"))));
    actions.push(btn("+ Aumentar deuda", () => openModal(`Aumentar deuda de ${asset.asset_name}`, assetMovementForm(state, asset, "AUMENTO"))));
  } else if (asset.asset_type === "POLICY") {
    const p = policyStatus(asset);
    finished = !p.active;
    info.push(el("span", { class: p.status === "VENCIDA" ? "amount-neutral" : (p.active ? "amount-positive" : "muted"), text: `${POLICY_STATUS_LABELS[p.status]} · capital ${money(asset.amount)}` }));
    info.push(el("span", { class: "muted", text: `${asset.institution ? asset.institution + " · " : ""}${asset.interest_rate}% anual · ${p.days} días · del ${asset.start_date} al ${p.dueDate}` }));
    info.push(el("span", { class: "muted", text: `Interés: ${money(p.interest)}` + (p.retention ? ` − retención ${money(p.retention)} = ${money(p.netInterest)}` : "") + ` · al vencer recibís ${money(p.atMaturity)}` }));
    if (p.active && p.daysLeft >= 0) info.push(el("span", { class: "muted", text: `Vence ${daysLabel(p.daysLeft).toLowerCase()}` }));
    if (p.active) {
      actions.push(btn("Marcar cobrada", () => { if (confirm(`¿Marcar "${asset.asset_name}" como cobrada?`)) setAssetStatus(asset, "COBRADA"); }));
      actions.push(btn("Renovar", () => renewPolicy(asset)));
    }
  } else if (asset.asset_type === "INVESTMENT") {
    const s = investmentStatus(asset, state.assetMovements);
    finished = s.closed;
    info.push(el("span", { class: s.gain >= 0 ? "amount-positive" : "amount-negative", text: `Valor actual: ${money(s.value)} · ${s.gain >= 0 ? "ganancia" : "pérdida"} ${money(s.gain)} (${s.gainPct}%)` }));
    info.push(el("span", { class: "muted", text: `${INVESTMENT_KIND_LABELS[asset.investment_kind] || ""}${asset.institution ? " · " + asset.institution : ""} · invertido neto ${money(s.invested)}` }));
    info.push(el("span", { class: "muted", text: `Valor actualizado al ${s.lastValueDate}` }));
    if (!s.closed) {
      actions.push(btn("Actualizar valor", () => openModal(`Valor de ${asset.asset_name}`, assetMovementForm(state, asset, "VALOR"))));
      actions.push(btn("+ Aporte", () => openModal(`Aporte a ${asset.asset_name}`, assetMovementForm(state, asset, "APORTE"))));
      actions.push(btn("Retiro", () => openModal(`Retiro de ${asset.asset_name}`, assetMovementForm(state, asset, "RETIRO"))));
      actions.push(btn("Cerrar", () => { if (confirm(`¿Cerrar "${asset.asset_name}"? Ya no contará en tu patrimonio.`)) setAssetStatus(asset, "CERRADA"); }));
    } else {
      actions.push(btn("Reabrir", () => setAssetStatus(asset, "ACTIVA")));
    }
  } else {
    finished = asset.status === "CERRADA";
    info.push(el("span", { class: finished ? "muted" : "amount-positive", text: `Valor: ${money(asset.amount)}${finished ? " · vendido / dado de baja" : ""}` }));
    actions.push(btn(finished ? "Reactivar" : "Dar de baja", () => setAssetStatus(asset, finished ? "ACTIVA" : "CERRADA")));
  }
  if (asset.notes) info.push(el("span", { class: "muted", text: asset.notes }));

  if (asset.asset_type === "LENT" || asset.asset_type === "INVESTMENT") {
    actions.push(btn("Historial", () => openModal(`Historial · ${asset.asset_name}`, assetHistory(asset, state))));
  }
  actions.push(btn("Editar", () => openModal("Editar", assetForm(state, asset))));
  actions.push(btn("Eliminar", () => deleteAsset(state, asset), "btn-danger"));

  return { finished, node: el("div", { class: `sample-card${finished ? " card-finished" : ""}` }, [
    el("div", { class: "sample-info" }, info),
    el("div", { class: "card-actions" }, actions),
  ]) };
}

function renderAssets(container, state) {
  container.innerHTML = "";
  const assets = state.assets || [];
  const sum = computeAssetsSummary(assets, state.assetMovements);

  container.appendChild(el("div", { class: "summary-grid" }, [
    el("div", { class: "summary-card" }, [el("span", { class: "muted", text: "Total en activos" }), el("strong", { class: "amount-positive", text: money(sum.total) })]),
    el("div", { class: "summary-card" }, [el("span", { class: "muted", text: "Me deben" }), el("strong", { class: "amount-neutral", text: money(sum.LENT) })]),
    el("div", { class: "summary-card" }, [el("span", { class: "muted", text: "En pólizas" }), el("strong", { text: money(sum.POLICY) })]),
    el("div", { class: "summary-card" }, [el("span", { class: "muted", text: "En inversiones" }), el("strong", { text: money(sum.INVESTMENT) })]),
  ]));
  if (sum.OTHER > 0) container.appendChild(el("p", { class: "muted", text: `Otros activos: ${money(sum.OTHER)}` }));

  const sections = [
    ["LENT", "🤝 Dinero prestado"],
    ["POLICY", "📄 Pólizas / depósitos a plazo"],
    ["INVESTMENT", "📈 Inversiones"],
    ["OTHER", "📦 Otros activos"],
  ];
  let any = false;
  sections.forEach(([type, title]) => {
    const mine = assets.filter((a) => a.asset_type === type);
    if (!mine.length) return;
    any = true;
    container.appendChild(el("h2", { text: title }));
    const cards = mine.map((a) => assetCard(a, state));
    const list = el("div", { class: "sample-list" });
    cards.filter((c) => !c.finished).forEach((c) => list.appendChild(c.node));
    container.appendChild(list);
    const done = cards.filter((c) => c.finished);
    if (done.length) {
      const det = el("details", { class: "finished-group" }, [el("summary", { class: "muted", text: `Terminados (${done.length})` })]);
      const dl = el("div", { class: "sample-list" });
      done.forEach((c) => dl.appendChild(c.node));
      det.appendChild(dl);
      container.appendChild(det);
    }
  });
  if (!any) {
    container.appendChild(el("p", { class: "muted", text: "Todavía no registraste activos. Usá el botón de abajo para agregar dinero prestado, una póliza, una inversión u otro activo." }));
  }
  container.appendChild(el("p", { class: "muted small-note", text: "Estos registros no mueven el saldo de tus cuentas: si cobrás un préstamo o una póliza y el dinero entra a tu banco, registralo también como movimiento." }));
}
