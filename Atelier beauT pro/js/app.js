import { LocalDatabase } from "./db.js";
import { DEFAULT_STATE } from "./seed.js";
import {
  escapeHtml,
  formatCurrency,
  formatDateFr,
  formatLongDateFr,
  addDaysIso,
  timeToMinutes,
  minutesToTime,
  daysSince,
  generateId
} from "./utils.js";

const db = new LocalDatabase();
let state = null;

// UI Navigation & Filter State
const ui = {
  tab: "agenda",
  selectedDate: "2026-12-10",
  agendaMode: "day", // 'day' | 'all'
  clientQuery: "",
  clientSegment: "all", // 'all' | 'inactive' | 'vip'
  serviceCategory: "Tout",
  campaignSegment: "inactive", // 'all' | 'inactive' | 'single'
  campaignClientId: "",
  campaignTemplate: "relance",
  customCampaignBody: "",
  accountingMonth: "2026-12"
};

/* ---------------- BOOTSTRAP ---------------- */
async function boot() {
  await db.init();
  state = await db.load(DEFAULT_STATE);
  if (!ui.campaignClientId && state.clients[0]) {
    ui.campaignClientId = state.clients[0].id;
  }
  bindGlobalEvents();
  updateConnectivityStatus();
  render();
}

function bindGlobalEvents() {
  window.addEventListener("online", updateConnectivityStatus);
  window.addEventListener("offline", updateConnectivityStatus);

  document.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      ui.tab = btn.dataset.tab;
      document.querySelectorAll("[data-tab]").forEach((b) =>
        b.classList.toggle("active", b.dataset.tab === ui.tab)
      );
      render();
    });
  });

  document.getElementById("btnSettings").addEventListener("click", openSettingsSheet);
  document.getElementById("sheetOverlay").addEventListener("click", (e) => {
    if (e.target.id === "sheetOverlay") closeSheet();
  });
}

function updateConnectivityStatus() {
  const el = document.getElementById("syncBadge");
  if (!el) return;
  if (navigator.onLine) {
    el.className = "sync-badge";
    el.textContent = "● Base locale prête";
  } else {
    el.className = "sync-badge offline";
    el.textContent = "● Mode hors-ligne";
  }
}

async function persist() {
  await db.save(state);
}

function notify(message) {
  const el = document.getElementById("toastMsg");
  el.textContent = message;
  el.classList.add("visible");
  clearTimeout(notify._t);
  notify._t = setTimeout(() => el.classList.remove("visible"), 2400);
}

/* ---------------- LOOKUP HELPERS ---------------- */
function getClientById(id) {
  return state.clients.find((c) => c.id === id) || null;
}

function getClientFullName(client) {
  if (!client) return "Cliente inconnue";
  return `${client.firstName || ""} ${client.lastName || ""}`.trim();
}

function getServicesByIds(ids = []) {
  return ids.map((id) => state.services.find((s) => s.id === id)).filter(Boolean);
}

/* ---------------- ROOT RENDER ---------------- */
function render() {
  const sub = document.getElementById("headerSub");
  if (sub) {
    sub.textContent = `${state.profile.businessName} • ${state.clients.length} clientes • Stockage téléphone`;
  }

  const root = document.getElementById("viewRoot");
  if (ui.tab === "agenda") root.innerHTML = renderAgendaView();
  else if (ui.tab === "clients") root.innerHTML = renderClientsView();
  else if (ui.tab === "services") root.innerHTML = renderServicesView();
  else if (ui.tab === "marketing") root.innerHTML = renderMarketingView();
  else if (ui.tab === "accounting") root.innerHTML = renderAccountingView();

  attachViewHandlers();
}

/* ==========================================================================
   1. AGENDA & TOURNÉE À DOMICILE
   ========================================================================== */
function renderAgendaView() {
  const list = state.appointments
    .filter((a) => (ui.agendaMode === "all" ? true : a.date === ui.selectedDate))
    .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));

  const activeAppts = list.filter((a) => a.status !== "cancelled");
  const totalRevenue = activeAppts.reduce((sum, a) => sum + Number(a.totalPrice || 0), 0);
  const paidRevenue = activeAppts
    .filter((a) => a.status === "paid")
    .reduce((sum, a) => sum + Number(a.totalPrice || 0), 0);
  const careMinutes = activeAppts.reduce((sum, a) => sum + Number(a.duration || 0), 0);
  const travelMinutes = activeAppts.reduce((sum, a) => {
    const c = getClientById(a.clientId);
    return sum + Number(c?.travelMin || 15) * 2;
  }, 0);

  return `
    <div class="view-head">
      <div>
        <h2 class="view-title">Agenda & Tournée</h2>
        <p class="view-subtitle">Planification des soins, temps de route et encaissement direct</p>
      </div>
      <button class="btn btn-primary" data-action="new-appt">+ Rendez-vous</button>
    </div>

    <div class="date-nav">
      <button class="btn btn-subtle btn-sm" data-action="prev-day">◀</button>
      <div class="date-nav-center">
        <div class="date-nav-label">${ui.agendaMode === "all" ? "Tous les rendez-vous" : escapeHtml(formatLongDateFr(ui.selectedDate))}</div>
        <div class="date-nav-sub">${ui.agendaMode === "all" ? `${list.length} RDV enregistrés` : formatDateFr(ui.selectedDate)}</div>
      </div>
      <button class="btn btn-subtle btn-sm" data-action="next-day">▶</button>
    </div>

    <div class="filter-bar">
      <button class="pill-btn ${ui.agendaMode === "day" ? "active" : ""}" data-action="agenda-mode" data-val="day">Vue du jour</button>
      <button class="pill-btn ${ui.agendaMode === "all" ? "active" : ""}" data-action="agenda-mode" data-val="all">Toute la liste</button>
      <input type="date" id="jumpDateInput" value="${ui.selectedDate}" style="width:auto;min-height:36px;padding:4px 10px;border-radius:999px;border:1px solid var(--border);background:#fff;font-size:12.5px;" />
    </div>

    <div class="kpi-row">
      <div class="kpi-box">
        <div class="kpi-title">Prestations</div>
        <div class="kpi-num">${activeAppts.length} RDV</div>
        <div class="kpi-foot">${Math.round(careMinutes / 60 * 10) / 10} h de soin</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-title">CA Prévu</div>
        <div class="kpi-num">${formatCurrency(totalRevenue)}</div>
        <div class="kpi-foot">Encaissé : ${formatCurrency(paidRevenue)}</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-title">Trajets A/R</div>
        <div class="kpi-num">${travelMinutes} min</div>
        <div class="kpi-foot">Estimation tournée</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-title">Reste à encaisser</div>
        <div class="kpi-num">${formatCurrency(Math.max(0, totalRevenue - paidRevenue))}</div>
        <div class="kpi-foot">${activeAppts.filter(x => x.status !== "paid").length} en attente</div>
      </div>
    </div>

    ${list.length === 0 ? `
      <div class="empty-box">
        <p style="margin:0 0 12px;font-weight:600;">Aucun rendez-vous programmé sur cette période.</p>
        <button class="btn btn-primary" data-action="new-appt">Planifier un soin à domicile</button>
      </div>
    ` : list.map((appt) => renderAppointmentCard(appt)).join("")}
  `;
}

function renderAppointmentCard(appt) {
  const client = getClientById(appt.clientId);
  const services = getServicesByIds(appt.serviceIds);
  const startMin = timeToMinutes(appt.startTime);
  const endTime = minutesToTime(startMin + Number(appt.duration || 45));
  const fullAddr = client ? `${client.address || ""}, ${client.postalCode || ""} ${client.city || ""}`.trim().replace(/^,|,$/g, "") : "";
  const mapsUrl = fullAddr ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fullAddr)}` : "";

  const statusLabel = appt.status === "paid" ? "✓ Encaissé" : appt.status === "cancelled" ? "Annulé" : "Confirmé";
  const statusClass = appt.status === "paid" ? "paid" : appt.status === "cancelled" ? "danger" : "confirmed";

  return `
    <article class="card slot-card ${appt.status}">
      <div class="card-head">
        <div>
          <span class="time-pill">${ui.agendaMode === "all" ? formatDateFr(appt.date) + " • " : ""}${appt.startTime} → ${endTime} (${appt.duration} min)</span>
          <h3 class="card-title" style="margin-top:8px;">${escapeHtml(getClientFullName(client))}</h3>
          <p class="card-sub">${client?.city ? escapeHtml(client.city) + " • " : ""}<strong>${formatCurrency(appt.totalPrice)}</strong>${appt.travelFee > 0 ? ` (dont ${formatCurrency(appt.travelFee)} déplacement)` : ""}</p>
        </div>
        <span class="status-tag ${statusClass}">${statusLabel}</span>
      </div>

      <div class="service-tags">
        ${services.map((s) => `<span class="service-chip">${escapeHtml(s.name)}</span>`).join("")}
      </div>

      ${fullAddr ? `
        <div class="meta-strip">
          <span>📍 ${escapeHtml(fullAddr)} • <strong>~${client.travelMin || 15} min</strong></span>
          <a class="btn btn-outline btn-sm" href="${mapsUrl}" target="_blank" rel="noopener">GPS</a>
        </div>
      ` : ""}

      ${client?.allergies && client.allergies !== "Aucune connue" ? `
        <div class="allergy-alert">⚠️ Vigilance : ${escapeHtml(client.allergies)}</div>
      ` : ""}

      ${appt.notes ? `<p class="card-sub" style="margin-top:8px;">📝 ${escapeHtml(appt.notes)}</p>` : ""}

      <div class="btn-row">
        ${appt.status === "confirmed" ? `
          <button class="btn btn-emerald btn-sm" data-action="pay-appt" data-id="${appt.id}">Terminé & Encaisser</button>
        ` : ""}
        <button class="btn btn-outline btn-sm" data-action="edit-appt" data-id="${appt.id}">Modifier</button>
        ${client?.phone ? `<a class="btn btn-subtle btn-sm" href="tel:${escapeHtml(client.phone.replace(/\s+/g, ""))}">Appeler</a>` : ""}
        <button class="btn btn-danger btn-sm" data-action="del-appt" data-id="${appt.id}">Suppr.</button>
      </div>
    </article>
  `;
}

/* ==========================================================================
   2. CLIENTÈLE & CRM BEAUTÉ
   ========================================================================== */
function renderClientsView() {
  const q = ui.clientQuery.trim().toLowerCase();
  const list = state.clients.filter((c) => {
    const full = getClientFullName(c).toLowerCase();
    const matchesQuery =
      !q ||
      full.includes(q) ||
      (c.city || "").toLowerCase().includes(q) ||
      (c.skinType || "").toLowerCase().includes(q) ||
      (c.phone || "").includes(q);

    if (!matchesQuery) return false;
    if (ui.clientSegment === "inactive") return daysSince(c.lastVisit) > 60;
    if (ui.clientSegment === "vip") return Number(c.totalSpent || 0) >= 150;
    return true;
  });

  const inactiveCount = state.clients.filter((c) => daysSince(c.lastVisit) > 60).length;

  return `
    <div class="view-head">
      <div>
        <h2 class="view-title">Fichier Clientes</h2>
        <p class="view-subtitle">${state.clients.length} fiche(s) • Diagnostic cutané, contre-indications & accès domicile</p>
      </div>
      <button class="btn btn-primary" data-action="new-client">+ Nouvelle cliente</button>
    </div>

    <div class="field">
      <input type="search" id="clientSearchInput" placeholder="Rechercher par nom, commune, téléphone ou type de peau..." value="${escapeHtml(ui.clientQuery)}" />
    </div>

    <div class="filter-bar">
      <button class="pill-btn ${ui.clientSegment === "all" ? "active" : ""}" data-action="client-seg" data-val="all">Toutes (${state.clients.length})</button>
      <button class="pill-btn ${ui.clientSegment === "inactive" ? "active" : ""}" data-action="client-seg" data-val="inactive">À relancer +60j (${inactiveCount})</button>
      <button class="pill-btn ${ui.clientSegment === "vip" ? "active" : ""}" data-action="client-seg" data-val="vip">Fidèles +150 €</button>
    </div>

    ${list.length === 0 ? `
      <div class="empty-box">Aucune fiche cliente ne correspond à ce filtre.</div>
    ` : list.map((c) => {
      const inactive = daysSince(c.lastVisit) > 60;
      return `
        <article class="card">
          <div class="card-head">
            <div>
              <h3 class="card-title">${escapeHtml(getClientFullName(c))}</h3>
              <p class="card-sub">📞 ${escapeHtml(c.phone || "Non renseigné")} • 📍 ${escapeHtml(c.city || "Commune non précisée")} (~${c.travelMin || 15} min)</p>
            </div>
            <span class="status-tag ${inactive ? "warn" : "confirmed"}">${inactive ? `Inactive (${daysSince(c.lastVisit)}j)` : "Active"}</span>
          </div>

          <div class="meta-strip">
            <span><strong>Peau :</strong> ${escapeHtml(c.skinType || "Non diagnostiquée")}</span>
            <span><strong>CA cumulé :</strong> ${formatCurrency(c.totalSpent || 0)} (${c.visitCount || 0} visite(s))</span>
          </div>

          ${c.allergies ? `<div class="allergy-alert">⚠️ Allergies / Contre-indications : ${escapeHtml(c.allergies)}</div>` : ""}
          ${c.notes ? `<p class="card-sub" style="margin-top:8px;">🏠 <em>${escapeHtml(c.notes)}</em></p>` : ""}

          <div class="btn-row">
            <button class="btn btn-primary btn-sm" data-action="book-client" data-id="${c.id}">+ RDV</button>
            <button class="btn btn-outline btn-sm" data-action="edit-client" data-id="${c.id}">Modifier</button>
            <button class="btn btn-gold btn-sm" data-action="msg-client" data-id="${c.id}">Message</button>
            <button class="btn btn-danger btn-sm" data-action="del-client" data-id="${c.id}">Suppr.</button>
          </div>
        </article>
      `;
    }).join("")}
  `;
}

/* ==========================================================================
   3. CATALOGUE DE PRESTATIONS
   ========================================================================== */
function renderServicesView() {
  const categories = ["Tout", "Soins Visage", "Soins Corps", "Épilations", "Mains & Pieds", "Forfaits"];
  const list = state.services.filter(
    (s) => ui.serviceCategory === "Tout" || s.category === ui.serviceCategory
  );

  return `
    <div class="view-head">
      <div>
        <h2 class="view-title">Catalogue de Soins</h2>
        <p class="view-subtitle">${state.services.length} prestation(s) • Tarifs, durées et protocoles</p>
      </div>
      <button class="btn btn-primary" data-action="new-service">+ Prestation</button>
    </div>

    <div class="filter-bar">
      ${categories.map((cat) => `
        <button class="pill-btn ${ui.serviceCategory === cat ? "active" : ""}" data-action="srv-cat" data-val="${escapeHtml(cat)}">${escapeHtml(cat)}</button>
      `).join("")}
    </div>

    ${list.length === 0 ? `
      <div class="empty-box">Aucune prestation dans cette catégorie.</div>
    ` : list.map((s) => `
      <article class="card">
        <div class="card-head">
          <div>
            <span class="status-tag confirmed">${escapeHtml(s.category)}</span>
            <h3 class="card-title" style="margin-top:6px;">${escapeHtml(s.name)}</h3>
            <p class="card-sub">⏱ ${s.duration} min • <strong>${formatCurrency(s.price)}</strong></p>
          </div>
          <div style="display:flex;gap:6px;">
            <button class="btn btn-outline btn-sm" data-action="edit-service" data-id="${s.id}">Éditer</button>
            <button class="btn btn-danger btn-sm" data-action="del-service" data-id="${s.id}">✕</button>
          </div>
        </div>
        ${s.description ? `<p class="card-sub" style="margin-top:8px;">${escapeHtml(s.description)}</p>` : ""}
      </article>
    `).join("")}
  `;
}

/* ==========================================================================
   4. DIFFUSION & FIDÉLISATION CLIENTE
   ========================================================================== */
const MESSAGE_TEMPLATES = {
  relance: (c) =>
    `Bonjour ${c?.firstName || ""} ✨
C'est ${state.profile.businessName}. Cela fait un petit moment que je ne me suis pas déplacée chez vous ! Souhaitez-vous réserver un créneau soin ou épilation à domicile cette semaine ?
À très vite !`,
  saison: (c) =>
    `Bonjour ${c?.firstName || ""} 🎄✨
Pour les fêtes, offrez-vous une parenthèse bien-être à la maison : Soin Visage Hydra-Éclat ou Modelage Corps aux huiles tièdes. Dites-moi quel créneau vous arrangerait !`,
  creneau: (c) =>
    `Bonjour ${c?.firstName || ""} 🌿
Un créneau à domicile vient de se libérer dans votre secteur (${c?.city || "près de chez vous"}). Faites-moi signe si vous souhaitez en profiter !`,
  anniversaire: (c) =>
    `Joyeux anniversaire ${c?.firstName || ""} 🎂✨
Pour célébrer votre journée, ${state.profile.businessName} vous offre -15 % sur votre prochain soin visage ou corps à domicile ce mois-ci !`
};

function renderMarketingView() {
  const recipients = getCampaignRecipients();
  const previewClient =
    ui.campaignSegment === "single"
      ? getClientById(ui.campaignClientId) || state.clients[0]
      : recipients[0] || state.clients[0];

  const generatedBody =
    ui.campaignTemplate === "custom"
      ? ui.customCampaignBody
      : MESSAGE_TEMPLATES[ui.campaignTemplate](previewClient);

  const singlePhone = (previewClient?.phone || "").replace(/\s+/g, "");
  const smsUri = `sms:${encodeURIComponent(singlePhone)}?body=${encodeURIComponent(generatedBody)}`;
  const waUri = `https://wa.me/${encodeURIComponent(singlePhone.replace(/^0/, "33"))}?text=${encodeURIComponent(generatedBody)}`;

  return `
    <div class="view-head">
      <div>
        <h2 class="view-title">Diffusion Commerciale</h2>
        <p class="view-subtitle">Campagnes SMS, WhatsApp et relances personnalisées sans abonnement externe</p>
      </div>
    </div>

    <div class="card">
      <div class="field">
        <label>1. Audience ciblée</label>
        <div class="filter-bar" style="margin-bottom:0;">
          <button class="pill-btn ${ui.campaignSegment === "inactive" ? "active" : ""}" data-action="cmp-seg" data-val="inactive">Inactives +60j (${state.clients.filter(c => daysSince(c.lastVisit) > 60).length})</button>
          <button class="pill-btn ${ui.campaignSegment === "all" ? "active" : ""}" data-action="cmp-seg" data-val="all">Toutes (${state.clients.length})</button>
          <button class="pill-btn ${ui.campaignSegment === "single" ? "active" : ""}" data-action="cmp-seg" data-val="single">Cliente précise</button>
        </div>
      </div>

      ${ui.campaignSegment === "single" ? `
        <div class="field">
          <label>Sélectionner la cliente</label>
          <select id="cmpClientSelect">
            ${state.clients.map((c) => `
              <option value="${c.id}" ${c.id === ui.campaignClientId ? "selected" : ""}>${escapeHtml(getClientFullName(c))} (${escapeHtml(c.phone || "Sans tél.")})</option>
            `).join("")}
          </select>
        </div>
      ` : `
        <div class="meta-strip" style="margin-bottom:12px;">
          <span>🎯 <strong>${recipients.length} cliente(s)</strong> sélectionnée(s)</span>
          <button class="btn btn-outline btn-sm" data-action="copy-phones">Copier les numéros</button>
        </div>
      `}

      <div class="field">
        <label>2. Scénario du message</label>
        <div class="filter-bar" style="margin-bottom:0;">
          <button class="pill-btn ${ui.campaignTemplate === "relance" ? "active" : ""}" data-action="cmp-tpl" data-val="relance">Relance douce</button>
          <button class="pill-btn ${ui.campaignTemplate === "saison" ? "active" : ""}" data-action="cmp-tpl" data-val="saison">Offre fêtes</button>
          <button class="pill-btn ${ui.campaignTemplate === "creneau" ? "active" : ""}" data-action="cmp-tpl" data-val="creneau">Créneau libre</button>
          <button class="pill-btn ${ui.campaignTemplate === "anniversaire" ? "active" : ""}" data-action="cmp-tpl" data-val="anniversaire">Anniversaire</button>
          <button class="pill-btn ${ui.campaignTemplate === "custom" ? "active" : ""}" data-action="cmp-tpl" data-val="custom">Libre</button>
        </div>
      </div>

      ${ui.campaignTemplate === "custom" ? `
        <div class="field">
          <label>Votre message personnalisé</label>
          <textarea id="customCampaignInput" placeholder="Rédigez votre offre commerciale...">${escapeHtml(ui.customCampaignBody)}</textarea>
        </div>
      ` : ""}

      <div class="field" style="margin-bottom:0;">
        <label>3. Aperçu prêt à l'envoi (${escapeHtml(getClientFullName(previewClient))})</label>
        <div class="sms-box" id="campaignPreviewBox">${escapeHtml(generatedBody)}</div>
      </div>

      <div class="btn-row">
        <button class="btn btn-primary" data-action="copy-sms">Copier le message</button>
        <a class="btn btn-gold" href="${smsUri}">Envoyer par SMS</a>
        ${singlePhone ? `<a class="btn btn-emerald" href="${waUri}" target="_blank" rel="noopener">WhatsApp</a>` : ""}
        <button class="btn btn-outline" data-action="log-campaign">Journaliser</button>
      </div>
    </div>

    <div class="card">
      <h3 class="card-title" style="margin-bottom:8px;">Historique des campagnes</h3>
      ${state.campaigns.length === 0 ? `<p class="card-sub">Aucune campagne archivée.</p>` : state.campaigns.map((cmp) => `
        <div class="ledger-row">
          <div>
            <strong>${escapeHtml(cmp.title)}</strong>
            <div class="card-sub">${formatDateFr(cmp.date)} • ${cmp.recipientCount} destinataire(s) • ${escapeHtml(cmp.channel)}</div>
          </div>
          <span class="status-tag paid">Envoyée</span>
        </div>
      `).join("")}
    </div>
  `;
}

function getCampaignRecipients() {
  if (ui.campaignSegment === "single") {
    const c = getClientById(ui.campaignClientId);
    return c ? [c] : [];
  }
  if (ui.campaignSegment === "inactive") {
    return state.clients.filter((c) => daysSince(c.lastVisit) > 60);
  }
  return state.clients;
}

/* ==========================================================================
   5. COMPTABILITÉ MICRO-ENTREPRISE & EXPORTS
   ========================================================================== */
function renderAccountingView() {
  const paidAppts = state.appointments.filter((a) => a.status === "paid");
  const totalCa = paidAppts.reduce((sum, a) => sum + Number(a.totalPrice || 0), 0);
  const totalExpenses = state.expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const rate = Number(state.profile.urssafRate || 21.2);
  const urssafProvision = Math.round(totalCa * (rate / 100) * 100) / 100;
  const netResult = Math.round((totalCa - urssafProvision - totalExpenses) * 100) / 100;

  return `
    <div class="view-head">
      <div>
        <h2 class="view-title">Comptabilité & Recettes</h2>
        <p class="view-subtitle">Livre des recettes, charges réelles et provision URSSAF (${rate}%)</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-outline btn-sm" data-action="export-csv">Export CSV</button>
        <button class="btn btn-primary btn-sm" data-action="new-expense">+ Dépense</button>
      </div>
    </div>

    <div class="kpi-row">
      <div class="kpi-box">
        <div class="kpi-title">CA Encaissé</div>
        <div class="kpi-num">${formatCurrency(totalCa)}</div>
        <div class="kpi-foot">${paidAppts.length} prestation(s)</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-title">Provision URSSAF</div>
        <div class="kpi-num">${formatCurrency(urssafProvision)}</div>
        <div class="kpi-foot">Taux ${rate}%</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-title">Frais Réels</div>
        <div class="kpi-num">${formatCurrency(totalExpenses)}</div>
        <div class="kpi-foot">${state.expenses.length} justificatif(s)</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-title">Revenu Net</div>
        <div class="kpi-num" style="color:var(--emerald);">${formatCurrency(netResult)}</div>
        <div class="kpi-foot">Après charges & frais</div>
      </div>
    </div>

    <div class="card">
      <div class="card-head" style="margin-bottom:8px;">
        <h3 class="card-title">Livre des recettes encaissées</h3>
        <span class="status-tag paid">Conforme</span>
      </div>
      ${paidAppts.length === 0 ? `<p class="card-sub">Aucune recette encaissée pour l'instant.</p>` : paidAppts.map((a) => {
        const c = getClientById(a.clientId);
        const srvs = getServicesByIds(a.serviceIds).map((s) => s.name).join(" + ");
        return `
          <div class="ledger-row">
            <div>
              <strong>${escapeHtml(getClientFullName(c))}</strong>
              <div class="card-sub">${formatDateFr(a.date)} • ${escapeHtml(srvs)} • ${escapeHtml(a.paymentMethod || "CB")}</div>
            </div>
            <strong style="color:var(--emerald);">+${formatCurrency(a.totalPrice)}</strong>
          </div>
        `;
      }).join("")}
    </div>

    <div class="card">
      <div class="card-head" style="margin-bottom:8px;">
        <h3 class="card-title">Dépenses & Frais de tournée</h3>
        <button class="btn btn-subtle btn-sm" data-action="new-expense">+ Ajouter</button>
      </div>
      ${state.expenses.length === 0 ? `<p class="card-sub">Aucune dépense enregistrée.</p>` : state.expenses.map((e) => `
        <div class="ledger-row">
          <div>
            <strong>${escapeHtml(e.label)}</strong>
            <div class="card-sub">${formatDateFr(e.date)} • ${escapeHtml(e.category)}</div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <strong>-${formatCurrency(e.amount)}</strong>
            <button class="btn btn-danger btn-sm" data-action="del-expense" data-id="${e.id}">✕</button>
          </div>
        </div>
      `).join("")}
    </div>
  `;
}

/* ==========================================================================
   MODALS / BOTTOM SHEETS (CRUD COMPLET)
   ========================================================================== */
function openSheet(html) {
  document.getElementById("sheetPanel").innerHTML = html;
  document.getElementById("sheetOverlay").classList.add("open");
}

function closeSheet() {
  document.getElementById("sheetOverlay").classList.remove("open");
}

function openAppointmentSheet(apptId = null, preselectedClientId = null) {
  const appt = apptId ? state.appointments.find((a) => a.id === apptId) : null;
  const selectedIds = appt ? appt.serviceIds : state.services[0] ? [state.services[0].id] : [];
  const defaultClientId = appt?.clientId || preselectedClientId || state.clients[0]?.id || "";

  openSheet(`
    <div class="sheet-head">
      <h2>${appt ? "Modifier le rendez-vous" : "Planifier un rendez-vous"}</h2>
      <button class="btn btn-subtle btn-sm" id="btnCloseSheet">✕</button>
    </div>
    <form id="apptForm">
      <div class="grid-2">
        <div class="field">
          <label>Date</label>
          <input type="date" name="date" value="${appt?.date || ui.selectedDate}" required />
        </div>
        <div class="field">
          <label>Heure de début</label>
          <input type="time" name="startTime" value="${appt?.startTime || "14:00"}" required />
        </div>
      </div>

      <div class="field">
        <label>Cliente</label>
        <select name="clientId" required>
          ${state.clients.map((c) => `
            <option value="${c.id}" ${c.id === defaultClientId ? "selected" : ""}>
              ${escapeHtml(getClientFullName(c))} — ${escapeHtml(c.city || "Domicile")}
            </option>
          `).join("")}
        </select>
      </div>

      <div class="field">
        <label>Prestations sélectionnées (cumul automatique)</label>
        <div class="checklist-box" id="srvChecklist">
          ${state.services.map((s) => `
            <label class="check-item">
              <span style="display:flex;align-items:center;gap:8px;">
                <input type="checkbox" name="serviceIds" value="${s.id}" data-price="${s.price}" data-dur="${s.duration}" ${selectedIds.includes(s.id) ? "checked" : ""} />
                <span>${escapeHtml(s.name)} <small style="color:var(--ink-muted);">(${s.duration} min)</small></span>
              </span>
              <strong>${formatCurrency(s.price)}</strong>
            </label>
          `).join("")}
        </div>
      </div>

      <div class="grid-2">
        <div class="field">
          <label>Frais déplacement (€)</label>
          <input type="number" name="travelFee" id="apptTravelFee" value="${appt?.travelFee ?? 0}" min="0" step="1" />
        </div>
        <div class="field">
          <label>Total facturé (€)</label>
          <input type="number" name="totalPrice" id="apptTotalPrice" value="${appt?.totalPrice ?? (state.services[0]?.price || 60)}" min="0" step="0.5" required />
        </div>
      </div>

      <div class="grid-2">
        <div class="field">
          <label>Durée totale (min)</label>
          <input type="number" name="duration" id="apptDuration" value="${appt?.duration ?? (state.services[0]?.duration || 60)}" min="10" step="5" required />
        </div>
        <div class="field">
          <label>Moyen de paiement</label>
          <select name="paymentMethod">
            ${["CB / Sans contact", "Espèces", "Virement / Wero", "Chèque"].map((m) => `
              <option ${appt?.paymentMethod === m ? "selected" : ""}>${m}</option>
            `).join("")}
          </select>
        </div>
      </div>

      <div class="field">
        <label>Notes de séance</label>
        <input type="text" name="notes" value="${escapeHtml(appt?.notes || "")}" placeholder="Ex. : table de massage, produit spécifique..." />
      </div>

      <button type="submit" class="btn btn-primary" style="width:100%;">Enregistrer le rendez-vous</button>
    </form>
  `);

  document.getElementById("btnCloseSheet").onclick = closeSheet;
  const recalc = () => {
    const checked = [...document.querySelectorAll("#srvChecklist input:checked")];
    const srvSum = checked.reduce((acc, el) => acc + Number(el.dataset.price || 0), 0);
    const durSum = checked.reduce((acc, el) => acc + Number(el.dataset.dur || 0), 0);
    const travel = Number(document.getElementById("apptTravelFee").value || 0);
    document.getElementById("apptTotalPrice").value = srvSum + travel;
    if (durSum > 0) document.getElementById("apptDuration").value = durSum;
  };
  document.getElementById("srvChecklist").addEventListener("change", recalc);
  document.getElementById("apptTravelFee").addEventListener("input", recalc);

  document.getElementById("apptForm").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const serviceIds = fd.getAll("serviceIds");
    if (serviceIds.length === 0) {
      notify("Sélectionnez au moins une prestation");
      return;
    }
    const payload = {
      id: appt?.id || generateId("apt"),
      date: fd.get("date"),
      startTime: fd.get("startTime"),
      clientId: fd.get("clientId"),
      serviceIds,
      duration: Number(fd.get("duration")),
      travelFee: Number(fd.get("travelFee") || 0),
      discount: 0,
      totalPrice: Number(fd.get("totalPrice")),
      status: appt?.status || "confirmed",
      paymentMethod: fd.get("paymentMethod"),
      notes: fd.get("notes")
    };

    if (appt) {
      Object.assign(appt, payload);
    } else {
      state.appointments.push(payload);
    }
    ui.selectedDate = payload.date;
    await persist();
    closeSheet();
    notify(appt ? "Rendez-vous mis à jour" : "Rendez-vous planifié");
    render();
  };
}

function openClientSheet(clientId = null) {
  const c = clientId ? getClientById(clientId) : null;
  openSheet(`
    <div class="sheet-head">
      <h2>${c ? "Modifier la fiche cliente" : "Nouvelle fiche cliente"}</h2>
      <button class="btn btn-subtle btn-sm" id="btnCloseSheet">✕</button>
    </div>
    <form id="clientForm">
      <div class="grid-2">
        <div class="field">
          <label>Prénom</label>
          <input type="text" name="firstName" value="${escapeHtml(c?.firstName || "")}" required />
        </div>
        <div class="field">
          <label>Nom</label>
          <input type="text" name="lastName" value="${escapeHtml(c?.lastName || "")}" required />
        </div>
      </div>
      <div class="grid-2">
        <div class="field">
          <label>Téléphone mobile</label>
          <input type="tel" name="phone" value="${escapeHtml(c?.phone || "")}" placeholder="06..." />
        </div>
        <div class="field">
          <label>Trajet estimé (min)</label>
          <input type="number" name="travelMin" value="${c?.travelMin ?? 15}" min="1" max="180" />
        </div>
      </div>
      <div class="field">
        <label>Adresse (rue / lieu-dit)</label>
        <input type="text" name="address" value="${escapeHtml(c?.address || "")}" />
      </div>
      <div class="grid-2">
        <div class="field">
          <label>Code postal</label>
          <input type="text" name="postalCode" value="${escapeHtml(c?.postalCode || "56700")}" />
        </div>
        <div class="field">
          <label>Commune</label>
          <input type="text" name="city" value="${escapeHtml(c?.city || "")}" />
        </div>
      </div>
      <div class="field">
        <label>Diagnostic cutané / Type de peau</label>
        <input type="text" name="skinType" value="${escapeHtml(c?.skinType || "")}" placeholder="Ex. : Sensible, déshydratée, mixte..." />
      </div>
      <div class="field">
        <label>Allergies & Contre-indications</label>
        <input type="text" name="allergies" value="${escapeHtml(c?.allergies || "")}" placeholder="Ex. : Huiles essentielles, colophane..." />
      </div>
      <div class="field">
        <label>Préférences & Infos d'accès domicile</label>
        <textarea name="notes" placeholder="Digicode, stationnement, préférences soins...">${escapeHtml(c?.notes || "")}</textarea>
      </div>
      <button type="submit" class="btn btn-primary" style="width:100%;">Enregistrer la fiche</button>
    </form>
  `);

  document.getElementById("btnCloseSheet").onclick = closeSheet;
  document.getElementById("clientForm").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const data = {
      firstName: fd.get("firstName"),
      lastName: fd.get("lastName"),
      phone: fd.get("phone"),
      travelMin: Number(fd.get("travelMin") || 15),
      address: fd.get("address"),
      postalCode: fd.get("postalCode"),
      city: fd.get("city"),
      skinType: fd.get("skinType"),
      allergies: fd.get("allergies"),
      notes: fd.get("notes")
    };

    if (c) {
      Object.assign(c, data);
    } else {
      state.clients.push({
        id: generateId("cli"),
        ...data,
        email: "",
        birthday: "",
        lastVisit: ui.selectedDate,
        totalSpent: 0,
        visitCount: 0
      });
    }
    await persist();
    closeSheet();
    notify("Fiche cliente sauvegardée");
    render();
  };
}

function openServiceSheet(serviceId = null) {
  const s = serviceId ? state.services.find((x) => x.id === serviceId) : null;
  openSheet(`
    <div class="sheet-head">
      <h2>${s ? "Modifier la prestation" : "Nouvelle prestation"}</h2>
      <button class="btn btn-subtle btn-sm" id="btnCloseSheet">✕</button>
    </div>
    <form id="serviceForm">
      <div class="field">
        <label>Intitulé du soin</label>
        <input type="text" name="name" value="${escapeHtml(s?.name || "")}" required />
      </div>
      <div class="field">
        <label>Catégorie</label>
        <select name="category">
          ${["Soins Visage", "Soins Corps", "Épilations", "Mains & Pieds", "Forfaits"].map((cat) => `
            <option ${s?.category === cat ? "selected" : ""}>${cat}</option>
          `).join("")}
        </select>
      </div>
      <div class="grid-2">
        <div class="field">
          <label>Durée (minutes)</label>
          <input type="number" name="duration" value="${s?.duration ?? 60}" min="10" step="5" required />
        </div>
        <div class="field">
          <label>Tarif TTC (€)</label>
          <input type="number" name="price" value="${s?.price ?? 60}" min="0" step="1" required />
        </div>
      </div>
      <div class="field">
        <label>Descriptif protocole</label>
        <textarea name="description">${escapeHtml(s?.description || "")}</textarea>
      </div>
      <button type="submit" class="btn btn-primary" style="width:100%;">Enregistrer au catalogue</button>
    </form>
  `);

  document.getElementById("btnCloseSheet").onclick = closeSheet;
  document.getElementById("serviceForm").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const data = {
      name: fd.get("name"),
      category: fd.get("category"),
      duration: Number(fd.get("duration")),
      price: Number(fd.get("price")),
      description: fd.get("description"),
      active: true
    };
    if (s) {
      Object.assign(s, data);
    } else {
      state.services.push({ id: generateId("srv"), ...data });
    }
    await persist();
    closeSheet();
    notify("Catalogue mis à jour");
    render();
  };
}

function openExpenseSheet() {
  openSheet(`
    <div class="sheet-head">
      <h2>Nouvelle dépense professionnelle</h2>
      <button class="btn btn-subtle btn-sm" id="btnCloseSheet">✕</button>
    </div>
    <form id="expenseForm">
      <div class="field">
        <label>Libellé de la dépense</label>
        <input type="text" name="label" placeholder="Ex. : Carburant, cire, huiles de massage..." required />
      </div>
      <div class="grid-2">
        <div class="field">
          <label>Catégorie</label>
          <select name="category">
            <option>Déplacements</option>
            <option>Consommables</option>
            <option>Matériel & Mobilier</option>
            <option>Assurance & Gestion</option>
          </select>
        </div>
        <div class="field">
          <label>Montant (€)</label>
          <input type="number" name="amount" min="0.1" step="0.1" required />
        </div>
      </div>
      <div class="field">
        <label>Date</label>
        <input type="date" name="date" value="${ui.selectedDate}" required />
      </div>
      <button type="submit" class="btn btn-primary" style="width:100%;">Enregistrer la dépense</button>
    </form>
  `);

  document.getElementById("btnCloseSheet").onclick = closeSheet;
  document.getElementById("expenseForm").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    state.expenses.unshift({
      id: generateId("exp"),
      label: fd.get("label"),
      category: fd.get("category"),
      amount: Number(fd.get("amount")),
      date: fd.get("date"),
      notes: ""
    });
    await persist();
    closeSheet();
    notify("Dépense enregistrée");
    render();
  };
}

function openSettingsSheet() {
  openSheet(`
    <div class="sheet-head">
      <h2>Paramètres & Sauvegarde</h2>
      <button class="btn btn-subtle btn-sm" id="btnCloseSheet">✕</button>
    </div>
    <form id="settingsForm">
      <div class="field">
        <label>Nom commercial de votre activité</label>
        <input type="text" name="businessName" value="${escapeHtml(state.profile.businessName)}" required />
      </div>
      <div class="field">
        <label>Zone d'intervention à domicile</label>
        <input type="text" name="sector" value="${escapeHtml(state.profile.sector || "")}" />
      </div>
      <div class="field">
        <label>Taux de cotisations URSSAF (%)</label>
        <input type="number" name="urssafRate" value="${state.profile.urssafRate}" min="0" max="50" step="0.1" required />
      </div>
      <button type="submit" class="btn btn-primary" style="width:100%;">Enregistrer les paramètres</button>
    </form>

    <hr style="border:none;border-top:1px solid var(--border);margin:18px 0;" />
    <h3 style="margin:0 0 6px;font-size:15px;">Sauvegarde intégrale du téléphone</h3>
    <p class="card-sub" style="margin-bottom:10px;">Exportez ou restaurez toutes vos fiches clientes, prestations, rendez-vous et comptes dans un fichier JSON.</p>
    <div class="btn-row">
      <button type="button" class="btn btn-outline btn-sm" id="btnBackupJson">Exporter sauvegarde (.json)</button>
      <label class="btn btn-subtle btn-sm" style="margin:0;cursor:pointer;">
        Restaurer (.json)
        <input type="file" id="inputRestoreJson" accept=".json,application/json" style="display:none;" />
      </label>
    </div>
  `);

  document.getElementById("btnCloseSheet").onclick = closeSheet;
  document.getElementById("settingsForm").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    state.profile.businessName = fd.get("businessName");
    state.profile.sector = fd.get("sector");
    state.profile.urssafRate = Number(fd.get("urssafRate"));
    await persist();
    closeSheet();
    notify("Paramètres mis à jour");
    render();
  };

  document.getElementById("btnBackupJson").onclick = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sauvegarde_atelier_beaute_${ui.selectedDate}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify("Sauvegarde JSON téléchargée");
  };

  document.getElementById("inputRestoreJson").onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed.clients || !parsed.services || !parsed.appointments) {
        notify("Fichier de sauvegarde invalide");
        return;
      }
      state = parsed;
      await persist();
      closeSheet();
      notify("Données restaurées avec succès");
      render();
    } catch {
      notify("Erreur lors de la lecture du fichier");
    }
  };
}

/* ==========================================================================
   VIEW EVENT DELEGATION
   ========================================================================== */
function attachViewHandlers() {
  const root = document.getElementById("viewRoot");

  const jumpInput = document.getElementById("jumpDateInput");
  if (jumpInput) {
    jumpInput.onchange = (e) => {
      if (e.target.value) {
        ui.selectedDate = e.target.value;
        ui.agendaMode = "day";
        render();
      }
    };
  }

  const clientSearchInput = document.getElementById("clientSearchInput");
  if (clientSearchInput) {
    clientSearchInput.oninput = (e) => {
      ui.clientQuery = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const next = document.getElementById("clientSearchInput");
      if (next) {
        next.focus();
        next.setSelectionRange(pos, pos);
      }
    };
  }

  const cmpClientSelect = document.getElementById("cmpClientSelect");
  if (cmpClientSelect) {
    cmpClientSelect.onchange = (e) => {
      ui.campaignClientId = e.target.value;
      render();
    };
  }

  const customCampaignInput = document.getElementById("customCampaignInput");
  if (customCampaignInput) {
    customCampaignInput.oninput = (e) => {
      ui.customCampaignBody = e.target.value;
      const box = document.getElementById("campaignPreviewBox");
      if (box) box.textContent = ui.customCampaignBody;
    };
  }

  root.onclick = async (e) => {
    const target = e.target.closest("[data-action]");
    if (!target) return;
    const action = target.dataset.action;
    const id = target.dataset.id;
    const val = target.dataset.val;

    if (action === "prev-day") {
      ui.agendaMode = "day";
      ui.selectedDate = addDaysIso(ui.selectedDate, -1);
      render();
    } else if (action === "next-day") {
      ui.agendaMode = "day";
      ui.selectedDate = addDaysIso(ui.selectedDate, 1);
      render();
    } else if (action === "agenda-mode") {
      ui.agendaMode = val;
      render();
    } else if (action === "new-appt") {
      openAppointmentSheet();
    } else if (action === "edit-appt") {
      openAppointmentSheet(id);
    } else if (action === "pay-appt") {
      const appt = state.appointments.find((a) => a.id === id);
      if (appt && appt.status !== "paid") {
        appt.status = "paid";
        const client = getClientById(appt.clientId);
        if (client) {
          client.totalSpent = Number(client.totalSpent || 0) + Number(appt.totalPrice || 0);
          client.visitCount = Number(client.visitCount || 0) + 1;
          client.lastVisit = appt.date;
        }
        await persist();
        notify(`Encaissé : +${formatCurrency(appt.totalPrice)}`);
        render();
      }
    } else if (action === "del-appt") {
      state.appointments = state.appointments.filter((a) => a.id !== id);
      await persist();
      notify("Rendez-vous supprimé");
      render();
    } else if (action === "client-seg") {
      ui.clientSegment = val;
      render();
    } else if (action === "new-client") {
      openClientSheet();
    } else if (action === "edit-client") {
      openClientSheet(id);
    } else if (action === "book-client") {
      openAppointmentSheet(null, id);
    } else if (action === "msg-client") {
      ui.campaignSegment = "single";
      ui.campaignClientId = id;
      ui.tab = "marketing";
      document.querySelectorAll("[data-tab]").forEach((b) =>
        b.classList.toggle("active", b.dataset.tab === "marketing")
      );
      render();
    } else if (action === "del-client") {
      state.clients = state.clients.filter((c) => c.id !== id);
      await persist();
      notify("Fiche cliente supprimée");
      render();
    } else if (action === "srv-cat") {
      ui.serviceCategory = val;
      render();
    } else if (action === "new-service") {
      openServiceSheet();
    } else if (action === "edit-service") {
      openServiceSheet(id);
    } else if (action === "del-service") {
      state.services = state.services.filter((s) => s.id !== id);
      await persist();
      notify("Prestation retirée");
      render();
    } else if (action === "cmp-seg") {
      ui.campaignSegment = val;
      render();
    } else if (action === "cmp-tpl") {
      ui.campaignTemplate = val;
      render();
    } else if (action === "copy-sms") {
      const text = document.getElementById("campaignPreviewBox")?.textContent || "";
      await navigator.clipboard?.writeText(text);
      notify("Message copié dans le presse-papiers");
    } else if (action === "copy-phones") {
      const phones = getCampaignRecipients()
        .map((c) => c.phone)
        .filter(Boolean)
        .join(", ");
      await navigator.clipboard?.writeText(phones);
      notify(`${getCampaignRecipients().length} numéro(s) copié(s)`);
    } else if (action === "log-campaign") {
      const recs = getCampaignRecipients();
      const text = document.getElementById("campaignPreviewBox")?.textContent || "";
      state.campaigns.unshift({
        id: generateId("cmp"),
        date: ui.selectedDate,
        title: `Campagne (${ui.campaignTemplate})`,
        channel: "SMS / WhatsApp",
        recipientCount: recs.length,
        preview: text.slice(0, 90)
      });
      await persist();
      notify("Campagne enregistrée dans l'historique");
      render();
    } else if (action === "new-expense") {
      openExpenseSheet();
    } else if (action === "del-expense") {
      state.expenses = state.expenses.filter((x) => x.id !== id);
      await persist();
      notify("Dépense supprimée");
      render();
    } else if (action === "export-csv") {
      exportAccountingCsv();
    }
  };
}

function exportAccountingCsv() {
  const rows = [["Date", "Nature", "Tiers / Libelle", "Mode Reglement", "Montant EUR"]];
  state.appointments
    .filter((a) => a.status === "paid")
    .forEach((a) => {
      const c = getClientById(a.clientId);
      const srvs = getServicesByIds(a.serviceIds).map((s) => s.name).join(" + ");
      rows.push([a.date, "Recette", `${getClientFullName(c)} - ${srvs}`, a.paymentMethod || "", a.totalPrice]);
    });
  state.expenses.forEach((e) => {
    rows.push([e.date, "Depense", `${e.category} - ${e.label}`, "", -Math.abs(e.amount)]);
  });

  const csvContent = rows
    .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(";"))
    .join("
");

  const blob = new Blob(["﻿" + csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `livre_recettes_${ui.selectedDate}.csv`;
  link.click();
  URL.revokeObjectURL(url);
  notify("Export comptable CSV généré");
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

boot();
