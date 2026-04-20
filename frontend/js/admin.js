const API_BASE = "/api";

const REFRESH_LABELS = {
    15000: "15 sec",
    30000: "30 sec",
    60000: "1 min"
};

const appState = {
    activeTab: "dashboard",
    autoRefresh: false,
    refreshMs: 30000,
    refreshTimer: null,
    lastRefresh: null,
    users: [],
    history: [],
    auditLogs: [],
    alertHistory: [],
    health: null,
    alertConfig: null,
    monitorStatus: null
};

const userStr = localStorage.getItem("user");
if (!userStr) {
    window.location.href = "/";
}

let user = null;
try {
    user = JSON.parse(userStr);
} catch (_) {
    localStorage.removeItem("user");
    localStorage.removeItem("admin_token");
    window.location.href = "/";
}

const adminToken = (user && (user.admin_token || user.adminToken)) || localStorage.getItem("admin_token") || "";

if (!user || user.role !== "ADMIN") {
    alert("Access Denied: Admins Only");
    localStorage.removeItem("user");
    localStorage.removeItem("admin_token");
    window.location.href = "/";
}

if (!adminToken) {
    console.warn("Admin token missing; relying on backend dev fallback if enabled.");
}

const usernameDisplay = document.getElementById("usernameDisplay");
if (usernameDisplay) {
    usernameDisplay.textContent = `${user.username} (Admin)`;
}

const CONFIG_FIELDS = {
    cpu_threshold: {
        inputId: "conf-cpu",
        rangeId: "conf-cpu-range",
        labelId: "conf-cpu-label",
        hintId: "conf-cpu-hint",
        unit: "%",
        min: 40,
        max: 100
    },
    memory_threshold: {
        inputId: "conf-mem",
        rangeId: "conf-mem-range",
        labelId: "conf-mem-label",
        hintId: "conf-mem-hint",
        unit: " GB",
        min: 2,
        max: 16
    },
    latency_threshold: {
        inputId: "conf-lat",
        rangeId: "conf-lat-range",
        labelId: "conf-lat-label",
        hintId: "conf-lat-hint",
        unit: " ms",
        min: 200,
        max: 4000
    }
};

function $(id) {
    return document.getElementById(id);
}

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function truncate(value, max = 110) {
    const text = String(value ?? "");
    return text.length > max ? `${text.slice(0, max - 1)}...` : text;
}

function formatDateTime(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "-" : date.toLocaleString();
}

function formatTimeOnly(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "-" : date.toLocaleTimeString();
}

function formatRelativeTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";

    const delta = Date.now() - date.getTime();
    const minute = 60 * 1000;
    const hour = 60 * minute;

    if (delta < minute) return "Just now";
    if (delta < hour) return `${Math.round(delta / minute)} min ago`;
    if (delta < 24 * hour) return `${Math.round(delta / hour)} hr ago`;
    return date.toLocaleDateString();
}

function formatUptime(seconds) {
    const total = Number(seconds || 0);
    const days = Math.floor(total / 86400);
    const hours = Math.floor((total % 86400) / 3600);
    const minutes = Math.floor((total % 3600) / 60);

    if (days > 0) return `${days}d ${hours}h`;
    return `${hours}h ${minutes}m`;
}

function renderTone(text, tone = "info") {
    return `<span class="tone-pill tone-${tone}">${escapeHtml(text)}</span>`;
}

function toneColor(tone) {
    if (tone === "success") return "#22c55e";
    if (tone === "warning") return "#f59e0b";
    if (tone === "danger") return "#ef4444";
    return "#3b82f6";
}

function statusTone(ok, warnInstead = false) {
    if (ok) return "success";
    return warnInstead ? "warning" : "danger";
}

function setSidebarState(isOpen) {
    const sidebar = $("sidebar");
    const overlay = $("sidebarOverlay");
    const menuToggle = $("menuToggle");
    if (sidebar) sidebar.classList.toggle("open", isOpen);
    if (overlay) overlay.classList.toggle("open", isOpen);
    if (menuToggle) menuToggle.classList.toggle("active", isOpen);
    document.body.classList.toggle("sidebar-open", isOpen);
}

window.toggleSidebar = () => {
    const sidebar = $("sidebar");
    if (!sidebar) return;
    setSidebarState(!sidebar.classList.contains("open"));
};

window.closeSidebar = () => setSidebarState(false);

window.logout = () => {
    localStorage.removeItem("user");
    localStorage.removeItem("admin_token");
    window.location.href = "/";
};

function getAdminHeaders(extra = {}) {
    return {
        "X-Admin-Token": adminToken,
        "X-Admin-User": user.username,
        ...extra
    };
}

async function adminFetch(url, options = {}) {
    const response = await fetch(url, {
        ...options,
        headers: getAdminHeaders(options.headers || {})
    });

    if (response.status === 401 || response.status === 403) {
        alert("Admin session expired. Please login again.");
        logout();
        throw new Error("Unauthorized admin request");
    }

    return response;
}

async function requestJson(url, options = {}) {
    const response = await adminFetch(url, options);
    const raw = await response.text();
    let data = {};

    try {
        data = raw ? JSON.parse(raw) : {};
    } catch (_) {
        throw new Error(raw || `Unexpected response from ${url}`);
    }

    if (!response.ok || data.success === false) {
        throw new Error(data.error || `Request failed (${response.status})`);
    }

    return data;
}

function notify(message, type = "info", timeout = 3200) {
    const container = $("toastContainer");
    if (!container) return;

    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    toast.innerHTML = `<div style="font-weight:700; margin-bottom:0.2rem;">${escapeHtml(message)}</div>`;
    container.appendChild(toast);

    requestAnimationFrame(() => toast.classList.add("show"));

    window.setTimeout(() => {
        toast.classList.remove("show");
        window.setTimeout(() => toast.remove(), 220);
    }, timeout);
}

function safeSetHtml(id, html) {
    const el = $(id);
    if (el) el.innerHTML = html;
}

function safeSetText(id, text) {
    const el = $(id);
    if (el) el.textContent = text;
}

function setLastRefresh(date = new Date()) {
    appState.lastRefresh = date;
    const lastRefreshText = $("lastRefreshText");
    if (lastRefreshText) {
        lastRefreshText.textContent = appState.lastRefresh.toLocaleTimeString();
    }
}

function updateClock() {
    const clock = $("clock");
    if (clock) {
        clock.textContent = new Date().toLocaleString();
    }
}

window.setInterval(updateClock, 1000);
updateClock();

function updateLiveIndicator(tone = "success") {
    const dot = $("liveStatusDot");
    if (!dot) return;
    dot.className = "status-dot";
    if (tone === "warning") dot.classList.add("warning");
    if (tone === "danger") dot.classList.add("error");
}

function updateAutoRefreshControls() {
    const toggle = $("autoRefreshToggle");
    const interval = $("refreshInterval");

    if (toggle) toggle.checked = appState.autoRefresh;
    if (interval) interval.value = String(appState.refreshMs);

    if (appState.refreshTimer) {
        window.clearInterval(appState.refreshTimer);
        appState.refreshTimer = null;
    }

    if (appState.autoRefresh) {
        appState.refreshTimer = window.setInterval(() => {
            if (document.hidden) return;
            refreshCurrentTab(false);
        }, appState.refreshMs);
    }
}

function setButtonBusy(button, busy, busyText, idleText) {
    if (!button) return;
    if (!button.dataset.idleText) {
        button.dataset.idleText = idleText || button.textContent.trim();
    }
    button.disabled = busy;
    button.textContent = busy ? busyText : (idleText || button.dataset.idleText);
}

function parseStatus(status) {
    return String(status || "success").toLowerCase();
}

function updateConfigControlUI(key, value) {
    const meta = CONFIG_FIELDS[key];
    const input = $(meta.inputId);
    const range = $(meta.rangeId);
    const label = $(meta.labelId);

    if (input) input.value = value;
    if (range) range.value = value;
    if (label) label.textContent = `${value}${meta.unit}`;
}

function describeThreshold(key, value) {
    const numeric = Number(value);

    if (key === "cpu_threshold") {
        if (numeric <= 70) {
            return { label: "High sensitivity", tone: "success", text: "Catches CPU pressure early and may fire more alerts during peaks." };
        }
        if (numeric <= 85) {
            return { label: "Balanced", tone: "info", text: "Good balance between early detection and alert fatigue." };
        }
        return { label: "Tolerance first", tone: "warning", text: "Allows more CPU spikes before paging operators." };
    }

    if (key === "memory_threshold") {
        if (numeric <= 6) {
            return { label: "Aggressive", tone: "success", text: "Memory issues are surfaced quickly, useful for leak hunting." };
        }
        if (numeric <= 9) {
            return { label: "Balanced", tone: "info", text: "Fits mixed workloads without being too noisy." };
        }
        return { label: "Lenient", tone: "warning", text: "Better for bursty workloads but easier to miss creeping memory growth." };
    }

    if (numeric <= 700) {
        return { label: "Fast reaction", tone: "success", text: "Flags latency spikes earlier and keeps user-impact visible." };
    }
    if (numeric <= 1400) {
        return { label: "Balanced", tone: "info", text: "Allows short slowdowns but surfaces sustained latency problems." };
    }
    return { label: "Tolerance first", tone: "warning", text: "Useful if occasional delay is acceptable, but slower incidents may linger longer." };
}

function paintRangeTrack(range, min, max, value, tone) {
    if (!range) return;
    const pct = ((Number(value) - min) / (max - min)) * 100;
    const color = toneColor(tone);
    range.style.background = `linear-gradient(90deg, ${color} 0%, ${color} ${pct}%, rgba(148, 163, 184, 0.18) ${pct}%, rgba(148, 163, 184, 0.18) 100%)`;
}

function readConfigValues() {
    return {
        cpu_threshold: Number($("conf-cpu")?.value || 80),
        memory_threshold: Number($("conf-mem")?.value || 8),
        latency_threshold: Number($("conf-lat")?.value || 1000)
    };
}

function updateConfigPreview() {
    const config = readConfigValues();

    Object.entries(config).forEach(([key, value]) => {
        const meta = CONFIG_FIELDS[key];
        const descriptor = describeThreshold(key, value);
        updateConfigControlUI(key, value);
        const hint = $(meta.hintId);
        if (hint) {
            hint.innerHTML = `${renderTone(descriptor.label, descriptor.tone)} <span style="margin-left:0.45rem;">${escapeHtml(descriptor.text)}</span>`;
        }
        paintRangeTrack($(meta.rangeId), meta.min, meta.max, value, descriptor.tone);
    });

    const previewList = $("configPreviewList");
    if (previewList) {
        previewList.innerHTML = [
            { title: "CPU policy", value: `${config.cpu_threshold}%`, descriptor: describeThreshold("cpu_threshold", config.cpu_threshold) },
            { title: "Memory policy", value: `${config.memory_threshold} GB`, descriptor: describeThreshold("memory_threshold", config.memory_threshold) },
            { title: "Latency policy", value: `${config.latency_threshold} ms`, descriptor: describeThreshold("latency_threshold", config.latency_threshold) }
        ].map((item) => `
            <div class="preview-item">
                <div class="section-head" style="margin-bottom:0.4rem;">
                    <strong>${escapeHtml(item.title)}</strong>
                    ${renderTone(item.value, item.descriptor.tone)}
                </div>
                <div class="subtle-text">${escapeHtml(item.descriptor.text)}</div>
            </div>
        `).join("");
    }

    const summary = $("configSummary");
    if (summary) {
        const sensitivityScore =
            (100 - config.cpu_threshold) +
            (16 - config.memory_threshold) * 4 +
            ((4000 - config.latency_threshold) / 100);

        if (sensitivityScore > 50) {
            summary.innerHTML = `${renderTone("High sensitivity", "success")} This profile will trigger alerts early and suits close monitoring.`;
        } else if (sensitivityScore > 28) {
            summary.innerHTML = `${renderTone("Balanced profile", "info")} This profile balances visibility and operator noise.`;
        } else {
            summary.innerHTML = `${renderTone("Low sensitivity", "warning")} This profile reduces noise, but some issues may surface later.`;
        }
    }
}

function renderEmptyTable(tbodyId, colspan, message, color = "#94a3b8") {
    const tbody = $(tbodyId);
    if (!tbody) return;
    tbody.innerHTML = `<tr><td colspan="${colspan}" style="padding:20px; text-align:center; color:${color};">${escapeHtml(message)}</td></tr>`;
}

function renderUsers() {
    const tbody = $("usersTable");
    if (!tbody) return;

    const query = ($("userSearch")?.value || "").trim().toLowerCase();
    const role = $("userRoleFilter")?.value || "ALL";
    const users = [...appState.users].sort((a, b) => a.username.localeCompare(b.username));
    const filtered = users.filter((entry) => {
        const matchesQuery = !query || String(entry.username).toLowerCase().includes(query);
        const matchesRole = role === "ALL" || entry.role === role;
        return matchesQuery && matchesRole;
    });

    const summary = $("userSummary");
    if (summary) {
        summary.textContent = `${filtered.length} of ${users.length} user${users.length === 1 ? "" : "s"}`;
    }

    if (!filtered.length) {
        renderEmptyTable("usersTable", 3, "No users match the current filters.");
        return;
    }

    tbody.innerHTML = filtered.map((entry) => `
        <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
            <td style="padding:10px;"><b>${escapeHtml(entry.username)}</b></td>
            <td style="padding:10px;">${renderTone(entry.role, entry.role === "ADMIN" ? "danger" : "success")}</td>
            <td style="padding:10px;">
                ${entry.username !== "admin"
                    ? `<button class="secondary-btn" data-username="${escapeHtml(entry.username)}" onclick="deleteUser(this.dataset.username)">Delete</button>`
                    : '<span style="color:#94a3b8;">Protected</span>'}
            </td>
        </tr>
    `).join("");
}

function renderHistory() {
    const tbody = $("loginHistoryTable");
    if (!tbody) return;

    const query = ($("loginSearch")?.value || "").trim().toLowerCase();
    const statusFilter = $("loginStatusFilter")?.value || "ALL";
    const history = [...appState.history].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    const filtered = history.filter((log) => {
        const status = parseStatus(log.status);
        const haystack = `${log.username || ""} ${log.role || ""}`.toLowerCase();
        const matchesQuery = !query || haystack.includes(query);
        const matchesStatus = statusFilter === "ALL" || status === statusFilter;
        return matchesQuery && matchesStatus;
    });

    const summary = $("loginSummary");
    if (summary) {
        const failed = filtered.filter((log) => parseStatus(log.status) !== "success").length;
        summary.textContent = `${filtered.length} record${filtered.length === 1 ? "" : "s"}, ${failed} failed`;
    }

    if (!filtered.length) {
        renderEmptyTable("loginHistoryTable", 4, "No login history matches the current filters.");
        return;
    }

    tbody.innerHTML = filtered.map((log) => {
        const ok = parseStatus(log.status) === "success";
        return `
            <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
                <td style="padding:10px;"><b>${escapeHtml(log.username || "Unknown")}</b></td>
                <td style="padding:10px;">${renderTone(log.role || "N/A", (log.role || "").toUpperCase() === "ADMIN" ? "danger" : "success")}</td>
                <td style="padding:10px; color:#94a3b8;">${formatDateTime(log.timestamp)}</td>
                <td style="padding:10px;">${renderTone(ok ? "SUCCESS" : "FAILED", ok ? "success" : "danger")}</td>
            </tr>
        `;
    }).join("");
}

function populateAuditActionFilter() {
    const select = $("auditActionFilter");
    if (!select) return;

    const current = select.value || "ALL";
    const actions = [...new Set(appState.auditLogs.map((event) => event.action).filter(Boolean))].sort();

    select.innerHTML = `<option value="ALL">All actions</option>${actions
        .map((action) => `<option value="${escapeHtml(action)}">${escapeHtml(action)}</option>`)
        .join("")}`;

    select.value = actions.includes(current) ? current : "ALL";
}

function renderAuditLogs() {
    const tbody = $("auditLogsTable");
    if (!tbody) return;

    populateAuditActionFilter();

    const query = ($("auditFilter")?.value || "").trim().toLowerCase();
    const statusFilter = $("auditStatusFilter")?.value || "ALL";
    const actionFilter = $("auditActionFilter")?.value || "ALL";
    const events = [...appState.auditLogs].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    const filtered = events.filter((event) => {
        const status = parseStatus(event.status);
        const haystack = [
            event.actor,
            event.action,
            event.ip_address,
            JSON.stringify(event.details || {})
        ].join(" ").toLowerCase();
        const matchesQuery = !query || haystack.includes(query);
        const matchesStatus = statusFilter === "ALL" || status === statusFilter;
        const matchesAction = actionFilter === "ALL" || event.action === actionFilter;
        return matchesQuery && matchesStatus && matchesAction;
    });

    const summary = $("auditSummary");
    if (summary) {
        summary.textContent = `Showing ${filtered.length} of ${events.length} audit events`;
    }

    if (!filtered.length) {
        renderEmptyTable("auditLogsTable", 6, "No audit events match the current filters.");
        renderAuditActionChart();
        renderActivityFeed();
        return;
    }

    tbody.innerHTML = filtered.map((event) => {
        const status = parseStatus(event.status);
        const ok = status === "success";
        const details = JSON.stringify(event.details || {});
        return `
            <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
                <td style="padding:10px; color:#94a3b8;">${formatDateTime(event.timestamp)}</td>
                <td style="padding:10px;"><b>${escapeHtml(event.actor || "-")}</b></td>
                <td style="padding:10px;">${renderTone(event.action || "-", "info")}</td>
                <td style="padding:10px; color:#cbd5e1;" class="mono" title="${escapeHtml(details)}">${escapeHtml(truncate(details, 58))}</td>
                <td style="padding:10px; color:#94a3b8;">${escapeHtml(event.ip_address || "-")}</td>
                <td style="padding:10px;">${renderTone(ok ? "SUCCESS" : "FAILED", ok ? "success" : "danger")}</td>
            </tr>
        `;
    }).join("");

    renderAuditActionChart();
    renderActivityFeed();
}

function populateAlertMetricFilter() {
    const select = $("alertMetricFilter");
    if (!select) return;

    const current = select.value || "ALL";
    const metrics = [...new Set(appState.alertHistory.map((alert) => alert.metric).filter(Boolean))].sort();
    select.innerHTML = `<option value="ALL">All metrics</option>${metrics
        .map((metric) => `<option value="${escapeHtml(metric)}">${escapeHtml(metric)}</option>`)
        .join("")}`;
    select.value = metrics.includes(current) ? current : "ALL";
}

function renderAlertHistory() {
    const tbody = $("alertHistoryTable");
    if (!tbody) return;

    populateAlertMetricFilter();

    const metricFilter = $("alertMetricFilter")?.value || "ALL";
    const alerts = [...appState.alertHistory].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    const filtered = alerts.filter((alert) => metricFilter === "ALL" || alert.metric === metricFilter);

    const total = $("alertHistoryCount");
    if (total) {
        total.textContent = String(alerts.length);
    }

    const summary = $("alertHistorySummary");
    if (summary) {
        summary.textContent = alerts.length
            ? `Latest event: ${alerts[0].metric} at ${formatTimeOnly(alerts[0].timestamp)}`
            : "No recent alert history has been recorded.";
    }

    const filterSummary = $("alertFilterSummary");
    if (filterSummary) {
        filterSummary.textContent = `Showing ${filtered.length} of ${alerts.length} alert events`;
    }

    const dashboardAlertCount = $("dashboardAlertCount");
    if (dashboardAlertCount) {
        dashboardAlertCount.textContent = String(alerts.length);
    }

    const dashboardAlertSummary = $("dashboardAlertSummary");
    if (dashboardAlertSummary) {
        dashboardAlertSummary.textContent = alerts.length
            ? `${alerts[0].metric} reached ${alerts[0].value} vs ${alerts[0].threshold}`
            : "No recent alert events have been tracked yet.";
    }

    if (!filtered.length) {
        renderEmptyTable("alertHistoryTable", 4, "No alert history matches the current filter.");
        renderActivityFeed();
        return;
    }

    tbody.innerHTML = filtered.map((alert) => `
        <tr style="border-bottom: 1px solid rgba(255,255,255,0.08);">
            <td style="padding: 12px;">${formatDateTime(alert.timestamp)}</td>
            <td style="padding: 12px;">${renderTone(alert.metric || "-", "warning")}</td>
            <td style="padding: 12px; font-weight: bold; color: #f87171;">${escapeHtml(alert.value || "-")}</td>
            <td style="padding: 12px;">${escapeHtml(alert.threshold || "-")}</td>
        </tr>
    `).join("");

    renderActivityFeed();
}

function renderAlertConfig() {
    const config = appState.alertConfig;
    if (!config) return;

    const enabledTone = config.enabled ? "success" : "danger";
    const emailStatus = $("emailStatus");
    if (emailStatus) {
        emailStatus.innerHTML = renderTone(config.enabled ? "Enabled" : "Disabled", enabledTone);
    }

    const fromEmail = $("fromEmail");
    if (fromEmail) fromEmail.textContent = config.from_email || "-";

    const recipientCount = $("recipientCount");
    if (recipientCount) recipientCount.textContent = `${config.recipient_count || 0} recipient(s)`;

    const recipientsList = $("recipientsList");
    if (recipientsList) {
        const recipients = Array.isArray(config.recipients) ? config.recipients.filter(Boolean) : [];
        recipientsList.innerHTML = recipients.length ? recipients.map((email, index) => `
            <div class="preview-item" style="display:flex; align-items:center; justify-content:space-between; gap:1rem;">
                <div>
                    <div style="font-weight:600;">${escapeHtml(email)}</div>
                    <div class="subtle-text">Recipient ${index + 1}</div>
                </div>
                ${renderTone("Active", "info")}
            </div>
        `).join("") : '<div class="empty-state">No recipients configured.</div>';
    }

    const dashboardEmailState = $("dashboardEmailState");
    if (dashboardEmailState) {
        dashboardEmailState.textContent = config.enabled ? "Enabled" : "Disabled";
    }

    const dashboardEmailMeta = $("dashboardEmailMeta");
    if (dashboardEmailMeta) {
        dashboardEmailMeta.textContent = config.enabled
            ? `${config.recipient_count || 0} recipient(s) from ${config.from_email || "-"}`
            : "Email alerting is disabled until a SendGrid key is configured.";
    }
}

function renderSystemHealth() {
    const health = appState.health;
    if (!health) return;

    const mongodb = health.mongodb || {};
    const dataFile = health.data_file || {};
    const dataFilePath = String(dataFile.path || "");
    const dataFileName = dataFilePath.split(/[\\/]/).filter(Boolean).pop() || "N/A";
    const server = health.server || {};
    const monitor = appState.monitorStatus || {};
    const dbOk = mongodb.status === "Connected";
    const cpu = Number(server.cpu_percent || 0);
    const cpuTone = cpu >= 80 ? "danger" : cpu >= 55 ? "warning" : "success";
    const dataTone = dataFile.exists ? "success" : "danger";
    const monitorTone = monitor.running ? "success" : "warning";

    const healthMonitorBanner = $("healthMonitorBanner");
    if (healthMonitorBanner) {
        healthMonitorBanner.innerHTML = `<span class="status-dot ${monitor.running ? "" : "warning"}"></span>${monitor.running ? "Alert monitor running" : "Alert monitor stopped"}`;
    }

    const statDb = $("stat-db");
    if (statDb) {
        statDb.textContent = mongodb.status || "Unknown";
        statDb.style.color = dbOk ? "#ffffff" : "#fca5a5";
    }

    safeSetHtml("health-mongodb", `
        <div class="metric-stack">
            <div class="metric-item">
                <div class="metric-label">Connection state</div>
                <div class="metric-value">${renderTone(mongodb.status || "Unknown", statusTone(dbOk))}</div>
            </div>
            <div class="metric-item">
                <div class="metric-label">Collection</div>
                <div class="metric-value mono">${escapeHtml(mongodb.collection || "N/A")}</div>
            </div>
        </div>
    `);

    safeSetHtml("health-datafile", `
        <div class="metric-stack">
            <div class="metric-item">
                <div class="metric-label">Availability</div>
                <div class="metric-value">${renderTone(dataFile.exists ? "Present" : "Missing", dataTone)}</div>
            </div>
            <div class="metric-item">
                <div class="metric-label">Records</div>
                <div class="metric-value">${Number(dataFile.records || 0).toLocaleString()}</div>
            </div>
            <div class="metric-item">
                <div class="metric-label">File</div>
                <div class="metric-value mono">${escapeHtml(dataFileName)}</div>
                <div class="subtle-text mono path-text" title="${escapeHtml(dataFilePath || "N/A")}">${escapeHtml(dataFilePath || "N/A")}</div>
            </div>
            <div class="metric-item">
                <div class="metric-label">Size</div>
                <div class="metric-value">${Number(dataFile.size_mb || 0).toFixed(2)} MB</div>
            </div>
        </div>
    `);

    safeSetHtml("health-server", `
        <div class="metric-stack">
            <div class="metric-item">
                <div class="metric-label">CPU load</div>
                <div class="metric-value">${cpu.toFixed(1)}%</div>
                <div class="progress-track">
                    <div class="progress-fill" style="width:${Math.min(cpu, 100)}%; background:${toneColor(cpuTone)};"></div>
                </div>
            </div>
            <div class="metric-item">
                <div class="metric-label">Process memory</div>
                <div class="metric-value">${Number(server.memory_mb || 0).toFixed(1)} MB</div>
                <div class="subtle-text">${server.psutil_available ? "Measured via psutil" : "Fallback metrics in use"}</div>
            </div>
            <div class="metric-item">
                <div class="metric-label">Server uptime</div>
                <div class="metric-value">${formatUptime(server.uptime_seconds)}</div>
            </div>
        </div>
    `);

    safeSetHtml("health-automation", `
        <div class="metric-item">
            <div class="metric-label">Monitor state</div>
            <div class="metric-value">${renderTone(monitor.running ? "Running" : "Stopped", monitorTone)}</div>
        </div>
        <div class="metric-item">
            <div class="metric-label">Autostart</div>
            <div class="metric-value">${renderTone(monitor.autostart ? "Enabled" : "Disabled", monitor.autostart ? "info" : "warning")}</div>
        </div>
        <div class="metric-item">
            <div class="metric-label">Recommended action</div>
            <div class="subtle-text">${monitor.running ? "Automation is active. Review alert history for recent threshold hits." : "Start the monitor if you want background checks and email alerts to run automatically."}</div>
        </div>
    `);
}

function renderMonitorStatus() {
    const monitor = appState.monitorStatus || { running: false, autostart: false };
    const running = Boolean(monitor.running);

    const dashboardMonitorState = $("dashboardMonitorState");
    if (dashboardMonitorState) dashboardMonitorState.textContent = running ? "Running" : "Stopped";

    const dashboardMonitorNote = $("dashboardMonitorNote");
    if (dashboardMonitorNote) {
        dashboardMonitorNote.textContent = running
            ? "Background checks are evaluating thresholds and building alert history."
            : "Monitoring is idle until you start it.";
    }

    const monitorStatusText = $("monitorStatusText");
    if (monitorStatusText) monitorStatusText.textContent = running ? "Running" : "Stopped";

    const monitorMeta = $("monitorMeta");
    if (monitorMeta) {
        monitorMeta.textContent = running
            ? "The alert monitor is currently checking the latest system metrics."
            : "The alert monitor is currently idle.";
    }

    const monitorAutostart = $("monitorAutostart");
    if (monitorAutostart) {
        monitorAutostart.innerHTML = renderTone(monitor.autostart ? "Autostart enabled" : "Autostart disabled", monitor.autostart ? "info" : "warning");
    }

    document.querySelectorAll('[data-monitor-action="start"]').forEach((button) => {
        button.disabled = running;
    });

    document.querySelectorAll('[data-monitor-action="stop"]').forEach((button) => {
        button.disabled = !running;
    });

    updateLiveIndicator(running ? "success" : "warning");
    renderSystemHealth();
}

function renderDashboard() {
    const users = Array.isArray(appState.users) ? appState.users : [];
    const last24h = appState.history.filter((log) => {
        const ts = new Date(log.timestamp);
        return !Number.isNaN(ts.getTime()) && (Date.now() - ts.getTime()) <= 24 * 60 * 60 * 1000;
    });

    const statUsers = $("stat-users");
    if (statUsers) statUsers.textContent = String(users.length);

    const statLogins = $("stat-logins");
    if (statLogins) statLogins.textContent = String(last24h.length);

    const server = appState.health?.server;
    const uptime = $("stat-uptime");
    if (uptime) uptime.textContent = server ? formatUptime(server.uptime_seconds) : "-";

    const dashboardAuditCount = $("dashboardAuditCount");
    if (dashboardAuditCount) dashboardAuditCount.textContent = String(appState.auditLogs.length);

    const dashboardAuditSummary = $("dashboardAuditSummary");
    if (dashboardAuditSummary) {
        dashboardAuditSummary.textContent = appState.auditLogs.length
            ? `${appState.auditLogs.slice(0, 3).map((event) => event.action).filter(Boolean).join(", ")}`
            : "No admin activity has been loaded yet.";
    }

    renderLoginTrendChart();
    renderAuditActionChart();
    renderActivityFeed();
}

function renderActivityFeed() {
    const feed = $("activityFeed");
    if (!feed) return;

    const auditItems = appState.auditLogs.slice(0, 8).map((event) => ({
        timestamp: event.timestamp,
        tone: parseStatus(event.status) === "success" ? "info" : "danger",
        label: "AUDIT",
        title: `${event.action || "event"} by ${event.actor || "unknown"}`,
        meta: `${event.ip_address || "unknown IP"}${event.details ? ` | ${truncate(JSON.stringify(event.details), 90)}` : ""}`
    }));

    const alertItems = appState.alertHistory.slice(0, 8).map((alert) => ({
        timestamp: alert.timestamp,
        tone: "warning",
        label: "ALERT",
        title: `${alert.metric || "metric"} crossed threshold`,
        meta: `${alert.value || "-"} vs ${alert.threshold || "-"}`
    }));

    const items = [...auditItems, ...alertItems]
        .filter((item) => item.timestamp)
        .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
        .slice(0, 10);

    if (!items.length) {
        feed.innerHTML = '<div class="empty-state">No audit or alert activity is available yet.</div>';
        return;
    }

    feed.innerHTML = items.map((item) => `
        <div class="activity-item">
            <div class="activity-title">
                <span>${escapeHtml(item.title)}</span>
                ${renderTone(item.label, item.tone)}
            </div>
            <div class="activity-meta">
                ${escapeHtml(item.meta)}<br>
                ${escapeHtml(formatDateTime(item.timestamp))} | ${escapeHtml(formatRelativeTime(item.timestamp))}
            </div>
        </div>
    `).join("");
}

function basePlotLayout() {
    return {
        paper_bgcolor: "rgba(0,0,0,0)",
        plot_bgcolor: "rgba(0,0,0,0)",
        font: {
            color: "#cbd5e1",
            family: "Inter, sans-serif"
        },
        margin: { l: 44, r: 18, t: 12, b: 42 },
        xaxis: {
            gridcolor: "rgba(148, 163, 184, 0.12)",
            zeroline: false
        },
        yaxis: {
            gridcolor: "rgba(148, 163, 184, 0.12)",
            zeroline: false
        },
        legend: {
            orientation: "h",
            y: -0.24
        }
    };
}

function renderEmptyPlot(id, message) {
    const target = $(id);
    if (!target) return;

    if (!window.Plotly) {
        target.innerHTML = `<div class="empty-state">${escapeHtml(message)}</div>`;
        return;
    }

    const layout = basePlotLayout();
    layout.annotations = [{
        text: message,
        showarrow: false,
        xref: "paper",
        yref: "paper",
        x: 0.5,
        y: 0.5,
        font: { color: "#94a3b8", size: 14 }
    }];
    layout.xaxis.visible = false;
    layout.yaxis.visible = false;

    window.Plotly.react(target, [{ x: [], y: [], type: "scatter" }], layout, {
        displayModeBar: false,
        responsive: true
    });
}

function renderLoginTrendChart() {
    const chart = $("loginTrendChart");
    if (!chart) return;

    const last24h = appState.history.filter((log) => {
        const ts = new Date(log.timestamp);
        return !Number.isNaN(ts.getTime()) && (Date.now() - ts.getTime()) <= 24 * 60 * 60 * 1000;
    });

    const summary = $("loginTrendSummary");
    if (summary) {
        summary.textContent = `${last24h.length} login event${last24h.length === 1 ? "" : "s"} in the last 24 hours`;
    }

    if (!last24h.length) {
        renderEmptyPlot("loginTrendChart", "No login activity is available yet.");
        return;
    }

    const buckets = new Map();
    for (let offset = 23; offset >= 0; offset -= 1) {
        const hour = new Date();
        hour.setMinutes(0, 0, 0);
        hour.setHours(hour.getHours() - offset);
        buckets.set(hour.toISOString(), { total: 0, failed: 0 });
    }

    last24h.forEach((log) => {
        const ts = new Date(log.timestamp);
        if (Number.isNaN(ts.getTime())) return;
        ts.setMinutes(0, 0, 0);
        const key = ts.toISOString();
        if (!buckets.has(key)) return;
        const bucket = buckets.get(key);
        bucket.total += 1;
        if (parseStatus(log.status) !== "success") {
            bucket.failed += 1;
        }
    });

    const x = [...buckets.keys()].map((key) => new Date(key).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
    const total = [...buckets.values()].map((bucket) => bucket.total);
    const failed = [...buckets.values()].map((bucket) => bucket.failed);

    if (!window.Plotly) {
        chart.innerHTML = '<div class="empty-state">Plotly is unavailable for chart rendering.</div>';
        return;
    }

    const layout = basePlotLayout();
    layout.yaxis.title = "Events";
    layout.hovermode = "x unified";

    window.Plotly.react(chart, [
        {
            x,
            y: total,
            type: "scatter",
            mode: "lines+markers",
            name: "Total",
            line: { color: "#3b82f6", width: 3 },
            fill: "tozeroy",
            fillcolor: "rgba(59, 130, 246, 0.16)"
        },
        {
            x,
            y: failed,
            type: "scatter",
            mode: "lines+markers",
            name: "Failed",
            line: { color: "#ef4444", width: 2 }
        }
    ], layout, {
        displayModeBar: false,
        responsive: true
    });
}

function renderAuditActionChart() {
    const chart = $("auditActionChart");
    if (!chart) return;

    const summary = $("auditActionSummary");
    if (summary) {
        summary.textContent = `${appState.auditLogs.length} audit event${appState.auditLogs.length === 1 ? "" : "s"} loaded`;
    }

    if (!appState.auditLogs.length) {
        renderEmptyPlot("auditActionChart", "No audit events are available yet.");
        return;
    }

    const counts = {};
    appState.auditLogs.forEach((event) => {
        const key = event.action || "unknown";
        counts[key] = (counts[key] || 0) + 1;
    });

    const topActions = Object.entries(counts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6);

    if (!topActions.length) {
        renderEmptyPlot("auditActionChart", "No audit actions are available yet.");
        return;
    }

    if (!window.Plotly) {
        chart.innerHTML = '<div class="empty-state">Plotly is unavailable for chart rendering.</div>';
        return;
    }

    const layout = basePlotLayout();
    layout.margin = { l: 90, r: 18, t: 12, b: 32 };
    layout.xaxis.title = "Events";
    layout.yaxis = {
        automargin: true,
        tickfont: { color: "#cbd5e1" }
    };

    window.Plotly.react(chart, [{
        x: topActions.map((entry) => entry[1]),
        y: topActions.map((entry) => entry[0]),
        type: "bar",
        orientation: "h",
        marker: {
            color: ["#3b82f6", "#22c55e", "#f59e0b", "#8b5cf6", "#ef4444", "#14b8a6"]
        },
        hovertemplate: "%{y}: %{x}<extra></extra>"
    }], layout, {
        displayModeBar: false,
        responsive: true
    });
}

async function loadUsersData() {
    try {
        const result = await requestJson(`${API_BASE}/admin/users`);
        appState.users = Array.isArray(result.users) ? result.users : [];
        renderUsers();
        renderDashboard();
    } catch (error) {
        appState.users = [];
        renderEmptyTable("usersTable", 3, "Failed to load users.", "#f87171");
        const summary = $("userSummary");
        if (summary) summary.textContent = "Users unavailable";
        throw error;
    }
}

async function loadHistoryData(limit = 120) {
    try {
        const result = await requestJson(`${API_BASE}/admin/history?limit=${limit}`);
        appState.history = Array.isArray(result.history) ? result.history : [];
        renderHistory();
        renderDashboard();
    } catch (error) {
        appState.history = [];
        renderEmptyTable("loginHistoryTable", 4, "Failed to load login history.", "#f87171");
        const summary = $("loginSummary");
        if (summary) summary.textContent = "History unavailable";
        renderLoginTrendChart();
        throw error;
    }
}

async function loadAuditLogsData(limit = 250) {
    try {
        const result = await requestJson(`${API_BASE}/admin/audit-logs?limit=${limit}`);
        appState.auditLogs = Array.isArray(result.events) ? result.events : [];
        renderAuditLogs();
        renderDashboard();
    } catch (error) {
        appState.auditLogs = [];
        renderEmptyTable("auditLogsTable", 6, "Failed to load audit logs.", "#f87171");
        const summary = $("auditSummary");
        if (summary) summary.textContent = "Audit logs unavailable";
        renderAuditActionChart();
        renderActivityFeed();
        throw error;
    }
}

async function loadSystemHealthData() {
    try {
        const result = await requestJson(`${API_BASE}/admin/system-health`);
        appState.health = result.health || null;
        renderSystemHealth();
        renderDashboard();
    } catch (error) {
        appState.health = null;
        safeSetHtml("health-mongodb", `<div style="color:#f87171;">Failed to load MongoDB health.</div>`);
        safeSetHtml("health-datafile", `<div style="color:#f87171;">Failed to load data file health.</div>`);
        safeSetHtml("health-server", `<div style="color:#f87171;">Failed to load server health.</div>`);
        safeSetHtml("health-automation", `<div style="color:#f87171;">Automation status unavailable.</div>`);
        throw error;
    }
}

async function loadConfigData() {
    try {
        const result = await requestJson(`${API_BASE}/config`);
        const config = result.config || {};
        updateConfigControlUI("cpu_threshold", Number(config.cpu_threshold ?? 80));
        updateConfigControlUI("memory_threshold", Number(config.memory_threshold ?? 8));
        updateConfigControlUI("latency_threshold", Number(config.latency_threshold ?? 1000));
        updateConfigPreview();
    } catch (error) {
        const summary = $("configSummary");
        if (summary) summary.textContent = "Failed to load configuration.";
        throw error;
    }
}

async function loadAlertConfigData() {
    try {
        const result = await requestJson(`${API_BASE}/admin/alert-config`);
        appState.alertConfig = result.config || null;
        renderAlertConfig();
        renderDashboard();
    } catch (error) {
        appState.alertConfig = null;
        safeSetHtml("emailStatus", renderTone("Unavailable", "danger"));
        safeSetText("fromEmail", "-");
        safeSetText("recipientCount", "-");
        safeSetHtml("recipientsList", '<div class="empty-state">Failed to load recipients.</div>');
        throw error;
    }
}

async function loadAlertHistoryData(limit = 30) {
    try {
        const result = await requestJson(`${API_BASE}/admin/alert-history?limit=${limit}`);
        appState.alertHistory = Array.isArray(result.alerts) ? result.alerts : [];
        renderAlertHistory();
        renderDashboard();
    } catch (error) {
        appState.alertHistory = [];
        renderEmptyTable("alertHistoryTable", 4, "Failed to load alert history.", "#f87171");
        const total = $("alertHistoryCount");
        if (total) total.textContent = "0";
        const summary = $("alertHistorySummary");
        if (summary) summary.textContent = "Alert history unavailable.";
        throw error;
    }
}

async function loadMonitorStatusData() {
    try {
        const result = await requestJson(`${API_BASE}/admin/alert-monitor/status`);
        appState.monitorStatus = {
            running: Boolean(result.running),
            autostart: Boolean(result.autostart)
        };
        renderMonitorStatus();
        renderDashboard();
    } catch (error) {
        appState.monitorStatus = { running: false, autostart: false };
        renderMonitorStatus();
        throw error;
    }
}

async function runTasks(tasks, successMessage = "") {
    const results = await Promise.allSettled(tasks.map((task) => task()));
    setLastRefresh();

    const failures = results.filter((result) => result.status === "rejected");
    if (successMessage) {
        if (failures.length === 0) {
            notify(successMessage, "success");
        } else if (failures.length < tasks.length) {
            notify(`${successMessage} with ${failures.length} issue(s)`, "warning");
        } else {
            notify("Refresh failed. Check the visible error panels.", "error");
        }
    }

    return failures.length === 0;
}

window.loadDashboardStats = async (showNotice = false) => runTasks([
    () => loadUsersData(),
    () => loadHistoryData(120),
    () => loadSystemHealthData(),
    () => loadAuditLogsData(120),
    () => loadAlertConfigData(),
    () => loadAlertHistoryData(20),
    () => loadMonitorStatusData()
], showNotice ? "Dashboard refreshed" : "");

window.loadConfig = async (showNotice = false) => runTasks([
    () => loadConfigData()
], showNotice ? "Configuration reloaded" : "");

window.loadSystemHealth = async (showNotice = false) => runTasks([
    () => loadSystemHealthData(),
    () => loadMonitorStatusData()
], showNotice ? "System health refreshed" : "");

window.loadAuditLogs = async (showNotice = false) => runTasks([
    () => loadAuditLogsData(250)
], showNotice ? "Audit logs refreshed" : "");

window.loadAlertSettings = async (showNotice = false) => runTasks([
    () => loadAlertConfigData(),
    () => loadAlertHistoryData(30),
    () => loadMonitorStatusData()
], showNotice ? "Alert settings refreshed" : "");

window.refreshCurrentTab = async (showNotice = false) => {
    if (appState.activeTab === "users") {
        return runTasks([() => loadUsersData()], showNotice ? "Users refreshed" : "");
    }

    if (appState.activeTab === "health") {
        return window.loadSystemHealth(showNotice);
    }

    if (appState.activeTab === "config") {
        return window.loadConfig(showNotice);
    }

    if (appState.activeTab === "logs") {
        return runTasks([() => loadHistoryData(120)], showNotice ? "Login history refreshed" : "");
    }

    if (appState.activeTab === "audit") {
        return window.loadAuditLogs(showNotice);
    }

    if (appState.activeTab === "alerts") {
        return window.loadAlertSettings(showNotice);
    }

    return window.loadDashboardStats(showNotice);
};

window.showTab = async (tabName, el = null) => {
    document.querySelectorAll(".tab-content").forEach((tab) => tab.classList.remove("active"));
    document.querySelectorAll(".nav-item").forEach((nav) => nav.classList.remove("active"));

    const target = $(`tab-${tabName}`);
    if (target) target.classList.add("active");

    const navTarget = el || Array.from(document.querySelectorAll(".nav-item"))
        .find((item) => (item.getAttribute("onclick") || "").includes(`showTab('${tabName}')`));
    if (navTarget) navTarget.classList.add("active");

    const titleMap = {
        dashboard: "System Administration",
        users: "User Management",
        health: "System Health",
        config: "Configuration",
        logs: "Login History",
        audit: "Audit Logs",
        alerts: "Alert Settings"
    };

    const pageTitle = $("pageTitle");
    if (pageTitle) {
        pageTitle.textContent = titleMap[tabName] || "System Administration";
    }

    appState.activeTab = tabName;
    setSidebarState(false);

    if (tabName === "users") renderUsers();
    if (tabName === "logs") renderHistory();
    if (tabName === "audit") renderAuditLogs();
    if (tabName === "alerts") renderAlertHistory();

    await refreshCurrentTab(false);
};

window.saveConfig = async () => {
    const config = readConfigValues();

    try {
        await requestJson(`${API_BASE}/config`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(config)
        });
        notify("Configuration saved", "success");
        updateConfigPreview();
        await Promise.allSettled([
            loadAuditLogsData(120),
            loadSystemHealthData()
        ]);
    } catch (error) {
        notify(error.message || "Failed to save configuration", "error");
        console.error(error);
    }
};

window.addUser = async () => {
    const username = ($("new-username")?.value || "").trim();
    const password = ($("new-password")?.value || "").trim();
    const role = $("new-role")?.value || "USER";

    if (!username || !password) {
        notify("Enter both username and password.", "warning");
        return;
    }

    try {
        const result = await requestJson(`${API_BASE}/admin/users`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username, password, role })
        });
        notify(result.message || "User added successfully", "success");
        if ($("new-username")) $("new-username").value = "";
        if ($("new-password")) $("new-password").value = "";
        await Promise.allSettled([
            loadUsersData(),
            loadAuditLogsData(120)
        ]);
    } catch (error) {
        notify(error.message || "Failed to add user", "error");
        console.error(error);
    }
};

window.deleteUser = async (username) => {
    if (!window.confirm(`Are you sure you want to delete user "${username}"?`)) {
        return;
    }

    try {
        const result = await requestJson(`${API_BASE}/admin/users`, {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username })
        });
        notify(result.message || "User deleted successfully", "success");
        await Promise.allSettled([
            loadUsersData(),
            loadAuditLogsData(120)
        ]);
    } catch (error) {
        notify(error.message || "Failed to delete user", "error");
        console.error(error);
    }
};

window.exportLogs = async () => {
    try {
        const result = await requestJson(`${API_BASE}/admin/export-logs?limit=1000`);
        const blob = new Blob([JSON.stringify(result.data, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `login_history_export_${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        notify("Login history exported", "success");
        await Promise.allSettled([loadAuditLogsData(120)]);
    } catch (error) {
        notify(error.message || "Failed to export login history", "error");
        console.error(error);
    }
};

window.exportAuditLogs = async () => {
    try {
        const result = await requestJson(`${API_BASE}/admin/audit-logs?limit=1000`);
        const payload = {
            exported_at: new Date().toISOString(),
            total: result.total || (result.events || []).length,
            events: result.events || []
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `admin_audit_logs_${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        notify("Audit logs exported", "success");
    } catch (error) {
        notify(error.message || "Failed to export audit logs", "error");
        console.error(error);
    }
};

async function runMonitorAction(action) {
    const isStart = action === "start";
    const buttons = document.querySelectorAll(`[data-monitor-action="${action}"]`);
    buttons.forEach((button) => setButtonBusy(button, true, isStart ? "Starting..." : "Stopping...", button.textContent.trim()));

    try {
        const result = await requestJson(`${API_BASE}/admin/alert-monitor/${action}`, {
            method: "POST"
        });
        notify(result.message || (isStart ? "Monitor started" : "Monitor stopped"), "success");
        await Promise.allSettled([
            loadMonitorStatusData(),
            loadAlertHistoryData(30),
            loadAuditLogsData(120)
        ]);
    } catch (error) {
        notify(error.message || `Failed to ${action} monitor`, "error");
        console.error(error);
    } finally {
        buttons.forEach((button) => setButtonBusy(button, false, "", button.dataset.idleText || button.textContent.trim()));
        renderMonitorStatus();
    }
}

window.startAlertMonitor = async () => runMonitorAction("start");
window.stopAlertMonitor = async () => runMonitorAction("stop");

window.sendTestEmail = async () => {
    const button = $("testEmailBtn");
    const resultDiv = $("testEmailResult");
    setButtonBusy(button, true, "Sending...", "Send Test Email");
    if (resultDiv) {
        resultDiv.style.display = "none";
    }

    try {
        const result = await requestJson(`${API_BASE}/admin/test-email`, {
            method: "POST"
        });

        if (resultDiv) {
            resultDiv.style.display = "block";
            resultDiv.style.background = "rgba(34, 197, 94, 0.16)";
            resultDiv.style.border = "1px solid rgba(34, 197, 94, 0.35)";
            resultDiv.style.color = "#86efac";
            resultDiv.innerHTML = `<strong>Delivery triggered</strong><div style="margin-top:0.45rem;">${escapeHtml(result.message || "Test email sent.")}</div>`;
        }

        notify(result.message || "Test email sent", "success");
        await Promise.allSettled([
            loadAuditLogsData(120),
            loadAlertConfigData()
        ]);
    } catch (error) {
        if (resultDiv) {
            resultDiv.style.display = "block";
            resultDiv.style.background = "rgba(239, 68, 68, 0.16)";
            resultDiv.style.border = "1px solid rgba(239, 68, 68, 0.35)";
            resultDiv.style.color = "#fca5a5";
            resultDiv.innerHTML = `<strong>Delivery failed</strong><div style="margin-top:0.45rem;">${escapeHtml(error.message || "Unknown error")}</div>`;
        }

        notify(error.message || "Failed to send test email", "error");
        console.error(error);
    } finally {
        setButtonBusy(button, false, "", "Send Test Email");
    }
};

function bindInputFilters() {
    [
        ["userSearch", renderUsers],
        ["userRoleFilter", renderUsers],
        ["loginSearch", renderHistory],
        ["loginStatusFilter", renderHistory],
        ["auditFilter", renderAuditLogs],
        ["auditStatusFilter", renderAuditLogs],
        ["auditActionFilter", renderAuditLogs],
        ["alertMetricFilter", renderAlertHistory]
    ].forEach(([id, handler]) => {
        const element = $(id);
        if (!element) return;
        element.addEventListener("input", handler);
        element.addEventListener("change", handler);
    });
}

function bindConfigInputs() {
    Object.entries(CONFIG_FIELDS).forEach(([key, meta]) => {
        const input = $(meta.inputId);
        const range = $(meta.rangeId);

        if (input) {
            input.addEventListener("input", () => {
                const value = Number(input.value);
                if (range) range.value = value;
                updateConfigPreview();
            });
        }

        if (range) {
            range.addEventListener("input", () => {
                const value = Number(range.value);
                if (input) input.value = value;
                updateConfigPreview();
            });
        }
    });
}

function bindRefreshControls() {
    const toggle = $("autoRefreshToggle");
    const interval = $("refreshInterval");

    if (toggle) {
        toggle.addEventListener("change", () => {
            appState.autoRefresh = toggle.checked;
            updateAutoRefreshControls();
            notify(
                appState.autoRefresh
                    ? `Auto refresh enabled (${REFRESH_LABELS[appState.refreshMs] || "custom"})`
                    : "Auto refresh disabled",
                appState.autoRefresh ? "info" : "warning"
            );
        });
    }

    if (interval) {
        interval.addEventListener("change", () => {
            appState.refreshMs = Number(interval.value || 30000);
            updateAutoRefreshControls();
            if (appState.autoRefresh) {
                notify(`Refresh interval set to ${REFRESH_LABELS[appState.refreshMs] || `${appState.refreshMs / 1000}s`}`, "info");
            }
        });
    }
}

function initialize() {
    setSidebarState(false);
    bindInputFilters();
    bindConfigInputs();
    bindRefreshControls();
    updateConfigPreview();
    updateAutoRefreshControls();
    refreshCurrentTab(false);
}

initialize();
