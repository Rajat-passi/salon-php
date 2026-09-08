(function () {
    "use strict";

    const API = new URL("api/", document.baseURI).href;
    let page = location.pathname.split("/").pop().toLowerCase();
    // URLs no longer show ".html" (clean URLs via .htaccess), but every
    // page===  check below still compares against "xyz.html" - so add it
    // back here rather than touching every comparison/link in the app.
    if (page && !page.includes(".")) page += ".html";
    if (page === "") page = "index.html";

    function token() {
        return localStorage.getItem("access_token") || "";
    }

    // Role helper with JWT fallback. This is important for the Super Admin
    // global dashboard: some hosting/browser sessions can lose the cached
    // localStorage role while the verified JWT still contains the role.
    function currentUserRole() {
        const stored = String(localStorage.getItem("role") || "").trim().toLowerCase();
        if (stored) return stored;

        const raw = token();
        try {
            const parts = raw.split(".");
            if (parts.length === 3) {
                const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
                const json = decodeURIComponent(atob(base64.padEnd(base64.length + (4 - base64.length % 4) % 4, "=")).split("").map(function(c){
                    return "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2);
                }).join(""));
                const payload = JSON.parse(json);
                const role = payload?.data?.role ?? payload?.role ?? "";
                return String(role).trim().toLowerCase();
            }
        } catch (e) {}
        return "";
    }

    function isGlobalSuperAdmin() {
        // The API remains the security boundary. The ?global=1 flag only
        // selects the global UI/scope; backend endpoints still verify that
        // the authenticated user is actually super_admin. This also avoids
        // breaking when localStorage.role is absent after a fresh login.
        return new URLSearchParams(window.location.search).get("global") === "1" &&
            currentUserRole() === "super_admin";
    }

    // In global mode the Super Admin intentionally omits salon_id so the
    // backend's verified super_admin scope returns data from every salon.
    function scopedSalonQuery(prefix) {
        if (isGlobalSuperAdmin()) return prefix || "";
        const id = salonId();
        return (prefix || "") + "salon_id=" + encodeURIComponent(id);
    }

    function salonId() {
        const ids = [
            localStorage.getItem("selected_salon"),
            localStorage.getItem("salon_id")
        ];

        for (const id of ids) {
            const value = String(id ?? "").trim();
            if (value && value !== "null" && value !== "undefined" && value !== "0") {
                return value;
            }
        }

        return "";
    }

    // UI-convenience only, same trust model as salonId() above: this value
    // is a hint the backend may use as a *default* when the client doesn't
    // send one, but every branch-scoped endpoint must independently derive
    // and validate the real branch_id from the verified JWT (invBranchId()),
    // never trust this value for authorization.
    function branchId() {
        const ids = [
            localStorage.getItem("selected_branch"),
            localStorage.getItem("branch_id")
        ];

        for (const id of ids) {
            const value = String(id ?? "").trim();
            if (value && value !== "null" && value !== "undefined" && value !== "0") {
                return value;
            }
        }

        return "";
    }

    function authHeaders(json) {
        const headers = { Authorization: "Bearer " + token() };
        if (json) headers["Content-Type"] = "application/json";
        return headers;
    }

    function guardAuth() {
        if (!token()) {
            alert("Login required");
            location.href = new URL("auth-login-v3.php", document.baseURI).href;
            return false;
        }
        return true;
    }

    function guardSalon() {
        if (isGlobalSuperAdmin()) return true;
        if (!salonId()) {
            setTableRows("", "Please select salon first");
            alert("Please select salon first");
            return false;
        }
        return true;
    }

    async function performFetch(endpoint, options) {
        const opts = options || {};
        opts.headers = Object.assign({}, opts.headers, authHeaders(!!opts.body));
        return fetch(API + endpoint, opts);
    }

    async function apiJson(endpoint, options) {
        let response = await performFetch(endpoint, options);

        // Access token may have expired mid-session (e.g. a long edit form
        // left open past the 10-minute token TTL). Try one silent refresh
        // via the shared TokenManager (assets/js/token-manager.js) before
        // treating this as a real logout, the same way apiCall() does.
        if (response.status === 401 && typeof tokenManager !== "undefined" && typeof tokenManager.refreshAccessToken === "function") {
            const refreshed = await tokenManager.refreshAccessToken().catch(function () { return false; });
            if (refreshed) {
                response = await performFetch(endpoint, options);
            }
        }

        const text = await response.text();
        let data = null;

        try {
            data = text ? JSON.parse(text) : {};
        } catch (error) {
            throw new Error(text || "Invalid server response");
        }

        if (response.status === 401) {
            alert("Session expired. Please login again.");
            localStorage.removeItem("access_token");
            localStorage.removeItem("access_token_expiry");
            localStorage.removeItem("role");
            location.href = new URL("auth-login-v3.php", document.baseURI).href;
            throw new Error("Unauthorized");
        }

        if (response.status === 403) {
            // Forbidden = valid session, just not allowed to do this specific
            // action (e.g. a non-admin role). This is NOT a logout condition.
            throw new Error(data?.message || "You don't have permission to do this.");
        }

        if (!response.ok && data && data.message) {
            alert(data.message);
            throw new Error(data.message);
        }

        if (data && data.status === false) {
            alert(data.message || "Request failed");
            throw new Error(data.message || "Request failed");
        }

        return data;
    }

    function escapeHtml(value) {
        return String(value ?? "").replace(/[&<>"']/g, function (char) {
            return {
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                "\"": "&quot;",
                "'": "&#039;"
            }[char];
        });
    }

    function encodeData(value) {
        return encodeURIComponent(JSON.stringify(value)).replace(/'/g, "%27");
    }

    function closeOffcanvas(id) {
        const element = document.getElementById(id);
        if (!element || !window.bootstrap) return;
        const instance = bootstrap.Offcanvas.getInstance(element) || new bootstrap.Offcanvas(element);
        instance.hide();
    }

    function tableList(container) {
        if (container) {
            const el = typeof container === "string" ? document.getElementById(container) : container;
            if (el) return el;
        }
        return document.querySelector(".nk-tb-list.nk-tb-ulist");
    }

    function setTableRows(rows, emptyText, container) {
        const list = tableList(container);
        if (!list) return;

        const head = list.querySelector(".nk-tb-head");
        list.innerHTML = "";
        if (head) list.appendChild(head);
        list.insertAdjacentHTML("beforeend", rows || emptyRow(emptyText));
    }

    // ------------------------------------------------------------------
    // PAGINATION (wires up the existing .pagination / .pagination-goto
    // markup, which previously had hardcoded fake links that did nothing)
    // ------------------------------------------------------------------
    const PAGE_SIZE = 10;
    const paginationState = {};

    function renderPaginatedTable(key, items, rowFn, emptyText, container) {
        paginationState[key] = { items: items || [], rowFn: rowFn, emptyText: emptyText, page: 1, container: container };
        renderPage(key);
    }

    function renderPage(key) {
        const state = paginationState[key];
        if (!state) return;

        const totalItems = state.items.length;
        const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
        if (state.page > totalPages) state.page = totalPages;
        if (state.page < 1) state.page = 1;

        const start = (state.page - 1) * PAGE_SIZE;
        const pageItems = state.items.slice(start, start + PAGE_SIZE);
        const rows = pageItems.map(state.rowFn).join("");
        setTableRows(rows, state.emptyText, state.container);

        renderPaginationControls(state.page, totalPages, function (p) {
            state.page = p;
            renderPage(key);
        });
    }

    function renderPaginationControls(page, totalPages, onPageChange) {
        const ul = document.querySelector(".pagination");
        if (ul) {
            let html = `<li class="page-item${page <= 1 ? " disabled" : ""}"><a class="page-link" href="#" data-page="${page - 1}">Prev</a></li>`;

            for (let i = 1; i <= totalPages; i++) {
                html += `<li class="page-item${i === page ? " active" : ""}"><a class="page-link" href="#" data-page="${i}">${i}</a></li>`;
            }

            html += `<li class="page-item${page >= totalPages ? " disabled" : ""}"><a class="page-link" href="#" data-page="${page + 1}">Next</a></li>`;
            ul.innerHTML = html;

            ul.querySelectorAll("a.page-link[data-page]").forEach(function (a) {
                a.addEventListener("click", function (e) {
                    e.preventDefault();
                    const p = parseInt(a.getAttribute("data-page"), 10);
                    if (p >= 1 && p <= totalPages && p !== page) onPageChange(p);
                });
            });
        }

        const gotoWrap = document.querySelector(".pagination-goto");
        if (gotoWrap) {
            const totalDiv = gotoWrap.querySelector("div:last-child");
            if (totalDiv) totalDiv.textContent = "OF " + totalPages;

            const select = gotoWrap.querySelector("select");
            if (select) {
                let opts = "";
                for (let i = 1; i <= totalPages; i++) {
                    opts += `<option value="page-${i}"${i === page ? " selected" : ""}>${i}</option>`;
                }
                select.innerHTML = opts;

                const freshSelect = select.cloneNode(true);
                select.parentNode.replaceChild(freshSelect, select);
                freshSelect.addEventListener("change", function () {
                    const p = parseInt(freshSelect.value.replace("page-", ""), 10);
                    if (p >= 1 && p <= totalPages) onPageChange(p);
                });
            }
        }
    }

    function emptyRow(text) {
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col">
                    <span class="tb-lead text-soft">${escapeHtml(text || "No records found")}</span>
                </div>
            </div>
        `;
    }

    function statusBadge(status) {
        const isActive = String(status).toLowerCase() === "active";
        return `<span class="badge badge-dot ${isActive ? "bg-success" : "bg-warning"}">${escapeHtml(status || "Active")}</span>`;
    }

    // ------------------------------------------------------------------
    // VIEW DETAILS MODAL (generic, reusable "eye" action for any record)
    // ------------------------------------------------------------------
    function labelize(key) {
        return String(key || "")
            .replace(/_/g, " ")
            .replace(/\b\w/g, (c) => c.toUpperCase());
    }

    function ensureDetailsModal() {
        let modal = document.getElementById("recordDetailsModal");
        if (modal) return modal;

        modal = document.createElement("div");
        modal.className = "modal fade";
        modal.id = "recordDetailsModal";
        modal.tabIndex = -1;
        modal.innerHTML = `
            <div class="modal-dialog modal-lg modal-dialog-scrollable" role="document">
                <div class="modal-content">
                    <div class="modal-header">
                        <h5 class="modal-title" id="recordDetailsModalTitle">Details</h5>
                        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
                    </div>
                    <div class="modal-body" id="recordDetailsModalBody"></div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        return modal;
    }

    function showDetailsModal(title, data, excludeKeys) {
        excludeKeys = excludeKeys || ["real_id"];
        ensureDetailsModal();

        document.getElementById("recordDetailsModalTitle").textContent = title;

        const entries = Object.entries(data || {}).filter(([key]) => !excludeKeys.includes(key));
        const body = document.getElementById("recordDetailsModalBody");

        body.innerHTML = '<div class="row g-3">' + entries.map(([key, value]) => {
            let display;
            if (value === null || value === undefined || value === "") display = "—";
            else if (typeof value === "boolean") display = value ? "Yes" : "No";
            else display = escapeHtml(value);

            return `
                <div class="col-md-6">
                    <div class="border rounded p-3 h-100">
                        <div class="overline-title text-soft mb-1">${escapeHtml(labelize(key))}</div>
                        <div>${display}</div>
                    </div>
                </div>
            `;
        }).join("") + "</div>";

        new bootstrap.Modal(document.getElementById("recordDetailsModal")).show();
    }

    // ------------------------------------------------------------------
    // CSV EXPORT (shared by every "Export" button on Staff, Services,
    // Main Services and Product Brands pages)
    // ------------------------------------------------------------------
    function csvEscape(value) {
        const str = String(value ?? "");
        return /[",\r\n]/.test(str) ? '"' + str.replace(/"/g, '""') + '"' : str;
    }

    function downloadCSV(filename, columns, items) {
        if (!items || !items.length) {
            alert("Nothing to export yet - the list is empty.");
            return;
        }

        const header = columns.map(c => csvEscape(c.label)).join(",");
        const lines = items.map(item => columns.map(c => {
            const raw = typeof c.value === "function" ? c.value(item) : item[c.value];
            return csvEscape(raw);
        }).join(","));

        const csv = [header, ...lines].join("\r\n");
        const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);

        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    // Exports the FULL filtered list behind a pagination key (not just the
    // currently visible page), since paginationState[key].items always
    // holds every row matching the current search/filter.
    function exportPaginatedTable(key, columns, filename) {
        const state = paginationState[key];
        downloadCSV(filename, columns, state ? state.items : []);
    }

    function staffActions(encoded, id) {
        return `
            <div class="drodown">
                <a href="#" class="dropdown-toggle btn btn-icon btn-trigger" data-bs-toggle="dropdown">
                    <em class="icon ni ni-more-h"></em>
                </a>
                <div class="dropdown-menu dropdown-menu-end">
                    <ul class="link-list-opt no-bdr">
                        <li><a href="#" data-bs-toggle="modal" data-bs-target="#staffEditModal" onclick='window.editStaffItem("${encoded}"); return false;'><em class="icon ni ni-edit"></em><span>Edit</span></a></li>
                        <li><a href="#" onclick='window.deleteStaffItem(${Number(id)}); return false;'><em class="icon ni ni-trash"></em><span>Delete</span></a></li>
                    </ul>
                </div>
            </div>`;
    }

    function actions(editCall, deleteCall) {
        return `
            <div class="drodown">
                <a href="#" class="dropdown-toggle btn btn-icon btn-trigger" data-bs-toggle="dropdown">
                    <em class="icon ni ni-more-h"></em>
                </a>
                <div class="dropdown-menu dropdown-menu-end">
                    <ul class="link-list-opt no-bdr">
                        <li><a href="#" onclick='${editCall}; return false;'><em class="icon ni ni-edit"></em><span>Edit</span></a></li>
                        <li><a href="#" onclick='${deleteCall}; return false;'><em class="icon ni ni-trash"></em><span>Delete</span></a></li>
                    </ul>
                </div>
            </div>
        `;
    }

    function brandRow(item) {
        const encoded = encodeData(item);
        const id = item.real_id || item.id;
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col">
                    <span class="tb-lead">${escapeHtml(item.brand_name)}</span>
                    <span class="tb-sub d-block text-soft">${escapeHtml(item.brand_id || "")}</span>
                </div>
                <div class="nk-tb-col tb-col-md">${statusBadge(item.status)}</div>
                <div class="nk-tb-col nk-tb-col-tools text-end">${actions(`window.editBrandItem("${encoded}")`, `window.deleteBrandItem(${Number(id)})`)}</div>
            </div>
        `;
    }

    function purchaseProductRow(item) {
        const encoded = encodeData(item);
        const id = item.real_id || item.id;
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col tb-col-lg"><span>${escapeHtml(item.product_id || item.id)}</span></div>
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.product_name)}</span></div>
                <div class="nk-tb-col tb-col-lg"><span></span></div>
                <div class="nk-tb-col tb-col-lg"><span>${escapeHtml(item.product_category)}</span></div>
                <div class="nk-tb-col tb-col-md">${statusBadge(item.status)}</div>
                <div class="nk-tb-col tb-col-md"><span class="tb-amount">${escapeHtml(item.quantity)}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="tb-amount">${escapeHtml(item.type)}</span></div>
                <div class="nk-tb-col tb-col-mb"><span class="tb-amount">${escapeHtml(item.price)}</span></div>
                <div class="nk-tb-col nk-tb-col-tools text-end">${actions(`window.editPurchaseProductItem("${encoded}")`, `window.deletePurchaseProductItem(${Number(id)})`)}</div>
            </div>
        `;
    }

    function retailProductRow(item) {
        const encoded = encodeData(item);
        const id = item.real_id || item.id;
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col tb-col-lg"><span>${escapeHtml(item.product_id || item.id)}</span></div>
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.product_name)}</span></div>
                <div class="nk-tb-col tb-col-lg"><span></span></div>
                <div class="nk-tb-col tb-col-lg"><span>${escapeHtml(item.product_category)}</span></div>
                <div class="nk-tb-col tb-col-md">${statusBadge(item.status)}</div>
                <div class="nk-tb-col tb-col-md"><span class="tb-amount">${escapeHtml(item.quantity)}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="tb-amount">${escapeHtml(item.price)}</span></div>
                <div class="nk-tb-col nk-tb-col-tools text-end">${actions(`window.editRetailProductItem("${encoded}")`, `window.deleteRetailProductItem(${Number(id)})`)}</div>
            </div>
        `;
    }

    function mainServiceRow(item) {
        const encoded = encodeData(item);
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.service_name)}</span></div>
                <div class="nk-tb-col tb-col-md">${statusBadge(item.status)}</div>
                <div class="nk-tb-col nk-tb-col-tools text-end">${actions(`window.editMainService("${encoded}")`, `window.deleteMainService(${Number(item.id)})`)}</div>
            </div>
        `;
    }

    function serviceRow(item) {
        const encoded = encodeData(item);
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.service_name)}</span></div>
                <div class="nk-tb-col tb-col-lg">${escapeHtml(item.main_service || "-")}</div>
                <div class="nk-tb-col tb-col-md">${escapeHtml(item.price || "0")}</div>
                <div class="nk-tb-col tb-col-md">${escapeHtml(item.gst_percent ?? "0")}%</div>
                <div class="nk-tb-col tb-col-mb">${escapeHtml(item.duration || "-")}</div>
                <div class="nk-tb-col tb-col-md">${statusBadge(item.status || "Active")}</div>
                <div class="nk-tb-col nk-tb-col-tools text-end">${actions(`window.editServiceItem("${encoded}")`, `window.deleteServiceItem(${Number(item.id)})`)}</div>
            </div>
        `;
    }

    function staffRow(item) {
        const encoded = encodeData(item);
        const id = item.real_id || item.id;
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.id)}</span></div>
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.staff_name)}</span></div>
                <div class="nk-tb-col tb-col-md">${escapeHtml(item.email)}</div>
                <div class="nk-tb-col tb-col-md">${escapeHtml(item.phone)}</div>
                <div class="nk-tb-col tb-col-lg">${escapeHtml(item.role)}</div>
                <div class="nk-tb-col tb-col-lg">${escapeHtml(item.working_hours)}</div>
                <div class="nk-tb-col tb-col-md">${escapeHtml(item.week_off)}</div>
                <div class="nk-tb-col tb-col-lg">${escapeHtml(item.reporting_manager)}</div>
                <div class="nk-tb-col tb-col-md">${Number(item.commission_percent || 0).toFixed(2)}%</div>
                <div class="nk-tb-col tb-col-md">${statusBadge(item.status)}</div>
                <div class="nk-tb-col nk-tb-col-tools">${staffActions(encoded, id)}</div>
            </div>
        `;
    }

    function setMainServiceForms() {
        const addBody = document.querySelector("#offcanvasRight .offcanvas-body");
        const editBody = document.querySelector("#editService .offcanvas-body");

        if (addBody) {
            addBody.innerHTML = mainServiceForm("add-main-service-form", "Add Main Service", "Add Main Service");
        }
        if (editBody) {
            editBody.innerHTML = mainServiceForm("edit-main-service-form", "Edit Main Service", "Update Main Service", true);
        }

        document.getElementById("add-main-service-form")?.addEventListener("submit", saveMainService);
        document.getElementById("edit-main-service-form")?.addEventListener("submit", saveMainService);
    }

    function mainServiceForm(formId, title, button, hasId) {
        return `
            <h5 class="offcanvas-title col-md-12">${title}</h5>
            <form id="${formId}" class="mt-2">
                ${hasId ? '<input type="hidden" id="main-service-id">' : ""}
                <div class="row g-gs">
                    <div class="col-md-12">
                        <div class="form-group">
                            <label class="form-label" for="${formId}-name">Main Service Name</label>
                            <div class="form-control-wrap">
                                <input type="text" class="form-control" id="${formId}-name" placeholder="Main Service Name" required>
                            </div>
                        </div>
                    </div>
                    <div class="col-md-12">
                        <div class="form-group">
                            <label class="form-label" for="${formId}-status">Status</label>
                            <select class="form-select" id="${formId}-status">
                                <option value="Active">Active</option>
                                <option value="Inactive">Inactive</option>
                            </select>
                        </div>
                    </div>
                    <div class="col-12">
                        <button type="submit" class="btn btn-primary">${button}</button>
                    </div>
                </div>
            </form>
        `;
    }

    let filteredMainServices = [];

    async function loadMainServices() {
        if (!guardAuth() || !guardSalon()) return;

        const data = await apiJson("get_main_services.php?salon_id=" + encodeURIComponent(salonId()), {
            headers: authHeaders()
        });
        window.mainServices = data.data || [];
        applyMainServiceSearch();
    }

    function applyMainServiceSearch() {
        const term = (document.getElementById("main-service-search-input")?.value || "").trim().toLowerCase();
        const source = window.mainServices || [];

        filteredMainServices = !term ? source : source.filter(function (item) {
            return String(item.service_name || "").toLowerCase().indexOf(term) !== -1;
        });

        renderPaginatedTable("main-services", filteredMainServices, mainServiceRow, "No main services found");
    }

    function downloadMainServicesCsv() {
        const rows = [["Main Service Name", "Status"]];
        filteredMainServices.forEach(function (item) {
            rows.push([item.service_name || "", item.status || "Active"]);
        });

        const csv = rows.map(function (row) { return row.map(csvEscape).join(","); }).join("\n");
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "main_services_list.csv";
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    }

    let mainServiceSearchDebounce = null;
    function setupMainServiceFilters() {
        const searchInput = document.getElementById("main-service-search-input");
        if (searchInput) {
            searchInput.addEventListener("input", function () {
                clearTimeout(mainServiceSearchDebounce);
                mainServiceSearchDebounce = setTimeout(applyMainServiceSearch, 300);
            });
            searchInput.addEventListener("keydown", function (e) {
                if (e.key === "Enter") {
                    e.preventDefault();
                    clearTimeout(mainServiceSearchDebounce);
                    applyMainServiceSearch();
                }
            });
        }

        const submitBtn = document.getElementById("main-service-search-submit");
        if (submitBtn) {
            submitBtn.addEventListener("click", function (e) {
                e.preventDefault();
                clearTimeout(mainServiceSearchDebounce);
                applyMainServiceSearch();
            });
        }

        const resetBtn = document.getElementById("main-service-reset-search");
        if (resetBtn) {
            resetBtn.addEventListener("click", function () {
                if (searchInput) searchInput.value = "";
                clearTimeout(mainServiceSearchDebounce);
                applyMainServiceSearch();
            });
        }

        const downloadBtn = document.getElementById("main-service-download-excel");
        if (downloadBtn) {
            downloadBtn.addEventListener("click", function () {
                downloadMainServicesCsv();
            });
        }
    }

    async function saveMainService(event) {
        event.preventDefault();
        if (!guardAuth() || !guardSalon()) return;

        const form = event.currentTarget;
        const isEdit = form.id === "edit-main-service-form";
        const id = document.getElementById("main-service-id")?.value || "";
        const name = document.getElementById(`${form.id}-name`).value.trim();
        const status = document.getElementById(`${form.id}-status`).value;

        if (isEdit && !id) {
            alert("Main Service ID missing");
            return;
        }

        if (!name) {
            alert("Main Service Name required");
            return;
        }

        const original = form.dataset.original ? JSON.parse(form.dataset.original) : null;
        if (
            isEdit &&
            original &&
            original.service_name === name &&
            original.status === status
        ) {
            alert("No changes detected");
            return;
        }

        const endpoint = isEdit ? "update_main_service.php" : "add_main_service.php";
        const payload = { salon_id: Number(salonId()), service_name: name, status };
        if (isEdit) payload.id = id;

        const data = await apiJson(endpoint, {
            method: "POST",
            headers: authHeaders(true),
            body: JSON.stringify(payload)
        });

        alert(data.message || "Saved");
        closeOffcanvas(isEdit ? "editService" : "offcanvasRight");
        form.reset();
        delete form.dataset.original;
        loadMainServices();
    }

    window.editMainService = function (encoded) {
        const item = JSON.parse(decodeURIComponent(encoded));
        const form = document.getElementById("edit-main-service-form");
        if (!form) return;

        document.getElementById("main-service-id").value = item.id || "";
        document.getElementById("edit-main-service-form-name").value = item.service_name || "";
        document.getElementById("edit-main-service-form-status").value = item.status || "Active";
        form.dataset.original = JSON.stringify({
            service_name: item.service_name || "",
            status: item.status || "Active"
        });
        new bootstrap.Offcanvas(document.getElementById("editService")).show();
    };

    window.deleteMainService = async function (id) {
        if (!guardAuth()) return;
        if (!confirm("Delete this main service?")) return;
        const data = await apiJson("delete_main_service.php", {
            method: "POST",
            headers: authHeaders(true),
            body: JSON.stringify({ id, salon_id: Number(salonId()) })
        });
        alert(data.message || "Deleted");
        loadMainServices();
    };

    function setServiceForms() {
        const addBody = document.querySelector("#offcanvasRight .offcanvas-body");
        const editBody = document.querySelector("#editService .offcanvas-body");

        if (addBody) {
            addBody.innerHTML = serviceForm("add-service-form", "Add New Service", "Add Service");
        }
        if (editBody) {
            editBody.innerHTML = serviceForm("edit-service-form", "Edit Service", "Update Service", true);
        }

        document.getElementById("add-service-form")?.addEventListener("submit", saveService);
        document.getElementById("edit-service-form")?.addEventListener("submit", saveService);
        fillMainServiceOptions();
    }

    function serviceForm(formId, title, button, hasId) {
        return `
            <h5 class="offcanvas-title col-md-12">${title}</h5>
            <form id="${formId}" class="mt-2">
                ${hasId ? '<input type="hidden" id="service-id">' : ""}
                <div class="row g-gs">
                    <div class="col-md-12">
                        <label class="form-label" for="${formId}-name">Service Name</label>
                        <input type="text" class="form-control" id="${formId}-name" placeholder="Service Name" required>
                    </div>
                    <div class="col-md-12">
                        <label class="form-label" for="${formId}-main">Main Service Name</label>
                        <select class="form-select" id="${formId}-main" required></select>
                    </div>
                    <div class="col-md-6">
                        <label class="form-label" for="${formId}-price">Price</label>
                        <input type="number" min="0" step="0.01" class="form-control" id="${formId}-price" placeholder="Enter Price" required>
                    </div>
                    <div class="col-md-6">
                        <label class="form-label" for="${formId}-duration">Duration</label>
                        <input type="text" class="form-control" id="${formId}-duration" placeholder="Example: 30 mins" required>
                    </div>
                    <div class="col-md-6">
                        <label class="form-label" for="${formId}-gst">GST %</label>
                        <input type="number" min="0" max="100" step="0.01" class="form-control" id="${formId}-gst" value="${hasId ? "" : "5"}" placeholder="e.g. 5, 12, 18" ${hasId ? "" : "readonly"}>
                    </div>
                    <div class="col-12">
                        <button type="submit" class="btn btn-primary">${button}</button>
                    </div>
                </div>
            </form>
        `;
    }

    function fillMainServiceOptions() {
        const services = window.mainServices || [];
        const html = services.map(item => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.service_name)}</option>`).join("");
        ["add-service-form-main", "edit-service-form-main"].forEach(id => {
            const select = document.getElementById(id);
            if (select) {
                select.innerHTML = services.length
                    ? `<option value="">Select Main Service</option>${html}`
                    : '<option value="">No main service found</option>';
                select.disabled = services.length === 0;
            }
        });
    }

    async function loadServiceMainOptions() {
        if (!guardAuth() || !guardSalon()) return;

        const data = await apiJson("get_main_services.php?salon_id=" + encodeURIComponent(salonId()), {
            headers: authHeaders()
        });
        window.mainServices = data.data || [];
        fillMainServiceOptions();
        return window.mainServices;
    }

    let allServiceItems = [];
    let filteredServiceItems = [];

    async function loadServices() {
        if (!guardAuth() || !guardSalon()) return;

        await loadServiceMainOptions();
        const data = await apiJson("get_services.php?salon_id=" + encodeURIComponent(salonId()), {
            headers: authHeaders()
        });
        allServiceItems = data.data || [];
        applyServiceSearch();
    }

    function applyServiceSearch() {
        const term = (document.getElementById("service-search-input")?.value || "").trim().toLowerCase();

        filteredServiceItems = !term ? allServiceItems : allServiceItems.filter(function (item) {
            const name = String(item.service_name || "").toLowerCase();
            const main = String(item.main_service || "").toLowerCase();
            return name.indexOf(term) !== -1 || main.indexOf(term) !== -1;
        });

        renderPaginatedTable("services", filteredServiceItems, serviceRow, "No services found");
    }

    function csvEscape(value) {
        const str = String(value ?? "");
        return /[",\n]/.test(str) ? '"' + str.replace(/"/g, '""') + '"' : str;
    }

    function downloadServicesCsv() {
        const rows = [["Service Name", "Main Service", "Price", "GST %", "Duration", "Status"]];
        filteredServiceItems.forEach(function (item) {
            rows.push([
                item.service_name || "",
                item.main_service || "",
                item.price || "0",
                item.gst_percent ?? "0",
                item.duration || "",
                item.status || "Active"
            ]);
        });

        const csv = rows.map(function (row) { return row.map(csvEscape).join(","); }).join("\n");
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "services_list.csv";
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    }

    let serviceSearchDebounce = null;
    function setupServiceFilters() {
        const searchInput = document.getElementById("service-search-input");
        if (searchInput) {
            searchInput.addEventListener("input", function () {
                clearTimeout(serviceSearchDebounce);
                serviceSearchDebounce = setTimeout(applyServiceSearch, 300);
            });
            searchInput.addEventListener("keydown", function (e) {
                if (e.key === "Enter") {
                    e.preventDefault();
                    clearTimeout(serviceSearchDebounce);
                    applyServiceSearch();
                }
            });
        }

        const submitBtn = document.getElementById("service-search-submit");
        if (submitBtn) {
            submitBtn.addEventListener("click", function (e) {
                e.preventDefault();
                clearTimeout(serviceSearchDebounce);
                applyServiceSearch();
            });
        }

        const resetBtn = document.getElementById("service-reset-search");
        if (resetBtn) {
            resetBtn.addEventListener("click", function () {
                if (searchInput) searchInput.value = "";
                clearTimeout(serviceSearchDebounce);
                applyServiceSearch();
            });
        }

        const downloadBtn = document.getElementById("service-download-excel");
        if (downloadBtn) {
            downloadBtn.addEventListener("click", function () {
                downloadServicesCsv();
            });
        }
    }

    async function saveService(event) {
        event.preventDefault();
        if (!guardAuth() || !guardSalon()) return;

        const form = event.currentTarget;
        const isEdit = form.id === "edit-service-form";
        const id = document.getElementById("service-id")?.value || "";
        const payload = {
            salon_id: Number(salonId()),
            main_service_id: document.getElementById(`${form.id}-main`).value,
            service_name: document.getElementById(`${form.id}-name`).value.trim(),
            price: document.getElementById(`${form.id}-price`).value,
            duration: document.getElementById(`${form.id}-duration`).value.trim(),
            gst_percent: isEdit ? (document.getElementById(`${form.id}-gst`)?.value || "0") : "5"
        };
        if (isEdit) payload.id = id;

        if (isEdit && !id) {
            alert("Service ID missing");
            return;
        }

        if (!payload.main_service_id) {
            alert("Please select Main Service");
            return;
        }

        if (!payload.service_name) {
            alert("Service Name required");
            return;
        }

        if (payload.price === "" || Number(payload.price) < 0) {
            alert("Please enter valid price");
            return;
        }

        if (!payload.duration) {
            alert("Duration required");
            return;
        }

        if (Number(payload.gst_percent) < 0 || Number(payload.gst_percent) > 100) {
            alert("GST % must be between 0 and 100");
            return;
        }

        const original = form.dataset.original ? JSON.parse(form.dataset.original) : null;
        if (
            isEdit &&
            original &&
            String(original.main_service_id) === String(payload.main_service_id) &&
            String(original.service_name) === String(payload.service_name) &&
            String(original.price) === String(payload.price) &&
            String(original.duration) === String(payload.duration) &&
            String(original.gst_percent ?? 0) === String(payload.gst_percent ?? 0)
        ) {
            alert("No changes detected");
            return;
        }

        const endpoint = isEdit ? "update_service.php" : "add_service.php";
        const data = await apiJson(endpoint, {
            method: "POST",
            headers: authHeaders(true),
            body: JSON.stringify(payload)
        });

        alert(data.message || "Saved");
        closeOffcanvas(isEdit ? "editService" : "offcanvasRight");
        form.reset();
        delete form.dataset.original;
        loadServices();
    }

    window.editServiceItem = function (encoded) {
        const item = JSON.parse(decodeURIComponent(encoded));
        const form = document.getElementById("edit-service-form");
        if (!form) return;

        fillMainServiceOptions();
        document.getElementById("service-id").value = item.id || "";
        document.getElementById("edit-service-form-name").value = item.service_name || "";
        document.getElementById("edit-service-form-main").value = item.main_service_id || "";
        document.getElementById("edit-service-form-price").value = item.price || "";
        document.getElementById("edit-service-form-duration").value = item.duration || "";
        document.getElementById("edit-service-form-gst").value = item.gst_percent ?? 0;
        form.dataset.original = JSON.stringify({
            main_service_id: item.main_service_id || "",
            service_name: item.service_name || "",
            price: item.price || "",
            duration: item.duration || "",
            gst_percent: item.gst_percent ?? 0
        });
        new bootstrap.Offcanvas(document.getElementById("editService")).show();
    };

    window.deleteServiceItem = async function (id) {
        if (!guardAuth()) return;
        if (!confirm("Delete this service?")) return;
        const data = await apiJson("delete_service.php", {
            method: "POST",
            headers: authHeaders(true),
            body: JSON.stringify({ id, salon_id: Number(salonId()) })
        });
        alert(data.message || "Deleted");
        loadServices();
    };

    function setStaffForms() {
        const addBody = document.querySelector("#staffSalaryCreateModal .modal-body");
        const editBody = document.querySelector("#staffEditModal .modal-body");

        if (addBody) addBody.innerHTML = staffCreateSalaryForm();
        if (editBody) editBody.innerHTML = staffEditSalaryForm();

        document.getElementById("add-staff-form")?.addEventListener("submit", saveStaff);
        document.getElementById("edit-staff-form")?.addEventListener("submit", saveStaff);
        setupStaffSalaryCalculation("add-staff-form", true);
        setupStaffSalaryCalculation("edit-staff-form", false);
    }

    function staffCreateSalaryForm() {
        return `
            <form id="add-staff-form" class="mt-1" autocomplete="off">
                <div class="alert alert-light border small mb-4">Create a staff member, login account and the staff's first monthly salary record together. The staff can sign in using the Username and Password below.</div>
                <div class="section-title">Staff Details</div>
                <div class="row g-3">
                    <div class="col-md-6"><label class="form-label">Staff Name <span class="text-danger">*</span></label><input type="text" class="form-control" id="add-staff-form-name" pattern="[A-Za-z\s]+" title="Only English letters allowed" placeholder="e.g. John Smith" required></div>
                    <div class="col-md-6"><label class="form-label">Email <span class="text-danger">*</span></label><input type="email" class="form-control" id="add-staff-form-email" autocomplete="off" placeholder="name@example.com" required></div>
                    <div class="col-md-6"><label class="form-label">Phone Number <span class="text-danger">*</span></label><input type="text" inputmode="numeric" maxlength="10" class="form-control" id="add-staff-form-phone" pattern="[0-9]{10}" title="Enter exactly 10 digits" placeholder="e.g. 9876543210" required></div>
                    <div class="col-md-6"><label class="form-label">Role <span class="text-danger">*</span></label><input type="text" class="form-control" id="add-staff-form-role" pattern="[A-Za-z\s]+" title="Only English letters allowed" placeholder="e.g. Hair Stylist" required></div>
                    <div class="col-md-6"><label class="form-label">Working Hours <span class="text-danger">*</span></label><input type="text" class="form-control" id="add-staff-form-hours" pattern="([01]?[0-9]|2[0-3]):[0-5][0-9]" title="24-hour format, e.g. 12:00" placeholder="12:00" required></div>
                    <div class="col-md-6"><label class="form-label">Week-Off <span class="text-danger">*</span></label><input type="text" class="form-control" id="add-staff-form-weekoff" pattern="[A-Za-z\s]+" title="Only English letters allowed" placeholder="e.g. Sunday" required></div>
                    <div class="col-md-6"><label class="form-label">R. M <span class="text-danger">*</span></label><input type="text" class="form-control" id="add-staff-form-manager" pattern="[A-Za-z\s]+" title="Only English letters allowed" placeholder="e.g. Priya Sharma" required></div>
                    <div class="col-md-6"><label class="form-label">Commission (%)</label><input type="number" min="0" max="100" step="0.01" class="form-control" id="add-staff-form-commission" value="0" placeholder="e.g. 10"></div>
                    <div class="col-md-6"><label class="form-label">Status <span class="text-danger">*</span></label><select class="form-select" id="add-staff-form-status" required><option value="Active">Active</option><option value="Inactive">Inactive</option></select></div>
                    <div class="col-md-6"><label class="form-label">Username <span class="text-danger">*</span></label><input type="text" class="form-control" id="add-staff-form-username" pattern="[A-Za-z0-9_.-]{3,100}" title="3-100 characters: letters, numbers, dot, underscore or hyphen" autocomplete="off" placeholder="e.g. johnsmith" required></div>
                    <div class="col-md-6"><label class="form-label">Password <span class="text-danger">*</span></label><input type="password" class="form-control" id="add-staff-form-password" minlength="8" autocomplete="new-password" placeholder="Minimum 8 characters" required></div>
                </div>
                <hr class="my-4">
                <div class="section-title">Salary Details</div>
                <div class="row g-3">
                    <div class="col-md-6"><label class="form-label">Salary Month <span class="text-danger">*</span></label><input type="month" class="form-control" id="add-staff-form-salary-month" required></div>
                    <div class="col-md-3"><label class="form-label">Working Days</label><input type="number" min="1" step="0.5" class="form-control staff-salary-input" id="add-staff-form-working-days"></div>
                </div>
                <hr class="my-4">
                <div class="section-title">Earnings</div>
                <div class="row g-3">
                    <div class="col-md-4"><label class="form-label">Basic Salary</label><input type="number" min="0" step="0.01" class="form-control staff-salary-input" id="add-staff-form-basic-salary" value="0"></div>
                    <div class="col-md-4"><label class="form-label">HRA / House Allowance</label><input type="number" min="0" step="0.01" class="form-control staff-salary-input" id="add-staff-form-hra" value="0"></div>
                    <div class="col-md-4"><label class="form-label">Transport Allowance</label><input type="number" min="0" step="0.01" class="form-control staff-salary-input" id="add-staff-form-transport" value="0"></div>
                    <div class="col-md-4"><label class="form-label">Other Allowance</label><input type="number" min="0" step="0.01" class="form-control staff-salary-input" id="add-staff-form-other-allowance" value="0"></div>
                    <div class="col-md-4"><label class="form-label">Bonus / Incentive</label><input type="number" min="0" step="0.01" class="form-control staff-salary-input" id="add-staff-form-bonus" value="0"></div>
                    <div class="col-md-4"><label class="form-label">Commission Earnings</label><input type="number" min="0" step="0.01" class="form-control" id="add-staff-form-commission-earnings" value="0" readonly><div class="form-note">Calculated automatically from product & service sales for this month.</div></div>
                    <div class="col-md-2"><label class="form-label">Overtime Hours</label><input type="number" min="0" step="0.25" class="form-control staff-salary-input" id="add-staff-form-ot-hours" value="0"></div>
                    <div class="col-md-2"><label class="form-label">OT Rate / Hour</label><input type="number" min="0" step="0.01" class="form-control staff-salary-input" id="add-staff-form-ot-rate" value="0"></div>
                </div>
                <hr class="my-4">
                <div class="section-title">Attendance & Leave</div>
                <div class="row g-3">
                    <div class="col-md-3"><label class="form-label">Paid Leave</label><input type="number" min="0" step="0.5" class="form-control staff-salary-input" id="add-staff-form-paid-leave" value="0"><div class="form-note">No salary deduction</div></div>
                    <div class="col-md-3"><label class="form-label">Unpaid Leave</label><input type="number" min="0" step="0.5" class="form-control staff-salary-input" id="add-staff-form-unpaid-leave" value="0"></div>
                    <div class="col-md-3"><label class="form-label">Half Days</label><input type="number" min="0" step="0.5" class="form-control staff-salary-input" id="add-staff-form-half-days" value="0"></div>
                    <div class="col-md-3"><label class="form-label">Absent Days</label><input type="number" min="0" step="0.5" class="form-control staff-salary-input" id="add-staff-form-absent-days" value="0"></div>
                </div>
                <hr class="my-4">
                <div class="section-title">Other Deductions</div>
                <div class="row g-3">
                    <div class="col-md-3"><label class="form-label">PF</label><input type="number" min="0" step="0.01" class="form-control staff-salary-input" id="add-staff-form-pf" value="0"></div>
                    <div class="col-md-3"><label class="form-label">ESI</label><input type="number" min="0" step="0.01" class="form-control staff-salary-input" id="add-staff-form-esi" value="0"></div>
                    <div class="col-md-3"><label class="form-label">TDS</label><input type="number" min="0" step="0.01" class="form-control staff-salary-input" id="add-staff-form-tds" value="0"></div>
                    <div class="col-md-3"><label class="form-label">Other Deduction</label><input type="number" min="0" step="0.01" class="form-control staff-salary-input" id="add-staff-form-other-deduction" value="0"></div>
                </div>
                <hr class="my-4">
                <div class="row g-3">
                    <div class="col-12"><div class="section-title">Calculation Preview</div><div class="calc-box"><div class="row g-3"><div class="col-6 col-lg-4"><span class="text-soft">Gross Salary</span><div class="value" id="staff-preview-gross">₹0.00</div></div><div class="col-6 col-lg-4"><span class="text-soft">Leave Deduction</span><div class="value" id="staff-preview-leave">₹0.00</div></div><div class="col-6 col-lg-4"><span class="text-soft">Half-day Deduction</span><div class="value" id="staff-preview-half">₹0.00</div></div><div class="col-6 col-lg-4"><span class="text-soft">Absent Deduction</span><div class="value" id="staff-preview-absent">₹0.00</div></div><div class="col-6 col-lg-4"><span class="text-soft">Total Deductions</span><div class="value" id="staff-preview-ded">₹0.00</div></div><div class="col-6 col-lg-4"><span class="text-soft">Net Salary</span><div class="value net" id="staff-preview-net">₹0.00</div></div></div></div></div>
                </div>
                <div class="modal-footer px-0 pb-0 mt-4"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button type="submit" class="btn btn-primary">Create Staff & Salary</button></div>
            </form>
        `.replaceAll('id="staff-preview-', 'id="add-staff-form-preview-');
    }

    function staffEditSalaryForm() {
        return staffCreateSalaryForm()
            .replaceAll("add-staff-form", "edit-staff-form")
            .replace('id="staff-id"', 'id="staff-id"')
            .replace('id="edit-staff-form-password" minlength="8" autocomplete="new-password" placeholder="Minimum 8 characters" required', 'id="edit-staff-form-password" minlength="8" autocomplete="new-password" placeholder="Minimum 8 characters"')
            .replace('<label class="form-label">Password <span class="text-danger">*</span></label>', '<label class="form-label">New Password <span class="text-soft">(optional)</span></label>')
            .replace('Create Staff & Salary', 'Update Staff & Salary')
            .replace('<input type="hidden" id="staff-id">', '<input type="hidden" id="staff-id"><input type="hidden" id="edit-staff-form-salary-id">');
    }

    function setupStaffSalaryCalculation(formId, initializeMonth) {
        const form=document.getElementById(formId); if(!form) return;
        const month=document.getElementById(`${formId}-salary-month`);
        const wd=document.getElementById(`${formId}-working-days`);
        if(initializeMonth && month){ const d=new Date(); month.value=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0"); const days=new Date(d.getFullYear(),d.getMonth()+1,0).getDate(); if(wd) wd.value=days; }
        form.querySelectorAll(".staff-salary-input").forEach(el=>el.addEventListener("input",()=>calcStaffSalary(formId)));
        wd?.addEventListener("input",()=>calcStaffSalary(formId));
        calcStaffSalary(formId);
    }
    function staffCreateNum(id){return Math.max(0,parseFloat(document.getElementById(id)?.value)||0)}
    function staffMoney(n){return "₹"+Number(n||0).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2})}
    function calcStaffSalary(formId){
        const p=formId, wd=Math.max(1,staffCreateNum(`${p}-working-days`)), basic=staffCreateNum(`${p}-basic-salary`), daily=basic/wd;
        const leave=daily*staffCreateNum(`${p}-unpaid-leave`), half=daily*.5*staffCreateNum(`${p}-half-days`), absent=daily*staffCreateNum(`${p}-absent-days`);
        const ot=staffCreateNum(`${p}-ot-hours`)*staffCreateNum(`${p}-ot-rate`);
        const commission=staffCreateNum(`${p}-commission-earnings`);
        const gross=basic+staffCreateNum(`${p}-hra`)+staffCreateNum(`${p}-transport`)+staffCreateNum(`${p}-other-allowance`)+staffCreateNum(`${p}-bonus`)+ot+commission;
        const ded=leave+half+absent+staffCreateNum(`${p}-pf`)+staffCreateNum(`${p}-esi`)+staffCreateNum(`${p}-tds`)+staffCreateNum(`${p}-advance`)+staffCreateNum(`${p}-other-deduction`);
        const net=Math.max(0,gross-ded);
        const values={gross,leave,half,absent,ded,net};
        ["gross","leave","half","absent","ded","net"].forEach(k=>{const el=document.getElementById(`${p}-preview-${k}`); if(el) el.textContent=staffMoney(values[k]);});
    }
    function setupStaffCreateSalaryCalculation(){ setupStaffSalaryCalculation("add-staff-form", true); }

    function staffForm(formId, title, button, hasId) {
        const isEdit = !!hasId;
        return `
            <h5 class="offcanvas-title col-md-12 mb-3">${title}</h5>
            <div class="alert alert-light border small mb-3">Create a staff member and a login account together. The staff can sign in using the Username and Password below.</div>
            <form id="${formId}" class="mt-2" autocomplete="off">
                ${hasId ? '<input type="hidden" id="staff-id">' : ""}
                <div class="row g-3">
                    <div class="col-md-6"><label class="form-label">Staff Name <span class="text-danger">*</span></label><input type="text" class="form-control" id="${formId}-name" pattern="[A-Za-z\\s]+" title="Only English letters allowed" placeholder="e.g. John Smith" required></div>
                    <div class="col-md-6"><label class="form-label">Email <span class="text-danger">*</span></label><input type="email" class="form-control" id="${formId}-email" autocomplete="off" placeholder="name@example.com" required></div>
                    <div class="col-md-6"><label class="form-label">Phone Number <span class="text-danger">*</span></label><input type="text" inputmode="numeric" maxlength="10" class="form-control" id="${formId}-phone" pattern="[0-9]{10}" title="Enter exactly 10 digits" placeholder="e.g. 9876543210" required></div>
                    <div class="col-md-6"><label class="form-label">Role <span class="text-danger">*</span></label><input type="text" class="form-control" id="${formId}-role" pattern="[A-Za-z\\s]+" title="Only English letters allowed" placeholder="e.g. Hair Stylist" required></div>
                    <div class="col-md-6"><label class="form-label">Working Hours <span class="text-danger">*</span></label><input type="text" class="form-control" id="${formId}-hours" pattern="([01]?[0-9]|2[0-3]):[0-5][0-9]" title="24-hour format, e.g. 12:00" placeholder="12:00" required></div>
                    <div class="col-md-6"><label class="form-label">Week-Off <span class="text-danger">*</span></label><input type="text" class="form-control" id="${formId}-weekoff" pattern="[A-Za-z\s]+" title="Only English letters allowed" placeholder="e.g. Sunday" required></div>
                    <div class="col-md-6"><label class="form-label">R. M <span class="text-danger">*</span></label><input type="text" class="form-control" id="${formId}-manager" pattern="[A-Za-z\\s]+" title="Only English letters allowed" placeholder="e.g. Priya Sharma" required></div>
                    <div class="col-md-6"><label class="form-label">Status <span class="text-danger">*</span></label><select class="form-select" id="${formId}-status"><option value="Active">Active</option><option value="Inactive">Inactive</option></select></div>
                    <div class="col-md-6"><label class="form-label">Username <span class="text-danger">*</span></label><input type="text" class="form-control" id="${formId}-username" pattern="[A-Za-z0-9_.-]{3,100}" title="3-100 characters: letters, numbers, dot, underscore or hyphen" autocomplete="off" placeholder="e.g. johnsmith" required></div>
                    <div class="col-md-6"><label class="form-label">${isEdit ? 'New Password' : 'Password'} ${isEdit ? '<span class="text-soft">(optional)</span>' : '<span class="text-danger">*</span>'}</label><input type="password" class="form-control" id="${formId}-password" minlength="8" autocomplete="new-password" placeholder="Minimum 8 characters" ${isEdit ? '' : 'required'}></div>
                    <div class="col-12 mt-2"><button type="submit" class="btn btn-primary">${button}</button></div>
                </div>
            </form>
        `;
    }
    function staffFilterParams() {
        const email = document.getElementById("staff-filter-email")?.value.trim() || "";
        const role = document.getElementById("staff-filter-role")?.value.trim() || "";
        const hours = document.getElementById("staff-filter-hours")?.value.trim() || "";
        const rm = document.getElementById("staff-filter-rm")?.value.trim() || "";

        const params = new URLSearchParams();
        if (email) params.set("email", email);
        if (role) params.set("role", role);
        if (hours) params.set("working_hours", hours);
        if (rm) params.set("reporting_manager", rm);
        return params;
    }

    async function loadStaff() {
        if (!guardAuth()) return;

        const query = staffFilterParams().toString();
        const endpoint = "get_staff.php" + (query ? "?" + query : "");

        const data = await apiJson(endpoint, { headers: authHeaders() }).catch(error => {
            setTableRows("", error.message || "No staff found");
            return [];
        });
        const items = Array.isArray(data) ? data : [];
        renderPaginatedTable("staff", items, staffRow, "No staff found");
    }

    let staffFilterDebounce = null;
    function scheduleStaffFilter() {
        clearTimeout(staffFilterDebounce);
        staffFilterDebounce = setTimeout(loadStaff, 400);
    }

    function setupStaffFilters() {
        ["staff-filter-email", "staff-filter-role", "staff-filter-hours", "staff-filter-rm"].forEach(function (id) {
            const input = document.getElementById(id);
            if (!input) return;
            input.addEventListener("input", scheduleStaffFilter);
            input.addEventListener("keydown", function (e) {
                if (e.key === "Enter") {
                    e.preventDefault();
                    clearTimeout(staffFilterDebounce);
                    loadStaff();
                }
            });
        });

        const resetBtn = document.getElementById("staff-reset-search");
        if (resetBtn) {
            resetBtn.addEventListener("click", function () {
                ["staff-filter-email", "staff-filter-role", "staff-filter-hours", "staff-filter-rm"].forEach(function (id) {
                    const input = document.getElementById(id);
                    if (input) input.value = "";
                });
                clearTimeout(staffFilterDebounce);
                loadStaff();
            });
        }

        const downloadBtn = document.getElementById("staff-download-excel");
        if (downloadBtn) {
            downloadBtn.addEventListener("click", async function () {
                if (!guardAuth()) return;
                const query = staffFilterParams().toString();
                const endpoint = "export_staff.php" + (query ? "?" + query : "");

                const response = await performFetch(endpoint);
                if (!response.ok) {
                    let message = "Export failed";
                    try {
                        const data = await response.json();
                        message = data.message || message;
                    } catch (err) { /* not JSON, keep default message */ }
                    alert(message);
                    return;
                }

                const blob = await response.blob();
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = "staff_list.csv";
                document.body.appendChild(a);
                a.click();
                a.remove();
                URL.revokeObjectURL(url);
            });
        }
    }

    function validateStaffPayload(payload, isEdit) {
        const rules = [
            { field: "staff_name", message: "Staff Name must contain only English letters.", regex: /^[A-Za-z\s]+$/ },
            { field: "email", message: "Please enter a valid email address.", regex: /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/ },
            { field: "phone", message: "Phone number must contain exactly 10 digits.", regex: /^[0-9]{10}$/ },
            { field: "role", message: "Role must contain only English letters.", regex: /^[A-Za-z\s]+$/ },
            { field: "working_hours", message: "Working Hours must be in HH:MM format (e.g. 12:00).", regex: /^([01]?[0-9]|2[0-3]):[0-5][0-9]$/ },
            ...(isEdit ? [] : [{ field: "week_off", message: "Week-Off must contain only English letters.", regex: /^[A-Za-z\s]+$/ }]),
            { field: "reporting_manager", message: "R. M must contain only English letters.", regex: /^[A-Za-z\s]+$/ },
            { field: "username", message: "Username must be 3-100 characters and may contain letters, numbers, dot, underscore or hyphen.", regex: /^[A-Za-z0-9_.-]{3,100}$/ }
        ];
        for (const rule of rules) {
            if (!rule.regex.test(payload[rule.field] || "")) { alert(rule.message); return false; }
        }
        const commission = Number(payload.commission_percent);
        if (!Number.isFinite(commission) || commission < 0 || commission > 100) { alert("Commission % must be between 0 and 100."); return false; }
        if (!isEdit && (!payload.password || payload.password.length < 8)) { alert("Password must be at least 8 characters."); return false; }
        if (isEdit && payload.password && payload.password.length < 8) { alert("New password must be at least 8 characters."); return false; }
        return true;
    }
    async function saveStaff(event) {
        event.preventDefault();
        if (!guardAuth()) return;

        const form = event.currentTarget;
        const isEdit = form.id === "edit-staff-form";
        const get = (suffix) => document.getElementById(`${form.id}-${suffix}`);
        const val = (suffix) => get(suffix)?.value ?? "";
        const payload = {
            id: document.getElementById("staff-id")?.value || "",
            staff_name: val("name").trim(), email: val("email").trim(), phone: val("phone").trim(),
            role: val("role").trim(), working_hours: val("hours").trim(),
            week_off: val("weekoff").trim() || form.dataset.weekOff || "",
            reporting_manager: val("manager").trim(), commission_percent: val("commission"), status: val("status") || "Active",
            username: val("username").trim(), password: val("password") || ""
        };
        payload.salary_month = val("salary-month");
        payload.working_days = val("working-days");
        payload.basic_salary = val("basic-salary"); payload.hra = val("hra"); payload.transport_allowance = val("transport");
        payload.other_allowance = val("other-allowance"); payload.bonus = val("bonus"); payload.commission_earnings = val("commission-earnings"); payload.overtime_hours = val("ot-hours"); payload.overtime_rate = val("ot-rate");
        payload.paid_leave_days = val("paid-leave"); payload.unpaid_leave_days = val("unpaid-leave"); payload.half_days = val("half-days"); payload.absent_days = val("absent-days");
        payload.pf_deduction = val("pf"); payload.esi_deduction = val("esi"); payload.tds_deduction = val("tds"); payload.advance_deduction = val("advance"); payload.other_deduction = val("other-deduction");
        if (isEdit) payload.salary_id = document.getElementById("edit-staff-form-salary-id")?.value || "";
        else { payload.salary_status="DRAFT"; payload.payment_date=""; payload.payment_method="CASH"; payload.note=""; }

        if (!validateStaffPayload(payload, isEdit)) return;
        if (!/^\d{4}-\d{2}$/.test(payload.salary_month || "")) { alert("Salary Month is required."); return; }
        const endpoint = isEdit ? "update_staff.php" : "add_staff.php";
        try {
            const data = await apiJson(endpoint, { method:"POST", headers:authHeaders(true), body:JSON.stringify(payload) });
            alert(data.message || "Saved");
            bootstrap.Modal.getInstance(document.getElementById(isEdit ? "staffEditModal" : "staffSalaryCreateModal"))?.hide();
            form.reset(); loadStaff();
        } catch (error) { alert(error.message || "Could not save staff"); }
    }

    window.editStaffItem = async function (encoded) {
        let item;
        try { item = JSON.parse(decodeURIComponent(encoded)); }
        catch (e) { alert("Could not open staff edit form."); return; }

        const modalEl = document.getElementById("staffEditModal");
        const body = modalEl?.querySelector(".modal-body");
        if (!modalEl || !body) { alert("Staff edit form is not available."); return; }

        // Always build the new centered edit form first. Do not wait for the salary API.
        body.innerHTML = staffEditSalaryForm();
        const form = document.getElementById("edit-staff-form");
        form?.addEventListener("submit", saveStaff);
        setupStaffSalaryCalculation("edit-staff-form", false);

        const set = (id, value) => {
            const el = document.getElementById(id);
            if (el) el.value = value == null ? "" : value;
        };
        const staffId = item.real_id || item.id || "";
        set("staff-id", staffId);
        set("edit-staff-form-name", item.staff_name);
        set("edit-staff-form-email", item.email);
        set("edit-staff-form-phone", item.phone);
        set("edit-staff-form-role", item.role);
        set("edit-staff-form-hours", item.working_hours);
        set("edit-staff-form-weekoff", item.week_off);
        set("edit-staff-form-manager", item.reporting_manager);
        set("edit-staff-form-commission", item.commission_percent ?? 0);
        set("edit-staff-form-status", item.status || "Active");
        set("edit-staff-form-username", item.username);
        set("edit-staff-form-password", "");
        if (form) form.dataset.weekOff = item.week_off || "";

        // Open immediately so a slow/unavailable salary endpoint can never prevent the popup.
        const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
        modal.show();

        // Load the latest salary record after the form is already visible.
        try {
            const salary = await apiJson("get_staff_salary.php?staff_id=" + encodeURIComponent(Number(staffId)), { headers: authHeaders() });
            const row = Array.isArray(salary?.data) ? salary.data[0] : (salary?.data && typeof salary.data === "object" ? salary.data : null);
            if (row) {
                set("edit-staff-form-salary-id", row.id);
                set("edit-staff-form-salary-month", String(row.salary_month || "").slice(0, 7));
                const map = {
                    "working-days":"working_days", "basic-salary":"basic_salary", "hra":"hra",
                    "transport":"transport_allowance", "other-allowance":"other_allowance", "bonus":"bonus",
                    "ot-hours":"overtime_hours", "ot-rate":"overtime_rate", "commission-earnings":"commission_earnings", "paid-leave":"paid_leave_days",
                    "unpaid-leave":"unpaid_leave_days", "half-days":"half_days", "absent-days":"absent_days",
                    "pf":"pf_deduction", "esi":"esi_deduction", "tds":"tds_deduction",
                    "advance":"advance_deduction", "other-deduction":"other_deduction"
                };
                Object.keys(map).forEach(k => set("edit-staff-form-" + k, row[map[k]]));
            } else {
                const d = new Date();
                set("edit-staff-form-salary-month", d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"));
                set("edit-staff-form-working-days", new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate());
            }
        } catch (e) {
            // Keep the edit form open even if salary retrieval fails.
        }
        calcStaffSalary("edit-staff-form");
    };

    window.deleteStaffItem = async function (id) {
        if (!confirm("Delete this staff member?")) return;
        const data = await apiJson("delete_staff.php", {
            method: "POST",
            headers: authHeaders(true),
            body: JSON.stringify({ id })
        });
        alert(data.message || "Deleted");
        loadStaff();
    };

    // ------------------------------------------------------------------
    // PRODUCT BRANDS
    // ------------------------------------------------------------------
    function setBrandForms() {
        const addBody = document.querySelector("#offcanvasRight .offcanvas-body");
        const editBody = document.querySelector("#editService .offcanvas-body");

        if (addBody) addBody.innerHTML = brandForm("add-brand-form", "Add Brand", "Add Brand");
        if (editBody) editBody.innerHTML = brandForm("edit-brand-form", "Edit Brand", "Update Brand", true);

        document.getElementById("add-brand-form")?.addEventListener("submit", saveBrand);
        document.getElementById("edit-brand-form")?.addEventListener("submit", saveBrand);
    }

    function brandForm(formId, title, button, hasId) {
        return `
            <h5 class="offcanvas-title col-md-12">${title}</h5>
            <form id="${formId}" class="mt-2">
                ${hasId ? '<input type="hidden" id="brand-id">' : ""}
                <div class="row g-gs">
                    <div class="col-md-12">
                        <div class="form-group">
                            <label class="form-label" for="${formId}-name">Product Brand Name</label>
                            <div class="form-control-wrap">
                                <input type="text" class="form-control" id="${formId}-name" placeholder="Product Brand Name" required>
                            </div>
                        </div>
                    </div>
                    <div class="col-md-12">
                        <div class="form-group">
                            <label class="form-label" for="${formId}-status">Status</label>
                            <select class="form-select" id="${formId}-status">
                                <option value="Active">Active</option>
                                <option value="Inactive">Inactive</option>
                            </select>
                        </div>
                    </div>
                    <div class="col-12">
                        <button type="submit" class="btn btn-primary">${button}</button>
                    </div>
                </div>
            </form>
        `;
    }

    let currentBrandItems = [];

    async function loadBrands() {
        if (!guardAuth() || !guardSalon()) return;

        const term = document.getElementById("brand-search-input")?.value.trim() || "";
        const query = scopedSalonQuery("") + (term ? "&brand_name=" + encodeURIComponent(term) : "");

        const data = await apiJson("get_brands.php?" + query, {
            headers: authHeaders()
        }).catch(error => {
            setTableRows("", error.message || "No product brands found");
            return [];
        });
        const items = Array.isArray(data) ? data : [];
        window.productBrands = items;
        currentBrandItems = items;
        renderPaginatedTable("brands", items, brandRow, "No product brands found");
    }

    function downloadBrandsCsv() {
        const rows = [["Brand Name", "Status"]];
        currentBrandItems.forEach(function (item) {
            rows.push([item.brand_name || "", item.status || "Active"]);
        });

        const csv = rows.map(function (row) { return row.map(csvEscape).join(","); }).join("\n");
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "product_brands.csv";
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    }

    let brandSearchDebounce = null;
    function setupBrandFilters() {
        const searchInput = document.getElementById("brand-search-input");
        if (searchInput) {
            searchInput.addEventListener("input", function () {
                clearTimeout(brandSearchDebounce);
                brandSearchDebounce = setTimeout(loadBrands, 400);
            });
            searchInput.addEventListener("keydown", function (e) {
                if (e.key === "Enter") {
                    e.preventDefault();
                    clearTimeout(brandSearchDebounce);
                    loadBrands();
                }
            });
        }

        const submitBtn = document.getElementById("brand-search-submit");
        if (submitBtn) {
            submitBtn.addEventListener("click", function (e) {
                e.preventDefault();
                clearTimeout(brandSearchDebounce);
                loadBrands();
            });
        }

        const resetBtn = document.getElementById("brand-reset-search");
        if (resetBtn) {
            resetBtn.addEventListener("click", function () {
                if (searchInput) searchInput.value = "";
                clearTimeout(brandSearchDebounce);
                loadBrands();
            });
        }

        const downloadBtn = document.getElementById("brand-download-excel");
        if (downloadBtn) {
            downloadBtn.addEventListener("click", function () {
                downloadBrandsCsv();
            });
        }
    }

    async function saveBrand(event) {
        event.preventDefault();
        if (!guardAuth() || !guardSalon()) return;

        const form = event.currentTarget;
        const isEdit = form.id === "edit-brand-form";
        const id = document.getElementById("brand-id")?.value || "";
        const brandName = document.getElementById(`${form.id}-name`).value.trim();
        const status = document.getElementById(`${form.id}-status`).value;

        if (isEdit && !id) {
            alert("Brand ID missing");
            return;
        }

        if (!brandName) {
            alert("Product Brand Name required");
            return;
        }

        const endpoint = isEdit ? "update_brand.php" : "add_brand.php";
        const payload = { salon_id: Number(salonId()), brand_name: brandName, status };
        if (isEdit) payload.id = id;

        const data = await apiJson(endpoint, {
            method: "POST",
            headers: authHeaders(true),
            body: JSON.stringify(payload)
        });

        alert(data.message || "Saved");
        closeOffcanvas(isEdit ? "editService" : "offcanvasRight");
        form.reset();
        loadBrands();
    }

    window.editBrandItem = function (encoded) {
        const item = JSON.parse(decodeURIComponent(encoded));
        const form = document.getElementById("edit-brand-form");
        if (!form) return;

        document.getElementById("brand-id").value = item.real_id || item.id || "";
        document.getElementById("edit-brand-form-name").value = item.brand_name || "";
        document.getElementById("edit-brand-form-status").value = item.status || "Active";
        new bootstrap.Offcanvas(document.getElementById("editService")).show();
    };

    window.deleteBrandItem = async function (id) {
        if (!guardAuth()) return;
        if (!confirm("Delete this product brand?")) return;
        const data = await apiJson("delete_brand.php", {
            method: "POST",
            headers: authHeaders(true),
            body: JSON.stringify({ id })
        });
        alert(data.message || "Deleted");
        loadBrands();
    };

    // ------------------------------------------------------------------
    // PURCHASE PRODUCTS
    // ------------------------------------------------------------------
    async function populateCategoryDropdown(selectId, selectedValue) {
        const select = document.getElementById(selectId);
        if (!select) return;

        select.innerHTML = '<option value="">Loading...</option>';

        try {
            const data = await apiJson("get_brands.php", { headers: authHeaders() });
            const brands = Array.isArray(data) ? data : [];

            if (brands.length === 0) {
                select.innerHTML = '<option value="">No brands added yet</option>';
                return;
            }

            select.innerHTML = '<option value="">Select Category</option>' +
                brands.map(b => `<option value="${escapeHtml(b.brand_name)}">${escapeHtml(b.brand_name)}</option>`).join("");

            if (selectedValue) select.value = selectedValue;
        } catch (err) {
            select.innerHTML = '<option value="">Failed to load brands</option>';
        }
    }

    function setPurchaseProductForms() {
        const addBody = document.querySelector("#offcanvasRight .offcanvas-body");
        const editBody = document.querySelector("#editService .offcanvas-body");

        if (addBody) {
            addBody.innerHTML = purchaseProductForm("add-purchase-product-form", "Add Purchase Product", "Add Product");
            populateCategoryDropdown("add-purchase-product-form-category");
        }
        if (editBody) {
            editBody.innerHTML = purchaseProductForm("edit-purchase-product-form", "Edit Purchase Product", "Update Product", true);
            populateCategoryDropdown("edit-purchase-product-form-category");
        }

        document.getElementById("add-purchase-product-form")?.addEventListener("submit", savePurchaseProduct);
        document.getElementById("edit-purchase-product-form")?.addEventListener("submit", savePurchaseProduct);
    }

    function purchaseProductForm(formId, title, button, hasId) {
        return `
            <h5 class="offcanvas-title col-md-12">${title}</h5>
            <form id="${formId}" class="mt-2">
                ${hasId ? '<input type="hidden" id="purchase-product-id">' : ""}
                <div class="row g-gs">
                    <div class="col-md-12"><label class="form-label">Product Name</label><input type="text" class="form-control" id="${formId}-name" required></div>
                    <div class="col-md-6"><label class="form-label">Product Price</label><input type="number" min="0" step="0.01" class="form-control" id="${formId}-price" required></div>
                    <div class="col-md-6"><label class="form-label">Product Category</label>
                        <select class="form-select" id="${formId}-category" required>
                            <option value="">Loading...</option>
                        </select>
                    </div>
                    <div class="col-md-6"><label class="form-label">Product Quantity</label><input type="number" min="0" class="form-control" id="${formId}-quantity" required></div>
                    <div class="col-md-6"><label class="form-label">Type</label><input type="text" class="form-control" id="${formId}-type" required></div>
                    <div class="col-md-12">
                        <label class="form-label">Status</label>
                        <select class="form-select" id="${formId}-status">
                            <option value="Active">Active</option>
                            <option value="Inactive">Inactive</option>
                        </select>
                    </div>
                    <div class="col-12"><button type="submit" class="btn btn-primary">${button}</button></div>
                </div>
            </form>
        `;
    }

    async function loadPurchaseProducts() {
        if (!guardAuth() || !guardSalon()) return;

        const data = await apiJson("get_purchase_products.php?salon_id=" + encodeURIComponent(salonId()), {
            headers: authHeaders()
        });
        const items = Array.isArray(data) ? data : [];
        renderPaginatedTable("purchase-products", items, purchaseProductRow, "No purchase products found");
    }

    async function savePurchaseProduct(event) {
        event.preventDefault();
        if (!guardAuth() || !guardSalon()) return;

        const form = event.currentTarget;
        const isEdit = form.id === "edit-purchase-product-form";
        const id = document.getElementById("purchase-product-id")?.value || "";
        const payload = {
            salon_id: Number(salonId()),
            product_name: document.getElementById(`${form.id}-name`).value.trim(),
            product_category: document.getElementById(`${form.id}-category`).value.trim(),
            quantity: document.getElementById(`${form.id}-quantity`).value,
            type: document.getElementById(`${form.id}-type`).value.trim(),
            price: document.getElementById(`${form.id}-price`).value,
            status: document.getElementById(`${form.id}-status`).value
        };
        if (isEdit) payload.id = id;

        if (isEdit && !id) {
            alert("Purchase Product ID missing");
            return;
        }

        if (!payload.product_name || !payload.product_category || !payload.type) {
            alert("All fields are required");
            return;
        }

        if (payload.quantity === "" || Number(payload.quantity) < 0) {
            alert("Please enter a valid quantity");
            return;
        }

        if (payload.price === "" || Number(payload.price) < 0) {
            alert("Please enter a valid price");
            return;
        }

        const endpoint = isEdit ? "update_purchase_product.php" : "add_purchase_product.php";
        const data = await apiJson(endpoint, {
            method: "POST",
            headers: authHeaders(true),
            body: JSON.stringify(payload)
        });

        alert(data.message || "Saved");
        closeOffcanvas(isEdit ? "editService" : "offcanvasRight");
        form.reset();
        loadPurchaseProducts();
    }

    window.editPurchaseProductItem = function (encoded) {
        const item = JSON.parse(decodeURIComponent(encoded));
        const form = document.getElementById("edit-purchase-product-form");
        if (!form) return;

        document.getElementById("purchase-product-id").value = item.real_id || item.id || "";
        document.getElementById("edit-purchase-product-form-name").value = item.product_name || "";
        populateCategoryDropdown("edit-purchase-product-form-category", item.product_category || "");
        document.getElementById("edit-purchase-product-form-quantity").value = item.quantity || "";
        document.getElementById("edit-purchase-product-form-type").value = item.type || "";
        document.getElementById("edit-purchase-product-form-price").value = item.price || "";
        document.getElementById("edit-purchase-product-form-status").value = item.status || "Active";
        new bootstrap.Offcanvas(document.getElementById("editService")).show();
    };

    window.deletePurchaseProductItem = async function (id) {
        if (!guardAuth()) return;
        if (!confirm("Delete this purchase product?")) return;
        const data = await apiJson("delete_purchase_product.php", {
            method: "POST",
            headers: authHeaders(true),
            body: JSON.stringify({ id })
        });
        alert(data.message || "Deleted");
        loadPurchaseProducts();
    };

    // ------------------------------------------------------------------
    // RETAIL PRODUCTS
    // ------------------------------------------------------------------
    function setRetailProductForms() {
        const addBody = document.querySelector("#offcanvasRight .offcanvas-body");
        const editBody = document.querySelector("#editService .offcanvas-body");

        if (addBody) addBody.innerHTML = retailProductForm("add-retail-product-form", "Add Retail Product", "Add Product");
        if (editBody) editBody.innerHTML = retailProductForm("edit-retail-product-form", "Edit Retail Product", "Update Product", true);

        document.getElementById("add-retail-product-form")?.addEventListener("submit", saveRetailProduct);
        document.getElementById("edit-retail-product-form")?.addEventListener("submit", saveRetailProduct);
    }

    function retailProductForm(formId, title, button, hasId) {
        return `
            <h5 class="offcanvas-title col-md-12">${title}</h5>
            <form id="${formId}" class="mt-2">
                ${hasId ? '<input type="hidden" id="retail-product-id">' : ""}
                <div class="row g-gs">
                    <div class="col-md-12"><label class="form-label">Product Name</label><input type="text" class="form-control" id="${formId}-name" required></div>
                    <div class="col-md-6"><label class="form-label">Product Price</label><input type="number" min="0" step="0.01" class="form-control" id="${formId}-price" required></div>
                    <div class="col-md-6"><label class="form-label">Product Category</label><input type="text" class="form-control" id="${formId}-category" required></div>
                    <div class="col-md-6"><label class="form-label">Product Quantity</label><input type="number" min="0" class="form-control" id="${formId}-quantity" required></div>
                    <div class="col-md-12">
                        <label class="form-label">Status</label>
                        <select class="form-select" id="${formId}-status">
                            <option value="Active">Active</option>
                            <option value="Inactive">Inactive</option>
                        </select>
                    </div>
                    <div class="col-12"><button type="submit" class="btn btn-primary">${button}</button></div>
                </div>
            </form>
        `;
    }

    async function loadRetailProducts() {
        if (!guardAuth() || !guardSalon()) return;

        const data = await apiJson("get_retail_products.php?salon_id=" + encodeURIComponent(salonId()), {
            headers: authHeaders()
        });
        const items = Array.isArray(data) ? data : [];
        renderPaginatedTable("retail-products", items, retailProductRow, "No retail products found");
    }

    async function saveRetailProduct(event) {
        event.preventDefault();
        if (!guardAuth() || !guardSalon()) return;

        const form = event.currentTarget;
        const isEdit = form.id === "edit-retail-product-form";
        const id = document.getElementById("retail-product-id")?.value || "";
        const payload = {
            salon_id: Number(salonId()),
            product_name: document.getElementById(`${form.id}-name`).value.trim(),
            product_category: document.getElementById(`${form.id}-category`).value.trim(),
            quantity: document.getElementById(`${form.id}-quantity`).value,
            price: document.getElementById(`${form.id}-price`).value,
            status: document.getElementById(`${form.id}-status`).value
        };
        if (isEdit) payload.id = id;

        if (isEdit && !id) {
            alert("Retail Product ID missing");
            return;
        }

        if (!payload.product_name || !payload.product_category) {
            alert("All fields are required");
            return;
        }

        if (payload.quantity === "" || Number(payload.quantity) < 0) {
            alert("Please enter a valid quantity");
            return;
        }

        if (payload.price === "" || Number(payload.price) < 0) {
            alert("Please enter a valid price");
            return;
        }

        const endpoint = isEdit ? "update_retail_product.php" : "add_retail_product.php";
        const data = await apiJson(endpoint, {
            method: "POST",
            headers: authHeaders(true),
            body: JSON.stringify(payload)
        });

        alert(data.message || "Saved");
        closeOffcanvas(isEdit ? "editService" : "offcanvasRight");
        form.reset();
        loadRetailProducts();
    }

    window.editRetailProductItem = function (encoded) {
        const item = JSON.parse(decodeURIComponent(encoded));
        const form = document.getElementById("edit-retail-product-form");
        if (!form) return;

        document.getElementById("retail-product-id").value = item.real_id || item.id || "";
        document.getElementById("edit-retail-product-form-name").value = item.product_name || "";
        document.getElementById("edit-retail-product-form-category").value = item.product_category || "";
        document.getElementById("edit-retail-product-form-quantity").value = item.quantity || "";
        document.getElementById("edit-retail-product-form-price").value = item.price || "";
        document.getElementById("edit-retail-product-form-status").value = item.status || "Active";
        new bootstrap.Offcanvas(document.getElementById("editService")).show();
    };

    window.deleteRetailProductItem = async function (id) {
        if (!guardAuth()) return;
        if (!confirm("Delete this retail product?")) return;
        const data = await apiJson("delete_retail_product.php", {
            method: "POST",
            headers: authHeaders(true),
            body: JSON.stringify({ id })
        });
        alert(data.message || "Deleted");
        loadRetailProducts();
    };

    // ==================================================================
    // PRODUCTS MASTER CATALOG (products-master.html)
    // ==================================================================
    function productCatalogRow(item) {
        const encoded = encodeData(item);
        const statusText = item.status ? "Active" : "Inactive";
        const stock = Number(item.current_stock);
        const alert = Number(item.low_stock_alert);
        const lowStock = stock <= 0 || (alert > 0 && stock <= alert);
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.name)}</span>${lowStock ? ' <span class="badge bg-danger">Low</span>' : ""}${isGlobalSuperAdmin() && item.salon_name ? `<br><small class="text-soft">${escapeHtml(item.salon_name)}${item.branch_name ? " / " + escapeHtml(item.branch_name) : ""}</small>` : ""}</div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.brand_name || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.category || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="tb-amount">${escapeHtml(item.current_stock)} ${escapeHtml(item.unit)}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="tb-amount">₹${escapeHtml(item.selling_price)}</span></div>
                <div class="nk-tb-col tb-col-md">${statusBadge(statusText)}</div>
                <div class="nk-tb-col nk-tb-col-tools text-end">${actions(`window.editProductCatalog("${encoded}")`, `window.deleteProductCatalog(${item.real_id})`)}</div>
            </div>
        `;
    }

    function setProductCatalogForms() {
        const addBody = document.querySelector("#offcanvasRight .offcanvas-body");
        const editBody = document.querySelector("#editService .offcanvas-body");

        if (addBody) addBody.innerHTML = productCatalogForm("add-product-form", "Add Product", "Add Product");
        if (editBody) editBody.innerHTML = productCatalogForm("edit-product-form", "Edit Product", "Update Product", true);

        document.getElementById("add-product-form")?.addEventListener("submit", saveProductCatalog);
        document.getElementById("edit-product-form")?.addEventListener("submit", saveProductCatalog);

        fillBrandOptionsInto("add-product-form-brand");
    }

    async function fillBrandOptionsInto(selectId, selectedId) {
        const select = document.getElementById(selectId);
        if (!select) return;
        try {
            const data = await apiJson("get_brands.php?" + scopedSalonQuery(""), { headers: authHeaders() });
            const items = Array.isArray(data) ? data : (data.data || []);
            select.innerHTML = '<option value="">No brand</option>' +
                items.map(b => `<option value="${b.real_id}" ${String(b.real_id) === String(selectedId) ? "selected" : ""}>${escapeHtml(b.brand_name)}</option>`).join("");
        } catch (e) { /* dropdown just stays empty */ }
    }

    function productCatalogForm(formId, title, button, hasId) {
        return `
            <h5 class="offcanvas-title col-md-12">${title}</h5>
            <form id="${formId}" class="mt-2">
                ${hasId ? '<input type="hidden" id="product-catalog-id">' : ""}
                <div class="row g-gs">
                    <div class="col-md-12">
                        <label class="form-label" for="${formId}-name">Product Name</label>
                        <input type="text" class="form-control" id="${formId}-name" required>
                    </div>
                    <div class="col-md-6">
                        <label class="form-label" for="${formId}-brand">Brand</label>
                        <select class="form-select" id="${formId}-brand"><option value="">No brand</option></select>
                    </div>
                    <div class="col-md-6">
                        <label class="form-label" for="${formId}-category">Category</label>
                        <input type="text" class="form-control" id="${formId}-category">
                    </div>
                    <div class="col-md-6">
                        <label class="form-label" for="${formId}-unit">Unit</label>
                        <select class="form-select" id="${formId}-unit">
                            <option value="PCS">PCS</option><option value="ML">ML</option><option value="GM">GM</option>
                            <option value="KG">KG</option><option value="L">L</option><option value="BOX">BOX</option>
                        </select>
                    </div>
                    <div class="col-md-6">
                        <label class="form-label" for="${formId}-sku">SKU</label>
                        <input type="text" class="form-control" id="${formId}-sku">
                    </div>
                    <div class="col-md-6">
                        <label class="form-label" for="${formId}-cost">Cost Price</label>
                        <input type="number" min="0" step="0.01" class="form-control" id="${formId}-cost" value="0">
                    </div>
                    <div class="col-md-6">
                        <label class="form-label" for="${formId}-price">Selling Price</label>
                        <input type="number" min="0" step="0.01" class="form-control" id="${formId}-price" value="0">
                    </div>
                    <div class="col-md-6">
                        <label class="form-label" for="${formId}-gst">GST %</label>
                        <input type="number" min="0" max="100" step="0.01" class="form-control" id="${formId}-gst" value="18" readonly>
                        <small class="text-muted">Default GST for new products: 18%</small>
                    </div>
                    <div class="col-md-6">
                        <label class="form-label" for="${formId}-lowstock">Low Stock Alert</label>
                        <input type="number" min="0" step="0.01" class="form-control" id="${formId}-lowstock" value="0">
                    </div>
                    <div class="col-md-6 d-flex align-items-center">
                        <div class="custom-control custom-checkbox mt-4">
                            <input type="checkbox" class="custom-control-input" id="${formId}-retail" checked>
                            <label class="custom-control-label" for="${formId}-retail">&nbsp;Retail Product</label>
                        </div>
                    </div>
                    <div class="col-md-12">
                        <div class="custom-control custom-checkbox">
                            <input type="checkbox" class="custom-control-input" id="${formId}-status" checked>
                            <label class="custom-control-label" for="${formId}-status">&nbsp;Active</label>
                        </div>
                    </div>
                    <div class="col-12">
                        <button type="submit" class="btn btn-primary">${button}</button>
                    </div>
                </div>
            </form>
        `;
    }

    async function loadProductCatalog() {
        if (!guardAuth() || !guardSalon()) return;
        const data = await apiJson("get_products.php?" + scopedSalonQuery(""), { headers: authHeaders() });
        renderPaginatedTable("product-catalog", data.data || [], productCatalogRow, "No products found");
    }

    async function saveProductCatalog(event) {
        event.preventDefault();
        if (!guardAuth() || !guardSalon()) return;

        const form = event.currentTarget;
        const isEdit = form.id === "edit-product-form";
        const id = document.getElementById("product-catalog-id")?.value || "";

        const payload = {
            salon_id: Number(salonId()),
            name: document.getElementById(`${form.id}-name`).value.trim(),
            brand_id: document.getElementById(`${form.id}-brand`).value || null,
            category: document.getElementById(`${form.id}-category`).value.trim(),
            unit: document.getElementById(`${form.id}-unit`).value,
            sku: document.getElementById(`${form.id}-sku`).value.trim(),
            cost_price: document.getElementById(`${form.id}-cost`).value,
selling_price: document.getElementById(`${form.id}-price`).value,
            // New products always use the fixed 18% GST rate.
            gst_percent: "18",
            low_stock_alert: document.getElementById(`${form.id}-lowstock`).value,
            is_retail_product: document.getElementById(`${form.id}-retail`).checked ? 1 : 0,
            status: document.getElementById(`${form.id}-status`).checked ? 1 : 0
        };
        if (isEdit) payload.id = id;

        if (isEdit && !id) { alert("Product ID missing"); return; }
        if (!payload.name) { alert("Product name is required"); return; }

        const endpoint = isEdit ? "update_product.php" : "add_product.php";
        const data = await apiJson(endpoint, { method: "POST", headers: authHeaders(true), body: JSON.stringify(payload) });

        alert(data.message || "Saved");
        closeOffcanvas(isEdit ? "editService" : "offcanvasRight");
        form.reset();
        loadProductCatalog();
    }

    window.editProductCatalog = async function (encoded) {
        const item = JSON.parse(decodeURIComponent(encoded));
        const form = document.getElementById("edit-product-form");
        if (!form) return;

        document.getElementById("product-catalog-id").value = item.real_id;
        document.getElementById("edit-product-form-name").value = item.name || "";
        document.getElementById("edit-product-form-category").value = item.category || "";
        document.getElementById("edit-product-form-unit").value = item.unit || "PCS";
        document.getElementById("edit-product-form-sku").value = item.sku || "";
        document.getElementById("edit-product-form-cost").value = item.cost_price || 0;
        document.getElementById("edit-product-form-price").value = item.selling_price || 0;
        document.getElementById("edit-product-form-gst").value = item.gst_percent ?? 18;
        document.getElementById("edit-product-form-lowstock").value = item.low_stock_alert || 0;
        document.getElementById("edit-product-form-retail").checked = !!item.is_retail_product;
        document.getElementById("edit-product-form-status").checked = !!item.status;
        await fillBrandOptionsInto("edit-product-form-brand", item.brand_id);
        new bootstrap.Offcanvas(document.getElementById("editService")).show();
    };

    window.deleteProductCatalog = async function (id) {
        if (!confirm("Delete this product?")) return;
        const data = await apiJson("delete_product.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ id }) });
        alert(data.message || "Deleted");
        loadProductCatalog();
    };

    // ==================================================================
    // VENDORS (vendors.html)
    // ==================================================================
    // ==================================================================
    // EXCEL EXPORT HELPER (HTML-table trick, opens natively in Excel)
    // Reuses the existing csvEscape/downloadCSV helpers above for CSV;
    // this one is only for the separate "Download Excel" buttons.
    // ==================================================================
    function exportRowsAsExcelFile(filename, headers, rows) {
        if (!rows || !rows.length) {
            alert("Nothing to export yet - the list is empty.");
            return;
        }
        let html = '<table border="1"><thead><tr>';
        headers.forEach(h => html += `<th>${escapeHtml(h)}</th>`);
        html += "</tr></thead><tbody>";
        rows.forEach(row => {
            html += "<tr>";
            row.forEach(cell => html += `<td>${escapeHtml(cell ?? "")}</td>`);
            html += "</tr>";
        });
        html += "</tbody></table>";
        const blob = new Blob([html], { type: "application/vnd.ms-excel" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    // ==================================================================
    // EXPENSE CATEGORIES (expense-category.html)
    // ==================================================================
    function expenseCategoryRow(item) {
        const isActive = String(item.status).toLowerCase() === "1" || String(item.status).toLowerCase() === "active" || String(item.status).toLowerCase() === "true";
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.name)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.expense_count || 0)}</span></div>
                <div class="nk-tb-col tb-col-md">${statusBadge(isActive ? "Active" : "Inactive")}</div>
                <div class="nk-tb-col nk-tb-col-tools text-end">
                    <button class="btn btn-sm btn-outline-primary" onclick='window.editExpenseCategory(${item.real_id}, ${JSON.stringify(item.name)})'>Edit</button>
                    <button class="btn btn-sm ${isActive ? "btn-outline-warning" : "btn-outline-success"}" onclick='window.toggleExpenseCategoryStatus(${item.real_id}, ${isActive ? 0 : 1})'>${isActive ? "Deactivate" : "Activate"}</button>
                    <button class="btn btn-sm btn-outline-danger" onclick='window.deleteExpenseCategory(${item.real_id})'>Delete</button>
                </div>
            </div>
        `;
    }

    async function loadExpenseCategories() {
        if (!guardAuth() || !guardSalon()) return;
        const status = document.getElementById("ec-filter-status")?.value || "";
        const search = document.getElementById("ec-filter-search")?.value.trim() || "";
        const params = new URLSearchParams();
        if (status) params.set("status", status);
        if (search) params.set("search", search);
        const query = params.toString();
        const data = await apiJson("get_expense_categories.php?salon_id=" + encodeURIComponent(salonId()) + (query ? "&" + query : ""), { headers: authHeaders() });
        renderPaginatedTable("expense-categories", data.data || [], expenseCategoryRow, "No expense categories yet");
    }

    function expenseCategoryForm(formId, title, button) {
        return `
            <h5 class="title">${title}</h5>
            <form id="${formId}">
                <input type="hidden" id="${formId}-id">
                <div class="row gy-3">
                    <div class="col-md-12">
                        <label class="form-label">Category Name</label>
                        <input type="text" class="form-control" id="${formId}-name" required>
                    </div>
                    <div class="col-md-12">
                        <button type="submit" class="btn btn-primary">${button}</button>
                    </div>
                </div>
            </form>
        `;
    }

    async function saveExpenseCategory(event) {
        event.preventDefault();
        if (!guardAuth()) return;
        const form = event.currentTarget;
        const id = document.getElementById(`${form.id}-id`).value;
        const isEdit = !!id;
        const payload = {
            salon_id: Number(salonId()),
            name: document.getElementById(`${form.id}-name`).value.trim()
        };
        if (isEdit) payload.id = id;
        const endpoint = isEdit ? "update_expense_category.php" : "add_expense_category.php";
        try {
            const data = await apiJson(endpoint, { method: "POST", headers: authHeaders(true), body: JSON.stringify(payload) });
            if (isEdit) {
                const membershipId = Number(document.getElementById(`${form.id}-membership`)?.value || 0);
                await apiJson("assign_customer_membership.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ customer_id: Number(id), salon_id: Number(salonId()), membership_id: membershipId }) });
            } else if (data.id) {
                const membershipId = Number(document.getElementById(`${form.id}-membership`)?.value || 0);
                if (membershipId > 0) await apiJson("assign_customer_membership.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ customer_id: Number(data.id), salon_id: Number(salonId()), membership_id: membershipId }) });
            }
            alert(data.message || "Saved");
            bootstrap.Offcanvas.getInstance(document.getElementById(isEdit ? "editService" : "offcanvasRight"))?.hide();
            loadExpenseCategories();
        } catch (err) {
            alert(err.message || "Something went wrong");
        }
    }

    function setExpenseCategoryForms() {
        const addBody = document.querySelector("#offcanvasRight .offcanvas-body");
        const editBody = document.querySelector("#editService .offcanvas-body");
        if (addBody) addBody.innerHTML = expenseCategoryForm("add-ec-form", "Add Expense Category", "Add Category");
        if (editBody) editBody.innerHTML = expenseCategoryForm("edit-ec-form", "Edit Expense Category", "Save Category");
        document.getElementById("add-ec-form")?.addEventListener("submit", saveExpenseCategory);
        document.getElementById("edit-ec-form")?.addEventListener("submit", saveExpenseCategory);
    }

    window.editExpenseCategory = function (id, name) {
        document.getElementById("edit-ec-form-id").value = id;
        document.getElementById("edit-ec-form-name").value = name;
        new bootstrap.Offcanvas(document.getElementById("editService")).show();
    };

    window.toggleExpenseCategoryStatus = async function (id, newStatus) {
        try {
            const data = await apiJson("set_expense_category_status.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ id, status: newStatus, salon_id: Number(salonId()) }) });
            alert(data.message || "Updated");
            loadExpenseCategories();
        } catch (err) {
            alert(err.message || "Something went wrong");
        }
    };

    window.deleteExpenseCategory = async function (id) {
        if (!confirm("Delete this expense category?")) return;
        try {
            const data = await apiJson("delete_expense_category.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ id, salon_id: Number(salonId()) }) });
            alert(data.message || "Deleted");
            loadExpenseCategories();
        } catch (err) {
            alert(err.message || "Something went wrong");
        }
    };

    function setupExpenseCategoryFilters() {
        document.getElementById("ec-filter-apply")?.addEventListener("click", function (e) { e.preventDefault(); loadExpenseCategories(); });
        document.getElementById("ec-filter-reset")?.addEventListener("click", function (e) {
            e.preventDefault();
            document.getElementById("ec-filter-search").value = "";
            document.getElementById("ec-filter-status").value = "";
            loadExpenseCategories();
        });
        document.getElementById("ec-export-btn")?.addEventListener("click", function (e) {
            e.preventDefault();
            exportPaginatedTable("expense-categories", [
                { label: "Name", value: "name" },
                { label: "Expenses", value: item => item.expense_count || 0 },
                { label: "Status", value: item => item.status ? "Active" : "Inactive" }
            ], "expense-categories.csv");
        });
    }

    // ==================================================================
    // EXPENSES (expense.html)
    // ==================================================================
    function expenseRow(item) {
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.expense_code)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.title)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.category_name || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.expense_date)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.payment_method || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="tb-amount">₹${escapeHtml(item.amount)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(isGlobalSuperAdmin() ? ((item.salon_name || "—") + " / " + (item.branch_name || "All branches")) : (item.branch_name || "All branches"))}</span></div>
                <div class="nk-tb-col nk-tb-col-tools text-end">
                    <button class="btn btn-sm btn-outline-primary" onclick='window.editExpense(${item.real_id})'>Edit</button>
                    <button class="btn btn-sm btn-outline-danger" onclick='window.deleteExpense(${item.real_id})'>Delete</button>
                </div>
            </div>
        `;
    }

    let expensesCache = [];

    function expenseFilterParams() {
        const params = new URLSearchParams();
        const from = document.getElementById("ex-filter-from")?.value || "";
        const to = document.getElementById("ex-filter-to")?.value || "";
        const method = document.getElementById("ex-filter-method")?.value || "";
        const category = document.getElementById("ex-filter-category")?.value || "";
        const search = document.getElementById("ex-filter-search")?.value.trim() || "";
        if (from) params.set("from", from);
        if (to) params.set("to", to);
        if (method) params.set("payment_method", method);
        if (category) params.set("category_definition_id", category);
        if (search) params.set("search", search);
        return params;
    }

    async function loadExpenses() {
        if (!guardAuth() || !guardSalon()) return;
        const query = expenseFilterParams().toString();
        const data = await apiJson("get_expenses.php?salon_id=" + encodeURIComponent(salonId()) + (query ? "&" + query : ""), { headers: authHeaders() });
        expensesCache = data.data || [];
        renderPaginatedTable("expenses", expensesCache, expenseRow, "No expenses recorded yet");

        const totalEl = document.getElementById("ex-total-amount");
        const monthEl = document.getElementById("ex-month-amount");
        if (totalEl) totalEl.textContent = "₹" + (data.summary?.total_amount || 0);
        if (monthEl) monthEl.textContent = "₹" + (data.summary?.month_amount || 0);

        const categoriesRes = await apiJson("get_expense_categories.php?salon_id=" + encodeURIComponent(salonId()) + "&status=1", { headers: authHeaders() }).catch(() => ({ data: [] }));
        const categories = categoriesRes.data || [];
        const activeEl = document.getElementById("ex-active-categories");
        if (activeEl) activeEl.textContent = categories.length;

        const filterCategorySelect = document.getElementById("ex-filter-category");
        if (filterCategorySelect && !filterCategorySelect.dataset.loaded) {
            const currentValue = filterCategorySelect.value;
            filterCategorySelect.innerHTML = '<option value="">All categories</option>' + categories.map(c => `<option value="${c.real_id}">${escapeHtml(c.name)}</option>`).join("");
            filterCategorySelect.value = currentValue;
            filterCategorySelect.dataset.loaded = "1";
        }

        document.querySelectorAll(".ex-category-select").forEach(function (select) {
            const currentValue = select.value;
            select.innerHTML = '<option value="">Select category</option>' + categories.map(c => `<option value="${c.real_id}">${escapeHtml(c.name)}</option>`).join("");
            select.value = currentValue;
        });

        const vendorSelects = document.querySelectorAll(".ex-vendor-select");
        if (vendorSelects.length) {
            const vendorsRes = await apiJson("get_vendors.php?salon_id=" + encodeURIComponent(salonId()) + "&status=1", { headers: authHeaders() }).catch(() => ({ data: [] }));
            const vendorOptions = '<option value="">No vendor</option>' + (vendorsRes.data || []).map(v => `<option value="${v.real_id}">${escapeHtml(v.name)}</option>`).join("");
            vendorSelects.forEach(function (select) {
                const currentValue = select.value;
                select.innerHTML = vendorOptions;
                select.value = currentValue;
            });
        }

        const branchSelects = document.querySelectorAll(".ex-branch-select");
        if (branchSelects.length) {
            const branchesRes = await apiJson("get_branches.php?" + scopedSalonQuery(""), { headers: authHeaders() }).catch(() => ({ data: [] }));
            const branchOptions = '<option value="">All branches</option>' + (branchesRes.data || []).map(b => `<option value="${b.real_id}">${escapeHtml(b.name)}</option>`).join("");
            branchSelects.forEach(function (select) {
                const currentValue = select.value;
                select.innerHTML = branchOptions;
                select.value = currentValue;
            });
        }
    }

    function expenseForm(formId, title, button) {
        return `
            <h5 class="title">${title}</h5>
            <form id="${formId}">
                <input type="hidden" id="${formId}-id">
                <div class="row gy-3">
                    <div class="col-md-12">
                        <label class="form-label">Expense Name</label>
                        <input type="text" class="form-control" id="${formId}-title" required>
                    </div>
                    <div class="col-md-12">
                        <label class="form-label">Expense Category</label>
                        <select class="form-select ex-category-select" id="${formId}-category" required><option value="">Select category</option></select>
                    </div>
                    <div class="col-md-6">
                        <label class="form-label">Amount</label>
                        <input type="number" min="0" step="0.01" class="form-control" id="${formId}-amount" required>
                    </div>
                    <div class="col-md-6">
                        <label class="form-label">Date</label>
                        <input type="date" class="form-control" id="${formId}-date" required>
                    </div>
                    <div class="col-md-12">
                        <label class="form-label">Payment Method</label>
                        <select class="form-select" id="${formId}-method">
                            <option value="">Select method</option>
                            <option value="CASH">CASH</option>
                            <option value="UPI">UPI</option>
                            <option value="GPAY">GPAY</option>
                            <option value="PAYTM">PAYTM</option>
                            <option value="PHONEPE">PHONEPE</option>
                            <option value="CARD">CARD</option>
                            <option value="BANK_TRANSFER">BANK_TRANSFER</option>
                            <option value="CHEQUE">CHEQUE</option>
                            <option value="OTHER">OTHER</option>
                        </select>
                    </div>
                    <div class="col-md-6">
                        <label class="form-label">Vendor</label>
                        <select class="form-select ex-vendor-select" id="${formId}-vendor"><option value="">No vendor</option></select>
                    </div>
                    <div class="col-md-6">
                        <label class="form-label">Branch</label>
                        <select class="form-select ex-branch-select" id="${formId}-branch"><option value="">All branches</option></select>
                    </div>
                    <div class="col-md-12">
                        <label class="form-label">Description</label>
                        <textarea class="form-control" id="${formId}-description" rows="3"></textarea>
                    </div>
                    <div class="col-md-12">
                        <label class="form-label">Note</label>
                        <textarea class="form-control" id="${formId}-note" rows="2"></textarea>
                    </div>
                    <div class="col-md-12">
                        <button type="submit" class="btn btn-primary">${button}</button>
                    </div>
                </div>
            </form>
        `;
    }

    async function saveExpense(event) {
        event.preventDefault();
        if (!guardAuth()) return;
        const form = event.currentTarget;
        const id = document.getElementById(`${form.id}-id`).value;
        const isEdit = !!id;
        const payload = {
            salon_id: Number(salonId()),
            title: document.getElementById(`${form.id}-title`).value.trim(),
            category_definition_id: document.getElementById(`${form.id}-category`).value,
            amount: document.getElementById(`${form.id}-amount`).value,
            expense_date: document.getElementById(`${form.id}-date`).value,
            payment_method: document.getElementById(`${form.id}-method`).value,
            vendor_id: document.getElementById(`${form.id}-vendor`).value,
            branch_id: document.getElementById(`${form.id}-branch`).value,
            description: document.getElementById(`${form.id}-description`).value.trim(),
            note: document.getElementById(`${form.id}-note`).value.trim()
        };
        if (isEdit) payload.id = id;
        const endpoint = isEdit ? "update_expense.php" : "add_expense.php";
        try {
            const data = await apiJson(endpoint, { method: "POST", headers: authHeaders(true), body: JSON.stringify(payload) });
            alert(data.message || "Saved");
            bootstrap.Offcanvas.getInstance(document.getElementById(isEdit ? "editService" : "offcanvasRight"))?.hide();
            loadExpenses();
        } catch (err) {
            alert(err.message || "Something went wrong");
        }
    }

    function setExpenseForms() {
        const addBody = document.querySelector("#offcanvasRight .offcanvas-body");
        const editBody = document.querySelector("#editService .offcanvas-body");
        if (addBody) addBody.innerHTML = expenseForm("add-ex-form", "Add Expense", "Add Expense");
        if (editBody) editBody.innerHTML = expenseForm("edit-ex-form", "Edit Expense", "Save Expense");
        document.getElementById("add-ex-form")?.addEventListener("submit", saveExpense);
        document.getElementById("edit-ex-form")?.addEventListener("submit", saveExpense);
    }

    window.editExpense = function (id) {
        const item = expensesCache.find(e => e.real_id === id);
        if (!item) return;
        document.getElementById("edit-ex-form-id").value = item.real_id;
        document.getElementById("edit-ex-form-title").value = item.title || "";
        document.getElementById("edit-ex-form-amount").value = item.amount || 0;
        document.getElementById("edit-ex-form-date").value = item.expense_date || "";
        document.getElementById("edit-ex-form-method").value = item.payment_method || "";
        document.getElementById("edit-ex-form-description").value = item.description || "";
        document.getElementById("edit-ex-form-note").value = item.note || "";
        setTimeout(() => {
            const catSelect = document.getElementById("edit-ex-form-category");
            const vendorSelect = document.getElementById("edit-ex-form-vendor");
            const branchSelect = document.getElementById("edit-ex-form-branch");
            if (catSelect) catSelect.value = item.category_definition_id || "";
            if (vendorSelect) vendorSelect.value = item.vendor_id || "";
            if (branchSelect) branchSelect.value = item.branch_id || "";
        }, 200);
        new bootstrap.Offcanvas(document.getElementById("editService")).show();
    };

    window.deleteExpense = async function (id) {
        if (!confirm("Delete this expense?")) return;
        try {
            const data = await apiJson("delete_expense.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ id, salon_id: Number(salonId()) }) });
            alert(data.message || "Deleted");
            loadExpenses();
        } catch (err) {
            alert(err.message || "Something went wrong");
        }
    };

    function setupExpenseFilters() {
        document.getElementById("ex-filter-apply")?.addEventListener("click", function (e) { e.preventDefault(); loadExpenses(); });
        document.getElementById("ex-filter-reset")?.addEventListener("click", function (e) {
            e.preventDefault();
            document.getElementById("ex-filter-from").value = "";
            document.getElementById("ex-filter-to").value = "";
            document.getElementById("ex-filter-method").value = "";
            document.getElementById("ex-filter-category").value = "";
            document.getElementById("ex-filter-search").value = "";
            loadExpenses();
        });
        document.getElementById("ex-export-btn")?.addEventListener("click", function (e) {
            e.preventDefault();
            exportPaginatedTable("expenses", [
                { label: "Expense ID", value: "expense_code" },
                { label: "Name", value: "title" },
                { label: "Category", value: item => item.category_name || "" },
                { label: "Date", value: "expense_date" },
                { label: "Payment", value: item => item.payment_method || "" },
                { label: "Amount", value: "amount" },
                { label: "Branch", value: item => item.branch_name || "All branches" }
            ], "expenses.csv");
        });
    }

    // ==================================================================
    // CUSTOMERS (customer-list.html)
    // ==================================================================
    function customerRow(item) {
        const isActive = String(item.status).toLowerCase() === "1" || String(item.status).toLowerCase() === "active" || String(item.status).toLowerCase() === "true";
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.customer_code)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.name)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.phone || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.email || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.branch_name || "All branches")}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.membership?.membership_name || "None")}</span></div>
                <div class="nk-tb-col tb-col-md">${statusBadge(isActive ? "Active" : "Inactive")}</div>
                <div class="nk-tb-col nk-tb-col-tools text-end">
                    <button class="btn btn-sm btn-outline-primary" onclick='window.editCustomer(${item.real_id})'>Edit</button>
                    <a class="btn btn-sm btn-outline-info" href="${new URL("html/crm/view-customer.html", document.baseURI).href}?id=${item.real_id}">View</a>
                    <button class="btn btn-sm ${isActive ? "btn-outline-warning" : "btn-outline-success"}" onclick='window.toggleCustomerStatus(${item.real_id}, ${isActive ? 0 : 1})'>${isActive ? "Deactivate" : "Activate"}</button>
                </div>
            </div>
        `;
    }

    let customersCache = [];

    async function loadCustomers() {
        if (!guardAuth() || !guardSalon()) return;
        const status = document.getElementById("cust-filter-status")?.value || "";
        const search = document.getElementById("cust-filter-search")?.value.trim() || "";
        const params = new URLSearchParams();
        if (status) params.set("status", status);
        if (search) params.set("search", search);
        const query = params.toString();
        const scope = scopedSalonQuery("");
        const data = await apiJson("get_customers.php?" + scope + (query ? (scope ? "&" : "") + query : ""), { headers: authHeaders() });
        customersCache = data.data || [];
        renderPaginatedTable("customers", customersCache, customerRow, "No customers yet");

        const countLine = document.getElementById("cust-count-line");
        if (countLine) countLine.textContent = "You have total " + customersCache.length + " customer" + (customersCache.length === 1 ? "" : "s") + ".";

        const branchSelect = document.getElementById("cust-form-branch");
        if (branchSelect) {
            const branchesRes = await apiJson("get_branches.php?" + scopedSalonQuery(""), { headers: authHeaders() }).catch(() => ({ data: [] }));
            branchSelect.innerHTML = '<option value="">All branches</option>' + (branchesRes.data || []).map(b => `<option value="${b.real_id}">${escapeHtml(b.name)}</option>`).join("");
        }
        const membershipRes = await apiJson("get_memberships.php?" + scopedSalonQuery(""), { headers: authHeaders() }).catch(() => ({ data: [] }));
        const membershipPlans = (membershipRes.data || []).filter(m => Number(m.status) === 1);
        ["add-cust-form-membership", "edit-cust-form-membership"].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.innerHTML = '<option value="0">No membership</option>' + membershipPlans.map(m => `<option value="${m.id}">${escapeHtml(m.name)} — ${Number(m.weekday_discount || 0)}% / ${Number(m.weekend_discount || 0)}%</option>`).join("");
        });
    }

    function customerForm(formId, title, button) {
        return `
            <h5 class="title">${title}</h5>
            <form id="${formId}">
                <input type="hidden" id="${formId}-id">
                <div class="row gy-3">
                    <div class="col-md-12">
                        <label class="form-label">Customer Name</label>
                        <input type="text" class="form-control" id="${formId}-name" pattern="[A-Za-z ]+" title="Only English letters and spaces are allowed" required>
                    </div>
                    <div class="col-md-12">
                        <label class="form-label">Phone</label>
                        <input type="tel" class="form-control" id="${formId}-phone" pattern="[0-9]{10}" maxlength="10" title="Enter exactly 10 digits" required>
                    </div>
                    <div class="col-md-12">
                        <label class="form-label">Email</label>
                        <input type="email" class="form-control" id="${formId}-email">
                    </div>
                    <div class="col-md-12">
                        <label class="form-label">Branch</label>
                        <select class="form-select" id="cust-form-branch"><option value="">All branches</option></select>
                    </div>
                    <div class="col-md-12">
                        <label class="form-label">Membership</label>
                        <select class="form-select" id="${formId}-membership"><option value="0">No membership</option></select>
                        <div class="form-note text-soft mt-1">Assign an active membership to this customer. Its discount is used automatically on new jobs.</div>
                    </div>
                    <div class="col-md-12">
                        <button type="submit" class="btn btn-primary">${button}</button>
                    </div>
                </div>
            </form>
        `;
    }

    async function saveCustomer(event) {
        event.preventDefault();
        if (!guardAuth()) return;
        const form = event.currentTarget;
        const id = document.getElementById(`${form.id}-id`).value;
        const isEdit = !!id;

        const name = document.getElementById(`${form.id}-name`).value.trim();
        const phone = document.getElementById(`${form.id}-phone`).value.trim();
        const email = document.getElementById(`${form.id}-email`).value.trim();

        if (!/^[A-Za-z ]+$/.test(name)) {
            alert("Customer name can only contain English letters and spaces.");
            return;
        }
        if (!/^[0-9]{10}$/.test(phone)) {
            alert("Phone number must be exactly 10 digits.");
            return;
        }
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            alert("Enter a valid email address.");
            return;
        }

        const payload = {
            salon_id: Number(salonId()),
            name: name,
            phone: phone,
            email: email,
            branch_id: document.getElementById("cust-form-branch")?.value || ""
        };
        if (isEdit) payload.id = id;
        const endpoint = isEdit ? "update_customer.php" : "add_customer.php";
        try {
            const data = await apiJson(endpoint, { method: "POST", headers: authHeaders(true), body: JSON.stringify(payload) });
            alert(data.message || "Saved");
            bootstrap.Offcanvas.getInstance(document.getElementById(isEdit ? "editService" : "offcanvasRight"))?.hide();
            loadCustomers();
        } catch (err) {
            alert(err.message || "Something went wrong");
        }
    }

    function setCustomerForms() {
        const addBody = document.querySelector("#offcanvasRight .offcanvas-body");
        const editBody = document.querySelector("#editService .offcanvas-body");
        if (addBody) addBody.innerHTML = customerForm("add-cust-form", "Add Customer", "Add Customer");
        if (editBody) editBody.innerHTML = customerForm("edit-cust-form", "Edit Customer", "Save Customer");
        document.getElementById("add-cust-form")?.addEventListener("submit", saveCustomer);
        document.getElementById("edit-cust-form")?.addEventListener("submit", saveCustomer);
    }

    window.editCustomer = function (id) {
        const item = customersCache.find(c => c.real_id === id);
        if (!item) return;
        document.getElementById("edit-cust-form-id").value = item.real_id;
        document.getElementById("edit-cust-form-name").value = item.name || "";
        document.getElementById("edit-cust-form-phone").value = item.phone || "";
        document.getElementById("edit-cust-form-email").value = item.email || "";
        const membershipSelect = document.getElementById("edit-cust-form-membership");
        if (membershipSelect) membershipSelect.value = String(item.membership?.membership_id || 0);
        setTimeout(() => {
            const branchSelect = document.getElementById("cust-form-branch");
            if (branchSelect) branchSelect.value = item.branch_id || "";
        }, 200);
        new bootstrap.Offcanvas(document.getElementById("editService")).show();
    };

    window.toggleCustomerStatus = async function (id, newStatus) {
        try {
            const data = await apiJson("set_customer_status.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ id, status: newStatus, salon_id: Number(salonId()) }) });
            alert(data.message || "Updated");
            loadCustomers();
        } catch (err) {
            alert(err.message || "Something went wrong");
        }
    };

    function setupCustomerFilters() {
        document.getElementById("cust-filter-apply")?.addEventListener("click", function (e) { e.preventDefault(); loadCustomers(); });
        document.getElementById("cust-filter-reset")?.addEventListener("click", function (e) {
            e.preventDefault();
            document.getElementById("cust-filter-search").value = "";
            document.getElementById("cust-filter-status").value = "";
            loadCustomers();
        });
        document.getElementById("cust-export-btn")?.addEventListener("click", function (e) {
            e.preventDefault();
            exportPaginatedTable("customers", [
                { label: "Code", value: "customer_code" },
                { label: "Name", value: "name" },
                { label: "Phone", value: item => item.phone || "" },
                { label: "Email", value: item => item.email || "" },
                { label: "Branch", value: item => item.branch_name || "All branches" },
                { label: "Status", value: item => item.status ? "Active" : "Inactive" }
            ], "customers.csv");
        });
    }

    // ==================================================================
    // VIEW CUSTOMER DETAILS (view-customer.html)
    // ==================================================================
    function customerInvoiceRow(item) {
        const isPaid = item.payment_status === "PAID";
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.invoice_code)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.invoice_date)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${money(item.total_amount)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${money(item.paid_amount)}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="${Number(item.balance_amount) > 0 ? "text-danger" : ""}">${money(item.balance_amount)}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="badge ${isPaid ? "bg-success" : (item.payment_status === "PARTIAL" ? "bg-warning" : "bg-danger")}">${escapeHtml(item.payment_status)}</span></div>
                <div class="nk-tb-col nk-tb-col-tools text-end">
                    ${item.job_cart_id ? `<a class="btn btn-sm btn-outline-primary" href="${new URL("html/crm/view-invoice.html", document.baseURI).href}?job_cart_id=${item.job_cart_id}">View</a>` : ""}
                </div>
            </div>
        `;
    }

    async function loadCustomerDetailsPage() {
        if (!guardAuth() || !guardSalon()) return;

        const customerId = new URLSearchParams(location.search).get("id");
        const alertBox = document.getElementById("vc-alert");

        if (!customerId) {
            alertBox.textContent = "No customer selected.";
            alertBox.classList.remove("d-none");
            return;
        }

        try {
            const custData = await apiJson("get_customer.php?id=" + encodeURIComponent(customerId) + "&salon_id=" + encodeURIComponent(salonId()), { headers: authHeaders() });
            const cust = custData.data;

            document.getElementById("vc-name").textContent = cust.name;
            document.getElementById("vc-code").textContent = cust.customer_code;
            document.getElementById("vc-phone").textContent = cust.phone || "—";
            document.getElementById("vc-email").textContent = cust.email || "—";
            document.getElementById("vc-branch").textContent = cust.branch_name || "All branches";
            document.getElementById("vc-status").innerHTML = statusBadge(cust.status ? "Active" : "Inactive");

            let invoices = [];
            if (cust.phone) {
                const invData = await apiJson("get_invoices.php?salon_id=" + encodeURIComponent(salonId()) + "&search=" + encodeURIComponent(cust.phone), { headers: authHeaders() }).catch(() => ({ data: [] }));
                invoices = (invData.data || []).filter(inv => inv.customer_phone === cust.phone);
            }

            const list = document.getElementById("vc-invoice-list");
            const head = list.querySelector(".nk-tb-head");
            list.innerHTML = "";
            if (head) list.appendChild(head);
            list.insertAdjacentHTML("beforeend", invoices.length ? invoices.map(customerInvoiceRow).join("") : emptyRow("No invoices for this customer yet"));

            const totalBilled = invoices.reduce((sum, inv) => sum + Number(inv.total_amount), 0);
            const totalDue = invoices.reduce((sum, inv) => sum + Number(inv.balance_amount), 0);
            document.getElementById("vc-invoice-count").textContent = invoices.length;
            document.getElementById("vc-total-billed").textContent = money(totalBilled);
            document.getElementById("vc-total-due").textContent = money(totalDue);
        } catch (error) {
            alertBox.textContent = error.message || "Could not load this customer";
            alertBox.classList.remove("d-none");
        }
    }

    // ==================================================================
    // DASHBOARD (index.html)
    // ==================================================================
    async function loadActiveBranchOnDashboard() {
        const branchEl = document.getElementById("dash-active-branch");
        const nameEl = document.getElementById("dash-active-branch-name");
        if (!branchEl || !nameEl) return;

        const currentRole = currentUserRole();
        const branchScopedSuperAdmin =
            currentRole === "super_admin" &&
            localStorage.getItem("branch_scope") === "branch" &&
            !!branchId();

        // Super Admin has two distinct dashboard modes:
        // 1) explicit View All/global mode -> "All branches"
        // 2) branch selected from branch_select -> that branch's name
        // Never let the role alone force the global label.
        if (currentRole === "super_admin" && !branchScopedSuperAdmin) {
            nameEl.textContent = "All branches";
            branchEl.title = "Super admin global dashboard";
            return;
        }

        const selectedBranchId = branchId();
        if (!selectedBranchId) {
            nameEl.textContent = "Not selected";
            return;
        }

        try {
            const data = await apiJson("get_branches.php", { headers: authHeaders() });
            const branches = Array.isArray(data.data) ? data.data : [];
            const activeBranch = branches.find(function (branch) {
                return String(branch.real_id ?? branch.id) === String(selectedBranchId);
            });

            if (activeBranch && activeBranch.name) {
                nameEl.textContent = activeBranch.name;
                branchEl.title = "Currently active branch: " + activeBranch.name;
            } else {
                nameEl.textContent = "Not found";
            }
        } catch (error) {
            // Do not block the dashboard if the branch-name lookup fails.
            nameEl.textContent = "Unavailable";
        }
    }

    async function loadDashboard() {
        const currentRole = currentUserRole();
        if (!guardAuth()) return;

        const branchScopedSuperAdmin =
            currentRole === "super_admin" &&
            localStorage.getItem("branch_scope") === "branch" &&
            !!branchId();

        const globalSuperAdmin =
            currentRole === "super_admin" &&
            !branchScopedSuperAdmin &&
            new URLSearchParams(window.location.search).get("global") === "1";

        // A Super Admin who selected a branch is treated like any other
        // branch-scoped workspace. Global mode exists only through the
        // explicit View All flow (?global=1).
        if (currentRole === "super_admin" && !branchScopedSuperAdmin && !globalSuperAdmin) {
            location.href = new URL("branch_select.html", document.baseURI).href;
            return;
        }

        if (currentRole !== "super_admin" && !guardSalon()) return;

        const alertBox = document.getElementById("dash-alert");
        const loading = document.getElementById("dash-loading");
        const contentBox = document.getElementById("dash-content");

        const username = localStorage.getItem("username") || "there";
        const role = (localStorage.getItem("role") || "").replace(/_/g, " ");
        document.getElementById("dash-welcome").textContent = "Welcome, " + username;
        document.getElementById("dash-subtitle").textContent = (role ? role.charAt(0).toUpperCase() + role.slice(1) + " workspace" : "Workspace") + " · Live data";

        // Show the branch selected after OTP on the Dashboard.
        await loadActiveBranchOnDashboard();

        try {
            const endpoint =
                currentRole === "super_admin"
                    ? "get_dashboard_stats.php"
                    : "get_dashboard_stats.php?salon_id=" + encodeURIComponent(salonId());
            const data = await apiJson(endpoint, { headers: authHeaders() });
            const stats = data.data;

            const salonColumn = document.getElementById("dash-total-salons-column");
            const salonCount = document.getElementById("dash-total-salons");
            if (globalSuperAdmin) {
                if (salonColumn) salonColumn.style.display = "";
                if (salonCount) salonCount.textContent = stats.total_salons ?? 0;
            } else if (salonColumn) {
                // "Total Salons" is a global-only metric. A selected branch
                // must not display it as if the dashboard were global.
                salonColumn.style.display = "none";
            }

            document.getElementById("dash-branches").textContent = stats.branches;
            document.getElementById("dash-staff").textContent = stats.staff;
            document.getElementById("dash-customers").textContent = stats.customers;
            document.getElementById("dash-services").textContent = stats.services;
            document.getElementById("dash-appointments").textContent = stats.appointments;
            document.getElementById("dash-invoices").textContent = stats.invoices;
            document.getElementById("dash-payments").textContent = stats.payments;
            document.getElementById("dash-tickets").textContent = stats.support_tickets;
            document.getElementById("dash-today-bookings").textContent = stats.today_bookings;
            document.getElementById("dash-total-received").textContent = money(stats.total_received);
            document.getElementById("dash-invoice-balance").textContent = money(stats.invoice_balance);

            const body = document.getElementById("dash-upcoming-body");
            const rows = stats.upcoming_appointments || [];
            body.innerHTML = rows.length ? rows.map(a => `
                <tr>
                    <td>${escapeHtml(a.appointment_code || "")}</td>
                    <td>${escapeHtml(a.customer_name || "—")}</td>
                    <td>${escapeHtml(a.staff_name || "—")}</td>
                    <td>${escapeHtml(a.start_time || "")}</td>
                    <td>${statusBadge(a.status)}</td>
                </tr>
            `).join("") : `<tr><td colspan="5" class="text-center text-soft py-4">No upcoming appointments.</td></tr>`;

            loading.classList.add("d-none");
            contentBox.classList.remove("d-none");
        } catch (error) {
            loading.classList.add("d-none");
            alertBox.textContent = error.message || "Could not load the dashboard";
            alertBox.classList.remove("d-none");
        }
    }

    function setupDashboard() {
    }

    // ==================================================================
    // PACKAGE CATEGORIES (package-category.html)
    // ==================================================================
    function packageCategoryRow(item) {
        const isActive = String(item.status).toLowerCase() === "1" || String(item.status).toLowerCase() === "active" || String(item.status).toLowerCase() === "true";
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.name)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.package_count || 0)}</span></div>
                <div class="nk-tb-col tb-col-md">${statusBadge(isActive ? "Active" : "Inactive")}</div>
                <div class="nk-tb-col nk-tb-col-tools text-end">
                    <button class="btn btn-sm btn-outline-primary" onclick='window.editPackageCategory(${item.real_id}, ${JSON.stringify(item.name)})'>Edit</button>
                    <button class="btn btn-sm ${isActive ? "btn-outline-warning" : "btn-outline-success"}" onclick='window.togglePackageCategoryStatus(${item.real_id}, ${isActive ? 0 : 1})'>${isActive ? "Deactivate" : "Activate"}</button>
                    <button class="btn btn-sm btn-outline-danger" onclick='window.deletePackageCategory(${item.real_id})'>Delete</button>
                </div>
            </div>
        `;
    }

    async function loadPackageCategories() {
        if (!guardAuth() || !guardSalon()) return;
        const status = document.getElementById("pc-filter-status")?.value || "";
        const search = document.getElementById("pc-filter-search")?.value.trim() || "";
        const params = new URLSearchParams();
        if (status) params.set("status", status);
        if (search) params.set("search", search);
        const query = params.toString();
        const data = await apiJson("get_package_categories.php?salon_id=" + encodeURIComponent(salonId()) + (query ? "&" + query : ""), { headers: authHeaders() });
        renderPaginatedTable("package-categories", data.data || [], packageCategoryRow, "No package categories yet");
    }

    function packageCategoryForm(formId, title, button) {
        return `
            <h5 class="title">${title}</h5>
            <form id="${formId}">
                <input type="hidden" id="${formId}-id">
                <div class="row gy-3">
                    <div class="col-md-12">
                        <label class="form-label">Category Name</label>
                        <input type="text" class="form-control" id="${formId}-name" required>
                    </div>
                    <div class="col-md-12">
                        <button type="submit" class="btn btn-primary">${button}</button>
                    </div>
                </div>
            </form>
        `;
    }

    async function savePackageCategory(event) {
        event.preventDefault();
        if (!guardAuth()) return;
        const form = event.currentTarget;
        const id = document.getElementById(`${form.id}-id`).value;
        const isEdit = !!id;
        const payload = {
            salon_id: Number(salonId()),
            name: document.getElementById(`${form.id}-name`).value.trim()
        };
        if (isEdit) payload.id = id;
        const endpoint = isEdit ? "update_package_category.php" : "add_package_category.php";
        try {
            const data = await apiJson(endpoint, { method: "POST", headers: authHeaders(true), body: JSON.stringify(payload) });
            alert(data.message || "Saved");
            bootstrap.Offcanvas.getInstance(document.getElementById(isEdit ? "editService" : "offcanvasRight"))?.hide();
            loadPackageCategories();
        } catch (err) {
            alert(err.message || "Something went wrong");
        }
    }

    function setPackageCategoryForms() {
        const addBody = document.querySelector("#offcanvasRight .offcanvas-body");
        const editBody = document.querySelector("#editService .offcanvas-body");
        if (addBody) addBody.innerHTML = packageCategoryForm("add-pc-form", "Add Package Category", "Add Category");
        if (editBody) editBody.innerHTML = packageCategoryForm("edit-pc-form", "Edit Package Category", "Save Category");
        document.getElementById("add-pc-form")?.addEventListener("submit", savePackageCategory);
        document.getElementById("edit-pc-form")?.addEventListener("submit", savePackageCategory);
    }

    window.editPackageCategory = function (id, name) {
        document.getElementById("edit-pc-form-id").value = id;
        document.getElementById("edit-pc-form-name").value = name;
        new bootstrap.Offcanvas(document.getElementById("editService")).show();
    };

    window.togglePackageCategoryStatus = async function (id, newStatus) {
        try {
            const data = await apiJson("set_package_category_status.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ id, status: newStatus }) });
            alert(data.message || "Updated");
            loadPackageCategories();
        } catch (err) {
            alert(err.message || "Something went wrong");
        }
    };

    window.deletePackageCategory = async function (id) {
        if (!confirm("Delete this package category?")) return;
        try {
            const data = await apiJson("delete_package_category.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ id }) });
            alert(data.message || "Deleted");
            loadPackageCategories();
        } catch (err) {
            alert(err.message || "Something went wrong");
        }
    };

    function setupPackageCategoryFilters() {
        document.getElementById("pc-filter-apply")?.addEventListener("click", function (e) { e.preventDefault(); loadPackageCategories(); });
        document.getElementById("pc-filter-reset")?.addEventListener("click", function (e) {
            e.preventDefault();
            document.getElementById("pc-filter-search").value = "";
            document.getElementById("pc-filter-status").value = "";
            loadPackageCategories();
        });
    }

    function vendorRow(item) {
        const encoded = encodeData(item);
        const statusText = item.status ? "Active" : "Inactive";
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.name)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.contact_person || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.phone || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.payment_terms || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="tb-amount">${escapeHtml(item.products_count || 0)}</span></div>
                <div class="nk-tb-col tb-col-md">${statusBadge(statusText)}</div>
                <div class="nk-tb-col nk-tb-col-tools text-end">
                    <ul class="nk-tb-actions gx-1">
                        <li>
                            <button type="button" class="btn btn-icon btn-trigger" title="View details" onclick='window.viewVendor("${encoded}")'>
                                <em class="icon ni ni-eye"></em>
                            </button>
                        </li>
                        <li>
                            <button type="button" class="btn btn-sm ${item.status ? "btn-outline-warning" : "btn-outline-success"}" onclick='window.toggleVendorStatus(${item.real_id}, ${item.status ? 0 : 1})'>
                                ${item.status ? "Deactivate" : "Activate"}
                            </button>
                        </li>
                        <li>${actions(`window.editVendor("${encoded}")`, `window.deleteVendor(${item.real_id}, "${escapeHtml(item.name).replace(/"/g, "&quot;")}")`)}</li>
                    </ul>
                </div>
            </div>
        `;
    }

    function setVendorForms() {
        const addBody = document.querySelector("#offcanvasRight .offcanvas-body");
        const editBody = document.querySelector("#editService .offcanvas-body");

        if (addBody) addBody.innerHTML = vendorForm("add-vendor-form", "Add Vendor", "Add Vendor");
        if (editBody) editBody.innerHTML = vendorForm("edit-vendor-form", "Edit Vendor", "Update Vendor", true);

        document.getElementById("add-vendor-form")?.addEventListener("submit", saveVendor);
        document.getElementById("edit-vendor-form")?.addEventListener("submit", saveVendor);
    }

    function vendorForm(formId, title, button, hasId) {
        return `
            <h5 class="offcanvas-title col-md-12">${title}</h5>
            <form id="${formId}" class="mt-2">
                ${hasId ? '<input type="hidden" id="vendor-id">' : ""}
                <div class="row g-gs">
                    <div class="col-md-12">
                        <label class="form-label" for="${formId}-name">Vendor Name</label>
                        <input type="text" class="form-control" id="${formId}-name" required>
                    </div>
                    <div class="col-md-6">
                        <label class="form-label" for="${formId}-contact">Contact Person</label>
                        <input type="text" class="form-control" id="${formId}-contact">
                    </div>
                    <div class="col-md-6">
                        <label class="form-label" for="${formId}-phone">Phone</label>
                        <input type="text" class="form-control" id="${formId}-phone">
                    </div>
                    <div class="col-md-6">
                        <label class="form-label" for="${formId}-email">Email</label>
                        <input type="email" class="form-control" id="${formId}-email">
                    </div>
                    <div class="col-md-6">
                        <label class="form-label" for="${formId}-gst">GST</label>
                        <input type="text" class="form-control" id="${formId}-gst">
                    </div>
                    <div class="col-md-6">
                        <label class="form-label" for="${formId}-terms">Payment Terms</label>
                        <input type="text" class="form-control" id="${formId}-terms" placeholder="e.g. Net 30">
                    </div>
                    <div class="col-md-12">
                        <label class="form-label" for="${formId}-address">Address</label>
                        <textarea class="form-control" id="${formId}-address" rows="2"></textarea>
                    </div>
                    <div class="col-md-12">
                        <div class="custom-control custom-checkbox">
                            <input type="checkbox" class="custom-control-input" id="${formId}-status" checked>
                            <label class="custom-control-label" for="${formId}-status">&nbsp;Active</label>
                        </div>
                    </div>
                    <div class="col-12">
                        <button type="submit" class="btn btn-primary">${button}</button>
                    </div>
                </div>
            </form>
        `;
    }

    function vendorFilterParams() {
        const status = document.getElementById("vendor-filter-status")?.value || "";
        const search = document.getElementById("vendor-filter-search")?.value.trim() || "";

        const params = new URLSearchParams();
        if (status) params.set("status", status);
        if (search) params.set("search", search);
        return params;
    }

    async function loadVendors() {
        if (!guardAuth() || !guardSalon()) return;

        const query = vendorFilterParams().toString();
        const endpoint = "get_vendors.php?salon_id=" + encodeURIComponent(salonId()) + (query ? "&" + query : "");

        const data = await apiJson(endpoint, { headers: authHeaders() }).catch(error => {
            setTableRows("", error.message || "No vendors found");
            return { data: [] };
        });
        renderPaginatedTable("vendors", data.data || [], vendorRow, "No vendors found");
    }

    let vendorFilterDebounce = null;
    function scheduleVendorFilter() {
        clearTimeout(vendorFilterDebounce);
        vendorFilterDebounce = setTimeout(loadVendors, 400);
    }

    function setupVendorFilters() {
        const searchInput = document.getElementById("vendor-filter-search");
        if (searchInput) {
            searchInput.addEventListener("input", scheduleVendorFilter);
            searchInput.addEventListener("keydown", function (e) {
                if (e.key === "Enter") {
                    e.preventDefault();
                    clearTimeout(vendorFilterDebounce);
                    loadVendors();
                }
            });
        }

        const statusSelect = document.getElementById("vendor-filter-status");
        if (statusSelect) statusSelect.addEventListener("change", loadVendors);

        const filterBtn = document.getElementById("vendor-filter-apply");
        if (filterBtn) filterBtn.addEventListener("click", function (e) {
            e.preventDefault();
            clearTimeout(vendorFilterDebounce);
            loadVendors();
        });

        const resetBtn = document.getElementById("vendor-filter-reset");
        if (resetBtn) resetBtn.addEventListener("click", function (e) {
            e.preventDefault();
            if (searchInput) searchInput.value = "";
            if (statusSelect) statusSelect.value = "";
            clearTimeout(vendorFilterDebounce);
            loadVendors();
        });

        const toolbarResetBtn = document.getElementById("vendor-reset-search");
        if (toolbarResetBtn) toolbarResetBtn.addEventListener("click", function () {
            if (searchInput) searchInput.value = "";
            if (statusSelect) statusSelect.value = "";
            clearTimeout(vendorFilterDebounce);
            loadVendors();
        });

        const exportBtn = document.getElementById("vendor-export-btn");
        if (exportBtn) exportBtn.addEventListener("click", function (e) {
            e.preventDefault();
            exportPaginatedTable("vendors", [
                { label: "Name", value: "name" },
                { label: "Contact Person", value: item => item.contact_person || "" },
                { label: "Phone", value: item => item.phone || "" },
                { label: "Payment Terms", value: item => item.payment_terms || "" },
                { label: "Products", value: item => item.products_count || 0 },
                { label: "Status", value: item => item.status ? "Active" : "Inactive" }
            ], "vendors.csv");
        });

        const downloadBtn = document.getElementById("vendor-download-excel");
        if (downloadBtn) downloadBtn.addEventListener("click", function (e) {
            e.preventDefault();
            const items = (paginationState["vendors"] && paginationState["vendors"].items) || [];
            const headers = ["Name", "Contact Person", "Phone", "Payment Terms", "Products", "Status"];
            const rows = items.map(v => [v.name, v.contact_person || "", v.phone || "", v.payment_terms || "", v.products_count || 0, v.status ? "Active" : "Inactive"]);
            exportRowsAsExcelFile("vendors.xls", headers, rows);
        });
    }

    async function saveVendor(event) {
        event.preventDefault();
        if (!guardAuth() || !guardSalon()) return;

        const form = event.currentTarget;
        const isEdit = form.id === "edit-vendor-form";
        const id = document.getElementById("vendor-id")?.value || "";

        const payload = {
            salon_id: Number(salonId()),
            name: document.getElementById(`${form.id}-name`).value.trim(),
            contact_person: document.getElementById(`${form.id}-contact`).value.trim(),
            phone: document.getElementById(`${form.id}-phone`).value.trim(),
            email: document.getElementById(`${form.id}-email`).value.trim(),
            gst: document.getElementById(`${form.id}-gst`).value.trim(),
            payment_terms: document.getElementById(`${form.id}-terms`).value.trim(),
            address: document.getElementById(`${form.id}-address`).value.trim(),
            status: document.getElementById(`${form.id}-status`).checked ? 1 : 0
        };
        if (isEdit) payload.id = id;

        if (isEdit && !id) { alert("Vendor ID missing"); return; }
        if (!payload.name) { alert("Vendor name is required"); return; }

        const endpoint = isEdit ? "update_vendor.php" : "add_vendor.php";
        const data = await apiJson(endpoint, { method: "POST", headers: authHeaders(true), body: JSON.stringify(payload) });

        alert(data.message || "Saved");
        closeOffcanvas(isEdit ? "editService" : "offcanvasRight");
        form.reset();
        loadVendors();
    }

    window.editVendor = function (encoded) {
        const item = JSON.parse(decodeURIComponent(encoded));
        const form = document.getElementById("edit-vendor-form");
        if (!form) return;

        document.getElementById("vendor-id").value = item.real_id;
        document.getElementById("edit-vendor-form-name").value = item.name || "";
        document.getElementById("edit-vendor-form-contact").value = item.contact_person || "";
        document.getElementById("edit-vendor-form-phone").value = item.phone || "";
        document.getElementById("edit-vendor-form-email").value = item.email || "";
        document.getElementById("edit-vendor-form-gst").value = item.gst || "";
        document.getElementById("edit-vendor-form-terms").value = item.payment_terms || "";
        document.getElementById("edit-vendor-form-address").value = item.address || "";
        document.getElementById("edit-vendor-form-status").checked = !!item.status;
        new bootstrap.Offcanvas(document.getElementById("editService")).show();
    };

    window.viewVendor = function (encoded) {
        const item = JSON.parse(decodeURIComponent(encoded));
        showDetailsModal("Vendor details", {
            id: item.id,
            name: item.name,
            contact_person: item.contact_person,
            email: item.email,
            phone: item.phone,
            gst: item.gst,
            payment_terms: item.payment_terms,
            address: item.address,
            products_count: item.products_count || 0,
            purchases_count: item.purchases_count || 0,
            payments_count: item.payments_count || 0,
            status: !!item.status,
            created_at: item.created_at
        });
    };

    window.toggleVendorStatus = async function (id, newStatus) {
        if (!confirm(newStatus ? "Activate this vendor?" : "Deactivate this vendor?")) return;
        const data = await apiJson("set_vendor_status.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ id, status: newStatus }) });
        alert(data.message || "Updated");
        loadVendors();
    };

    window.deleteVendor = async function (id, name) {
        if (!confirm(`Delete ${name || "this vendor"}?`)) return;
        try {
            const data = await apiJson("delete_vendor.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ id }) });
            alert(data.message || "Vendor deleted");
            loadVendors();
        } catch (err) {
            // apiJson already surfaced the error via alert(); nothing else to do.
        }
    };

    // ==================================================================
    // VENDOR PAYMENTS (vendor-payments.html)
    // ==================================================================
    function vendorPaymentRow(item) {
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.purchase_code || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.vendor_name || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="tb-amount">₹${escapeHtml(item.amount)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.payment_method)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.payment_date)}</span></div>
            </div>
        `;
    }

    function setVendorPaymentForms() {
        const addBody = document.querySelector("#offcanvasRight .offcanvas-body");
        if (addBody) addBody.innerHTML = vendorPaymentForm();
        document.getElementById("add-vendor-payment-form")?.addEventListener("submit", saveVendorPayment);
        document.getElementById("vp-vendor")?.addEventListener("change", onVendorPaymentVendorChange);
        document.getElementById("vp-purchase")?.addEventListener("change", onVendorPaymentPurchaseChange);
    }

    function vendorPaymentForm() {
        return `
            <h5 class="offcanvas-title col-md-12">Record Vendor Payment</h5>
            <form id="add-vendor-payment-form" class="mt-2">
                <div class="row g-gs">
                    <div class="col-md-12">
                        <label class="form-label">Vendor</label>
                        <select class="form-select" id="vp-vendor" required><option value="">Select vendor</option></select>
                    </div>
                    <div class="col-md-12">
                        <label class="form-label">Unpaid Purchase</label>
                        <select class="form-select" id="vp-purchase" required><option value="">Select vendor first</option></select>
                    </div>
                    <div class="col-md-6">
                        <label class="form-label">Balance Due</label>
                        <input type="text" class="form-control" id="vp-balance" value="₹0.00" disabled>
                    </div>
                    <div class="col-md-6">
                        <label class="form-label">Amount to Pay</label>
                        <input type="number" min="0.01" step="0.01" class="form-control" id="vp-amount" required>
                    </div>
                    <div class="col-md-6">
                        <label class="form-label">Method</label>
                        <select class="form-select" id="vp-method">
                            <option value="CASH">CASH</option><option value="UPI">UPI</option>
                            <option value="GPAY">GPAY</option><option value="PAYTM">PAYTM</option>
                            <option value="PHONEPE">PHONEPE</option>
                            <option value="BANK_TRANSFER">BANK_TRANSFER</option><option value="CHEQUE">CHEQUE</option>
                            <option value="CARD">CARD</option><option value="OTHER">OTHER</option>
                        </select>
                    </div>
                    <div class="col-md-6">
                        <label class="form-label">Reference No.</label>
                        <input type="text" class="form-control" id="vp-reference">
                    </div>
                    <div class="col-md-12">
                        <label class="form-label">Note</label>
                        <textarea class="form-control" id="vp-note" rows="2"></textarea>
                    </div>
                    <div class="col-12">
                        <button type="submit" class="btn btn-primary">Record Payment</button>
                    </div>
                </div>
            </form>
        `;
    }

    let vpUnpaidPurchases = [];

    async function onVendorPaymentVendorChange(e) {
        const vendorId = e.target.value;
        const purchaseSelect = document.getElementById("vp-purchase");
        purchaseSelect.innerHTML = '<option value="">Loading...</option>';
        document.getElementById("vp-balance").value = "₹0.00";

        if (!vendorId) {
            purchaseSelect.innerHTML = '<option value="">Select vendor first</option>';
            return;
        }

        const data = await apiJson("get_product_purchases.php?salon_id=" + encodeURIComponent(salonId()) + "&vendor_id=" + encodeURIComponent(vendorId), { headers: authHeaders() }).catch(() => ({ data: [] }));
        vpUnpaidPurchases = (data.data || []).filter(p => Number(p.balance_amount) > 0);

        purchaseSelect.innerHTML = vpUnpaidPurchases.length
            ? '<option value="">Select purchase</option>' + vpUnpaidPurchases.map(p => `<option value="${p.real_id}">${escapeHtml(p.purchase_code)} — Balance ₹${escapeHtml(p.balance_amount)}</option>`).join("")
            : '<option value="">No unpaid purchases for this vendor</option>';
    }

    function onVendorPaymentPurchaseChange(e) {
        const purchase = vpUnpaidPurchases.find(p => String(p.real_id) === String(e.target.value));
        document.getElementById("vp-balance").value = purchase ? "₹" + Number(purchase.balance_amount).toFixed(2) : "₹0.00";
        if (purchase) document.getElementById("vp-amount").max = purchase.balance_amount;
    }

    function vendorPaymentFilterParams() {
        const vendorId = document.getElementById("vendor-payment-filter-vendor")?.value || "";
        const method = document.getElementById("vendor-payment-filter-method")?.value || "";
        const search = document.getElementById("vendor-payment-filter-search")?.value.trim() || "";

        const params = new URLSearchParams();
        if (vendorId) params.set("vendor_id", vendorId);
        if (method) params.set("method", method);
        if (search) params.set("search", search);
        return params;
    }

    async function loadVendorPayments() {
        if (!guardAuth() || !guardSalon()) return;

        const query = vendorPaymentFilterParams().toString();
        const endpoint = "get_vendor_payments.php?salon_id=" + encodeURIComponent(salonId()) + (query ? "&" + query : "");

        const data = await apiJson(endpoint, { headers: authHeaders() }).catch(error => {
            setTableRows("", error.message || "No vendor payments found");
            return { data: [] };
        });
        const items = data.data || [];
        renderPaginatedTable("vendor-payments", items, vendorPaymentRow, "No vendor payments found");

        const vendorSelect = document.getElementById("vp-vendor");
        if (vendorSelect) {
            const vendorsRes = await apiJson("get_vendors.php?salon_id=" + encodeURIComponent(salonId()) + "&status=1", { headers: authHeaders() }).catch(() => ({ data: [] }));
            vendorSelect.innerHTML = '<option value="">Select vendor</option>' + (vendorsRes.data || []).map(v => `<option value="${v.real_id}">${escapeHtml(v.name)}</option>`).join("");
        }

        const filterVendorSelect = document.getElementById("vendor-payment-filter-vendor");
        if (filterVendorSelect && !filterVendorSelect.dataset.loaded) {
            const vendorsRes = await apiJson("get_vendors.php?salon_id=" + encodeURIComponent(salonId()), { headers: authHeaders() }).catch(() => ({ data: [] }));
            const currentValue = filterVendorSelect.value;
            filterVendorSelect.innerHTML = '<option value="">All vendors</option>' + (vendorsRes.data || []).map(v => `<option value="${v.real_id}">${escapeHtml(v.name)}</option>`).join("");
            filterVendorSelect.value = currentValue;
            filterVendorSelect.dataset.loaded = "1";
        }
    }

    let vendorPaymentFilterDebounce = null;
    function scheduleVendorPaymentFilter() {
        clearTimeout(vendorPaymentFilterDebounce);
        vendorPaymentFilterDebounce = setTimeout(loadVendorPayments, 400);
    }

    function setupVendorPaymentFilters() {
        const searchInput = document.getElementById("vendor-payment-filter-search");
        if (searchInput) {
            searchInput.addEventListener("input", scheduleVendorPaymentFilter);
            searchInput.addEventListener("keydown", function (e) {
                if (e.key === "Enter") {
                    e.preventDefault();
                    clearTimeout(vendorPaymentFilterDebounce);
                    loadVendorPayments();
                }
            });
        }

        const vendorSelect = document.getElementById("vendor-payment-filter-vendor");
        if (vendorSelect) vendorSelect.addEventListener("change", loadVendorPayments);

        const methodSelect = document.getElementById("vendor-payment-filter-method");
        if (methodSelect) methodSelect.addEventListener("change", loadVendorPayments);

        const filterBtn = document.getElementById("vendor-payment-filter-apply");
        if (filterBtn) filterBtn.addEventListener("click", function (e) {
            e.preventDefault();
            clearTimeout(vendorPaymentFilterDebounce);
            loadVendorPayments();
        });

        const resetBtn = document.getElementById("vendor-payment-filter-reset");
        if (resetBtn) resetBtn.addEventListener("click", function (e) {
            e.preventDefault();
            if (searchInput) searchInput.value = "";
            if (vendorSelect) vendorSelect.value = "";
            if (methodSelect) methodSelect.value = "";
            clearTimeout(vendorPaymentFilterDebounce);
            loadVendorPayments();
        });

        const toolbarResetBtn = document.getElementById("vendor-payment-reset-search");
        if (toolbarResetBtn) toolbarResetBtn.addEventListener("click", function () {
            if (searchInput) searchInput.value = "";
            if (vendorSelect) vendorSelect.value = "";
            if (methodSelect) methodSelect.value = "";
            clearTimeout(vendorPaymentFilterDebounce);
            loadVendorPayments();
        });

        const exportBtn = document.getElementById("vendor-payment-export-btn");
        if (exportBtn) exportBtn.addEventListener("click", function (e) {
            e.preventDefault();
            exportPaginatedTable("vendor-payments", [
                { label: "Purchase Code", value: item => item.purchase_code || "" },
                { label: "Vendor", value: item => item.vendor_name || "" },
                { label: "Amount", value: "amount" },
                { label: "Method", value: "payment_method" },
                { label: "Date", value: "payment_date" }
            ], "vendor_payments.csv");
        });

        const downloadBtn = document.getElementById("vendor-payment-download-excel");
        if (downloadBtn) downloadBtn.addEventListener("click", function (e) {
            e.preventDefault();
            const items = (paginationState["vendor-payments"] && paginationState["vendor-payments"].items) || [];
            const headers = ["Purchase Code", "Vendor", "Amount", "Method", "Date"];
            const rows = items.map(p => [p.purchase_code || "", p.vendor_name || "", p.amount, p.payment_method, p.payment_date]);
            exportRowsAsExcelFile("vendor_payments.xls", headers, rows);
        });
    }

    async function saveVendorPayment(event) {
        event.preventDefault();
        if (!guardAuth() || !guardSalon()) return;

        const vendorId = document.getElementById("vp-vendor").value;
        const purchaseId = document.getElementById("vp-purchase").value;
        const amount = document.getElementById("vp-amount").value;

        if (!vendorId) { alert("Select a vendor"); return; }
        if (!purchaseId) { alert("Select an unpaid purchase"); return; }
        if (!amount || Number(amount) <= 0) { alert("Enter a valid amount"); return; }

        const payload = {
            salon_id: Number(salonId()),
            vendor_id: Number(vendorId),
            purchase_id: Number(purchaseId),
            amount: Number(amount),
            payment_method: document.getElementById("vp-method").value,
            reference_no: document.getElementById("vp-reference").value || null,
            note: document.getElementById("vp-note").value || null
        };

        const data = await apiJson("add_vendor_payment.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify(payload) });

        alert(data.message || "Payment recorded");
        closeOffcanvas("offcanvasRight");
        document.getElementById("add-vendor-payment-form").reset();
        loadVendorPayments();
    }

    // ==================================================================
    // STOCK MOVEMENTS (stock-movements.html)
    // ==================================================================
    function stockMovementRow(item) {
        const qty = Number(item.quantity);
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span>${escapeHtml(item.created_at)}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="tb-lead">${escapeHtml(item.product_name || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="badge bg-outline-primary">${escapeHtml(item.type)}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="${qty < 0 ? "text-danger" : "text-success"}">${qty > 0 ? "+" : ""}${escapeHtml(item.quantity)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.stock_before)} &rarr; ${escapeHtml(item.stock_after)}</span></div>
                <div class="nk-tb-col"><span>${escapeHtml(item.reason || "—")}</span></div>
            </div>
        `;
    }

    function setStockMovementForms() {
        const addBody = document.querySelector("#offcanvasRight .offcanvas-body");
        if (addBody) addBody.innerHTML = stockMovementForm();
        document.getElementById("add-stock-movement-form")?.addEventListener("submit", saveStockMovement);
    }

    function stockMovementForm() {
        return `
            <h5 class="offcanvas-title col-md-12">Adjust Stock</h5>
            <form id="add-stock-movement-form" class="mt-2">
                <div class="row g-gs">
                    <div class="col-md-12">
                        <label class="form-label">Product</label>
                        <select class="form-select" id="sm-product" required><option value="">Select product</option></select>
                    </div>
                    <div class="col-md-6">
                        <label class="form-label">Type</label>
                        <select class="form-select" id="sm-type">
                            <option value="STOCK_IN">STOCK_IN</option>
                            <option value="STOCK_OUT">STOCK_OUT</option>
                            <option value="USED_IN_SERVICE">USED_IN_SERVICE</option>
                            <option value="DAMAGED">DAMAGED</option>
                            <option value="RETURNED">RETURNED</option>
                            <option value="ADJUSTMENT">ADJUSTMENT (+/-)</option>
                        </select>
                    </div>
                    <div class="col-md-6">
                        <label class="form-label">Quantity</label>
                        <input type="number" step="0.01" class="form-control" id="sm-quantity" required>
                    </div>
                    <div class="col-md-12">
                        <label class="form-label">Reason</label>
                        <input type="text" class="form-control" id="sm-reason" required>
                    </div>
                    <div class="col-md-12">
                        <label class="form-label">Note</label>
                        <textarea class="form-control" id="sm-note" rows="2"></textarea>
                    </div>
                    <div class="col-12">
                        <button type="submit" class="btn btn-primary">Save Movement</button>
                    </div>
                </div>
            </form>
        `;
    }

    function stockMovementFilterParams() {
        const productId = document.getElementById("sm-filter-product")?.value || "";
        const type = document.getElementById("sm-filter-type")?.value || "";
        const from = document.getElementById("sm-filter-from")?.value || "";
        const to = document.getElementById("sm-filter-to")?.value || "";

        const params = new URLSearchParams();
        if (productId) params.set("product_id", productId);
        if (type) params.set("type", type);
        if (from) params.set("from", from);
        if (to) params.set("to", to);
        return params;
    }

    async function loadStockMovements() {
        if (!guardAuth() || !guardSalon()) return;

        const query = stockMovementFilterParams().toString();
        const endpoint = "get_stock_movements.php?salon_id=" + encodeURIComponent(salonId()) + (query ? "&" + query : "");

        const data = await apiJson(endpoint, { headers: authHeaders() }).catch(error => {
            renderPaginatedTable("stock-movements", [], stockMovementRow, error.message || "No stock movements found");
            return { data: [] };
        });
        renderPaginatedTable("stock-movements", data.data || [], stockMovementRow, "No stock movements found");

        const productsRes = await apiJson("get_products.php?salon_id=" + encodeURIComponent(salonId()) + "&status=1", { headers: authHeaders() }).catch(() => ({ data: [] }));
        const products = productsRes.data || [];

        const formSelect = document.getElementById("sm-product");
        if (formSelect) {
            formSelect.innerHTML = '<option value="">Select product</option>' +
                products.map(p => `<option value="${p.real_id}">${escapeHtml(p.name)} (${p.current_stock} ${escapeHtml(p.unit)})</option>`).join("");
        }

        const filterSelect = document.getElementById("sm-filter-product");
        if (filterSelect && !filterSelect.dataset.loaded) {
            const currentValue = filterSelect.value;
            filterSelect.innerHTML = '<option value="">All products</option>' +
                products.map(p => `<option value="${p.real_id}">${escapeHtml(p.name)}</option>`).join("");
            filterSelect.value = currentValue;
            filterSelect.dataset.loaded = "1";
        }
    }

    function setupStockMovementFilters() {
        document.getElementById("sm-filter-apply")?.addEventListener("click", function (e) {
            e.preventDefault();
            loadStockMovements();
        });
        document.getElementById("sm-filter-product")?.addEventListener("change", loadStockMovements);
        document.getElementById("sm-filter-type")?.addEventListener("change", loadStockMovements);
    }

    // ------------------------------------------------------------------
    // LOW STOCK TAB (on stock-movements.html) - self-contained renderer,
    // does not use the shared tableList()/renderPaginatedTable() helpers
    // since this page has TWO tables (movements + low stock) and those
    // helpers only ever target the first ".nk-tb-list.nk-tb-ulist" on
    // the page.
    // ------------------------------------------------------------------
    function lowStockTabRow(item) {
        const stock = Number(item.current_stock);
        const alert = Number(item.low_stock_alert);
        const isLow = stock <= 0 || (alert > 0 && stock <= alert);
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.name)}</span>${stock <= 0 ? ' <span class="badge bg-danger">Out of stock</span>' : ""}</div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.brand_name || "Generic")}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.branch_name || "All branches")}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="${isLow ? "text-danger" : ""}">${escapeHtml(item.current_stock)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.low_stock_alert)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.unit)}</span></div>
            </div>
        `;
    }

    async function loadLowStockTab() {
        if (!guardAuth() || !guardSalon()) return;

        const list = document.getElementById("sm-low-stock-list");
        const badge = document.getElementById("sm-low-stock-badge");
        if (!list) return;

        const data = await apiJson("get_products.php?salon_id=" + encodeURIComponent(salonId()), { headers: authHeaders() }).catch(() => ({ data: [] }));
        const items = (data.data || []).filter(p => {
            const stock = Number(p.current_stock);
            const alert = Number(p.low_stock_alert);
            // Out of stock always counts as low stock, even if no alert threshold was set.
            if (stock <= 0) return true;
            return alert > 0 && stock <= alert;
        });

        const head = list.querySelector(".nk-tb-head");
        list.innerHTML = "";
        if (head) list.appendChild(head);
        list.insertAdjacentHTML("beforeend", items.length ? items.map(lowStockTabRow).join("") : emptyRow("No low-stock products. Nicely stocked."));

        if (badge) badge.textContent = items.length;
    }

    async function saveStockMovement(event) {
        event.preventDefault();
        if (!guardAuth() || !guardSalon()) return;

        const payload = {
            salon_id: Number(salonId()),
            product_id: Number(document.getElementById("sm-product").value),
            type: document.getElementById("sm-type").value,
            quantity: Number(document.getElementById("sm-quantity").value),
            reason: document.getElementById("sm-reason").value.trim(),
            note: document.getElementById("sm-note").value || null
        };

        if (!payload.product_id) { alert("Select a product"); return; }
        if (!payload.reason) { alert("Reason is required"); return; }

        const data = await apiJson("add_stock_movement.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify(payload) });

        alert(data.message || "Stock updated");
        closeOffcanvas("offcanvasRight");
        document.getElementById("add-stock-movement-form").reset();
        loadStockMovements();
    }

    // ==================================================================
    // LOW STOCKS (low-stocks.html) - read only view
    // ==================================================================
    function lowStockRow(item) {
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.name)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.category || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="text-danger">${escapeHtml(item.current_stock)} ${escapeHtml(item.unit)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.low_stock_alert)} ${escapeHtml(item.unit)}</span></div>
            </div>
        `;
    }

    async function loadLowStocks() {
        if (!guardAuth() || !guardSalon()) return;
        const data = await apiJson("get_low_stock.php?salon_id=" + encodeURIComponent(salonId()), { headers: authHeaders() });
        renderPaginatedTable("low-stocks", data.data || [], lowStockRow, "No low-stock products \u2014 all good!");
    }

    // ==================================================================
    // STOCK ALERTS (stock-alerts.html)
    // ==================================================================
    function stockAlertRow(item) {
        const isOpen = item.status === "OPEN";
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.product_name || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.branch_name || "All branches")}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="text-danger">${escapeHtml(item.current_stock)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.threshold)}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="badge ${isOpen ? "bg-danger" : "bg-success"}">${escapeHtml(item.status)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.created_at)}</span></div>
                <div class="nk-tb-col nk-tb-col-tools text-end">
                    ${isOpen ? `<button class="btn btn-sm btn-outline-success" onclick='window.resolveStockAlert(${item.real_id})'>Resolve</button>` : ""}
                </div>
            </div>
        `;
    }

    let stockAlertStatus = "OPEN";

    async function loadStockAlerts() {
        if (!guardAuth() || !guardSalon()) return;
        const query = stockAlertStatus ? "&status=" + encodeURIComponent(stockAlertStatus) : "";
        const data = await apiJson("get_stock_alerts.php?salon_id=" + encodeURIComponent(salonId()) + query, { headers: authHeaders() });
        renderPaginatedTable("stock-alerts", data.data || [], stockAlertRow, "No stock alerts");
    }

    function setupStockAlertTabs() {
        document.querySelectorAll("#sa-tabs .nav-link").forEach(tab => {
            tab.addEventListener("click", function (e) {
                e.preventDefault();
                document.querySelectorAll("#sa-tabs .nav-link").forEach(t => t.classList.remove("active"));
                this.classList.add("active");
                stockAlertStatus = this.dataset.status;
                loadStockAlerts();
            });
        });
    }

    window.resolveStockAlert = async function (id) {
        if (!confirm("Mark this alert as resolved?")) return;
        const data = await apiJson("resolve_stock_alert.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ id }) });
        alert(data.message || "Resolved");
        loadStockAlerts();
    };

    // ==================================================================
    // REORDER SUGGESTIONS (reorder-suggestions.html)
    // ==================================================================
    function reorderSuggestionRow(item) {
        const badges = { PENDING: "bg-warning", APPROVED: "bg-info", REJECTED: "bg-danger", CONVERTED_TO_PURCHASE: "bg-success" };
        const canApprove = item.status === "PENDING";
        const canReject = item.status === "PENDING" || item.status === "APPROVED";
        const canConvert = item.status === "PENDING" || item.status === "APPROVED";
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.product_name || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.vendor_name || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="tb-amount">${escapeHtml(item.suggested_quantity)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.branch_name || "All branches")}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="badge ${badges[item.status] || "bg-secondary"}">${escapeHtml(item.status)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.created_at)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.converted_purchase_code || "—")}</span></div>
                <div class="nk-tb-col nk-tb-col-tools text-end">
                    ${canApprove ? `<button class="btn btn-sm btn-outline-success" onclick='window.approveReorder(${item.real_id})'>Approve</button>` : ""}
                    ${canReject ? `<button class="btn btn-sm btn-outline-danger" onclick='window.rejectReorder(${item.real_id})'>Reject</button>` : ""}
                    ${canConvert ? `<button class="btn btn-sm btn-primary" onclick='window.convertReorder(${item.real_id})'>Convert to Purchase</button>` : ""}
                </div>
            </div>
        `;
    }

    let reorderSuggestionStatus = "PENDING";

    async function loadReorderSuggestions() {
        if (!guardAuth() || !guardSalon()) return;
        const query = reorderSuggestionStatus ? "&status=" + encodeURIComponent(reorderSuggestionStatus) : "";
        const data = await apiJson("get_reorder_suggestions.php?salon_id=" + encodeURIComponent(salonId()) + query, { headers: authHeaders() });
        renderPaginatedTable("reorder-suggestions", data.data || [], reorderSuggestionRow, "No reorder suggestions");
    }

    function setupReorderSuggestionTabs() {
        document.querySelectorAll("#rs-tabs .nav-link").forEach(tab => {
            tab.addEventListener("click", function (e) {
                e.preventDefault();
                document.querySelectorAll("#rs-tabs .nav-link").forEach(t => t.classList.remove("active"));
                this.classList.add("active");
                reorderSuggestionStatus = this.dataset.status;
                loadReorderSuggestions();
            });
        });
    }

    window.approveReorder = async function (id) {
        const data = await apiJson("approve_reorder_suggestion.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ id }) });
        alert(data.message || "Approved");
        loadReorderSuggestions();
    };

    window.rejectReorder = async function (id) {
        if (!confirm("Reject this suggestion?")) return;
        const data = await apiJson("reject_reorder_suggestion.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ id }) });
        alert(data.message || "Rejected");
        loadReorderSuggestions();
    };

    window.convertReorder = async function (id) {
        if (!confirm("Convert this suggestion into a purchase order?")) return;
        const data = await apiJson("convert_reorder_suggestion.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ id }) });
        alert(data.message || "Converted to purchase");
        loadReorderSuggestions();
    };

    // ------------------------------------------------------------------
    // JOB CART (create-job.html / view-job-cart.html)
    // ------------------------------------------------------------------
    let jcRefs = { salons: [], branches: [], staff: [], services: [], main_services: [] };
    let jcCustomerPackages = [];
    let cjCustomerId = null;
    let cjCustomerMembership = null;
    let jcRowSeq = 0;

    function money(value) {
        return "₹" + Number(value || 0).toFixed(2);
    }

    async function loadJobCartRefs() {
        const salonSelect = document.getElementById("cj-salon");
        const role = localStorage.getItem("role") || "";
        if (salonSelect) {
            document.getElementById("cj-salon-wrap").style.display = role === "super_admin" ? "" : "none";
        }

        const query = salonId() ? "?salon_id=" + encodeURIComponent(salonId()) : "";
        const data = await apiJson("get_job_cart_references.php" + query, { headers: authHeaders() });
        jcRefs = data.data || { salons: [], branches: [], staff: [], services: [], main_services: [] };

        if (salonSelect) {
            salonSelect.innerHTML = '<option value="">Select salon</option>' +
                jcRefs.salons.map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join("");
        }

        const branchSelect = document.getElementById("cj-branch");
        if (branchSelect) {
            branchSelect.innerHTML = '<option value="">Select branch</option>' +
                jcRefs.branches.map(b => `<option value="${b.id}">${escapeHtml(b.name)}</option>`).join("");

            // A branch-locked user (anyone who isn't super_admin) already had
            // their branch fixed at branch_select.html time - the backend
            // (invBranchId()) ignores whatever this dropdown sends for them
            // anyway, so leaving it editable here would just be misleading
            // UI that suggests a choice which doesn't actually apply.
            if (role !== "super_admin") {
                const lockedBranchId = branchId();
                if (lockedBranchId) {
                    branchSelect.value = lockedBranchId;
                }
                branchSelect.disabled = true;
            }
        }

        // Re-render every existing row's dropdowns now that references are loaded/refreshed.
        document.querySelectorAll("#cj-services-body tr").forEach(row => refreshRowDropdowns(row));
        updateJobCartSummary();
    }

    // ---- row-based Add Services table ----

    function serviceById(id) {
        return jcRefs.services.find(s => String(s.id) === String(id));
    }

    function servicesCoveredByPackages() {
        const covered = new Set();
        document.querySelectorAll('#cj-services-body tr[data-package-id]').forEach(row => {
            const sid = row.dataset.serviceId;
            if (sid) covered.add(String(sid));
        });
        return covered;
    }

    function refreshRowDropdowns(row) {
        const isPackageRow = !!row.dataset.packageId;
        const mainSelect = row.querySelector(".cj-row-main");
        const serviceSelect = row.querySelector(".cj-row-service");
        const staffSelect = row.querySelector(".cj-row-staff");
        if (!mainSelect || !serviceSelect || !staffSelect) return;

        const covered = servicesCoveredByPackages();
        const currentServiceId = row.dataset.serviceId || "";

        if (!isPackageRow) {
            const selectedMain = mainSelect.value;
            mainSelect.innerHTML = '<option value="">Select main service</option>' +
                jcRefs.main_services.map(m => `<option value="${m.id}" ${String(m.id) === String(selectedMain) ? "selected" : ""}>${escapeHtml(m.name)}</option>`).join("");

            const filteredServices = jcRefs.services.filter(s => {
                if (selectedMain && String(s.main_service_id) !== String(selectedMain)) return false;
                if (covered.has(String(s.id)) && String(s.id) !== currentServiceId) return false;
                return true;
            });
            serviceSelect.innerHTML = '<option value="">Select service</option>' +
                filteredServices.map(s => `<option value="${s.id}" data-price="${s.price}" data-duration="${s.duration || 0}" data-gst-percent="${s.gst_percent ?? 0}" data-main-service-id="${s.main_service_id || ""}" ${String(s.id) === currentServiceId ? "selected" : ""}>${escapeHtml(s.name)} — ${money(s.price)}</option>`).join("");

            staffSelect.innerHTML = '<option value="">Assign later</option>' +
                jcRefs.staff.map(s => `<option value="${s.id}" ${String(s.id) === String(row.dataset.staffId || "") ? "selected" : ""}>${escapeHtml(s.name)} — ${Number(s.commission_percent || 0).toFixed(2)}%</option>`).join("");
        }
    }

    function rowTotal(row) {
        const qty = Math.max(1, parseInt(row.querySelector(".cj-row-qty")?.value, 10) || 1);
        const price = Number(row.querySelector(".cj-row-price")?.value || 0);
        const gst = Number(row.querySelector(".cj-row-gst")?.value || 0);
        return qty * price * (1 + gst / 100);
    }

    function recalcRow(row) {
        const totalCell = row.querySelector(".cj-row-total");
        if (totalCell) totalCell.textContent = money(rowTotal(row));
        updateJobCartSummary();
    }

    function buildServiceRowHtml() {
        return `
            <td><select class="form-select form-select-sm cj-row-main"></select></td>
            <td><select class="form-select form-select-sm cj-row-service"></select></td>
            <td><select class="form-select form-select-sm cj-row-staff"><option value="">Assign later</option></select></td>
            <td><input type="number" inputmode="numeric" class="form-control form-control-sm cj-row-qty" value="1" min="1" step="1" aria-label="Quantity"></td>
            <td><input type="number" inputmode="decimal" class="form-control form-control-sm cj-row-price" value="0.00" min="0" step="0.01" aria-label="Price"></td>
            <td><input type="number" inputmode="decimal" class="form-control form-control-sm cj-row-gst" value="0" min="0" step="0.01" aria-label="GST percentage"></td>
            <td class="text-end fw-medium cj-row-total">₹0.00</td>
            <td class="text-center"><button type="button" class="btn btn-sm btn-outline-danger cj-row-remove"><em class="icon ni ni-cross"></em></button></td>
        `;
    }

    function standaloneServiceRows(serviceId) {
        return Array.from(document.querySelectorAll("#cj-services-body tr:not([data-package-id])"))
            .filter(row => String(row.dataset.serviceId || "") === String(serviceId));
    }

    function selectedStandaloneServiceIds() {
        return new Set(Array.from(document.querySelectorAll("#cj-services-body tr:not([data-package-id])"))
            .map(row => String(row.dataset.serviceId || ""))
            .filter(Boolean));
    }

    function serviceMainName(service) {
        const main = (jcRefs.main_services || []).find(m => String(m.id) === String(service.main_service_id));
        return main?.name || "";
    }

    function populateCreateJobServicePickerFilters() {
        const staffSelect = document.getElementById("cj-service-picker-staff");
        const mainSelect = document.getElementById("cj-service-picker-main");
        if (staffSelect) {
            const currentStaff = staffSelect.value || "";
            staffSelect.innerHTML = '<option value="">Assign later</option>' +
                (jcRefs.staff || []).map(s => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} — ${Number(s.commission_percent || 0).toFixed(2)}%</option>`).join("");
            if ((jcRefs.staff || []).some(s => String(s.id) === String(currentStaff))) {
                staffSelect.value = currentStaff;
            }
        }
        if (mainSelect) {
            const currentMain = mainSelect.value || "";
            mainSelect.innerHTML = '<option value="">Select main service</option>' +
                (jcRefs.main_services || []).map(m => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.name)}</option>`).join("");
            if ((jcRefs.main_services || []).some(m => String(m.id) === String(currentMain))) {
                mainSelect.value = currentMain;
            }
        }
    }

    function renderCreateJobServicePicker() {
        const list = document.getElementById("cj-service-picker-list");
        const count = document.getElementById("cj-service-picker-count");
        if (!list) return;

        const covered = servicesCoveredByPackages();
        const selected = selectedStandaloneServiceIds();
        const search = String(document.getElementById("cj-service-picker-search")?.value || "").trim().toLowerCase();
        const selectedMain = String(document.getElementById("cj-service-picker-main")?.value || "");

        // When no Main Service is selected, show ALL available services.
        // Once a Main Service is selected, limit the list to services belonging
        // to that Main Service. Package-covered services are always excluded.
        const available = (jcRefs.services || []).filter(service => {
            if (covered.has(String(service.id))) return false;
            if (selectedMain && String(service.main_service_id || "") !== selectedMain) return false;
            if (!search) return true;
            const haystack = `${service.name || ""} ${serviceMainName(service)}`.toLowerCase();
            return haystack.includes(search);
        });

        if (count) count.textContent = `${selected.size} selected`;
        if (!available.length) {
            list.innerHTML = `<div class="cj-service-picker-empty">${search ? "No services match your search." : "No services are available under this main service."}</div>`;
            return;
        }

        list.innerHTML = available.map(service => {
            const sid = String(service.id);
            const checked = selected.has(sid) ? "checked" : "";
            const mainName = serviceMainName(service);
            const duration = Number(service.duration || 0);
            const gst = Number(service.gst_percent ?? 0);
            return `
                <label class="cj-service-picker-item mb-0">
                    <input type="checkbox" class="cj-service-picker-check" data-service-id="${escapeHtml(sid)}" ${checked}>
                    <span class="flex-grow-1">
                        <span class="cj-service-picker-name d-block">${escapeHtml(service.name || "Service")}</span>
                        <span class="cj-service-picker-meta">${mainName ? escapeHtml(mainName) + " · " : ""}${money(service.price)}${duration ? " · " + duration + " min" : ""} · GST ${gst}%</span>
                    </span>
                </label>`;
        }).join("");
    }

    function openCreateJobServicePicker() {
        populateCreateJobServicePickerFilters();
        const search = document.getElementById("cj-service-picker-search");
        if (search) search.value = "";
        renderCreateJobServicePicker();
        const modalEl = document.getElementById("cjServicePickerModal");
        if (window.bootstrap && modalEl) {
            (bootstrap.Modal.getInstance(modalEl) || new bootstrap.Modal(modalEl)).show();
        } else {
            alert("Service picker could not be opened.");
        }
    }

    function handleCreateJobServicePickerChange(event) {
        const checkbox = event.target.closest(".cj-service-picker-check");
        if (!checkbox) return;
        const serviceId = checkbox.dataset.serviceId || "";
        if (!serviceId) return;

        const selectedStaff = String(document.getElementById("cj-service-picker-staff")?.value || "");
        const selectedMain = String(document.getElementById("cj-service-picker-main")?.value || "");

        if (checkbox.checked) {
            // One standalone row per checked service.
            if (!standaloneServiceRows(serviceId).length) {
                const row = addServiceRow();
                const serviceSelect = row?.querySelector(".cj-row-service");
                if (row && serviceSelect) {
                    // Set the main service first so the service dropdown is filtered
                    // to exactly the services shown in this picker.
                    const mainSelect = row.querySelector(".cj-row-main");
                    if (mainSelect && selectedMain) {
                        mainSelect.value = selectedMain;
                        mainSelect.dispatchEvent(new Event("change", { bubbles: true }));
                    }
                    serviceSelect.value = serviceId;
                    serviceSelect.dispatchEvent(new Event("change", { bubbles: true }));

                    const staffSelect = row.querySelector(".cj-row-staff");
                    if (staffSelect) {
                        staffSelect.value = selectedStaff;
                        staffSelect.dispatchEvent(new Event("change", { bubbles: true }));
                    }
                }
            }
        } else {
            // Unchecking removes only the standalone row(s). Package rows are untouched.
            standaloneServiceRows(serviceId).forEach(row => row.remove());
            updateJobCartSummary();
            document.querySelectorAll("#cj-services-body tr").forEach(row => refreshRowDropdowns(row));
        }
        renderCreateJobServicePicker();
    }

    function addServiceRow() {
        const tbody = document.getElementById("cj-services-body");
        if (!tbody) return null;
        const row = document.createElement("tr");
        row.dataset.rowId = String(++jcRowSeq);
        row.innerHTML = buildServiceRowHtml();
        tbody.appendChild(row);
        setRowNumericValues(row, 1, 0, 0);
        const initialQty = row.querySelector(".cj-row-qty");
        if (initialQty) {
            initialQty.min = "1";
            initialQty.value = "1";
        }
        refreshRowDropdowns(row);
        wireServiceRow(row);
        recalcRow(row);
        return row;
    }

    function setRowNumericValues(row, qty, price, gst) {
        const qtyInput = row.querySelector(".cj-row-qty");
        const priceInput = row.querySelector(".cj-row-price");
        const gstInput = row.querySelector(".cj-row-gst");
        if (qtyInput) { qtyInput.value = String(Math.max(1, Number(qty) || 1)); }
        if (priceInput) { priceInput.value = Number(price || 0).toFixed(2); }
        if (gstInput) { gstInput.value = Number(gst || 0).toString(); }
    }

    function wireServiceRow(row) {
        row.querySelector(".cj-row-main")?.addEventListener("change", function () {
            const serviceSelect = row.querySelector(".cj-row-service");
            row.dataset.serviceId = "";
            refreshRowDropdowns(row);
            if (serviceSelect) serviceSelect.value = "";
            row.querySelector(".cj-row-price").value = "0";
            recalcRow(row);
        });

        row.querySelector(".cj-row-service")?.addEventListener("change", function () {
            const opt = this.options[this.selectedIndex];
            const selectedServiceId = this.value || "";
            const selectedService = serviceById(selectedServiceId);
            row.dataset.serviceId = selectedServiceId;

            // A service belongs to exactly one Main Service. When the user
            // selects the Service first, automatically select its parent
            // Main Service instead of leaving the Main Service dropdown blank.
            const mainSelect = row.querySelector(".cj-row-main");
            const mainServiceId = selectedService?.main_service_id ?? opt?.dataset.mainServiceId ?? "";
            if (mainSelect && mainServiceId !== "") {
                mainSelect.value = String(mainServiceId);
                // Keep the selected service visible after the Main Service
                // dropdown is changed because refreshRowDropdowns filters
                // services by the selected Main Service.
                refreshRowDropdowns(row);
                const refreshedService = row.querySelector(".cj-row-service");
                if (refreshedService) refreshedService.value = selectedServiceId;
            }

            const priceInput = row.querySelector(".cj-row-price");
            const servicePrice = Number(selectedService?.price ?? opt?.dataset.price ?? 0);
            if (priceInput) priceInput.value = servicePrice.toFixed(2);
            const qtyInput = row.querySelector(".cj-row-qty");
            const gstInput = row.querySelector(".cj-row-gst");
            const serviceGst = Number(selectedService?.gst_percent ?? opt?.dataset.gstPercent ?? 0);
            if (qtyInput && !qtyInput.value) qtyInput.value = "1";
            if (gstInput) gstInput.value = Number.isFinite(serviceGst) && serviceGst >= 0 ? String(serviceGst) : "0";
            row.dataset.duration = selectedService?.duration ?? opt?.dataset.duration ?? 0;
            recalcRow(row);
        });

        row.querySelector(".cj-row-staff")?.addEventListener("change", function () {
            row.dataset.staffId = this.value || "";
        });

        const qtyInput = row.querySelector(".cj-row-qty");
        qtyInput?.addEventListener("input", function () {
            // Allow the field to be temporarily empty while the user edits it
            // (for example: select 1 -> delete -> type 5). Do not force 1
            // during the input event because that makes normal replacement
            // typing impossible. Validation is applied on blur/change.
            if (this.value === "") {
                recalcRow(row);
                return;
            }

            const parsedQty = parseInt(this.value, 10);
            if (Number.isFinite(parsedQty) && parsedQty >= 1) {
                this.value = String(parsedQty);
            }
            recalcRow(row);
        });
        qtyInput?.addEventListener("change", function () {
            const parsedQty = parseInt(this.value, 10);
            if (!Number.isFinite(parsedQty) || parsedQty < 1) {
                this.value = "1";
            } else {
                this.value = String(parsedQty);
            }
            recalcRow(row);
        });
        qtyInput?.addEventListener("blur", function () {
            const parsedQty = parseInt(this.value, 10);
            if (!Number.isFinite(parsedQty) || parsedQty < 1) {
                this.value = "1";
            } else {
                this.value = String(parsedQty);
            }
            recalcRow(row);
        });

        ["cj-row-price", "cj-row-gst"].forEach(cls => {
            row.querySelector("." + cls)?.addEventListener("input", () => recalcRow(row));
        });

        row.querySelector(".cj-row-remove")?.addEventListener("click", function () {
            row.remove();
            updateJobCartSummary();
            // Removing a row also unchecks the corresponding service in the picker.
            document.querySelectorAll("#cj-services-body tr").forEach(r => refreshRowDropdowns(r));
            if (document.getElementById("cjServicePickerModal")) renderCreateJobServicePicker();
        });
    }

    function addPackageRows(pkg) {
        const tbody = document.getElementById("cj-services-body");
        if (!tbody) return;
        const services = pkg.services || [];
        if (services.length === 0) {
            alert("This package has no services to add.");
            return;
        }

        let skipped = 0;
        services.forEach(svc => {
            const alreadyCovered = servicesCoveredByPackages().has(String(svc.service_id));
            const alreadyStandalone = Array.from(tbody.querySelectorAll("tr:not([data-package-id])"))
                .some(r => r.dataset.serviceId === String(svc.service_id));
            if (alreadyCovered) { skipped++; return; }

            const row = document.createElement("tr");
            row.classList.add("table-light");
            row.dataset.packageId = String(pkg.real_id || pkg.id);
            row.dataset.serviceId = String(svc.service_id);
            row.dataset.staffId = "";
            row.dataset.duration = svc.duration ?? 0;

            // Package-service GST can come from the package snapshot or from
            // the linked service record returned by get_customer_packages.php.
            // Keep the display as a percentage (e.g. 5%) while retaining a
            // numeric value for the total calculation.
            const packageGst = Number(
                svc.gst_percent ?? svc.gst_percentage ?? svc.gst ?? svc.service_gst_percent ?? 0
            );
            const safePackageGst = Number.isFinite(packageGst) && packageGst >= 0 ? packageGst : 0;
            const packagePrice = Number(svc.price ?? svc.service_price ?? 0);

            row.innerHTML = `
                <td colspan="2"><span class="badge bg-primary-soft text-primary me-1"><em class="icon ni ni-package"></em> ${escapeHtml(pkg.package_name || pkg.package_code || "Package")}</span><div class="fs-12px text-soft mt-1">${escapeHtml(svc.service_name)}</div></td>
                <td><select class="form-select form-select-sm cj-row-staff"><option value="">Assign later</option></select></td>
                <td><input type="number" inputmode="numeric" class="form-control form-control-sm cj-row-qty" value="1" min="1" step="1" aria-label="Quantity"></td>
                <td><input type="number" inputmode="decimal" class="form-control form-control-sm cj-row-price" value="${packagePrice.toFixed(2)}" min="0" step="0.01" aria-label="Package service price" title="Edit package service price for this job"></td>
                <td><div class="input-group input-group-sm"><input type="number" inputmode="decimal" class="form-control form-control-sm cj-row-gst" value="${safePackageGst}" min="0" step="0.01" aria-label="Package service GST percentage" title="Edit package service GST for this job"><span class="input-group-text">%</span></div></td>
                <td class="text-end fw-medium cj-row-total">₹0.00</td>
                <td class="text-center"><button type="button" class="btn btn-sm btn-outline-danger cj-row-remove"><em class="icon ni ni-cross"></em></button></td>
            `;
            tbody.appendChild(row);
            const staffSelect = row.querySelector(".cj-row-staff");
            if (staffSelect) {
                staffSelect.innerHTML = '<option value="">Assign later</option>' +
                    jcRefs.staff.map(s => `<option value="${s.id}">${escapeHtml(s.name)} — ${Number(s.commission_percent || 0).toFixed(2)}%</option>`).join("");
                staffSelect.addEventListener("change", function () { row.dataset.staffId = this.value || ""; });
            }
            // Package service rows are included in the cart at their package/service price.
            // Calculate the line total immediately (Qty × Price + GST) instead of leaving
            // the placeholder ₹0.00 in the Total column.
            recalcRow(row);

            const packageQtyInput = row.querySelector(".cj-row-qty");
            packageQtyInput?.addEventListener("input", function () {
                // Keep the field editable: the user can delete 1 and type 5
                // without the script immediately restoring 1.
                if (this.value === "") {
                    recalcRow(row);
                    return;
                }
                const parsedQty = parseInt(this.value, 10);
                if (Number.isFinite(parsedQty) && parsedQty >= 1) {
                    this.value = String(parsedQty);
                }
                recalcRow(row);
            });
            packageQtyInput?.addEventListener("change", function () {
                const parsedQty = parseInt(this.value, 10);
                if (!Number.isFinite(parsedQty) || parsedQty < 1) {
                    this.value = "1";
                } else {
                    this.value = String(parsedQty);
                }
                recalcRow(row);
            });
            packageQtyInput?.addEventListener("blur", function () {
                const parsedQty = parseInt(this.value, 10);
                if (!Number.isFinite(parsedQty) || parsedQty < 1) {
                    this.value = "1";
                } else {
                    this.value = String(parsedQty);
                }
                recalcRow(row);
            });

            // Package service Price and GST are editable for this job.
            // Recalculate both the row Total and the overall job total on
            // every keystroke so changes are reflected immediately.
            const packagePriceInput = row.querySelector(".cj-row-price");
            const packageGstInput = row.querySelector(".cj-row-gst");
            [packagePriceInput, packageGstInput].forEach(input => {
                input?.addEventListener("input", function () {
                    recalcRow(row);
                });
                input?.addEventListener("change", function () {
                    recalcRow(row);
                });
            });

            row.querySelector(".cj-row-remove")?.addEventListener("click", function () {
                row.remove();
                updateJobCartSummary();
                document.querySelectorAll("#cj-services-body tr").forEach(r => refreshRowDropdowns(r));
            });

            if (alreadyStandalone) {
                // Drop the now-redundant standalone row for the same service.
                Array.from(tbody.querySelectorAll("tr:not([data-package-id])"))
                    .filter(r => r.dataset.serviceId === String(svc.service_id))
                    .forEach(r => r.remove());
            }
        });

        document.querySelectorAll("#cj-services-body tr").forEach(r => refreshRowDropdowns(r));
        updateJobCartSummary();
        alert(skipped > 0
            ? `Package added (${skipped} service${skipped > 1 ? "s" : ""} skipped, already covered).`
            : "Package services added to this job cart.");
    }

    function updateJobCartSummary() {
        const rows = Array.from(document.querySelectorAll("#cj-services-body tr"));
        const serviceRows = rows.filter(r => r.dataset.serviceId);
        const packageIds = new Set(rows.filter(r => r.dataset.packageId).map(r => r.dataset.packageId));

        let duration = 0;
        let subtotal = 0;
        let baseSubtotal = 0;
        const lineBases = [];
        serviceRows.forEach(row => {
            const qty = Math.max(1, parseInt(row.querySelector(".cj-row-qty")?.value, 10) || 1);
            const price = Number(row.querySelector(".cj-row-price")?.value || 0);
            const gst = Number(row.querySelector(".cj-row-gst")?.value || 0);
            const base = qty * price;
            duration += Number(row.dataset.duration || 0) * qty;
            subtotal += base * (1 + gst / 100);
            if (!row.dataset.packageId) {
                baseSubtotal += base;
                lineBases.push({ base, gst });
            }
        });

        const countEl = document.getElementById("cj-summary-count");
        const pkgEl = document.getElementById("cj-summary-packages");
        const durEl = document.getElementById("cj-summary-duration");
        const subEl = document.getElementById("cj-summary-subtotal");
        if (countEl) countEl.textContent = serviceRows.filter(r => !r.dataset.packageId).length;
        if (pkgEl) pkgEl.textContent = packageIds.size;
        if (durEl) durEl.textContent = duration + " min";
        if (subEl) subEl.textContent = money(subtotal);

        // Membership is a prepaid balance/wallet. It does not reduce the job
        // price as a discount. The full GST-inclusive job amount is charged
        // against the customer's membership balance when the invoice is
        // generated. Show the expected debit here without changing the cart
        // total.
        const membershipBalance = cjCustomerMembership
            ? Math.max(0, Number(cjCustomerMembership.balance_amount ?? (Number(cjCustomerMembership.amount || 0) - Number(cjCustomerMembership.used_amount || 0))))
            : 0;
        const membershipUse = cjCustomerMembership ? Math.min(subtotal, membershipBalance) : 0;
        const membershipDue = Math.max(0, subtotal - membershipUse);

        const balanceRow = document.getElementById("cj-membership-balance-row");
        const useRow = document.getElementById("cj-membership-use-row");
        const dueRow = document.getElementById("cj-membership-due-row");
        const balanceEl = document.getElementById("cj-summary-membership-balance");
        const useEl = document.getElementById("cj-summary-membership-use");
        const dueEl = document.getElementById("cj-summary-membership-due");
        if (balanceRow && useRow && dueRow && balanceEl && useEl && dueEl) {
            if (cjCustomerMembership) {
                balanceRow.style.setProperty("display", "flex", "important");
                useRow.style.setProperty("display", "flex", "important");
                dueRow.style.setProperty("display", membershipDue > 0 ? "flex" : "none", "important");
                balanceEl.textContent = money(membershipBalance);
                useEl.textContent = money(membershipUse);
                dueEl.textContent = money(membershipDue);
            } else {
                balanceRow.style.setProperty("display", "none", "important");
                useRow.style.setProperty("display", "none", "important");
                dueRow.style.setProperty("display", "none", "important");
            }
        }
    }


    function setCreateJobCustomerProfileLink(customerId, customerName) {
        cjCustomerId = customerId ? Number(customerId) : null;
        const nameInput = document.getElementById("cj-customer-name");
        const link = document.getElementById("cj-customer-profile-link");
        const saveBtn = document.getElementById("cj-save-customer-btn");
        const help = document.getElementById("cj-name-help");
        if (!nameInput || !link) return;

        if (cjCustomerId) {
            const displayName = customerName || nameInput.value.trim() || "Customer";
            nameInput.value = displayName;
            // For an existing customer, the name itself becomes the blue
            // clickable profile link. Editing is done from the centered modal.
            nameInput.classList.add("d-none");
            link.textContent = displayName;
            link.title = "Click to view / edit customer details";
            link.classList.remove("d-none");
            if (saveBtn) saveBtn.classList.add("d-none");
            if (help) help.textContent = "Click the customer name to view or edit this customer's details.";
        } else {
            nameInput.classList.remove("d-none");
            link.classList.add("d-none");
            link.textContent = "";
            link.removeAttribute("title");
            if (saveBtn) saveBtn.classList.remove("d-none");
            if (help) help.textContent = "Enter a customer name and phone number, then click Save Customer to save a new customer.";
            cjCustomerMembership = null;
        }
        updateJobCartSummary();
    }

    async function saveCreateJobNewCustomer() {
        const phone = document.getElementById("cj-phone")?.value.trim() || "";
        const name = document.getElementById("cj-customer-name")?.value.trim() || "";
        const phoneError = document.getElementById("cj-phone-error");
        const nameError = document.getElementById("cj-name-error");
        const saveBtn = document.getElementById("cj-save-customer-btn");

        if (!/^[0-9]{10}$/.test(phone)) {
            phoneError?.classList.remove("d-none");
            alert("Phone number must be exactly 10 digits.");
            document.getElementById("cj-phone")?.focus();
            return;
        }
        phoneError?.classList.add("d-none");

        if (!/^[A-Za-z ]+$/.test(name)) {
            nameError?.classList.remove("d-none");
            alert("Customer name can only contain English letters and spaces.");
            document.getElementById("cj-customer-name")?.focus();
            return;
        }
        nameError?.classList.add("d-none");

        if (cjCustomerId) {
            // The number already belongs to an existing customer; do not create
            // a duplicate. Existing customers are edited from their blue name link.
            alert("This phone number already belongs to an existing customer. Click the blue customer name to edit the details.");
            return;
        }

        if (!guardAuth() || !guardSalon()) return;
        if (saveBtn) saveBtn.disabled = true;
        try {
            const branchId = document.getElementById("cj-branch")?.value || "";
            const data = await apiJson("add_customer.php", {
                method: "POST",
                headers: authHeaders(true),
                body: JSON.stringify({
                    salon_id: Number(salonId()),
                    name: name,
                    phone: phone,
                    email: "",
                    branch_id: branchId
                })
            });

            const newId = Number(data.real_id || data.id || 0);
            if (!newId) throw new Error("Customer was saved but no customer ID was returned.");

            // Immediately turn the newly saved name into the same blue profile
            // link used for existing customers. Customer List reads the same
            // customers table, so the new customer is available there instantly.
            setCreateJobCustomerProfileLink(newId, name);
            alert(data.message || "Customer saved successfully.");
            await loadCustomerSummary();
        } catch (error) {
            const msg = error.message || "Could not save customer.";
            // If another record was created with this phone between lookup and
            // save, refresh the lookup so the form switches to the existing
            // customer instead of leaving it in an ambiguous state.
            await loadCustomerSummary().catch(() => {});
            alert(msg);
        } finally {
            if (saveBtn) saveBtn.disabled = false;
        }
    }

    async function openCreateJobCustomerDetails() {
        if (!cjCustomerId) return;
        const alertBox = document.getElementById("cj-customer-modal-alert");
        alertBox?.classList.add("d-none");
        try {
            const data = await apiJson("get_customer.php?id=" + encodeURIComponent(cjCustomerId) + "&salon_id=" + encodeURIComponent(salonId()), { headers: authHeaders() });
            const cust = data.data || {};
            document.getElementById("cj-customer-details-id").value = cust.real_id || cust.id || cjCustomerId;
            document.getElementById("cj-customer-details-name").value = cust.name || "";
            document.getElementById("cj-customer-details-phone").value = cust.phone || "";
            document.getElementById("cj-customer-details-email").value = cust.email || "";
            document.getElementById("cj-customer-details-branch").value = cust.branch_name || "All branches";
            await loadCustomerMembershipPlans(cust.real_id || cust.id || cjCustomerId, cust.membership || null);
            const modalEl = document.getElementById("cjCustomerDetailsModal");
            if (window.bootstrap && modalEl) {
                (bootstrap.Modal.getInstance(modalEl) || new bootstrap.Modal(modalEl)).show();
            }
        } catch (error) {
            if (alertBox) {
                alertBox.textContent = error.message || "Could not load customer details.";
                alertBox.classList.remove("d-none");
            }
        }
    }

    async function saveCreateJobCustomerDetails(event) {
        event.preventDefault();
        const id = document.getElementById("cj-customer-details-id")?.value || "";
        const name = document.getElementById("cj-customer-details-name")?.value.trim() || "";
        const phone = document.getElementById("cj-customer-details-phone")?.value.trim() || "";
        const email = document.getElementById("cj-customer-details-email")?.value.trim() || "";
        const alertBox = document.getElementById("cj-customer-modal-alert");
        const saveBtn = document.getElementById("cj-customer-details-save");

        if (!/^[A-Za-z ]+$/.test(name)) {
            alertBox.textContent = "Customer name can only contain English letters and spaces.";
            alertBox.classList.remove("d-none");
            return;
        }
        if (!/^[0-9]{10}$/.test(phone)) {
            alertBox.textContent = "Phone number must be exactly 10 digits.";
            alertBox.classList.remove("d-none");
            return;
        }
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            alertBox.textContent = "Enter a valid email address.";
            alertBox.classList.remove("d-none");
            return;
        }

        saveBtn.disabled = true;
        alertBox.classList.add("d-none");
        try {
            await apiJson("update_customer.php", {
                method: "POST",
                headers: authHeaders(true),
                body: JSON.stringify({
                    id: Number(id),
                    salon_id: Number(salonId()),
                    name: name,
                    phone: phone,
                    email: email
                })
            });

            const membershipSelect = document.getElementById("cj-customer-details-membership");
            if (membershipSelect) {
                await apiJson("assign_customer_membership.php", {
                    method: "POST",
                    headers: authHeaders(true),
                    body: JSON.stringify({ customer_id: Number(id), salon_id: Number(salonId()), membership_id: Number(membershipSelect.value || 0) })
                });
            }

            // Keep the Create Job form synchronized with the edited customer.
            document.getElementById("cj-customer-name").value = name;
            document.getElementById("cj-phone").value = phone;
            setCreateJobCustomerProfileLink(Number(id), name);

            const modalEl = document.getElementById("cjCustomerDetailsModal");
            if (window.bootstrap && modalEl) bootstrap.Modal.getInstance(modalEl)?.hide();

            // Re-query the customer by the edited phone so packages and summary
            // immediately reflect the saved customer details.
            await loadCustomerSummary();
        } catch (error) {
            alertBox.textContent = error.message || "Could not update customer details.";
            alertBox.classList.remove("d-none");
        } finally {
            saveBtn.disabled = false;
        }
    }

    async function loadCustomerMembershipPlans(customerId, currentMembership) {
        const select = document.getElementById("cj-customer-details-membership");
        if (!select || !customerId) return;
        try {
            const plansData = await apiJson("get_memberships.php?salon_id=" + encodeURIComponent(salonId()), { headers: authHeaders() });
            const plans = plansData.data || [];
            select.innerHTML = '<option value="0">No membership</option>' + plans.filter(p => Number(p.status) === 1).map(p => `<option value="${p.id}">${escapeHtml(p.name)} — ${Number(p.weekday_discount || 0)}% weekday / ${Number(p.weekend_discount || 0)}% weekend</option>`).join("");
            const membershipId = currentMembership?.membership_id || 0;
            select.value = String(membershipId);
            cjCustomerMembership = currentMembership || null;
            const summaryMembership = document.getElementById("cj-cs-membership");
            if (summaryMembership) summaryMembership.textContent = currentMembership?.membership_name || "None";
            updateJobCartSummary();
        } catch (e) {
            select.innerHTML = '<option value="0">No membership</option>';
        }
    }

    let cjPhoneSuggestionTimer = null;
    let cjPhoneSuggestionRequest = 0;

    function hideCreateJobPhoneSuggestions() {
        const box = document.getElementById("cj-phone-suggestions");
        if (!box) return;
        box.innerHTML = "";
        box.classList.add("d-none");
    }

    async function searchCreateJobCustomerSuggestions(value) {
        const box = document.getElementById("cj-phone-suggestions");
        const phone = String(value || "").replace(/\D/g, "").slice(0, 10);
        if (!box || phone.length < 2 || !salonId()) {
            hideCreateJobPhoneSuggestions();
            return;
        }

        const requestId = ++cjPhoneSuggestionRequest;
        try {
            const data = await apiJson(
                "get_customers.php?salon_id=" + encodeURIComponent(salonId()) +
                "&status=1&search=" + encodeURIComponent(phone),
                { headers: authHeaders() }
            );
            if (requestId !== cjPhoneSuggestionRequest) return;

            const customers = Array.isArray(data.data) ? data.data : [];
            const matches = customers
                .filter(c => String(c.phone || "").replace(/\D/g, "").includes(phone))
                .slice(0, 10);

            if (!matches.length) {
                hideCreateJobPhoneSuggestions();
                return;
            }

            box.innerHTML = matches.map(c => {
                const id = Number(c.real_id || c.id || 0);
                const name = escapeHtml(c.name || "Customer");
                const customerPhone = escapeHtml(c.phone || "");
                return `<button type="button" class="cj-phone-suggestion" role="option" data-customer-id="${id}" data-customer-name="${name}" data-customer-phone="${customerPhone}">
                    <span class="cj-phone-suggestion-name">${name}</span>
                    <span class="cj-phone-suggestion-phone">${customerPhone}</span>
                </button>`;
            }).join("");
            box.classList.remove("d-none");
        } catch (error) {
            // Customer suggestions are a convenience; never block the Create Job form
            // if the lookup endpoint is temporarily unavailable.
            if (requestId === cjPhoneSuggestionRequest) hideCreateJobPhoneSuggestions();
        }
    }

    function setupCreateJobPhoneSuggestions() {
        const phoneInput = document.getElementById("cj-phone");
        // Prevent browser-native saved-value/autofill suggestions; the custom customer picker remains active.
        phoneInput?.setAttribute("autocomplete", "off");
        phoneInput?.setAttribute("autocapitalize", "off");
        phoneInput?.setAttribute("autocorrect", "off");
        phoneInput?.setAttribute("spellcheck", "false");
        const box = document.getElementById("cj-phone-suggestions");
        if (!phoneInput || !box) return;

        box.addEventListener("mousedown", function (event) {
            const option = event.target.closest(".cj-phone-suggestion");
            if (!option) return;
            event.preventDefault();
            const customerId = Number(option.dataset.customerId || 0);
            const customerName = option.dataset.customerName || "";
            const customerPhone = option.dataset.customerPhone || "";
            phoneInput.value = customerPhone.replace(/&quot;/g, '"').replace(/&#039;/g, "'");
            const decodedName = customerName.replace(/&quot;/g, '"').replace(/&#039;/g, "'");
            const nameInput = document.getElementById("cj-customer-name");
            if (nameInput) nameInput.value = decodedName;
            setCreateJobCustomerProfileLink(customerId, decodedName);
            hideCreateJobPhoneSuggestions();
            loadCustomerSummary();
        });

        document.addEventListener("click", function (event) {
            if (!event.target.closest("#cj-phone-wrap")) hideCreateJobPhoneSuggestions();
        });
    }

    function setupCreateJobCartPage() {
        setupCreateJobPhoneSuggestions();
        const now = new Date();
        const dateInput = document.getElementById("cj-date");
        const timeInput = document.getElementById("cj-time");
        if (dateInput) dateInput.value = fmtDate(now);
        if (timeInput) timeInput.value = now.toTimeString().slice(0, 5);

        // Start with an empty service list. A row is added only when the user
        // clicks the "+ Service" button. This keeps the initial Create Job
        // cart at 0 services instead of showing 3 blank rows by default.
        loadJobCartRefs().then(() => {
            updateJobCartSummary();
        });

        document.getElementById("cj-salon")?.addEventListener("change", loadJobCartRefs);
        document.getElementById("cj-date")?.addEventListener("change", updateJobCartSummary);
        document.getElementById("cj-time")?.addEventListener("change", updateJobCartSummary);
        // + Service opens a centered picker instead of inserting a blank row.
        document.getElementById("cj-add-service-row-btn")?.addEventListener("click", openCreateJobServicePicker);
        document.getElementById("cj-service-picker-search")?.addEventListener("input", renderCreateJobServicePicker);
        document.getElementById("cj-service-picker-main")?.addEventListener("change", function () {
            const search = document.getElementById("cj-service-picker-search");
            if (search) search.value = "";
            renderCreateJobServicePicker();
        });
        document.getElementById("cj-service-picker-staff")?.addEventListener("change", function () {
            // Staff is applied to services when they are checked. Existing rows
            // are intentionally left unchanged so the user can assign staff per row.
        });
        document.getElementById("cj-service-picker-list")?.addEventListener("change", handleCreateJobServicePickerChange);
        document.getElementById("cjServicePickerModal")?.addEventListener("hidden.bs.modal", function () {
            const search = document.getElementById("cj-service-picker-search");
            if (search) search.value = "";
        });

        // ---- live input filtering: phone = digits only (max 10), name = English letters/spaces only ----
        const cjPhoneInput = document.getElementById("cj-phone");
        cjPhoneInput?.addEventListener("input", function () {
            const hadCustomer = !!cjCustomerId;
            const filtered = this.value.replace(/[^0-9]/g, "").slice(0, 10);
            if (filtered !== this.value) this.value = filtered;
            cjCustomerId = null;
            if (hadCustomer) document.getElementById("cj-customer-name").value = "";
            setCreateJobCustomerProfileLink(null, "");
            document.getElementById("cj-phone-error")?.classList.add("d-none");

            clearTimeout(cjPhoneSuggestionTimer);
            if (filtered.length >= 2) {
                cjPhoneSuggestionTimer = setTimeout(() => searchCreateJobCustomerSuggestions(filtered), 180);
            } else {
                hideCreateJobPhoneSuggestions();
            }
        });

        const cjNameInput = document.getElementById("cj-customer-name");
        cjNameInput?.addEventListener("input", function () {
            const filtered = this.value.replace(/[^A-Za-z ]/g, "");
            if (filtered !== this.value) this.value = filtered;
            document.getElementById("cj-name-error")?.classList.add("d-none");
        });

        document.getElementById("cj-customer-profile-link")?.addEventListener("click", function (e) {
            e.preventDefault();
            openCreateJobCustomerDetails();
        });
        document.getElementById("cj-save-customer-btn")?.addEventListener("click", saveCreateJobNewCustomer);
        document.getElementById("cj-customer-details-form")?.addEventListener("submit", saveCreateJobCustomerDetails);

        function validateCreateJobCartContactFields() {
            const phone = document.getElementById("cj-phone").value.trim();
            const name = document.getElementById("cj-customer-name").value.trim();
            const phoneError = document.getElementById("cj-phone-error");
            const nameError = document.getElementById("cj-name-error");

            let valid = true;

            if (!/^[0-9]{10}$/.test(phone)) {
                phoneError?.classList.remove("d-none");
                valid = false;
            } else {
                phoneError?.classList.add("d-none");
            }

            if (!/^[A-Za-z ]+$/.test(name)) {
                nameError?.classList.remove("d-none");
                valid = false;
            } else {
                nameError?.classList.add("d-none");
            }

            return valid;
        }

        document.getElementById("create-job-cart-form")?.addEventListener("submit", async function (e) {
            e.preventDefault();
            const alertBox = document.getElementById("cj-alert");
            alertBox.classList.add("d-none");

            if (!validateCreateJobCartContactFields()) {
                alertBox.textContent = "Please enter a valid 10-digit phone number and a name using English letters only.";
                alertBox.classList.remove("d-none");
                return;
            }

            const rows = Array.from(document.querySelectorAll("#cj-services-body tr")).filter(r => r.dataset.serviceId);
            const services = rows.map(row => ({
                service_id: row.dataset.serviceId,
                staff_id: row.dataset.staffId || null,
                qty: Math.max(1, parseInt(row.querySelector(".cj-row-qty")?.value, 10) || 1),
                price: Math.max(0, Number(row.querySelector(".cj-row-price")?.value || 0)),
                gst_percent: Math.max(0, Number(row.querySelector(".cj-row-gst")?.value || 0)),
                package_id: row.dataset.packageId || null
            }));

            // A Create Job Cart must contain at least one selected service or
            // one selected package (package services are represented as rows).
            // Do not allow an empty cart to be created accidentally.
            if (services.length === 0) {
                alertBox.textContent = "Please select at least one service or package before creating the job cart.";
                alertBox.classList.remove("d-none");
                return;
            }

            const payload = {
                salon_id: document.getElementById("cj-salon")?.value || salonId(),
                branch_id: document.getElementById("cj-branch").value,
                customer_name: document.getElementById("cj-customer-name").value.trim(),
                phone: document.getElementById("cj-phone").value.trim(),
                start_time: document.getElementById("cj-date").value + " " + document.getElementById("cj-time").value + ":00",
                services: services,
                booking_note: document.getElementById("cj-note").value.trim()
            };

            const btn = document.getElementById("cj-submit-btn");
            btn.disabled = true;
            try {
                await apiJson("create_job_cart.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify(payload) });
                location.href = new URL("html/crm/view-job-cart.html", document.baseURI).href;
            } catch (error) {
                alertBox.textContent = error.message || "Could not create job cart";
                alertBox.classList.remove("d-none");
            } finally {
                btn.disabled = false;
            }
        });

        document.getElementById("cj-save-package-btn")?.addEventListener("click", async function () {
            const alertBox = document.getElementById("cj-package-alert");
            alertBox.classList.add("d-none");

            // Save the exact services currently shown in Create Job. The GST
            // entered/applied on each row is sent with the package request so
            // customer_package_services stores the same GST snapshot.
            const serviceRows = Array.from(document.querySelectorAll("#cj-services-body tr"))
                .filter(r => r.dataset.serviceId);
            const packageServices = [];
            const seenServiceIds = new Set();
            serviceRows.forEach(row => {
                const serviceId = String(row.dataset.serviceId || "").trim();
                if (!serviceId || seenServiceIds.has(serviceId)) return;
                seenServiceIds.add(serviceId);
                packageServices.push({
                    service_id: serviceId,
                    gst_percent: Number(row.querySelector(".cj-row-gst")?.value || 0)
                });
            });
            const serviceIds = packageServices.map(s => s.service_id);
            const customerName = document.getElementById("cj-customer-name").value.trim();
            const phone = document.getElementById("cj-phone").value.trim();
            const packageName = document.getElementById("cj-package-name").value.trim();

            if (!customerName || !phone) {
                alert("Enter the customer's name and phone number first.");
                return;
            }
            if (!validateCreateJobCartContactFields()) {
                alert("Please enter a valid 10-digit phone number and a name using English letters only.");
                return;
            }
            if (serviceIds.length === 0) {
                alert("Select at least one service to save as a package.");
                return;
            }
            if (!packageName) {
                alert("Give the package a name first.");
                document.getElementById("cj-package-name").focus();
                return;
            }

            const payload = {
                salon_id: document.getElementById("cj-salon")?.value || salonId(),
                customer_name: customerName,
                phone: phone,
                service_ids: serviceIds,
                services: packageServices,
                package_name: packageName
            };

            const btn = this;
            btn.disabled = true;
            try {
                const data = await apiJson("create_customer_package.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify(payload) });
                alertBox.textContent = (data.message || "Saved as package") + " for " + customerName + ".";
                alertBox.classList.remove("d-none");
                document.getElementById("cj-package-name").value = "";
                loadCustomerSummary(); // refresh so the new package shows up in "+ Package" too
            } catch (error) {
                alert(error.message || "Could not save package");
            } finally {
                btn.disabled = false;
            }
        });

        // ---- customer summary + existing packages lookup ----
        let cjPackagesDebounce = null;
        const phoneInput = document.getElementById("cj-phone");
        if (phoneInput) {
            phoneInput.addEventListener("input", function () {
                clearTimeout(cjPackagesDebounce);
                cjPackagesDebounce = setTimeout(loadCustomerSummary, 500);
            });
            phoneInput.addEventListener("blur", function () {
                setTimeout(hideCreateJobPhoneSuggestions, 150);
                loadCustomerSummary();
            });
        }

        document.getElementById("cj-add-package-btn")?.addEventListener("click", async function () {
            const phone = document.getElementById("cj-phone")?.value.trim() || "";
            if (!/^[0-9]{10}$/.test(phone)) {
                alert("Enter the customer's 10-digit phone number first so we can look up their packages.");
                document.getElementById("cj-phone")?.focus();
                return;
            }
            if (jcCustomerPackages.length === 0) {
                await loadCustomerSummary();
            }
            renderPackagePicker();
        });
    }

    function renderPackagePicker() {
        const wrap = document.getElementById("cj-existing-packages-wrap");
        if (!wrap) return;

        if (jcCustomerPackages.length === 0) {
            wrap.innerHTML = `<div class="alert alert-info py-2 px-3 mb-3">No active packages found for this customer.</div>`;
            wrap.classList.remove("d-none");
            return;
        }

        wrap.innerHTML = `
            <div class="card card-bordered bg-lighter mb-3">
                <div class="card-inner">
                    <h6 class="mb-2"><em class="icon ni ni-package"></em> Existing packages for ${escapeHtml(document.getElementById("cj-customer-name")?.value || "this customer")}</h6>
                    <div class="row g-2">
                        ${jcCustomerPackages.map(pkg => {
                            const serviceNames = (pkg.services || []).map(s => escapeHtml(s.service_name)).join(", ");
                            return `
                                <div class="col-md-6">
                                    <div class="border rounded p-2 bg-white h-100 d-flex flex-column justify-content-between">
                                        <div>
                                            <div class="fw-bold">${escapeHtml(pkg.package_name || pkg.package_code)}</div>
                                            <div class="text-soft fs-12px">${serviceNames || "No services"}</div>
                                            <div class="text-soft fs-12px">₹${escapeHtml(String(pkg.total_price))}</div>
                                        </div>
                                        <button type="button" class="btn btn-sm btn-outline-primary mt-2" data-pkg-real-id="${pkg.real_id ?? pkg.id}">Add to this job</button>
                                    </div>
                                </div>
                            `;
                        }).join("")}
                    </div>
                </div>
            </div>
        `;
        wrap.classList.remove("d-none");
        wrap.querySelectorAll("[data-pkg-real-id]").forEach(btn => {
            btn.addEventListener("click", function () {
                const pkg = jcCustomerPackages.find(p => String(p.real_id ?? p.id) === this.dataset.pkgRealId);
                if (pkg) addPackageRows(pkg);
            });
        });
    }

    async function loadCustomerSummary() {
        const box = document.getElementById("cj-customer-summary-box");
        const phone = document.getElementById("cj-phone")?.value.trim() || "";
        if (phone.length < 10) {
            if (box) box.style.display = "none";
            jcCustomerPackages = [];
            setCreateJobCustomerProfileLink(null, "");
            document.getElementById("cj-existing-packages-wrap")?.classList.add("d-none");
            return;
        }

        try {
            const data = await apiJson("get_customer_packages.php?phone=" + encodeURIComponent(phone) + "&salon_id=" + encodeURIComponent(salonId()), { headers: authHeaders() });

            if (!data.customer_found) {
                if (box) box.style.display = "none";
                jcCustomerPackages = [];
                cjCustomerMembership = null;
                setCreateJobCustomerProfileLink(null, "");
                return;
            }

            // Existing customer found - autofill the name only when empty.
            // The name field intentionally remains editable so the user can correct
            // or change the customer name before creating the job.
            const nameInput = document.getElementById("cj-customer-name");
            if (nameInput) {
                nameInput.disabled = false;
                nameInput.readOnly = false;
                if (!nameInput.value.trim()) {
                    nameInput.value = data.customer_name || "";
                }
            }
            setCreateJobCustomerProfileLink(data.customer_id || null, data.customer_name || nameInput?.value || "");

            jcCustomerPackages = data.data || [];
            cjCustomerMembership = data.membership || null;

            const summary = data.customer_summary || {};
            if (box) {
                box.style.display = "";
                document.getElementById("cj-cs-name").textContent = data.customer_name || "—";
                document.getElementById("cj-cs-last-visit").textContent = summary.last_visit ? String(summary.last_visit).slice(0, 10) : "No visits yet";
                document.getElementById("cj-cs-total-visits").textContent = summary.total_visits ?? 0;
                document.getElementById("cj-cs-outstanding").textContent = money(summary.outstanding || 0);
                const customerMembershipBalance = cjCustomerMembership
                    ? Math.max(0, Number(cjCustomerMembership.balance_amount ?? (Number(cjCustomerMembership.amount || 0) - Number(cjCustomerMembership.used_amount || 0))))
                    : 0;
                document.getElementById("cj-cs-membership").textContent = cjCustomerMembership
                    ? `${cjCustomerMembership.membership_name || "Membership"} — ${money(customerMembershipBalance)}`
                    : "None";
            }
            updateJobCartSummary();
        } catch (error) {
            if (box) box.style.display = "none";
            jcCustomerPackages = [];
        }
    }

    // ---- job cart list (view-job-cart.html) ----
    let jcListStatus = "ACTIVE";

    function jobCartRow(item) {
        const rowId = parseInt(item.real_id ?? item.id, 10) || 0;
        const badges = { ACTIVE: "bg-info", COMPLETED: "bg-success", CANCELLED: "bg-danger" };
        const detailsUrl = new URL("html/crm/view-job-cart-details.html", document.baseURI).href + "?id=" + rowId;
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.job_cart_code)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.customer_name || "—")}${isGlobalSuperAdmin() && item.salon_name ? `<br><small class="text-primary">${escapeHtml(item.salon_name)}</small>` : ""}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.customer_phone || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.branch_name || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.staff_name || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.start_time)}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="tb-amount">${money(item.subtotal)}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="badge ${badges[item.status] || "bg-secondary"}">${escapeHtml(item.status)}</span></div>
                <div class="nk-tb-col nk-tb-col-tools text-end">
                    <a class="btn btn-sm btn-outline-primary" href="${detailsUrl}">View</a>
                </div>
            </div>
        `;
    }

    async function loadJobCarts() {
        if (!guardAuth() || !guardSalon()) return;
        const params = new URLSearchParams();
        if (!isGlobalSuperAdmin() && salonId()) params.set("salon_id", salonId());
        if (jcListStatus) params.set("status", jcListStatus);
        const customerId = new URLSearchParams(window.location.search).get("customer_id");
        if (customerId && /^\d+$/.test(customerId) && Number(customerId) > 0) {
            params.set("customer_id", customerId);
        }
        const search = document.getElementById("jc-search")?.value.trim();
        if (search) params.set("search", search);
        const startDate = document.getElementById("jc-start-date")?.value;
        if (startDate) params.set("start_date", startDate);
        const endDate = document.getElementById("jc-end-date")?.value;
        if (endDate) params.set("end_date", endDate);

        const data = await apiJson("get_job_carts.php?" + params.toString(), { headers: authHeaders() });
        renderPaginatedTable("job-carts", data.data || [], jobCartRow, "No job carts found");
    }

    function setupJobCartTabs() {
        document.querySelectorAll("#jc-tabs .nav-link").forEach(tab => {
            tab.addEventListener("click", function (e) {
                e.preventDefault();
                document.querySelectorAll("#jc-tabs .nav-link").forEach(t => t.classList.remove("active"));
                this.classList.add("active");
                jcListStatus = this.dataset.status;
                loadJobCarts();
            });
        });
        document.getElementById("jc-search-btn")?.addEventListener("click", loadJobCarts);
        document.getElementById("jc-search")?.addEventListener("keydown", function (e) {
            if (e.key === "Enter") { e.preventDefault(); loadJobCarts(); }
        });
    }

    // ---- job cart details (view-job-cart-details.html) ----
    function toLocalDatetimeInput(value) {
        if (!value) return "";
        // "2026-07-24 11:31:00" -> "2026-07-24T11:31"
        return String(value).replace(" ", "T").slice(0, 16);
    }

    function toServerDatetime(value) {
        // "2026-07-24T11:31" -> "2026-07-24 11:31:00"
        return String(value).replace("T", " ") + ":00";
    }

    function jdServiceById(id) {
        return jcRefs.services.find(s => String(s.id) === String(id));
    }

    function jdRowTotal(row) {
        const qty = Math.max(1, parseInt(row.querySelector(".jd-row-qty")?.value, 10) || 1);
        const price = Math.max(0, Number(row.querySelector(".jd-row-price")?.value || 0));
        const gst = Math.max(0, Number(row.querySelector(".jd-row-gst")?.value || 0));
        return qty * price * (1 + gst / 100);
    }

    function jdRecalcRow(row) {
        const total = row.querySelector(".jd-row-total");
        if (total) total.textContent = money(jdRowTotal(row));
        jdRecalcSummary();
    }

    function jdRecalcSummary() {
        const rows = Array.from(document.querySelectorAll("#jd-services-body tr[data-jd-row]"));
        let duration = 0, subtotal = 0;
        rows.forEach(row => {
            const qty = Math.max(1, parseInt(row.querySelector(".jd-row-qty")?.value, 10) || 1);
            duration += (Number(row.dataset.duration || 0) || 0) * qty;
            subtotal += jdRowTotal(row);
        });
        const count = rows.length;
        const countEl = document.getElementById("jd-summary-count");
        const durEl = document.getElementById("jd-summary-duration");
        const subEl = document.getElementById("jd-summary-subtotal");
        if (countEl) countEl.textContent = count;
        if (durEl) durEl.textContent = duration + " min";
        if (subEl) subEl.textContent = money(subtotal);
    }

    function jdPopulateMainServices(select, selectedId) {
        select.innerHTML = '<option value="">Select main service</option>' +
            (jcRefs.main_services || []).map(m => `<option value="${m.id}" ${String(m.id) === String(selectedId || "") ? "selected" : ""}>${escapeHtml(m.name)}</option>`).join("");
    }

    function jdPopulateServices(select, mainId, selectedId) {
        const services = (jcRefs.services || []).filter(s => !mainId || String(s.main_service_id) === String(mainId));
        select.innerHTML = '<option value="">Select service</option>' + services.map(s =>
            `<option value="${s.id}" data-price="${s.price}" data-duration="${s.duration || 0}" data-gst-percent="${s.gst_percent ?? 0}" data-main-service-id="${s.main_service_id || ""}" ${String(s.id) === String(selectedId || "") ? "selected" : ""}>${escapeHtml(s.name)} — ${money(s.price)}</option>`
        ).join("");
    }

    function jdPopulateStaff(select, selectedId) {
        select.innerHTML = '<option value="">Assign later</option>' +
            (jcRefs.staff || []).map(st => `<option value="${st.id}" ${String(st.id) === String(selectedId || "") ? "selected" : ""}>${escapeHtml(st.name)} — ${Number(st.commission_percent || 0).toFixed(2)}%</option>`).join("");
    }

    function jdBuildRow(item, isActive) {
        const row = document.createElement("tr");
        row.dataset.jdRow = "1";
        row.dataset.itemId = String(item?.real_id ?? item?.id ?? "");
        row.dataset.serviceId = String(item?.service_id ?? "");
        row.dataset.duration = String(item?.duration ?? 0);
        row.dataset.packageId = String(item?.package_id ?? "");
        row.dataset.originalServiceId = String(item?.service_id ?? "");

        const svc = jdServiceById(item?.service_id);
        const mainId = item?.main_service_id ?? svc?.main_service_id ?? "";
        const price = Number(item?.display_price ?? item?.price ?? svc?.price ?? 0);
        const gst = Number(item?.display_gst_percent ?? item?.gst_percent ?? svc?.gst_percent ?? 0);
        const qty = Math.max(1, Number(item?.qty ?? 1));
        const staffId = item?.staff_id ?? "";
        const isPackageRow = !!item?.package_id;
        const priceFieldLock = isPackageRow ? ' disabled readonly title="Package price is locked after job creation"' : '';
        const gstFieldLock = isPackageRow ? ' disabled readonly title="Package GST is locked after job creation"' : '';

        row.innerHTML = `
            <td><select class="form-select form-select-sm jd-row-main"></select></td>
            <td><select class="form-select form-select-sm jd-row-service"></select></td>
            <td><select class="form-select form-select-sm jd-row-staff"></select></td>
            <td><input type="number" inputmode="numeric" class="form-control form-control-sm jd-row-qty" value="${qty}" min="1" step="1"></td>
            <td><input type="number" inputmode="decimal" class="form-control form-control-sm jd-row-price" value="${price.toFixed(2)}" min="0" step="0.01"${priceFieldLock}></td>
            <td><div class="input-group input-group-sm"><input type="number" inputmode="decimal" class="form-control form-control-sm jd-row-gst" value="${gst}" min="0" step="0.01"${gstFieldLock}><span class="input-group-text">%</span></div></td>
            <td class="text-end fw-medium jd-row-total">₹0.00</td>
            <td class="text-center text-nowrap">
                ${isActive ? `<button type="button" class="btn btn-sm btn-outline-primary jd-row-save me-1">Save</button><button type="button" class="btn btn-sm btn-outline-danger jd-row-remove">×</button>` : "—"}
            </td>`;

        jdPopulateMainServices(row.querySelector(".jd-row-main"), mainId);
        jdPopulateServices(row.querySelector(".jd-row-service"), mainId, item?.service_id);
        jdPopulateStaff(row.querySelector(".jd-row-staff"), staffId);

        if (!isActive) row.querySelectorAll("input,select,button").forEach(el => el.disabled = true);

        row.querySelector(".jd-row-main")?.addEventListener("change", function() {
            jdPopulateServices(row.querySelector(".jd-row-service"), this.value, "");
            row.dataset.serviceId = "";
            row.dataset.duration = "0";
            row.querySelector(".jd-row-price").value = "0.00";
            row.querySelector(".jd-row-gst").value = "0";
            jdRecalcRow(row);
        });
        row.querySelector(".jd-row-service")?.addEventListener("change", function() {
            const opt = this.options[this.selectedIndex];
            const svc2 = jdServiceById(this.value);
            row.dataset.serviceId = this.value || "";
            row.dataset.duration = String(svc2?.duration ?? opt?.dataset.duration ?? 0);
            row.querySelector(".jd-row-price").value = Number(svc2?.price ?? opt?.dataset.price ?? 0).toFixed(2);
            row.querySelector(".jd-row-gst").value = String(Number(svc2?.gst_percent ?? opt?.dataset.gstPercent ?? 0));
            const main = row.querySelector(".jd-row-main");
            if (main && (svc2?.main_service_id ?? opt?.dataset.mainServiceId)) main.value = String(svc2?.main_service_id ?? opt.dataset.mainServiceId);
            jdRecalcRow(row);
        });
        row.querySelector(".jd-row-staff")?.addEventListener("change", () => jdRecalcRow(row));
        ["jd-row-qty","jd-row-price","jd-row-gst"].forEach(cls => row.querySelector("."+cls)?.addEventListener("input", () => jdRecalcRow(row)));

        row.querySelector(".jd-row-remove")?.addEventListener("click", async () => {
            const itemId = parseInt(row.dataset.itemId, 10) || 0;
            if (!itemId) { row.remove(); jdRecalcSummary(); return; }
            if (!confirm("Remove this service from the job cart?")) return;
            await apiJson("remove_job_cart_service.php", {method:"POST", headers:authHeaders(true), body:JSON.stringify({job_cart_id:jcActiveCartId,item_id:itemId,salon_id:salonId()})});
            loadJobCartDetails();
        });

        row.querySelector(".jd-row-save")?.addEventListener("click", async () => {
            const serviceId = parseInt(row.dataset.serviceId, 10) || 0;
            if (!serviceId) { alert("Please select a service."); return; }
            const payload = {
                job_cart_id: jcActiveCartId,
                item_id: parseInt(row.dataset.itemId, 10) || 0,
                service_id: serviceId,
                original_service_id: parseInt(row.dataset.originalServiceId,10) || 0,
                staff_id: row.querySelector(".jd-row-staff")?.value || null,
                qty: Math.max(1, parseInt(row.querySelector(".jd-row-qty")?.value,10) || 1),
                price: Math.max(0, Number(row.querySelector(".jd-row-price")?.value || 0)),
                gst_percent: Math.max(0, Number(row.querySelector(".jd-row-gst")?.value || 0)),
                salon_id: salonId()
            };
            try {
                if (payload.item_id) {
                    await apiJson("update_job_cart_service.php", {method:"POST", headers:authHeaders(true), body:JSON.stringify(payload)});
                } else {
                    await apiJson("add_job_cart_service.php", {method:"POST", headers:authHeaders(true), body:JSON.stringify(payload)});
                }
                loadJobCartDetails();
            } catch (e) { alert(e.message || "Could not save service"); }
        });
        jdRecalcRow(row);
        return row;
    }

    async function loadJobCartDetails() {
        const id = new URLSearchParams(location.search).get("id");
        const alertBox = document.getElementById("jd-alert");
        alertBox.classList.add("d-none");
        if (!id) {
            alertBox.textContent = "No job cart selected.";
            alertBox.classList.remove("d-none");
            document.getElementById("jd-loading").classList.add("d-none");
            return;
        }
        try {
            const data = await apiJson("get_job_cart.php?id=" + encodeURIComponent(id) + "&salon_id=" + encodeURIComponent(salonId()), { headers: authHeaders() });
            const cart = data.data;
            const cartId = parseInt(cart.real_id ?? cart.id, 10) || 0;
            const isActive = cart.status === "ACTIVE";
            const badgeClass = { ACTIVE: "bg-info", COMPLETED: "bg-success", CANCELLED: "bg-danger" }[cart.status] || "bg-secondary";
            document.getElementById("jd-code").textContent = cart.job_cart_code;
            document.getElementById("jd-subtitle").textContent = (cart.customer_name || "Walk-in") + " • " + cart.start_time;
            document.getElementById("jd-status-badge").textContent = cart.status;
            document.getElementById("jd-status-badge").className = "badge " + badgeClass;
            document.getElementById("jd-branch-name").textContent = cart.branch_name || "No branch";
            document.getElementById("jd-customer-name").value = cart.customer_name || "";
            document.getElementById("jd-customer-name").disabled = !isActive;
            document.getElementById("jd-phone").value = cart.customer_phone || "";
            document.getElementById("jd-phone").disabled = !isActive;
            document.getElementById("jd-start-time").value = toLocalDatetimeInput(cart.start_time);
            document.getElementById("jd-start-time").disabled = !isActive;
            document.getElementById("jd-note").value = cart.booking_note || "";
            document.getElementById("jd-note").disabled = !isActive;
            document.getElementById("jd-save-btn").style.display = isActive ? "" : "none";
            if (!jcRefs.staff.length || !jcRefs.services.length) await loadJobCartRefsForSalon(cart.salon_id);
            const staffSelect = document.getElementById("jd-staff");
            staffSelect.innerHTML = '<option value="">Unassigned</option>' + jcRefs.staff.map(s => `<option value="${s.id}" ${String(s.id)===String(cart.staff_id)?"selected":""}>${escapeHtml(s.name)} — ${escapeHtml(s.job_role || "")}</option>`).join("");
            staffSelect.disabled = !isActive;

            const body = document.getElementById("jd-services-body");
            body.innerHTML = "";

            // Package GST must remain visible on the View Job Cart page even
            // for older job-cart rows where job_cart_services.gst_percent was
            // saved as 0/NULL. Build a package-service GST lookup from the
            // package snapshot returned by get_job_cart.php and use it as a
            // frontend fallback before building each row.
            const packageGstByService = new Map();
            (cart.packages || []).forEach(pkg => {
                (pkg.services || []).forEach(ps => {
                    const sid = ps.service_id ?? ps.id;
                    if (sid != null && ps.gst_percent != null && ps.gst_percent !== "") {
                        packageGstByService.set(String(sid), Number(ps.gst_percent) || 0);
                    }
                });
            });

            const services = (cart.services || []).map(item => {
                const currentService = jdServiceById(item?.service_id);
                let gst = Number(item?.display_gst_percent ?? item?.gst_percent);
                if (!Number.isFinite(gst)) gst = 0;

                // For package rows, prefer the saved package-service GST when
                // the job-cart row has no GST snapshot.
                if (item?.package_id && gst <= 0) {
                    const packageGst = packageGstByService.get(String(item.service_id));
                    if (packageGst != null) gst = packageGst;
                }
                // Final fallback: current service GST.
                if (gst <= 0 && currentService?.gst_percent != null) {
                    gst = Number(currentService.gst_percent) || 0;
                }

                return { ...item, display_gst_percent: gst, gst_percent: gst };
            });
            services.forEach(item => body.appendChild(jdBuildRow(item, isActive)));
            if (!services.length) body.innerHTML = `<tr><td colspan="8" class="text-center text-soft py-4">No services added yet.</td></tr>`;
            document.getElementById("jd-add-service-wrap").style.display = isActive ? "" : "none";
            document.getElementById("jd-services-action-head").style.display = isActive ? "" : "none";

            const invoiceBtn=document.getElementById("jd-invoice-btn");
            if(invoiceBtn){ if(cart.status==="COMPLETED"||cart.status==="CANCELLED"){invoiceBtn.classList.remove("d-none");invoiceBtn.href=new URL("html/crm/view-invoice.html",document.baseURI).href+"?job_cart_id="+cartId;}else invoiceBtn.classList.add("d-none"); }

            const cartMembership = cart.membership || null;
            const membershipRow = document.getElementById("jd-membership-row");
            const membershipTotalRow = document.getElementById("jd-membership-total-row");
            const membershipBalanceEl = document.getElementById("jd-membership-balance");
            const membershipPaymentEl = document.getElementById("jd-membership-payment");
            if (membershipRow && membershipTotalRow && membershipBalanceEl && membershipPaymentEl) {
                if (cartMembership) {
                    const balance = Math.max(0, Number(cartMembership.balance_amount ?? (Number(cartMembership.amount || 0) - Number(cartMembership.used_amount || 0))));
                    const payment = Math.min(Number(cart.subtotal || 0), balance);
                    membershipRow.style.setProperty("display", "flex", "important");
                    membershipTotalRow.style.setProperty("display", "flex", "important");
                    membershipBalanceEl.textContent = money(balance);
                    membershipPaymentEl.textContent = money(payment);
                } else {
                    membershipRow.style.setProperty("display", "none", "important");
                    membershipTotalRow.style.setProperty("display", "none", "important");
                }
            }

            const packages=cart.packages||[];
            const packagesCard=document.getElementById("jd-packages-card");
            if(packages.length){
                packagesCard.style.display="";
                document.getElementById("jd-packages-list").innerHTML=packages.map((pkg,idx)=>{const collapseId="jd-pkg-collapse-"+idx;return `<div class="border rounded mb-2"><button type="button" class="btn w-100 d-flex justify-content-between align-items-center text-start px-3 py-2" data-bs-toggle="collapse" data-bs-target="#${collapseId}" aria-expanded="false"><span><em class="icon ni ni-package me-1"></em>${escapeHtml(pkg.package_name||pkg.package_code)}</span><span class="d-flex align-items-center gap-2"><span class="badge ${pkg.status==="ACTIVE"?"bg-success":"bg-secondary"}">${escapeHtml(pkg.status)}</span><span class="text-soft">${money(pkg.gst_inclusive_total??pkg.total_price)}</span><em class="icon ni ni-chevron-down"></em></span></button><div class="collapse" id="${collapseId}"><div class="p-3 pt-0"><ul class="list-unstyled mb-2 mt-2">${(pkg.services||[]).map(s=>`<li class="d-flex justify-content-between"><span>${escapeHtml(s.service_name)}</span><span>${money(s.gst_inclusive_total??(Number(s.price||0)*(1+Number(s.gst_percent||0)/100)))}</span></li>`).join("")}</ul><div class="d-flex justify-content-between fw-medium border-top pt-2"><span>Total</span><span>${money(pkg.gst_inclusive_total??pkg.total_price)}</span></div></div></div></div>`;}).join("");
            } else packagesCard.style.display="none";
            document.getElementById("jd-actions").classList.toggle("d-none", !isActive);
            jcActiveCartId=cartId;
            jdRecalcSummary();
            document.getElementById("jd-loading").classList.add("d-none");
            document.getElementById("jd-content").classList.remove("d-none");
        } catch(error){document.getElementById("jd-loading").classList.add("d-none");alertBox.textContent=error.message||"Could not load this job cart";alertBox.classList.remove("d-none");}
    }

    // ---- invoice details (view-invoice.html) ----
    async function loadInvoiceDetails() {
        const params = new URLSearchParams(location.search);
        const jobCartId = params.get("job_cart_id");
        const appointmentId = params.get("appointment_id");
        const alertBox = document.getElementById("inv-alert");
        alertBox.classList.add("d-none");

        if (!jobCartId && !appointmentId) {
            alertBox.textContent = "No job cart or appointment selected.";
            alertBox.classList.remove("d-none");
            document.getElementById("inv-loading").classList.add("d-none");
            return;
        }

        try {
            const endpoint = jobCartId
                ? "get_invoice_by_job_cart.php?job_cart_id=" + encodeURIComponent(jobCartId) + "&salon_id=" + encodeURIComponent(salonId())
                : "get_invoice_by_appointment.php?appointment_id=" + encodeURIComponent(appointmentId) + "&salon_id=" + encodeURIComponent(salonId());
            const data = await apiJson(endpoint, { headers: authHeaders() });
            const inv = data.data;

            document.getElementById("inv-code").textContent = inv.invoice_code;
            document.getElementById("inv-date-line").textContent = "Created " + inv.invoice_date;
            document.getElementById("inv-salon-name").textContent = inv.salon_name || "Salon";
            document.getElementById("inv-customer-name").textContent = inv.customer_name || "Walk-in";
            document.getElementById("inv-customer-phone").textContent = inv.customer_phone || "";
            document.getElementById("inv-id-value").textContent = inv.invoice_code;
            document.getElementById("inv-date-value").textContent = inv.invoice_date;

            const badge = document.getElementById("inv-status-badge");
            const isPaid = inv.payment_status === "PAID";
            const isCancelled = inv.payment_status === "CANCELLED";
            badge.textContent = inv.payment_status;
            badge.className = "badge " + (isPaid ? "bg-success" : isCancelled ? "bg-danger" : "bg-warning");

            document.getElementById("inv-items-body").innerHTML = (inv.items || []).map(item => `
                <tr>
                    <td>${escapeHtml(item.service_name)}</td>
                    <td class="text-end">${money(item.unit_price)}</td>
                    <td class="text-end">${escapeHtml(item.quantity)}</td>
                    <td class="text-end">${money(item.line_total)}</td>
                </tr>
            `).join("");

            document.getElementById("inv-subtotal").textContent = money(inv.subtotal_amount);
            document.getElementById("inv-discount").textContent = "- " + money(inv.discount_amount);
            document.getElementById("inv-tax").textContent = money(inv.tax_amount);
            document.getElementById("inv-total").textContent = money(inv.total_amount);
            document.getElementById("inv-paid").textContent = money(inv.paid_amount);
            document.getElementById("inv-balance").textContent = money(inv.balance_amount);

            const membershipUsed = Number(inv.membership_used_amount || 0);
            const membershipPaymentRow = document.getElementById("inv-membership-payment-row");
            const membershipBalanceRow = document.getElementById("inv-membership-balance-row");
            const membershipNote = document.getElementById("inv-membership-note");
            if (membershipUsed > 0) {
                membershipPaymentRow?.classList.remove("d-none");
                membershipBalanceRow?.classList.toggle("d-none", inv.membership_balance_after == null);
                document.getElementById("inv-membership-payment").textContent = money(membershipUsed);
                if (inv.membership_balance_after != null) {
                    document.getElementById("inv-membership-balance-after").textContent = money(inv.membership_balance_after);
                }
                if (membershipNote) {
                    membershipNote.textContent = inv.membership_payment_note || (money(membershipUsed) + " was deducted from the customer's membership balance.");
                    membershipNote.classList.remove("d-none");
                }
            } else {
                membershipPaymentRow?.classList.add("d-none");
                membershipBalanceRow?.classList.add("d-none");
                membershipNote?.classList.add("d-none");
            }

            const gstNumberWrap = document.getElementById("inv-gst-number-wrap");
            if (inv.gst_number) {
                document.getElementById("inv-gst-number").textContent = inv.gst_number;
                gstNumberWrap.classList.remove("d-none");
            } else {
                gstNumberWrap.classList.add("d-none");
            }
            const gstPercent = Number(inv.gst_percent || 0);
            document.getElementById("inv-gst-percent-label").textContent = gstPercent > 0 ? `(GST ${gstPercent}%)` : "";

            document.getElementById("inv-loading").classList.add("d-none");
            document.getElementById("inv-content").classList.remove("d-none");
        } catch (error) {
            document.getElementById("inv-loading").classList.add("d-none");
            alertBox.textContent = error.message || "Could not load this invoice";
            alertBox.classList.remove("d-none");
        }
    }

    async function loadJobCartRefsForSalon(salonIdValue) {
        const query = salonIdValue ? "?salon_id=" + encodeURIComponent(salonIdValue) : (salonId() ? "?salon_id=" + encodeURIComponent(salonId()) : "");
        const data = await apiJson("get_job_cart_references.php" + query, { headers: authHeaders() });
        jcRefs = data.data || { salons: [], branches: [], staff: [], services: [], main_services: [] };
    }

    let jcActiveCartId = null;

    window.removeJobCartService = async function (itemId) {
        if (!jcActiveCartId || !itemId) return;
        if (!confirm("Remove this service from the job cart?")) return;
        await apiJson("remove_job_cart_service.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ job_cart_id: jcActiveCartId, item_id: itemId, salon_id: salonId() }) });
        loadJobCartDetails();
    };

    function setupJobCartDetailsPage() {
        loadJobCartDetails();

        document.getElementById("jd-save-btn")?.addEventListener("click", async function () {
            if (!jcActiveCartId) return;
            const payload = {
                id: jcActiveCartId,
                salon_id: salonId(),
                customer_name: document.getElementById("jd-customer-name").value.trim(),
                phone: document.getElementById("jd-phone").value.trim(),
                start_time: toServerDatetime(document.getElementById("jd-start-time").value),
                staff_id: document.getElementById("jd-staff").value || null,
                booking_note: document.getElementById("jd-note").value.trim()
            };
            await apiJson("update_job_cart.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify(payload) });
            loadJobCartDetails();
        });

        document.getElementById("jd-add-service-btn")?.addEventListener("click", function () {
            if (!jcActiveCartId) return;
            const body = document.getElementById("jd-services-body");
            const empty = body.querySelector('tr:not([data-jd-row])');
            if (empty) empty.remove();
            const row = jdBuildRow({ service_id: "", price: 0, gst_percent: 0, qty: 1, staff_id: null }, true);
            body.appendChild(row);
            row.querySelector(".jd-row-main")?.focus();
            jdRecalcSummary();
        });

        document.getElementById("jd-confirm-btn")?.addEventListener("click", async function () {
            if (!jcActiveCartId || !confirm("Confirm this job cart?")) return;
            await apiJson("confirm_job_cart.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ id: jcActiveCartId, salon_id: salonId() }) });
            loadJobCartDetails();
        });

        document.getElementById("jd-cancel-btn")?.addEventListener("click", async function () {
            if (!jcActiveCartId || !confirm("Cancel this job cart?")) return;
            await apiJson("cancel_job_cart.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ id: jcActiveCartId, salon_id: salonId() }) });
            loadJobCartDetails();
        });
    }

    // ------------------------------------------------------------------
    // BILLING & PAYMENTS (billing.html)
    // ------------------------------------------------------------------
    let bpTab = "invoices";
    let bpInvoicesCache = [];

    const bpStatusBadge = { UNPAID: "bg-warning", PARTIAL: "bg-info", PAID: "bg-success", CANCELLED: "bg-danger" };

    function invoiceRow(item) {
        const rowId = parseInt(item.real_id ?? item.id, 10) || 0;
        const badge = bpStatusBadge[item.payment_status] || "bg-secondary";
        const canPay = item.payment_status === "UNPAID" || item.payment_status === "PARTIAL";
        const canCancel = item.payment_status === "UNPAID";
        const viewUrl = item.job_cart_id ? new URL("html/crm/view-invoice.html", document.baseURI).href + "?job_cart_id=" + item.job_cart_id : null;
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.invoice_code)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.customer_name || "—")}<br><small class="text-soft">${escapeHtml(item.customer_phone || "")}</small>${isGlobalSuperAdmin() && item.salon_name ? `<br><small class="text-primary">${escapeHtml(item.salon_name)}</small>` : ""}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml((item.invoice_date || item.created_at || "").toString().slice(0, 16))}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="tb-amount">${money(item.total_amount)}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="tb-amount">${money(item.paid_amount)}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="tb-amount">${money(item.balance_amount)}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="badge ${badge}">${escapeHtml(item.payment_status)}</span></div>
                <div class="nk-tb-col nk-tb-col-tools text-end">
                    ${viewUrl ? `<a class="btn btn-sm btn-outline-primary" href="${viewUrl}">View</a>` : ""}
                    ${canPay ? `<button type="button" class="btn btn-sm btn-success ms-1" onclick="window.openRecordPayment(${rowId})">Pay</button>` : ""}
                    ${canCancel ? `<button type="button" class="btn btn-sm btn-outline-danger ms-1" onclick="window.cancelInvoiceRow(${rowId})">Cancel</button>` : ""}
                </div>
            </div>
        `;
    }

    function paymentRow(item) {
        const viewUrl = item.job_cart_id ? new URL("html/crm/view-invoice.html", document.baseURI).href + "?job_cart_id=" + item.job_cart_id : null;
        const isMembershipPayment = item.payment_source === "MEMBERSHIP" || item.method === "MEMBERSHIP";
        const methodLabel = isMembershipPayment ? "MEMBERSHIP" : (item.method || "—");
        const referenceLabel = isMembershipPayment
            ? (item.membership_name ? `Membership: ${item.membership_name}` : "Membership Wallet")
            : (item.reference_no || "—");
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span>${escapeHtml((item.paid_at || "").toString().slice(0, 16))}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="tb-lead">${escapeHtml(item.invoice_code)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.customer_name || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="tb-amount">${money(item.amount)}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="badge ${isMembershipPayment ? "bg-info" : "bg-light text-dark"}">${escapeHtml(methodLabel)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(referenceLabel)}</span></div>
                <div class="nk-tb-col nk-tb-col-tools text-end">
                    ${viewUrl ? `<a class="btn btn-sm btn-outline-primary" href="${viewUrl}">View Invoice</a>` : ""}
                </div>
            </div>
        `;
    }

    async function loadInvoices() {
        if (!guardAuth() || !guardSalon()) return;
        const params = new URLSearchParams();
        if (salonId()) params.set("salon_id", salonId());
        const status = document.getElementById("bp-status-filter")?.value;
        if (status) params.set("status", status);
        const search = document.getElementById("bp-search")?.value.trim();
        if (search) params.set("search", search);

        const data = await apiJson("get_invoices.php?" + params.toString(), { headers: authHeaders() });
        // Fully paid invoices already have their payment recorded in the
        // Payments tab, so they no longer need to clutter the Invoices tab.
        bpInvoicesCache = (data.data || []).filter(inv => inv.payment_status !== "PAID");
        renderPaginatedTable("bp-invoices", bpInvoicesCache, invoiceRow, "No invoices found", "bp-invoices-list");
    }

    async function loadPayments() {
        if (!guardAuth() || !guardSalon()) return;
        const data = await apiJson("get_payments.php?" + scopedSalonQuery(""), { headers: authHeaders() });
        renderPaginatedTable("bp-payments", data.data || [], paymentRow, "No payments recorded yet", "bp-payments-list");
    }

    function fillPaymentInvoiceOptions(preselectId) {
        const select = document.getElementById("bp-pay-invoice");
        const payable = bpInvoicesCache.filter(i => i.payment_status === "UNPAID" || i.payment_status === "PARTIAL");
        select.innerHTML = '<option value="">Select invoice</option>' +
            payable.map(i => `<option value="${i.real_id}" data-balance="${i.balance_amount}" data-subtotal="${i.subtotal_amount}" data-discount="${i.discount_amount}" data-paid="${i.paid_amount}" data-gst-number="${escapeHtml(i.gst_number || "")}" data-gst-percent="${i.gst_percent || 0}">${escapeHtml(i.invoice_code)} — ${escapeHtml(i.customer_name || "Walk-in")} — Balance ${money(i.balance_amount)}</option>`).join("");
        if (preselectId) select.value = String(preselectId);
        updatePaymentBalanceField();
    }

    function updatePaymentBalanceField() {
        const select = document.getElementById("bp-pay-invoice");
        const opt = select.options[select.selectedIndex];
        document.getElementById("bp-pay-gst-number").value = opt ? (opt.dataset.gstNumber || "") : "";
        const existingGst = opt ? Number(opt.dataset.gstPercent || 0) : 0;
        document.getElementById("bp-pay-gst-percent").value = existingGst > 0 ? String(existingGst) : "";
        const existingDiscount = opt ? Number(opt.dataset.discount || 0) : 0;
        document.getElementById("bp-pay-discount").value = existingDiscount > 0 ? existingDiscount : "";
        recalcPaymentBalancePreview();
    }

    // Recomputes the "Balance Due" field live as Discount / GST % change,
    // so e.g. Total ₹110, Discount ₹10, GST 5% shows: (110 - 10) = 100,
    // + 5% of 100 = 5 -> ₹105 due, before the payment is actually submitted.
    function recalcPaymentBalancePreview() {
        const select = document.getElementById("bp-pay-invoice");
        const opt = select.options[select.selectedIndex];
        if (!opt || !opt.value) {
            document.getElementById("bp-pay-balance").value = "₹0.00";
            return;
        }
        const subtotal = Number(opt.dataset.subtotal || 0);
        const discount = Number(document.getElementById("bp-pay-discount").value || 0);
        const paid = Number(opt.dataset.paid || 0);
        const gstPercent = Number(document.getElementById("bp-pay-gst-percent").value || 0);
        const discounted = Math.max(0, subtotal - discount);
        const tax = Math.round((discounted * gstPercent / 100) * 100) / 100;
        const total = discounted + tax;
        const balance = Math.max(0, total - paid);
        document.getElementById("bp-pay-balance").value = money(balance);
    }

    window.openRecordPayment = function (invoiceId) {
        fillPaymentInvoiceOptions(invoiceId);
        if (window.bootstrap) {
            const el = document.getElementById("recordPaymentPanel");
            (bootstrap.Offcanvas.getInstance(el) || new bootstrap.Offcanvas(el)).show();
        }
    };

    window.cancelInvoiceRow = async function (invoiceId) {
        if (!confirm("Cancel this invoice? This can only be done before any payment is recorded.")) return;
        try {
            await apiJson("cancel_invoice.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ invoice_id: invoiceId, salon_id: salonId() }) });
            loadInvoices();
        } catch (error) {
            alert(error.message || "Could not cancel invoice");
        }
    };

    function setupBillingPage() {
        document.querySelectorAll("#bp-tabs .nav-link").forEach(tab => {
            tab.addEventListener("click", function (e) {
                e.preventDefault();
                document.querySelectorAll("#bp-tabs .nav-link").forEach(t => t.classList.remove("active"));
                this.classList.add("active");
                bpTab = this.dataset.tab;
                document.getElementById("bp-invoices-tab").style.display = bpTab === "invoices" ? "" : "none";
                document.getElementById("bp-payments-tab").style.display = bpTab === "payments" ? "" : "none";
                if (bpTab === "payments") loadPayments();
            });
        });

        document.getElementById("bp-search-btn")?.addEventListener("click", loadInvoices);
        document.getElementById("bp-search")?.addEventListener("keydown", function (e) {
            if (e.key === "Enter") { e.preventDefault(); loadInvoices(); }
        });
        document.getElementById("bp-status-filter")?.addEventListener("change", loadInvoices);

        const exportBtn = document.getElementById("bp-export-btn");
        if (exportBtn) exportBtn.addEventListener("click", function (e) {
            e.preventDefault();
            if (bpTab === "payments") {
                exportPaginatedTable("bp-payments", [
                    { label: "Paid At", value: "paid_at" },
                    { label: "Invoice", value: "invoice_code" },
                    { label: "Customer", value: item => item.customer_name || "" },
                    { label: "Amount", value: "amount" },
                    { label: "Method", value: "method" },
                    { label: "Reference", value: item => item.reference_no || "" }
                ], "payments.csv");
            } else {
                exportPaginatedTable("bp-invoices", [
                    { label: "Invoice", value: "invoice_code" },
                    { label: "Customer", value: item => item.customer_name || "" },
                    { label: "Phone", value: item => item.customer_phone || "" },
                    { label: "Date", value: item => (item.invoice_date || item.created_at || "").toString().slice(0, 16) },
                    { label: "Total", value: "total_amount" },
                    { label: "Paid", value: "paid_amount" },
                    { label: "Balance", value: "balance_amount" },
                    { label: "Payment Status", value: "payment_status" }
                ], "invoices.csv");
            }
        });

        document.getElementById("bp-record-payment-btn")?.addEventListener("click", function () {
            fillPaymentInvoiceOptions();
        });
        document.getElementById("bp-pay-invoice")?.addEventListener("change", updatePaymentBalanceField);
        document.getElementById("bp-pay-gst-percent")?.addEventListener("change", recalcPaymentBalancePreview);
        document.getElementById("bp-pay-discount")?.addEventListener("input", recalcPaymentBalancePreview);

        document.getElementById("bp-payment-form")?.addEventListener("submit", async function (e) {
            e.preventDefault();
            const alertBox = document.getElementById("bp-alert");
            alertBox.classList.add("d-none");

            const invoiceId = document.getElementById("bp-pay-invoice").value;
            if (!invoiceId) { alert("Select an invoice first."); return; }

            const gstNumber = document.getElementById("bp-pay-gst-number").value.trim();
            const gstPercent = document.getElementById("bp-pay-gst-percent").value;
            if (!gstNumber) { alert("GST Number is required."); return; }
            if (!/^[0-9A-Za-z]{15}$/.test(gstNumber)) { alert("GST Number must be 15 characters."); return; }
            if (!gstPercent) { alert("Select a GST %."); return; }

            const paidAtRaw = document.getElementById("bp-pay-date").value;
            const payload = {
                salon_id: salonId(),
                invoice_id: invoiceId,
                amount: document.getElementById("bp-pay-amount").value,
                method: document.getElementById("bp-pay-method").value,
                reference_no: document.getElementById("bp-pay-reference").value.trim(),
                note: document.getElementById("bp-pay-note").value.trim(),
                paid_at: paidAtRaw ? paidAtRaw.replace("T", " ") + ":00" : "",
                gst_number: gstNumber,
                gst_percent: gstPercent,
                discount_amount: document.getElementById("bp-pay-discount").value || 0
            };

            try {
                await apiJson("create_payment.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify(payload) });
                this.reset();
                if (window.bootstrap) {
                    const el = document.getElementById("recordPaymentPanel");
                    bootstrap.Offcanvas.getInstance(el)?.hide();
                }
                alertBox.textContent = "Payment recorded successfully.";
                alertBox.classList.remove("d-none");
                loadInvoices();
                loadPayments();
            } catch (error) {
                alert(error.message || "Could not record payment");
            }
        });

        loadInvoices();
    }

    // ------------------------------------------------------------------
    // APPOINTMENTS (appointments.html)
    // ------------------------------------------------------------------
    let apRefs = { branches: [], staff: [], services: [], main_services: [] };
    let apCache = [];
    let apView = "month";
    let apCursor = new Date();
    let apActiveId = null;

    const apStatusMeta = {
        SCHEDULED: { label: "Scheduled", badge: "bg-info", pill: "#6576ff" },
        CONFIRMED: { label: "Confirmed", badge: "bg-primary", pill: "#7c3aed" },
        CHECKED_IN: { label: "Checked In", badge: "bg-warning", pill: "#f4bd0e" },
        COMPLETED: { label: "Completed", badge: "bg-success", pill: "#1ee0ac" },
        CANCELLED: { label: "Cancelled", badge: "bg-danger", pill: "#e85347" },
        NO_SHOW: { label: "No Show", badge: "bg-secondary", pill: "#8094ae" }
    };

    function apStatus(status) {
        return apStatusMeta[status] || { label: status, badge: "bg-secondary", pill: "#8094ae" };
    }

    async function loadAppointmentRefs() {
        const refParams = new URLSearchParams();
        if (salonId()) refParams.set("salon_id", salonId());
        if (branchId()) refParams.set("branch_id", branchId());
        const data = await apiJson("get_appointment_references.php?" + refParams.toString(), { headers: authHeaders() });
        apRefs = data.data || { branches: [], staff: [], services: [], main_services: [] };

        const branchSelects = ["ap-book-branch"];
        branchSelects.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.innerHTML = '<option value="">All branches</option>' + apRefs.branches.map(b => `<option value="${b.id}">${escapeHtml(b.name)}</option>`).join("");
        });

        const staffSelects = ["ap-book-staff", "ap-filter-staff", "apd-staff"];
        staffSelects.forEach(id => {
            const el = document.getElementById(id);
            if (!el) return;
            const placeholder = id === "ap-filter-staff" ? '<option value="">All staff</option>' : '<option value="">Unassigned</option>';
            el.innerHTML = placeholder + apRefs.staff.map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join("");
        });

        // Service rows are created dynamically in the centered booking modal.
        window.apBookingServices = [];
    }

    // IMPORTANT: never use toISOString() here - it converts to UTC first,
    // which silently shifts the date by a day in timezones ahead of UTC
    // (like IST). This must stay a pure local-date formatter.
    const fmtDate = d => {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, "0");
        const day = String(d.getDate()).padStart(2, "0");
        return `${y}-${m}-${day}`;
    };

    function monthRange(cursor) {
        // Fetch the complete 6-week calendar window so the month grid can show
        // leading/trailing dates without hiding appointments from adjacent months.
        const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
        const start = new Date(first);
        start.setDate(first.getDate() - first.getDay());
        const end = new Date(start);
        end.setDate(start.getDate() + 41);
        return { start: fmtDate(start), end: fmtDate(end) };
    }

    const apStaffPalette = [
        { color: '#5b5bd6', bg: '#f0efff' },
        { color: '#0aa79d', bg: '#e9fbf8' },
        { color: '#e88916', bg: '#fff3df' },
        { color: '#e83e8c', bg: '#fff0f6' },
        { color: '#2188e8', bg: '#edf6ff' },
        { color: '#7c4dce', bg: '#f3edff' },
        { color: '#d45b5b', bg: '#fff0f0' },
        { color: '#4c8b5f', bg: '#eef8f0' }
    ];

    function apStaffColor(id) {
        const staff = Array.isArray(apRefs.staff) ? apRefs.staff : [];
        const index = Math.max(0, staff.findIndex(s => String(s.id) === String(id)));
        return apStaffPalette[index % apStaffPalette.length];
    }

    function apInitials(name) {
        const parts = String(name || 'Staff').trim().split(/\s+/).filter(Boolean);
        if (!parts.length) return 'ST';
        return parts.slice(0, 2).map(p => p.charAt(0)).join('').toUpperCase();
    }

    function renderApStaffPanel() {
        const list = document.getElementById('ap-staff-list');
        const count = document.getElementById('ap-staff-count');
        if (!list) return;

        const staff = Array.isArray(apRefs.staff) ? apRefs.staff.filter(s => s && s.id != null) : [];
        if (count) count.textContent = staff.length;

        list.innerHTML = staff.length ? staff.map(s => {
            const meta = apStaffColor(s.id);
            return `
                <div class="ap-staff-item" title="${escapeHtml(s.name || 'Staff')}">
                    <span class="ap-staff-avatar" style="background:${meta.color}">${escapeHtml(apInitials(s.name))}</span>
                    <span class="ap-staff-info">
                        <span class="ap-staff-name">${escapeHtml(s.name || 'Staff')}</span>
                        <span class="ap-staff-role">${escapeHtml(s.role || 'Staff member')}</span>
                    </span>
                </div>`;
        }).join('') : '<div class="text-soft p-2" style="font-size:11px;">No active staff found.</div>';
    }

    function weekRange(cursor) {
        const start = new Date(cursor);
        start.setDate(start.getDate() - start.getDay()); // back up to Sunday
        const end = new Date(start);
        end.setDate(end.getDate() + 6); // through Saturday
        return { start: fmtDate(start), end: fmtDate(end) };
    }

    async function loadAppointments() {
        if (!guardAuth() || !guardSalon()) return;
        const params = new URLSearchParams();
        if (salonId()) params.set("salon_id", salonId());
        const status = document.getElementById("ap-filter-status")?.value;
        if (status) params.set("status", status);
        const staffId = document.getElementById("ap-filter-staff")?.value;
        if (staffId) params.set("staff_id", staffId);

        if (apView === "month") {
            const { start, end } = monthRange(apCursor);
            params.set("start_date", start);
            params.set("end_date", end);
        } else if (apView === "week") {
            const { start, end } = weekRange(apCursor);
            params.set("start_date", start);
            params.set("end_date", end);
        } else if (apView === "day") {
            params.set("date", fmtDate(apCursor));
        } else {
            const date = document.getElementById("ap-filter-date")?.value;
            if (date) params.set("date", date);
        }

        const data = await apiJson("get_appointments.php?" + params.toString(), { headers: authHeaders() });
        apCache = data.data || [];

        if (apView === "list") {
            renderPaginatedTable("ap-list", apCache, apRow, "No appointments found");
        } else {
            renderApCalendar();
        }
    }

    function apRow(item) {
        const rowId = parseInt(item.real_id ?? item.id, 10) || 0;
        const meta = apStatus(item.status);
        const canEdit = item.status !== "COMPLETED" && item.status !== "CANCELLED";
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.appointment_code)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.customer_name || "—")}<br><small class="text-soft">${escapeHtml(item.customer_phone || "")}</small></span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.staff_name || "Unassigned")}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.branch_name || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml((item.start_time || "").toString().slice(0, 16))}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="badge ${meta.badge}">${meta.label}</span></div>
                <div class="nk-tb-col nk-tb-col-tools text-end">
                    <button class="btn btn-sm btn-outline-primary" onclick="window.openAppointmentDetails(${rowId})">${canEdit ? "Manage" : "View"}</button>
                </div>
            </div>
        `;
    }

    function apPill(a) {
        return `<div onclick="window.openAppointmentDetails(${parseInt(a.real_id ?? a.id, 10) || 0})" style="cursor:pointer;background:${apStatus(a.status).pill};color:#fff;border-radius:4px;padding:3px 7px;margin-bottom:3px;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
            ${escapeHtml((a.start_time || "").toString().slice(11, 16))} ${escapeHtml(a.customer_name || "")}${a.staff_name ? " · " + escapeHtml(a.staff_name) : ""}
        </div>`;
    }

    function renderApCalendar() {
        if (apView === "month") return renderMonthGrid();
        if (apView === "week") return renderWeekGrid();
        if (apView === "day") return renderDayAgenda();
    }

    function isApPastDate(dateStr) {
        const parts = String(dateStr || '').slice(0, 10).split('-').map(Number);
        if (parts.length !== 3 || parts.some(Number.isNaN)) return false;
        const selected = new Date(parts[0], parts[1] - 1, parts[2]);
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        return selected < today;
    }

    function renderMonthGrid() {
        const grid = document.getElementById('ap-calendar-grid');
        if (!grid) return;

        const year = apCursor.getFullYear();
        const month = apCursor.getMonth();
        const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        const todayStr = fmtDate(new Date());

        document.getElementById('ap-cal-title').textContent = monthNames[month] + ' ' + year;
        renderApStaffPanel();

        const firstOfMonth = new Date(year, month, 1);
        const calendarStart = new Date(firstOfMonth);
        calendarStart.setDate(firstOfMonth.getDate() - firstOfMonth.getDay());

        const byDate = {};
        apCache.forEach(item => {
            const d = String(item.start_time || '').slice(0, 10);
            if (d) (byDate[d] = byDate[d] || []).push(item);
        });

        const staffIdFor = item => {
            if (item.staff_id != null && String(item.staff_id).trim() !== '') return String(item.staff_id);
            if (Array.isArray(item.services)) {
                const serviceStaff = item.services.find(x => x && x.staff_id != null && String(x.staff_id).trim() !== '');
                if (serviceStaff) return String(serviceStaff.staff_id);
            }
            return '';
        };

        const eventMarkup = item => {
            const rowId = parseInt(item.real_id ?? item.id, 10) || 0;
            const staffId = staffIdFor(item);
            const staffMeta = staffId ? apStaffColor(staffId) : { color: '#8094ae', bg: '#f3f5f8' };
            const statusMeta = apStatus(item.status);
            const time = escapeHtml(String(item.start_time || '').slice(11, 16));
            const customer = escapeHtml(item.customer_name || 'Walk-in');
            const service = escapeHtml(item.service_name || 'Appointment');
            const staffName = escapeHtml(item.staff_name || 'Unassigned');
            return `
                <button type="button" class="ap-event" onclick="window.openAppointmentDetails(${rowId})"
                    style="--ap-event-color:${staffMeta.color};--ap-event-bg:${staffMeta.bg}"
                    title="${time} · ${customer} · ${service} · ${staffName} · ${escapeHtml(statusMeta.label)}">
                    <span class="ap-event-time">${time || '—'} · ${staffName}</span>
                    <span class="ap-event-main">${customer}</span>
                    <span class="ap-event-service">${service}</span>
                </button>`;
        };

        let html = '';
        for (let i = 0; i < 42; i++) {
            const cellDate = new Date(calendarStart);
            cellDate.setDate(calendarStart.getDate() + i);
            const dateStr = fmtDate(cellDate);
            const isOtherMonth = cellDate.getMonth() !== month;
            const isToday = dateStr === todayStr;
            const isPast = isApPastDate(dateStr);
            const dayAppointments = (byDate[dateStr] || []).slice().sort((a, b) => String(a.start_time || '').localeCompare(String(b.start_time || '')));
            const visible = dayAppointments.slice(0, 2);
            const more = dayAppointments.length - visible.length;

            html += `
                <div class="ap-day-cell ap-calendar-date-click${isOtherMonth ? ' ap-other-month' : ''}${isToday ? ' ap-today' : ''}${isPast ? ' ap-past-date' : ''}" data-date="${dateStr}" role="button" tabindex="${isPast ? '-1' : '0'}" aria-disabled="${isPast ? 'true' : 'false'}" aria-label="${isPast ? 'Past date ' + dateStr : 'Book appointment on ' + dateStr}" title="${isPast ? 'Past dates cannot be selected' : 'Click to book an appointment on ' + dateStr}">
                    <div class="ap-day-head">
                        <span class="ap-day-number">${cellDate.getDate()}</span>
                        ${dayAppointments.length ? `<span class="ap-day-total">${dayAppointments.length} appt${dayAppointments.length === 1 ? '' : 's'}</span>` : ''}
                    </div>
                    <div class="ap-day-events">
                        ${visible.map(eventMarkup).join('')}
                        ${more > 0 ? `<button type="button" class="ap-more" onclick="window.apOpenDay('${dateStr}')">+${more} more</button>` : ''}
                        ${!dayAppointments.length ? '<div class="ap-empty-day"></div>' : ''}
                    </div>
                </div>`;
        }

        grid.className = 'ap-calendar-grid ap-month-grid';
        grid.innerHTML = html;
    }

    window.apOpenDay = function(dateStr) {
        const date = new Date(String(dateStr) + 'T12:00:00');
        if (Number.isNaN(date.getTime())) return;
        apCursor = date;
        apView = 'day';
        const buttons = {
            month: document.getElementById('ap-view-month-btn'),
            week: document.getElementById('ap-view-week-btn'),
            day: document.getElementById('ap-view-day-btn'),
            list: document.getElementById('ap-view-list-btn')
        };
        Object.entries(buttons).forEach(([key, btn]) => {
            if (!btn) return;
            btn.classList.toggle('active', key === 'day');
        });
        const calendar = document.getElementById('ap-calendar-view');
        const list = document.getElementById('ap-list-view');
        if (calendar) calendar.style.display = '';
        if (list) list.style.display = 'none';
        loadAppointments();
    };

    function renderWeekGrid() {
        const grid = document.getElementById("ap-calendar-grid");
        if (!grid) return;
        grid.className = 'ap-calendar-grid ap-week-grid';

        const { start } = weekRange(apCursor);
        const weekStart = new Date(start + "T00:00:00");
        const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const weekEnd = new Date(weekStart); weekEnd.setDate(weekEnd.getDate() + 6);
        document.getElementById("ap-cal-title").textContent =
            `${monthNames[weekStart.getMonth()]} ${weekStart.getDate()} – ${monthNames[weekEnd.getMonth()]} ${weekEnd.getDate()}, ${weekEnd.getFullYear()}`;

        const byDate = {};
        apCache.forEach(item => {
            const d = (item.start_time || "").toString().slice(0, 10);
            (byDate[d] = byDate[d] || []).push(item);
        });

        const todayStr = fmtDate(new Date());
        const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

        let html = '<div style="display:grid;grid-template-columns:repeat(7,1fr);">';
        for (let i = 0; i < 7; i++) {
            const cellDate = new Date(weekStart); cellDate.setDate(cellDate.getDate() + i);
            const dateStr = fmtDate(cellDate);
            const dayAppointments = byDate[dateStr] || [];
            const isToday = dateStr === todayStr;
            const isPast = isApPastDate(dateStr);

            html += `<div class="ap-calendar-date-click${isPast ? ' ap-past-date' : ''}" data-date="${dateStr}" role="button" tabindex="${isPast ? '-1' : '0'}" aria-disabled="${isPast ? 'true' : 'false'}" aria-label="${isPast ? 'Past date ' + dateStr : 'Book appointment on ' + dateStr}" title="${isPast ? 'Past dates cannot be selected' : 'Click to book an appointment on ' + dateStr}" style="min-height:320px;border:1px solid #e5e9f2;padding:8px;cursor:${isPast ? 'not-allowed' : 'pointer'};${isToday ? "background:#f4f6ff;" : ""}">
                <div class="text-center mb-2">
                    <div style="font-size:12px;color:#8094ae;">${dayNames[i]}</div>
                    <div style="font-size:16px;font-weight:600;${isToday ? "color:#6576ff;" : ""}">${cellDate.getDate()}</div>
                </div>
                ${dayAppointments.length ? dayAppointments.map(apPill).join("") : `<div class="text-center text-soft" style="font-size:11px;">No appointments</div>`}
            </div>`;
        }
        html += "</div>";
        grid.innerHTML = html;
    }

    function renderDayAgenda() {
        const grid = document.getElementById("ap-calendar-grid");
        if (!grid) return;
        grid.className = 'ap-calendar-grid ap-day-grid';

        const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
        const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
        document.getElementById("ap-cal-title").textContent =
            `${dayNames[apCursor.getDay()]}, ${monthNames[apCursor.getMonth()]} ${apCursor.getDate()}, ${apCursor.getFullYear()}`;

        const dayAppointments = [...apCache].sort((a, b) => (a.start_time || "").localeCompare(b.start_time || ""));

        if (!dayAppointments.length) {
            grid.innerHTML = `<div class="text-center text-soft py-5">No appointments on this day.</div>`;
            return;
        }

        grid.innerHTML = dayAppointments.map(a => {
            const meta = apStatus(a.status);
            const rowId = parseInt(a.real_id ?? a.id, 10) || 0;
            return `
                <div onclick="window.openAppointmentDetails(${rowId})" style="cursor:pointer;display:flex;align-items:center;gap:12px;padding:12px 16px;border-bottom:1px solid #e5e9f2;">
                    <div style="width:70px;font-weight:600;">${escapeHtml((a.start_time || "").toString().slice(11, 16))}</div>
                    <div style="width:6px;height:36px;border-radius:3px;background:${meta.pill};"></div>
                    <div class="flex-grow-1">
                        <div class="fw-medium">${escapeHtml(a.customer_name || "Walk-in")}</div>
                        <div class="text-soft" style="font-size:12px;">${escapeHtml(a.service_name || "—")} · ${escapeHtml(a.staff_name || "Unassigned")} · ${escapeHtml(a.branch_name || "")}</div>
                    </div>
                    <span class="badge ${meta.badge}">${meta.label}</span>
                </div>
            `;
        }).join("");
    }

    window.openAppointmentDetails = async function (id) {
        const item = apCache.find(a => (parseInt(a.real_id ?? a.id, 10) || 0) === id);
        if (!item) return;
        apActiveId = id;

        const meta = apStatus(item.status);
        document.getElementById("apd-code").textContent = item.appointment_code;
        document.getElementById("apd-status").innerHTML = `<span class="badge ${meta.badge}">${meta.label}</span>`;
        document.getElementById("apd-customer").textContent = item.customer_name || "—";
        document.getElementById("apd-phone").textContent = item.customer_phone || "—";
        document.getElementById("apd-branch").textContent = item.branch_name || "—";
        document.getElementById("apd-staff-name").textContent = item.staff_name ? (item.staff_name + (item.staff_role ? " · " + item.staff_role : "")) : "Unassigned";
        document.getElementById("apd-starts").textContent = item.start_time || "—";
        document.getElementById("apd-ends").textContent = item.end_time || "—";
        document.getElementById("apd-duration").textContent = (item.duration_minutes || 0) + " minutes";
        document.getElementById("apd-created-by").textContent = item.created_by_name || "—";
        document.getElementById("apd-amount").textContent = money(item.estimated_amount || 0);
        document.getElementById("apd-total").textContent = money(item.estimated_amount || 0);
        document.getElementById("apd-note").value = item.booking_note || "";

        const detailServices = Array.isArray(item.services) && item.services.length ? item.services : (item.service_name ? [{service_name:item.service_name, duration_minutes:item.duration_minutes || 0, line_total:item.estimated_amount || 0}] : []);
        document.getElementById("apd-services-body").innerHTML = detailServices.length
            ? detailServices.map(s => `<tr><td>${escapeHtml(s.service_name || "—")}</td><td>${Number(s.duration_minutes || 0)} min</td><td class="text-end">${money(s.line_total ?? s.price ?? 0)}</td></tr>`).join("")
            : `<tr><td colspan="3" class="text-soft">No service attached</td></tr>`;

        const editable = item.status !== "COMPLETED" && item.status !== "CANCELLED";
        document.getElementById("apd-edit-wrap").style.display = editable ? "" : "none";
        if (editable) {
            const [d, t] = (item.start_time || "").toString().split(" ");
            document.getElementById("apd-date").value = d || "";
            document.getElementById("apd-time").value = (t || "").slice(0, 5);
            document.getElementById("apd-staff").value = item.staff_id || "";
        }

        const nextSteps = {
            SCHEDULED: ["CONFIRMED", "CHECKED_IN", "COMPLETED", "CANCELLED", "NO_SHOW"],
            CONFIRMED: ["CHECKED_IN", "COMPLETED", "CANCELLED", "NO_SHOW"],
            CHECKED_IN: ["COMPLETED", "CANCELLED", "NO_SHOW"],
            COMPLETED: [],
            CANCELLED: [],
            NO_SHOW: []
        };
        const actions = nextSteps[item.status] || [];
        document.getElementById("apd-status-actions").innerHTML = actions.length
            ? actions.map(s => `<button type="button" class="btn btn-sm btn-outline-dark" onclick="window.setAppointmentStatus('${s}')">${apStatus(s).label}</button>`).join("")
            : `<span class="text-soft">No further status changes</span>`;

        const invoiceBtn = document.getElementById("apd-invoice-btn");
        const invoiceEligible = ["COMPLETED", "CANCELLED", "NO_SHOW"].includes(item.status);
        if (invoiceEligible) {
            invoiceBtn.href = new URL("html/crm/view-invoice.html", document.baseURI).href + "?appointment_id=" + id;
            invoiceBtn.classList.remove("d-none");
        } else {
            invoiceBtn.classList.add("d-none");
        }

        // Customer account sidebar - wallet balance + outstanding invoice
        // balance. Fetched separately so a slow/failed lookup never blocks
        // showing the rest of the appointment.
        const walletEl = document.getElementById("apd-wallet");
        const outstandingEl = document.getElementById("apd-outstanding");
        walletEl.textContent = "…";
        outstandingEl.textContent = "…";
        if (item.customer_id) {
            apiJson("get_customer.php?id=" + encodeURIComponent(item.customer_id) + "&salon_id=" + encodeURIComponent(salonId()), { headers: authHeaders() })
                .then(custData => {
                    const cust = custData.data;
                    walletEl.textContent = money(cust.wallet_balance || 0);
                    if (cust.phone) {
                        return apiJson("get_invoices.php?salon_id=" + encodeURIComponent(salonId()) + "&search=" + encodeURIComponent(cust.phone), { headers: authHeaders() });
                    }
                    return null;
                })
                .then(invData => {
                    if (!invData) { outstandingEl.textContent = money(0); return; }
                    const total = (invData.data || []).reduce((sum, inv) => sum + Number(inv.balance_amount || 0), 0);
                    outstandingEl.textContent = money(total);
                })
                .catch(() => { walletEl.textContent = "—"; outstandingEl.textContent = "—"; });
        } else {
            walletEl.textContent = "—";
            outstandingEl.textContent = "—";
        }

        if (window.bootstrap) {
            const el = document.getElementById("appointmentDetailsPanel");
            (bootstrap.Modal.getInstance(el) || new bootstrap.Modal(el)).show();
        }
    };

    window.setAppointmentStatus = async function (status) {
        if (!apActiveId) return;
        try {
            await apiJson("update_appointment_status.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ id: apActiveId, status, salon_id: salonId() }) });
            if (window.bootstrap) bootstrap.Modal.getInstance(document.getElementById("appointmentDetailsPanel"))?.hide();
            loadAppointments();
        } catch (error) {
            alert(error.message || "Could not update status");
        }
    };

    function setupAppointmentsPage() {
        const apRefsReady = loadAppointmentRefs();
        apRefsReady.then(loadAppointments);

        const viewButtons = {
            month: document.getElementById("ap-view-month-btn"),
            week: document.getElementById("ap-view-week-btn"),
            day: document.getElementById("ap-view-day-btn"),
            list: document.getElementById("ap-view-list-btn")
        };

        function setApView(view) {
            apView = view;
            Object.entries(viewButtons).forEach(([key, btn]) => {
                if (!btn) return;
                btn.classList.toggle("active", key === view);
                btn.classList.toggle("btn-primary", false);
                btn.classList.toggle("btn-outline-primary", false);
            });
            document.getElementById("ap-calendar-view").style.display = view === "list" ? "none" : "";
            document.getElementById("ap-list-view").style.display = view === "list" ? "" : "none";
            loadAppointments();
        }

        viewButtons.month?.addEventListener("click", () => setApView("month"));
        viewButtons.week?.addEventListener("click", () => setApView("week"));
        viewButtons.day?.addEventListener("click", () => setApView("day"));
        viewButtons.list?.addEventListener("click", () => setApView("list"));

        document.getElementById("ap-cal-prev")?.addEventListener("click", function () {
            if (apView === "month") apCursor.setMonth(apCursor.getMonth() - 1);
            else if (apView === "week") apCursor.setDate(apCursor.getDate() - 7);
            else apCursor.setDate(apCursor.getDate() - 1);
            loadAppointments();
        });
        document.getElementById("ap-cal-next")?.addEventListener("click", function () {
            if (apView === "month") apCursor.setMonth(apCursor.getMonth() + 1);
            else if (apView === "week") apCursor.setDate(apCursor.getDate() + 7);
            else apCursor.setDate(apCursor.getDate() + 1);
            loadAppointments();
        });
        document.getElementById("ap-cal-today")?.addEventListener("click", function () {
            apCursor = new Date();
            loadAppointments();
        });

        // Calendar date click = the exact same Book Appointment popup as the
        // "+ Book appointment" button. Event delegation is intentional because
        // month/week cells are rebuilt every time the calendar is rendered.
        const apCalendarGrid = document.getElementById("ap-calendar-grid");
        apCalendarGrid?.addEventListener("click", function (event) {
            if (event.target.closest(".ap-event, .ap-more, button, a, input, select, textarea")) return;
            const cell = event.target.closest(".ap-calendar-date-click[data-date]");
            if (!cell || !apCalendarGrid.contains(cell)) return;
            if (cell.classList.contains("ap-past-date") || isApPastDate(cell.getAttribute("data-date"))) {
                event.preventDefault();
                event.stopPropagation();
                return;
            }
            event.preventDefault();
            openBookingModalForDate(cell.getAttribute("data-date"));
        });

        apCalendarGrid?.addEventListener("keydown", function (event) {
            if (event.key !== "Enter" && event.key !== " ") return;
            if (event.target.closest(".ap-event, .ap-more, button, a, input, select, textarea")) return;
            const cell = event.target.closest(".ap-calendar-date-click[data-date]");
            if (!cell || !apCalendarGrid.contains(cell)) return;
            if (cell.classList.contains("ap-past-date") || isApPastDate(cell.getAttribute("data-date"))) {
                event.preventDefault();
                event.stopPropagation();
                return;
            }
            event.preventDefault();
            openBookingModalForDate(cell.getAttribute("data-date"));
        });

        document.getElementById("ap-filter-date")?.addEventListener("change", loadAppointments);
        document.getElementById("ap-filter-status")?.addEventListener("change", loadAppointments);
        document.getElementById("ap-filter-staff")?.addEventListener("change", loadAppointments);
        document.getElementById("ap-clear-filters-btn")?.addEventListener("click", function () {
            document.getElementById("ap-filter-date").value = "";
            document.getElementById("ap-filter-status").value = "";
            document.getElementById("ap-filter-staff").value = "";
            loadAppointments();
        });

        // --------------------------------------------------------------
        // Centered Book Appointment modal
        // --------------------------------------------------------------
        const bookingServices = [];
        let customerSearchTimer = null;

        function setDefaultBookingStart(){
            const el = document.getElementById("ap-book-start");
            if (!el || el.value) return;
            const d = new Date();
            d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
            const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
            el.value = local.toISOString().slice(0, 16);
        }

        // Open the exact same Bootstrap Book Appointment modal used by the
        // top "+ Book appointment" button. When a calendar date is clicked,
        // preserve that date in the Start time field instead of opening a
        // different booking UI or navigating away from the appointments page.
        function openBookingModalForDate(dateStr){
            const modalEl = document.getElementById("bookAppointmentPanel");
            if (!modalEl) return;

            let selectedDate = String(dateStr || "").slice(0, 10);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(selectedDate)) {
                selectedDate = fmtDate(new Date());
            }

            const startEl = document.getElementById("ap-book-start");
            if (startEl) {
                // Keep the current time where possible, but always replace the
                // date with the calendar date that the user clicked.
                let time = "09:00";
                if (startEl.value && startEl.value.includes("T")) {
                    time = startEl.value.split("T")[1].slice(0, 5) || time;
                }
                startEl.value = `${selectedDate}T${time}`;
            }

            if (window.bootstrap && bootstrap.Modal) {
                (bootstrap.Modal.getInstance(modalEl) || new bootstrap.Modal(modalEl)).show();
            } else if (window.jQuery && typeof window.jQuery(modalEl).modal === "function") {
                window.jQuery(modalEl).modal("show");
            } else {
                // Fallback for an older/partially loaded Bootstrap bundle.
                modalEl.classList.add("show");
                modalEl.style.display = "block";
                modalEl.removeAttribute("aria-hidden");
                modalEl.setAttribute("aria-modal", "true");
                document.body.classList.add("modal-open");
            }
        }

        window.openBookingModalForDate = openBookingModalForDate;

        function customerNameForId(id){
            const c = window.apSelectedCustomer;
            return c && Number(c.id) === Number(id) ? c.name : "";
        }

        function renderCustomerResults(rows){
            const box = document.getElementById("ap-customer-results");
            if (!box) return;
            if (!rows.length) {
                box.innerHTML = '<div class="px-3 py-3 text-soft">No matching customer found.</div>';
            } else {
                box.innerHTML = rows.slice(0, 8).map(c => `
                    <div class="ap-customer-result" data-customer-id="${c.id}">
                        <div class="fw-medium">${escapeHtml(c.name || "—")}</div>
                        <div class="small text-soft">${escapeHtml(c.phone || "No phone")}</div>
                    </div>`).join("");
                box.querySelectorAll(".ap-customer-result").forEach(el => el.addEventListener("click", function(){
                    const id = Number(this.dataset.customerId);
                    const c = rows.find(x => Number(x.id) === id);
                    if (!c) return;
                    window.apSelectedCustomer = c;
                    document.getElementById("ap-book-customer-id").value = c.id;
                    document.getElementById("ap-book-customer").value = c.name || c.phone || "";
                    document.getElementById("ap-selected-customer").textContent = c.phone ? c.phone : "";
                    box.classList.add("d-none");
                }));
            }
            box.classList.remove("d-none");
        }

        async function searchAppointmentCustomers(term){
            if (!term || term.length < 2) {
                document.getElementById("ap-customer-results")?.classList.add("d-none");
                return;
            }
            try {
                const data = await apiJson("get_customers.php?salon_id=" + encodeURIComponent(salonId()) + "&status=1&search=" + encodeURIComponent(term), { headers: authHeaders() });
                renderCustomerResults(data.data || []);
            } catch(e) {
                document.getElementById("ap-customer-results")?.classList.add("d-none");
            }
        }

        function serviceOptions(selected){
            return '<option value="">Select service</option>' + apRefs.services.map(s =>
                `<option value="${s.id}" ${Number(s.id) === Number(selected) ? "selected" : ""}>${escapeHtml(s.name)} — ${money(s.price)} (${s.duration || 0} min)</option>`
            ).join("");
        }

        function staffOptions(selected){
            return '<option value="">Primary staff</option>' + apRefs.staff.map(s =>
                `<option value="${s.id}" ${Number(s.id) === Number(selected) ? "selected" : ""}>${escapeHtml(s.name)}</option>`
            ).join("");
        }

        function addBookingService(serviceId = "", staffId = ""){
            const sid = Number(serviceId) || 0;
            const exists = bookingServices.some(row => Number(row.serviceId) === sid && sid > 0);
            if (sid && exists) return;
            bookingServices.push({ serviceId: sid, staffId: Number(staffId) || 0 });
            renderBookingServices();
        }

        function renderBookingServices(){
            const body = document.getElementById("ap-book-services-body");
            if (!body) return;
            if (!bookingServices.length) {
                body.innerHTML = '<tr><td colspan="6" class="text-center text-soft py-4">No services added yet.</td></tr>';
                updateBookingSummary();
                return;
            }
            body.innerHTML = bookingServices.map((row, i) => {
                const svc = apRefs.services.find(x => Number(x.id) === Number(row.serviceId));
                const price = svc ? Number(svc.price || 0) : 0;
                const gst = svc ? Number(svc.gst_percent || 0) : 0;
                const total = price + (price * gst / 100);
                return `<tr data-index="${i}">
                    <td><select class="form-select ap-service-select ap-row-service">${serviceOptions(row.serviceId)}</select></td>
                    <td><select class="form-select ap-row-staff">${staffOptions(row.staffId)}</select></td>
                    <td class="text-end fw-medium">${money(price)}</td>
                    <td>${svc ? escapeHtml(String(gst)) + '%' : '—'}</td>
                    <td class="text-end fw-medium">${money(total)}</td>
                    <td class="text-center"><button type="button" class="btn btn-sm btn-icon btn-outline-danger ap-remove-service" title="Remove"><em class="icon ni ni-trash"></em></button></td>
                </tr>`;
            }).join("");

            body.querySelectorAll("tr[data-index]").forEach(tr => {
                const i = Number(tr.dataset.index);
                tr.querySelector(".ap-row-service").addEventListener("change", e => {
                    const newId = Number(e.target.value) || 0;
                    if (newId && bookingServices.some((x, idx) => idx !== i && Number(x.serviceId) === newId)) {
                        e.target.value = String(bookingServices[i].serviceId || "");
                        return;
                    }
                    bookingServices[i].serviceId = newId;
                    renderBookingServices();
                });
                tr.querySelector(".ap-row-staff").addEventListener("change", e => {
                    bookingServices[i].staffId = Number(e.target.value) || 0;
                    updateBookingSummary();
                });
                tr.querySelector(".ap-remove-service").addEventListener("click", () => {
                    const removedId = Number(bookingServices[i]?.serviceId || 0);
                    bookingServices.splice(i, 1);
                    renderBookingServices();
                    const cb = document.querySelector(`#ap-service-picker-list .ap-service-picker-check[data-service-id="${removedId}"]`);
                    if (cb) cb.checked = false;
                    updateAppointmentServicePickerCount();
                });
            });
            updateBookingSummary();
        }

        function updateBookingSummary(){
            let subtotal = 0, gstTotal = 0, duration = 0, primaryStaff = null;
            bookingServices.forEach(row => {
                const svc = apRefs.services.find(x => Number(x.id) === Number(row.serviceId));
                if (!svc) return;
                const price = Number(svc.price || 0), gst = Number(svc.gst_percent || 0);
                subtotal += price;
                gstTotal += price * gst / 100;
                duration += Number(svc.duration || 30);
                if (!primaryStaff && row.staffId) primaryStaff = apRefs.staff.find(x => Number(x.id) === Number(row.staffId));
            });
            const startRaw = document.getElementById("ap-book-start")?.value;
            let endText = "—";
            if (startRaw && duration) {
                const end = new Date(startRaw);
                end.setMinutes(end.getMinutes() + duration);
                endText = end.toLocaleString([], {year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit"});
            }
            document.getElementById("ap-summary-count").textContent = bookingServices.filter(x => x.serviceId).length;
            document.getElementById("ap-summary-staff").textContent = primaryStaff?.name || "—";
            document.getElementById("ap-summary-duration").textContent = duration + " min";
            document.getElementById("ap-summary-end").textContent = endText;
            document.getElementById("ap-summary-subtotal").textContent = money(subtotal);
            document.getElementById("ap-summary-gst").textContent = money(gstTotal);
            document.getElementById("ap-summary-total").textContent = money(subtotal + gstTotal);
        }

        // ------------------------------------------------------------------
        // Appointment service picker — same interaction model as Create Job.
        // ------------------------------------------------------------------
        function appointmentServiceMainName(service){
            const main = (apRefs.main_services || []).find(m => String(m.id) === String(service.main_service_id));
            return main?.name || "";
        }

        function populateAppointmentServicePickerFilters(){
            const staffSelect = document.getElementById("ap-service-picker-staff");
            const mainSelect = document.getElementById("ap-service-picker-main");
            if (staffSelect) {
                const currentStaff = staffSelect.value || "";
                staffSelect.innerHTML = '<option value="">Assign later</option>' +
                    (apRefs.staff || []).map(s => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`).join("");
                if ((apRefs.staff || []).some(s => String(s.id) === String(currentStaff))) staffSelect.value = currentStaff;
            }
            if (mainSelect) {
                const currentMain = mainSelect.value || "";
                mainSelect.innerHTML = '<option value="">Select main service</option>' +
                    (apRefs.main_services || []).map(m => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.name)}</option>`).join("");
                if ((apRefs.main_services || []).some(m => String(m.id) === String(currentMain))) mainSelect.value = currentMain;
            }
        }

        function selectedAppointmentServiceIds(){
            return new Set(bookingServices.map(row => String(row.serviceId || "")).filter(Boolean));
        }

        function updateAppointmentServicePickerCount(){
            const count = document.getElementById("ap-service-picker-count");
            if (count) count.textContent = `${selectedAppointmentServiceIds().size} selected`;
        }

        function renderAppointmentServicePicker(){
            const list = document.getElementById("ap-service-picker-list");
            if (!list) return;
            const selected = selectedAppointmentServiceIds();
            const search = String(document.getElementById("ap-service-picker-search")?.value || "").trim().toLowerCase();
            const selectedMain = String(document.getElementById("ap-service-picker-main")?.value || "");

            const available = (apRefs.services || []).filter(service => {
                if (selectedMain && String(service.main_service_id || "") !== selectedMain) return false;
                if (!search) return true;
                const haystack = `${service.name || ""} ${appointmentServiceMainName(service)}`.toLowerCase();
                return haystack.includes(search);
            });

            updateAppointmentServicePickerCount();
            if (!available.length) {
                list.innerHTML = `<div class="ap-service-picker-empty">${search ? "No services match your search." : "No services are available under this main service."}</div>`;
                return;
            }

            list.innerHTML = available.map(service => {
                const sid = String(service.id);
                const checked = selected.has(sid) ? "checked" : "";
                const mainName = appointmentServiceMainName(service);
                const duration = Number(service.duration || 0);
                const gst = Number(service.gst_percent ?? 0);
                return `
                    <label class="ap-service-picker-item mb-0">
                        <input type="checkbox" class="ap-service-picker-check" data-service-id="${escapeHtml(sid)}" ${checked}>
                        <span class="flex-grow-1">
                            <span class="ap-service-picker-name d-block">${escapeHtml(service.name || "Service")}</span>
                            <span class="ap-service-picker-meta">${mainName ? escapeHtml(mainName) + " · " : ""}${money(service.price)}${duration ? " · " + duration + " min" : ""} · GST ${gst}%</span>
                        </span>
                    </label>`;
            }).join("");
        }

        function openAppointmentServicePicker(){
            populateAppointmentServicePickerFilters();
            const search = document.getElementById("ap-service-picker-search");
            if (search) search.value = "";
            renderAppointmentServicePicker();
            const modalEl = document.getElementById("apServicePickerModal");
            if (window.bootstrap && modalEl) {
                (bootstrap.Modal.getInstance(modalEl) || new bootstrap.Modal(modalEl)).show();
            } else {
                alert("Service picker could not be opened.");
            }
        }

        function handleAppointmentServicePickerChange(event){
            const checkbox = event.target.closest(".ap-service-picker-check");
            if (!checkbox) return;
            const serviceId = checkbox.dataset.serviceId || "";
            if (!serviceId) return;
            const selectedStaff = String(document.getElementById("ap-service-picker-staff")?.value || "");

            if (checkbox.checked) {
                addBookingService(serviceId, selectedStaff);
            } else {
                for (let i = bookingServices.length - 1; i >= 0; i--) {
                    if (String(bookingServices[i].serviceId) === String(serviceId)) bookingServices.splice(i, 1);
                }
                renderBookingServices();
            }
            renderAppointmentServicePicker();
        }

        const bookModal = document.getElementById("bookAppointmentPanel");
        bookModal?.addEventListener("show.bs.modal", function(){
            setDefaultBookingStart();
            // Start every new appointment with ZERO service rows. Services are
            // added only through the Create Job-style + Service picker.
            bookingServices.splice(0, bookingServices.length);
            renderBookingServices();
            document.getElementById("ap-book-customer-id").value = "";
            document.getElementById("ap-book-customer").value = "";
            document.getElementById("ap-selected-customer").textContent = "";
            document.getElementById("ap-book-alert")?.classList.add("d-none");
            document.getElementById("ap-book-submit")?.removeAttribute("disabled");
        });
        bookModal?.addEventListener("hidden.bs.modal", function(){
            document.getElementById("ap-customer-results")?.classList.add("d-none");
        });
        document.getElementById("ap-add-service")?.addEventListener("click", async function () { await apRefsReady; openAppointmentServicePicker(); });
        document.getElementById("ap-service-picker-search")?.addEventListener("input", renderAppointmentServicePicker);
        document.getElementById("ap-service-picker-main")?.addEventListener("change", function () {
            const search = document.getElementById("ap-service-picker-search");
            if (search) search.value = "";
            renderAppointmentServicePicker();
        });
        document.getElementById("ap-service-picker-staff")?.addEventListener("change", function () {
            // Staff is applied to services when they are checked. Existing rows
            // remain unchanged so each row can still be assigned independently.
        });
        document.getElementById("ap-service-picker-list")?.addEventListener("change", handleAppointmentServicePickerChange);
        document.getElementById("apServicePickerModal")?.addEventListener("hidden.bs.modal", function () {
            const search = document.getElementById("ap-service-picker-search");
            if (search) search.value = "";
        });
        document.getElementById("ap-book-start")?.addEventListener("change", updateBookingSummary);
        document.getElementById("ap-book-customer")?.addEventListener("input", function(){
            document.getElementById("ap-book-customer-id").value = "";
            window.apSelectedCustomer = null;
            clearTimeout(customerSearchTimer);
            customerSearchTimer = setTimeout(() => searchAppointmentCustomers(this.value.trim()), 250);
        });
        document.addEventListener("click", e => {
            if (!e.target.closest(".ap-customer-wrap")) document.getElementById("ap-customer-results")?.classList.add("d-none");
        });

        document.getElementById("book-appointment-form")?.addEventListener("submit", async function (e) {
            e.preventDefault();
            const alertBox = document.getElementById("ap-book-alert");
            alertBox.classList.add("d-none");
            const customerId = Number(document.getElementById("ap-book-customer-id").value || 0);
            const customerText = document.getElementById("ap-book-customer").value.trim();
            const start = document.getElementById("ap-book-start").value;
            const selected = bookingServices.filter(x => x.serviceId);
            if (!customerId) { alertBox.textContent = "Please select a customer from the search results."; alertBox.classList.remove("d-none"); return; }
            if (!start) { alertBox.textContent = "Please select the appointment start time."; alertBox.classList.remove("d-none"); return; }
            if (!selected.length) { alertBox.textContent = "Please add at least one service."; alertBox.classList.remove("d-none"); return; }

            const payload = {
                salon_id: salonId(),
                branch_id: document.getElementById("ap-book-branch").value || null,
                customer_id: customerId,
                customer_name: customerText,
                start_time: start.replace("T", " ") + ":00",
                status: document.getElementById("ap-book-status").value,
                services: selected.map(x => ({ service_id: x.serviceId, staff_id: x.staffId || null })),
                booking_note: document.getElementById("ap-book-note").value.trim(),
                internal_note: document.getElementById("ap-book-internal-note").value.trim()
            };

            const submit = document.getElementById("ap-book-submit");
            submit.disabled = true;
            try {
                await apiJson("create_appointment.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify(payload) });
                if (window.bootstrap) bootstrap.Modal.getInstance(bookModal)?.hide();
                this.reset();
                bookingServices.splice(0, bookingServices.length);
                loadAppointments();
            } catch (error) {
                alertBox.textContent = error.message || "Could not book appointment";
                alertBox.classList.remove("d-none");
            } finally { submit.disabled = false; }
        });

        document.getElementById("apd-save-btn")?.addEventListener("click", async function () {
            if (!apActiveId) return;
            const date = document.getElementById("apd-date").value;
            const time = document.getElementById("apd-time").value;
            const payload = {
                id: apActiveId,
                salon_id: salonId(),
                start_time: date + " " + time + ":00",
                staff_id: document.getElementById("apd-staff").value || null,
                booking_note: document.getElementById("apd-note").value.trim()
            };
            try {
                await apiJson("update_appointment.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify(payload) });
                if (window.bootstrap) bootstrap.Modal.getInstance(document.getElementById("appointmentDetailsPanel"))?.hide();
                loadAppointments();
            } catch (error) {
                alert(error.message || "Could not save changes");
            }
        });

        document.getElementById("ap-export-excel-btn")?.addEventListener("click", function (e) {
            e.preventDefault();
            exportRowsAsExcelFile("appointments.xls",
                ["Code", "Customer", "Phone", "Staff", "Branch", "Schedule", "Status"],
                apCache.map(a => [a.appointment_code, a.customer_name, a.customer_phone, a.staff_name || "Unassigned", a.branch_name, a.start_time, apStatus(a.status).label])
            );
        });

        document.getElementById("ap-export-pdf-btn")?.addEventListener("click", function (e) {
            e.preventDefault();
            if (!apCache.length) { alert("Nothing to export yet - the list is empty."); return; }
            const rowsHtml = apCache.map(a => `
                <tr>
                    <td>${escapeHtml(a.appointment_code)}</td>
                    <td>${escapeHtml(a.customer_name || "")}</td>
                    <td>${escapeHtml(a.staff_name || "Unassigned")}</td>
                    <td>${escapeHtml(a.branch_name || "")}</td>
                    <td>${escapeHtml((a.start_time || "").toString().slice(0, 16))}</td>
                    <td>${escapeHtml(apStatus(a.status).label)}</td>
                </tr>
            `).join("");
            const win = window.open("", "_blank");
            win.document.write(`
                <html><head><title>Appointments</title>
                <style>
                    body{font-family:Arial,sans-serif;padding:24px;}
                    table{width:100%;border-collapse:collapse;}
                    th,td{border:1px solid #ccc;padding:6px 10px;text-align:left;font-size:13px;}
                    th{background:#f2f2f2;}
                </style>
                </head><body>
                <h2>Appointments</h2>
                <table><thead><tr><th>Code</th><th>Customer</th><th>Staff</th><th>Branch</th><th>Schedule</th><th>Status</th></tr></thead>
                <tbody>${rowsHtml}</tbody></table>
                </body></html>
            `);
            win.document.close();
            win.focus();
            win.print();
        });
    }

    // ------------------------------------------------------------------
    // SUPPORT TICKETS (support.html)
    // ------------------------------------------------------------------
    let supCache = [];
    let supStatus = "OPEN";
    let supActiveId = null;

    const supStatusMeta = {
        OPEN: { label: "Open", badge: "bg-info" },
        IN_PROGRESS: { label: "In Progress", badge: "bg-warning" },
        WAITING_FOR_USER: { label: "Waiting on You", badge: "bg-primary" },
        RESOLVED: { label: "Resolved", badge: "bg-success" },
        CLOSED: { label: "Closed", badge: "bg-secondary" },
        REJECTED: { label: "Rejected", badge: "bg-danger" }
    };
    const supTransitions = {
        OPEN: ["IN_PROGRESS", "WAITING_FOR_USER", "REJECTED"],
        IN_PROGRESS: ["WAITING_FOR_USER", "RESOLVED", "REJECTED"],
        WAITING_FOR_USER: ["IN_PROGRESS"],
        RESOLVED: ["CLOSED"],
        CLOSED: [],
        REJECTED: []
    };

    function supStatusInfo(status) {
        return supStatusMeta[status] || { label: status, badge: "bg-secondary" };
    }

    function supRow(item) {
        const rowId = parseInt(item.real_id ?? item.id, 10) || 0;
        const meta = supStatusInfo(item.status);
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.ticket_code)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.title)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(labelize(item.category))}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(labelize(item.priority))}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="badge ${meta.badge}">${meta.label}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml((item.created_at || "").toString().slice(0, 16))}</span></div>
                <div class="nk-tb-col nk-tb-col-tools text-end">
                    <button class="btn btn-sm btn-outline-primary" onclick="window.openTicketDetails(${rowId})">View</button>
                </div>
            </div>
        `;
    }

    async function loadSupportTickets() {
        if (!guardAuth() || !guardSalon()) return;
        const params = new URLSearchParams();
        if (salonId()) params.set("salon_id", salonId());
        if (supStatus) params.set("status", supStatus);
        const data = await apiJson("get_support_tickets.php?" + params.toString(), { headers: authHeaders() });
        supCache = data.data || [];
        renderPaginatedTable("sup-tickets", supCache, supRow, "No tickets found");
    }

    window.openTicketDetails = async function (id) {
        const data = await apiJson("get_support_ticket.php?id=" + encodeURIComponent(id) + "&salon_id=" + encodeURIComponent(salonId()), { headers: authHeaders() });
        const ticket = data.data;
        supActiveId = parseInt(ticket.real_id ?? ticket.id, 10) || 0;
        const meta = supStatusInfo(ticket.status);
        const isAdmin = ["super_admin", "admin"].includes((localStorage.getItem("role") || ""));

        document.getElementById("std-code").textContent = ticket.ticket_code;
        document.getElementById("std-title").textContent = ticket.title;
        document.getElementById("std-category").textContent = labelize(ticket.category);
        document.getElementById("std-priority").textContent = labelize(ticket.priority);
        document.getElementById("std-status").innerHTML = `<span class="badge ${meta.badge}">${meta.label}</span>`;
        document.getElementById("std-raised-by").textContent = ticket.reporter_name || ticket.raised_by_name || "—";
        document.getElementById("std-created").textContent = (ticket.created_at || "").toString().slice(0, 16);
        document.getElementById("std-description").textContent = ticket.description;

        const actions = (supTransitions[ticket.status] || []);
        const actionsBox = document.getElementById("std-status-actions");
        if (!isAdmin || actions.length === 0) {
            actionsBox.innerHTML = `<span class="text-soft">${isAdmin ? "No further status changes available." : "Only support staff can update ticket status."}</span>`;
        } else {
            actionsBox.innerHTML = actions.map(s => `<button type="button" class="btn btn-sm btn-outline-dark" onclick="window.setTicketStatus('${s}')">${supStatusInfo(s).label}</button>`).join("");
        }

        document.getElementById("std-internal-note-wrap").style.display = isAdmin ? "" : "none";

        const messages = ticket.messages || [];
        document.getElementById("std-messages").innerHTML = messages.length
            ? messages.map(m => `
                <div class="border rounded p-2 mb-2 ${m.is_internal_note == 1 ? "bg-light" : ""}">
                    <div class="d-flex justify-content-between">
                        <strong>${escapeHtml(m.sender_name || "User")}</strong>
                        <small class="text-soft">${escapeHtml((m.created_at || "").toString().slice(0, 16))}${m.is_internal_note == 1 ? " · internal note" : ""}</small>
                    </div>
                    <div>${escapeHtml(m.message)}</div>
                </div>
            `).join("")
            : `<p class="text-soft">No messages yet.</p>`;

        if (window.bootstrap) {
            const el = document.getElementById("ticketDetailsPanel");
            (bootstrap.Modal.getInstance(el) || new bootstrap.Modal(el)).show();
        }
    };

    window.setTicketStatus = async function (status) {
        if (!supActiveId) return;
        try {
            await apiJson("update_support_ticket_status.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ id: supActiveId, status, salon_id: salonId() }) });
            window.openTicketDetails(supActiveId);
            loadSupportTickets();
        } catch (error) {
            alert(error.message || "Could not update status");
        }
    };

    function setupSupportPage() {
        loadSupportTickets();

        document.querySelectorAll("#sup-tabs .nav-link").forEach(tab => {
            tab.addEventListener("click", function (e) {
                e.preventDefault();
                document.querySelectorAll("#sup-tabs .nav-link").forEach(t => t.classList.remove("active"));
                this.classList.add("active");
                supStatus = this.dataset.status;
                loadSupportTickets();
            });
        });

        document.getElementById("new-ticket-form")?.addEventListener("submit", async function (e) {
            e.preventDefault();
            const alertBox = document.getElementById("sup-new-alert");
            alertBox.classList.add("d-none");

            const payload = {
                salon_id: salonId(),
                title: document.getElementById("sup-new-title").value.trim(),
                category: document.getElementById("sup-new-category").value,
                priority: document.getElementById("sup-new-priority").value,
                description: document.getElementById("sup-new-description").value.trim()
            };

            try {
                const data = await apiJson("add_support_ticket.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify(payload) });
                if (window.bootstrap) bootstrap.Offcanvas.getInstance(document.getElementById("newTicketPanel"))?.hide();
                this.reset();
                alert(data.message || "Ticket raised");
                loadSupportTickets();
            } catch (error) {
                alertBox.textContent = error.message || "Could not create ticket";
                alertBox.classList.remove("d-none");
            }
        });

        document.getElementById("ticket-reply-form")?.addEventListener("submit", async function (e) {
            e.preventDefault();
            if (!supActiveId) return;
            const message = document.getElementById("std-reply-message").value.trim();
            if (!message) return;
            try {
                await apiJson("add_support_ticket_message.php", {
                    method: "POST", headers: authHeaders(true),
                    body: JSON.stringify({
                        ticket_id: supActiveId,
                        salon_id: salonId(),
                        message,
                        is_internal_note: document.getElementById("std-internal-note").checked
                    })
                });
                document.getElementById("std-reply-message").value = "";
                document.getElementById("std-internal-note").checked = false;
                window.openTicketDetails(supActiveId);
            } catch (error) {
                alert(error.message || "Could not send reply");
            }
        });
    }

    // ------------------------------------------------------------------
    // PACKAGES (package.html)
    // ------------------------------------------------------------------
    let pkgCache = [];
    let pkgServiceOptions = [];
    let pkgActiveId = null;

    function pkgRow(item) {
        const rowId = parseInt(item.real_id ?? item.id, 10) || 0;
        const services = item.services || [];
        return `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.package_name || item.package_code)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.customer_name || "—")}<br><small class="text-soft">${escapeHtml(item.customer_phone || "")}</small></span></div>
                <div class="nk-tb-col tb-col-md"><span>${services.length} service${services.length === 1 ? "" : "s"}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="tb-amount">${money(item.total_price)}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="badge ${item.status === "ACTIVE" ? "bg-success" : "bg-secondary"}">${escapeHtml(item.status)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml((item.created_at || "").toString().slice(0, 16))}</span></div>
                <div class="nk-tb-col nk-tb-col-tools text-end">
                    <button class="btn btn-sm btn-outline-primary" onclick="window.openPackageDetails(${rowId})">View</button>
                </div>
            </div>
        `;
    }

    async function loadPackages() {
        if (!guardAuth() || !guardSalon()) return;
        const params = new URLSearchParams();
        if (salonId()) params.set("salon_id", salonId());
        const status = document.getElementById("pkg-status-filter")?.value;
        if (status) params.set("status", status);
        const search = document.getElementById("pkg-search")?.value.trim();
        if (search) params.set("search", search);

        const data = await apiJson("get_packages.php?" + params.toString(), { headers: authHeaders() });
        pkgCache = data.data || [];
        renderPaginatedTable("pkg-list", pkgCache, pkgRow, "No packages found");
    }

    async function loadPkgServiceOptions() {
        const data = await apiJson("get_job_cart_references.php?salon_id=" + encodeURIComponent(salonId()), { headers: authHeaders() });
        pkgServiceOptions = (data.data && data.data.services) || [];
        const select = document.getElementById("pkg-new-services");
        if (select) {
            select.innerHTML = pkgServiceOptions.map(s => `<option value="${s.id}" data-price="${s.price}" data-duration="${s.duration || 0}" data-gst-percent="${s.gst_percent ?? 0}">${escapeHtml(s.name)} — ${money(s.price)}</option>`).join("");
        }
    }

    window.openPackageDetails = function (id) {
        const pkg = pkgCache.find(p => (parseInt(p.real_id ?? p.id, 10) || 0) === id);
        if (!pkg) return;
        pkgActiveId = id;

        document.getElementById("pkgd-code").textContent = pkg.package_code;
        document.getElementById("pkgd-status").innerHTML = `<span class="badge ${pkg.status === "ACTIVE" ? "bg-success" : "bg-secondary"}">${escapeHtml(pkg.status)}</span>`;
        document.getElementById("pkgd-name").textContent = pkg.package_name || pkg.package_code;
        document.getElementById("pkgd-customer").textContent = pkg.customer_name || "—";
        document.getElementById("pkgd-phone").textContent = pkg.customer_phone || "—";

        const services = pkg.services || [];
        document.getElementById("pkgd-services-body").innerHTML = services.length
            ? services.map(s => `<tr><td>${escapeHtml(s.service_name)}</td><td>${escapeHtml(s.duration || "—")}</td><td class="text-end">${money(s.price)}</td></tr>`).join("")
            : `<tr><td colspan="3" class="text-center text-soft">No services in this package</td></tr>`;
        document.getElementById("pkgd-total").textContent = money(pkg.total_price);

        const toggleBtn = document.getElementById("pkgd-toggle-btn");
        toggleBtn.textContent = pkg.status === "ACTIVE" ? "Deactivate" : "Reactivate";
        toggleBtn.className = "btn btn-outline-" + (pkg.status === "ACTIVE" ? "danger" : "success");

        if (window.bootstrap) {
            const el = document.getElementById("packageDetailsPanel");
            (bootstrap.Modal.getInstance(el) || new bootstrap.Modal(el)).show();
        }
    };

    function setupPackagesPage() {
        loadPkgServiceOptions();
        loadPackages();

        document.getElementById("pkg-search-btn")?.addEventListener("click", loadPackages);
        document.getElementById("pkg-search")?.addEventListener("keydown", function (e) {
            if (e.key === "Enter") { e.preventDefault(); loadPackages(); }
        });
        document.getElementById("pkg-status-filter")?.addEventListener("change", loadPackages);

        document.getElementById("new-package-form")?.addEventListener("submit", async function (e) {
            e.preventDefault();
            const alertBox = document.getElementById("pkg-new-alert");
            alertBox.classList.add("d-none");

            const serviceIds = Array.from(document.getElementById("pkg-new-services").selectedOptions).map(o => o.value);
            if (serviceIds.length === 0) {
                alertBox.textContent = "Select at least one service.";
                alertBox.classList.remove("d-none");
                return;
            }

            const payload = {
                salon_id: salonId(),
                customer_name: document.getElementById("pkg-new-customer-name").value.trim(),
                phone: document.getElementById("pkg-new-phone").value.trim(),
                package_name: document.getElementById("pkg-new-name").value.trim(),
                service_ids: serviceIds
            };

            try {
                await apiJson("create_customer_package.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify(payload) });
                if (window.bootstrap) bootstrap.Offcanvas.getInstance(document.getElementById("newPackagePanel"))?.hide();
                this.reset();
                loadPackages();
            } catch (error) {
                alertBox.textContent = error.message || "Could not save package";
                alertBox.classList.remove("d-none");
            }
        });

        document.getElementById("pkgd-toggle-btn")?.addEventListener("click", async function () {
            if (!pkgActiveId) return;
            const pkg = pkgCache.find(p => (parseInt(p.real_id ?? p.id, 10) || 0) === pkgActiveId);
            const newStatus = pkg && pkg.status === "ACTIVE" ? 0 : 1;
            try {
                await apiJson("set_package_status.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ id: pkgActiveId, status: newStatus, salon_id: salonId() }) });
                if (window.bootstrap) bootstrap.Modal.getInstance(document.getElementById("packageDetailsPanel"))?.hide();
                loadPackages();
            } catch (error) {
                alert(error.message || "Could not update package");
            }
        });
    }

    function applyGlobalSuperAdminReadOnly() {
        if (!isGlobalSuperAdmin()) return;

        document.body.classList.add("global-super-admin-mode");
        if (!document.getElementById("global-super-admin-style")) {
            var style = document.createElement("style");
            style.id = "global-super-admin-style";
            style.textContent = ".global-super-admin-mode .nk-tb-col-tools{display:none!important}.global-super-admin-mode [data-bs-toggle=\"offcanvas\"],.global-super-admin-mode [data-bs-toggle=\"modal\"]{display:none!important}";
            document.head.appendChild(style);
        }

        // Global View All is a cross-salon reporting scope. Keep it read-only
        // so an accidental edit cannot target an ambiguous salon.
        document.querySelectorAll('[data-bs-toggle="offcanvas"], [data-bs-toggle="modal"]').forEach(function (el) {
            el.style.display = "none";
        });
        document.querySelectorAll(".nk-tb-col-tools").forEach(function (el) {
            el.style.display = "none";
        });
        document.querySelectorAll("#bp-record-payment-btn").forEach(function (el) {
            el.style.display = "none";
        });

        var title = document.querySelector(".nk-content .title, .nk-content h4, .nk-content h3");
        var banner = document.createElement("div");
        banner.className = "alert alert-primary mt-2 mb-3";
        banner.innerHTML = "<strong>Global Super Admin View</strong> — Showing data across all salons and branches.";
        var target = document.querySelector(".nk-content .container-fluid, .nk-content .container");
        if (target && !document.getElementById("global-super-admin-banner")) {
            banner.id = "global-super-admin-banner";
            target.insertBefore(banner, target.firstChild);
        }
    }

    document.addEventListener("DOMContentLoaded", function () {
        if (page === "index.html") {
            setupDashboard();
            loadDashboard();
        }

        if (page === "service-main.html") {
            setMainServiceForms();
            setupMainServiceFilters();
            loadMainServices();

            document.getElementById("export-main-services-btn")?.addEventListener("click", function (e) {
                e.preventDefault();
                exportPaginatedTable("main-services", [
                    { label: "Main Service Name", value: "service_name" },
                    { label: "Status", value: "status" }
                ], "main-services.csv");
            });
        }

        if (page === "services.html" || page === "service.html") {
            setServiceForms();
            setupServiceFilters();
            loadServices();

            document.getElementById("export-services-btn")?.addEventListener("click", function (e) {
                e.preventDefault();
                exportPaginatedTable("services", [
                    { label: "Service Name", value: "service_name" },
                    { label: "Main Service", value: "main_service" },
                    { label: "Price", value: "price" },
                    { label: "Duration", value: "duration" },
                    { label: "Status", value: "status" }
                ], "services.csv");
            });
        }

        if (page === "staff.html") {
            setStaffForms();
            setupStaffFilters();
            loadStaff();

            document.getElementById("export-staff-btn")?.addEventListener("click", function (e) {
                e.preventDefault();
                exportPaginatedTable("staff", [
                    { label: "Staff Code", value: "id" },
                    { label: "Name", value: "staff_name" },
                    { label: "Email", value: "email" },
                    { label: "Phone", value: "phone" },
                    { label: "Job Role", value: "role" },
                    { label: "Working Hours", value: "working_hours" },
                    { label: "Week Off", value: "week_off" },
                    { label: "Reporting Manager", value: "reporting_manager" },
                    { label: "Commission %", value: "commission_percent" },
                    { label: "Status", value: "status" }
                ], "staff.csv");
            });
        }

        if (page === "product-brands.html") {
            setBrandForms();
            setupBrandFilters();
            loadBrands();

            document.getElementById("export-brands-btn")?.addEventListener("click", function (e) {
                e.preventDefault();
                exportPaginatedTable("brands", [
                    { label: "Brand Name", value: "brand_name" },
                    { label: "Status", value: "status" }
                ], "product-brands.csv");
            });
        }

        if (page === "products.html" || page === "products - copy.html") {
            setPurchaseProductForms();
            loadPurchaseProducts();
        }

        if (page === "product-retail.html") {
            setRetailProductForms();
            loadRetailProducts();
        }

        if (page === "products-master.html") {
            setProductCatalogForms();
            loadProductCatalog();
        }

        if (page === "expense-category.html") {
            setExpenseCategoryForms();
            setupExpenseCategoryFilters();
            loadExpenseCategories();
        }

        if (page === "expense.html") {
            setExpenseForms();
            setupExpenseFilters();
            loadExpenses();
        }

        if (page === "customer-list.html") {
            setCustomerForms();
            setupCustomerFilters();
            loadCustomers();
        }

        if (page === "view-customer.html") {
            loadCustomerDetailsPage();
        }

        if (page === "package-category.html") {
            setPackageCategoryForms();
            setupPackageCategoryFilters();
            loadPackageCategories();
        }

        if (page === "vendors.html") {
            setVendorForms();
            setupVendorFilters();
            loadVendors();
        }

        if (page === "vendor-payments.html") {
            setVendorPaymentForms();
            setupVendorPaymentFilters();
            loadVendorPayments();
        }

        if (page === "stock-movements.html") {
            setStockMovementForms();
            setupStockMovementFilters();
            loadStockMovements();
            loadLowStockTab();
        }

        if (page === "low-stocks.html") {
            loadLowStocks();
        }

        if (page === "stock-alerts.html") {
            setupStockAlertTabs();
            loadStockAlerts();
        }

        if (page === "reorder-suggestions.html") {
            setupReorderSuggestionTabs();
            loadReorderSuggestions();
        }

        if (page === "create-job.html") {
            setupCreateJobCartPage();
        }

        if (page === "view-job-cart.html") {
            setupJobCartTabs();
            loadJobCarts();
        }

        if (page === "view-job-cart-details.html") {
            setupJobCartDetailsPage();
        }

        if (page === "view-invoice.html") {
            loadInvoiceDetails();
        }

        if (page === "billing.html") {
            setupBillingPage();
        }

        if (page === "appointments.html") {
            setupAppointmentsPage();
        }

        if (page === "support.html") {
            setupSupportPage();
        }

        if (page === "package.html") {
            setupPackagesPage();
        }

        applyGlobalSuperAdminReadOnly();
    });
})();