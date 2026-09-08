(function () {
    "use strict";

    const API = new URL("api/", document.baseURI).href;
    let allRows = [];
    let filteredRows = [];
    let currentPage = 1;
    let pageSize = 10;

    const $ = (id) => document.getElementById(id);
    const money = (value) => "₹" + Number(value || 0).toLocaleString("en-IN", {minimumFractionDigits: 2, maximumFractionDigits: 2});
    const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#039;"}[c]));

    function token() { return localStorage.getItem("access_token") || ""; }
    function salonId() {
        const a = localStorage.getItem("selected_salon");
        const b = localStorage.getItem("salon_id");
        return String(a || b || "").trim();
    }
    function authHeaders() { return {Authorization: "Bearer " + token()}; }

    async function getJson(endpoint) {
        let response = await fetch(API + endpoint, {headers: authHeaders()});
        if (response.status === 401 && typeof tokenManager !== "undefined" && tokenManager.refreshAccessToken) {
            if (await tokenManager.refreshAccessToken().catch(() => false)) {
                response = await fetch(API + endpoint, {headers: authHeaders()});
            }
        }
        const text = await response.text();
        let data = {};
        try { data = text ? JSON.parse(text) : {}; } catch (_) { throw new Error(text || "Invalid server response"); }
        if (!response.ok || data.status === false) throw new Error(data.message || "Could not load sales records");
        return data;
    }

    function formatStatus(status) {
        const s = String(status || "").toUpperCase();
        if (s === "PAID") return '<span class="badge sr-badge sr-paid">Paid</span>';
        if (s === "PARTIAL") return '<span class="badge sr-badge sr-partial">Partial</span>';
        if (s === "CANCELLED") return '<span class="badge sr-badge sr-cancelled">Cancelled</span>';
        return '<span class="badge sr-badge sr-unpaid">Unpaid</span>';
    }

    function renderStats(rows) {
        const total = rows.reduce((s, r) => s + Number(r.total_sales || 0), 0);
        const collected = rows.reduce((s, r) => s + Math.max(0, Number(r.total_sales || 0) - Number(r.balance_due || 0)), 0);
        const membership = rows.reduce((s, r) => s + Number(r.membership_used || 0), 0);
        $("sr-count").textContent = rows.length;
        $("sr-total").textContent = money(total);
        $("sr-collected").textContent = money(collected);
        $("sr-membership").textContent = money(membership);
    }

    function renderTable() {
        const body = $("sales-records-body");
        const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
        currentPage = Math.min(currentPage, totalPages);
        const start = filteredRows.length ? (currentPage - 1) * pageSize : 0;
        const pageRows = filteredRows.slice(start, start + pageSize);

        if (!pageRows.length) {
            body.innerHTML = '<div class="sr-empty"><div class="sr-empty-icon"><i class="fa-solid fa-receipt"></i></div><h5>No sales records found</h5><p>Try changing the search or date filters.</p></div>';
        } else {
            body.innerHTML = pageRows.map(r => `
                <div class="nk-tb-item sr-row">
                    <div class="nk-tb-col">
                        <div class="sr-customer">
                            <div class="sr-avatar">${escapeHtml((r.name || "W").trim().charAt(0).toUpperCase())}</div>
                            <div>
                                <a class="sr-name" href="${escapeHtml(r.action_url)}">${escapeHtml(r.name || "Walk-in")}</a>
                                <div class="sr-type">${escapeHtml(r.record_type)}</div>
                            </div>
                        </div>
                    </div>
                    <div class="nk-tb-col tb-col-lg"><span>${escapeHtml(r.phone || "—")}</span></div>
                    <div class="nk-tb-col tb-col-lg"><span>${escapeHtml(r.date_display || "—")}</span></div>
                    <div class="nk-tb-col tb-col-md"><span>${money(r.sales_cost)}</span></div>
                    <div class="nk-tb-col tb-col-md"><span class="sr-total-value">${money(r.total_sales)}</span></div>
                    <div class="nk-tb-col tb-col-lg"><span class="sr-payment">${escapeHtml(r.payment_mode || "—")}</span></div>
                    <div class="nk-tb-col tb-col-lg"><span>${escapeHtml(r.sales_by || "—")}</span></div>
                    <div class="nk-tb-col tb-col-md"><span class="sr-invoice">${escapeHtml(r.invoice_number || "—")}</span></div>
                    <div class="nk-tb-col tb-col-md">${formatStatus(r.status)}</div>
                    <div class="nk-tb-col nk-tb-col-tools text-end">
                        <a class="btn btn-sm btn-outline-primary sr-view" href="${escapeHtml(r.action_url)}">View <i class="fa-solid fa-arrow-up-right-from-square"></i></a>
                    </div>
                </div>`).join("");
        }
        renderPagination(totalPages);
    }

    function renderPagination(totalPages) {
        const wrap = $("sr-pagination");
        const info = $("sr-pagination-info");
        if (!wrap) return;

        const total = filteredRows.length;
        const first = total ? ((currentPage - 1) * pageSize) + 1 : 0;
        const last = total ? Math.min(currentPage * pageSize, total) : 0;
        if (info) info.textContent = total ? `Showing ${first}–${last} of ${total} records` : "Showing 0 of 0 records";

        // Keep the pagination visible even when there is only one page so the
        // user always knows that the list is paginated and how many records are shown.
        let html = '';
        html += `<button class="btn btn-sm btn-light" ${currentPage === 1 ? "disabled" : ""} data-page="1" aria-label="First page"><i class="fa-solid fa-angles-left"></i></button>`;
        html += `<button class="btn btn-sm btn-light" ${currentPage === 1 ? "disabled" : ""} data-page="${currentPage - 1}" aria-label="Previous page">Previous</button>`;

        const pages = [];
        const addPage = p => { if (p >= 1 && p <= totalPages && !pages.includes(p)) pages.push(p); };
        addPage(1); addPage(2); addPage(currentPage - 1); addPage(currentPage); addPage(currentPage + 1); addPage(totalPages - 1); addPage(totalPages);
        pages.sort((a,b) => a-b);
        let previous = 0;
        pages.forEach(p => {
            if (previous && p - previous > 1) html += '<span class="sr-dots">…</span>';
            html += `<button class="btn btn-sm ${p === currentPage ? "btn-primary" : "btn-light"}" data-page="${p}" aria-current="${p === currentPage ? "page" : "false"}">${p}</button>`;
            previous = p;
        });

        html += `<button class="btn btn-sm btn-light" ${currentPage === totalPages ? "disabled" : ""} data-page="${currentPage + 1}" aria-label="Next page">Next</button>`;
        html += `<button class="btn btn-sm btn-light" ${currentPage === totalPages ? "disabled" : ""} data-page="${totalPages}" aria-label="Last page"><i class="fa-solid fa-angles-right"></i></button>`;
        wrap.innerHTML = html;

        wrap.querySelectorAll("button[data-page]").forEach(btn => btn.addEventListener("click", () => {
            const target = Number(btn.dataset.page);
            if (!target || target === currentPage || target < 1 || target > totalPages) return;
            currentPage = target;
            renderTable();
            const table = document.querySelector(".sr-main-card");
            if (table) table.scrollIntoView({behavior: "smooth", block: "start"});
        }));
    }

    function applyFilters() {
        const search = String($("sr-search").value || "").trim().toLowerCase();
        const type = $("sr-type").value;
        const payment = String($("sr-payment").value || "").trim().toLowerCase();
        const from = $("sr-start").value;
        const to = $("sr-end").value;

        filteredRows = allRows.filter(r => {
            const text = [r.name, r.phone, r.invoice_number, r.record_type, r.sales_by, r.created_by].join(" ").toLowerCase();
            if (search && !text.includes(search)) return false;
            if (type !== "all" && r.type !== type) return false;
            if (payment && !String(r.payment_mode || "").toLowerCase().includes(payment)) return false;
            const date = String(r.date || "").slice(0, 10);
            if (from && date < from) return false;
            if (to && date > to) return false;
            return true;
        });
        currentPage = 1;
        renderStats(filteredRows);
        renderTable();
    }

    function exportCsv() {
        if (!filteredRows.length) return alert("There are no sales records to export.");
        const headers = ["Type","Customer","Phone","Date","Sales Cost","Total Sales","Payment Mode","Sales By","Invoice / Sale No","Status","Membership Used","Balance Due"];
        const rows = filteredRows.map(r => [r.record_type,r.name,r.phone,r.date_display,r.sales_cost,r.total_sales,r.payment_mode,r.sales_by,r.invoice_number,r.status,r.membership_used,r.balance_due]);
        const csv = [headers, ...rows].map(row => row.map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
        const blob = new Blob(["\ufeff" + csv], {type: "text/csv;charset=utf-8;"});
        const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `sales-records-${new Date().toISOString().slice(0,10)}.csv`; a.click();
        URL.revokeObjectURL(a.href);
    }

    async function load() {
        const body = $("sales-records-body");
        body.innerHTML = '<div class="sr-loading"><span class="spinner-border spinner-border-sm"></span><span>Loading real sales data…</span></div>';
        try {
            if (!token()) throw new Error("Login required");
            if (!salonId()) throw new Error("Please select a salon first");
            const params = new URLSearchParams({salon_id: salonId()});
            const data = await getJson("get_sales_records.php?" + params.toString());
            allRows = Array.isArray(data.data) ? data.data : [];
            applyFilters();
            $("sr-last-updated").textContent = "Updated " + new Date().toLocaleTimeString("en-IN", {hour: "2-digit", minute: "2-digit"});
        } catch (err) {
            allRows = []; filteredRows = [];
            renderStats([]); renderTable();
            body.innerHTML = `<div class="sr-empty"><div class="sr-empty-icon sr-error"><i class="fa-solid fa-triangle-exclamation"></i></div><h5>Could not load sales records</h5><p>${escapeHtml(err.message || "Please try again")}</p><button class="btn btn-primary btn-sm" id="sr-retry">Retry</button></div>`;
            $("sr-retry").onclick = load;
        }
    }

    document.addEventListener("DOMContentLoaded", function () {
        $("sr-search").addEventListener("input", applyFilters);
        ["sr-type", "sr-payment", "sr-start", "sr-end"].forEach(id => $(id).addEventListener("change", applyFilters));
        $("sr-reset").addEventListener("click", () => { $("sr-search").value = ""; $("sr-type").value = "all"; $("sr-payment").value = ""; $("sr-start").value = ""; $("sr-end").value = ""; applyFilters(); });
        $("sr-refresh").addEventListener("click", load);
        $("sr-export").addEventListener("click", exportCsv);
        const pageSizeSelect = $("sr-page-size");
        if (pageSizeSelect) pageSizeSelect.addEventListener("change", function () {
            pageSize = Math.max(1, Number(this.value) || 10);
            currentPage = 1;
            renderTable();
        });
        load();
    });
})();
