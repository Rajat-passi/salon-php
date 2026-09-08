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

    function tableList() {
        return document.querySelector(".nk-tb-list.nk-tb-ulist");
    }

    function setTableRows(rows, emptyText) {
        const list = tableList();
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

    function renderPaginatedTable(key, items, rowFn, emptyText) {
        paginationState[key] = { items: items || [], rowFn: rowFn, emptyText: emptyText, page: 1 };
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
        setTableRows(rows, state.emptyText);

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
                <div class="nk-tb-col tb-col-md">${statusBadge(item.status)}</div>
                <div class="nk-tb-col nk-tb-col-tools">${actions(`window.editStaffItem("${encoded}")`, `window.deleteStaffItem(${Number(id)})`)}</div>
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
        const rows = [["Service Name", "Main Service", "Price", "Duration", "Status"]];
        filteredServiceItems.forEach(function (item) {
            rows.push([
                item.service_name || "",
                item.main_service || "",
                item.price || "0",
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
            duration: document.getElementById(`${form.id}-duration`).value.trim()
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

        const original = form.dataset.original ? JSON.parse(form.dataset.original) : null;
        if (
            isEdit &&
            original &&
            String(original.main_service_id) === String(payload.main_service_id) &&
            String(original.service_name) === String(payload.service_name) &&
            String(original.price) === String(payload.price) &&
            String(original.duration) === String(payload.duration)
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
        form.dataset.original = JSON.stringify({
            main_service_id: item.main_service_id || "",
            service_name: item.service_name || "",
            price: item.price || "",
            duration: item.duration || ""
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
        const addBody = document.querySelector("#offcanvasRight .offcanvas-body");
        const editBody = document.querySelector("#editService .offcanvas-body");

        if (addBody) addBody.innerHTML = staffForm("add-staff-form", "Add Staff", "Add");
        if (editBody) editBody.innerHTML = staffForm("edit-staff-form", "Edit Staff", "Update", true);

        document.getElementById("add-staff-form")?.addEventListener("submit", saveStaff);
        document.getElementById("edit-staff-form")?.addEventListener("submit", saveStaff);
    }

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
            { field: "reporting_manager", message: "R. M must contain only English letters.", regex: /^[A-Za-z\s]+$/ },
            { field: "username", message: "Username must be 3-100 characters and may contain letters, numbers, dot, underscore or hyphen.", regex: /^[A-Za-z0-9_.-]{3,100}$/ }
        ];
        for (const rule of rules) {
            if (!rule.regex.test(payload[rule.field] || "")) { alert(rule.message); return false; }
        }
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
        const payload = {
            id: document.getElementById("staff-id")?.value || "",
            staff_name: get("name")?.value.trim() || "",
            email: get("email")?.value.trim() || "",
            phone: get("phone")?.value.trim() || "",
            role: get("role")?.value.trim() || "",
            working_hours: get("hours")?.value.trim() || "",
            // Week-Off is no longer part of the new 9-field create popup.
            week_off: form.dataset.weekOff || "",
            reporting_manager: get("manager")?.value.trim() || "",
            status: get("status")?.value || "Active",
            username: get("username")?.value.trim() || "",
            password: get("password")?.value || ""
        };

        if (!validateStaffPayload(payload, isEdit)) return;

        const endpoint = isEdit ? "update_staff.php" : "add_staff.php";
        try {
            const data = await apiJson(endpoint, {
                method: "POST",
                headers: authHeaders(true),
                body: JSON.stringify(payload)
            });
            alert(data.message || "Saved");
            closeOffcanvas(isEdit ? "editService" : "offcanvasRight");
            form.reset();
            loadStaff();
        } catch (error) {
            alert(error.message || "Could not save staff");
        }
    }
    window.editStaffItem = function (encoded) {
        const item = JSON.parse(decodeURIComponent(encoded));
        document.getElementById("staff-id").value = item.real_id || item.id;
        document.getElementById("edit-staff-form-name").value = item.staff_name || "";
        document.getElementById("edit-staff-form-email").value = item.email || "";
        document.getElementById("edit-staff-form-phone").value = item.phone || "";
        document.getElementById("edit-staff-form-role").value = item.role || "";
        document.getElementById("edit-staff-form-hours").value = item.working_hours || "";
        document.getElementById("edit-staff-form-weekoff").value = item.week_off || "";
        document.getElementById("edit-staff-form").dataset.weekOff = item.week_off || "";
        document.getElementById("edit-staff-form-manager").value = item.reporting_manager || "";
        document.getElementById("edit-staff-form-status").value = item.status || "Active";
        document.getElementById("edit-staff-form-username").value = item.username || "";
        document.getElementById("edit-staff-form-password").value = "";
        document.getElementById("edit-staff-form").dataset.weekOff = item.week_off || "";
        new bootstrap.Offcanvas(document.getElementById("editService")).show();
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
        const query = "salon_id=" + encodeURIComponent(salonId()) + (term ? "&brand_name=" + encodeURIComponent(term) : "");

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
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(item.name)}</span>${lowStock ? ' <span class="badge bg-danger">Low</span>' : ""}</div>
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
            const data = await apiJson("get_brands.php?salon_id=" + encodeURIComponent(salonId()), { headers: authHeaders() });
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
        const data = await apiJson("get_products.php?salon_id=" + encodeURIComponent(salonId()), { headers: authHeaders() });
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
            gst_percent: isEdit
                ? (document.getElementById(`${form.id}-gst`)?.value || "18")
                : "18",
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
        const isActive = !!item.status;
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
            const data = await apiJson("set_expense_category_status.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ id, status: newStatus }) });
            alert(data.message || "Updated");
            loadExpenseCategories();
        } catch (err) {
            alert(err.message || "Something went wrong");
        }
    };

    window.deleteExpenseCategory = async function (id) {
        if (!confirm("Delete this expense category?")) return;
        try {
            const data = await apiJson("delete_expense_category.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ id }) });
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
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.branch_name || "All branches")}</span></div>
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
            const branchesRes = await apiJson("get_branches.php?salon_id=" + encodeURIComponent(salonId()), { headers: authHeaders() }).catch(() => ({ data: [] }));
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
            const data = await apiJson("delete_expense.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ id }) });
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
    let jcRefs = { salons: [], branches: [], staff: [], services: [] };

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
        jcRefs = data.data || { salons: [], branches: [], staff: [], services: [] };

        if (salonSelect) {
            salonSelect.innerHTML = '<option value="">Select salon</option>' +
                jcRefs.salons.map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join("");
        }

        const branchSelect = document.getElementById("cj-branch");
        if (branchSelect) {
            branchSelect.innerHTML = '<option value="">Select branch</option>' +
                jcRefs.branches.map(b => `<option value="${b.id}">${escapeHtml(b.name)}</option>`).join("");
        }

        const staffSelect = document.getElementById("cj-staff");
        if (staffSelect) {
            staffSelect.innerHTML = '<option value="">Assign later</option>' +
                jcRefs.staff.map(s => `<option value="${s.id}">${escapeHtml(s.name)} — ${escapeHtml(s.job_role || "")}</option>`).join("");
        }

        const serviceSelect = document.getElementById("cj-services");
        if (serviceSelect) {
            serviceSelect.innerHTML = jcRefs.services.map(s => `<option value="${s.id}" data-price="${s.price}" data-duration="${s.duration || 0}">${escapeHtml(s.name)} — ${money(s.price)}</option>`).join("");
        }
    }

    function updateJobCartSummary() {
        const serviceSelect = document.getElementById("cj-services");
        if (!serviceSelect) return;
        const selected = Array.from(serviceSelect.selectedOptions);
        const subtotal = selected.reduce((sum, o) => sum + Number(o.dataset.price || 0), 0);
        const duration = selected.reduce((sum, o) => sum + Number(o.dataset.duration || 0), 0);
        document.getElementById("cj-summary-count").textContent = selected.length;
        document.getElementById("cj-summary-duration").textContent = duration + " min";
        document.getElementById("cj-summary-subtotal").textContent = money(subtotal);
    }

    async function loadExistingCustomerPackages() {
        const phone = document.getElementById("cj-phone")?.value.trim();
        const panel = document.getElementById("cj-existing-packages");
        const list = document.getElementById("cj-existing-packages-list");
        const loading = document.getElementById("cj-packages-loading");
        if (!phone || phone.length < 6) {
            panel?.classList.add("d-none");
            return;
        }

        loading?.classList.remove("d-none");
        try {
            const data = await apiJson("get_customer_packages.php?phone=" + encodeURIComponent(phone) + "&salon_id=" + encodeURIComponent(salonId()), { headers: authHeaders() });
            const packages = data.data || [];

            if (packages.length === 0) {
                panel?.classList.add("d-none");
                return;
            }

            list.innerHTML = packages.map(pkg => `
                <div class="border rounded p-2 mb-2 d-flex justify-content-between align-items-center flex-wrap gap-2">
                    <div>
                        <strong>${escapeHtml(pkg.package_name || pkg.package_code)}</strong>
                        <span class="text-soft"> — ${escapeHtml(pkg.package_code)} — ${money(pkg.total_price)}</span>
                        <div class="text-soft fs-12px">${(pkg.services || []).map(s => escapeHtml(s.service_name)).join(", ")}</div>
                    </div>
                    <button type="button" class="btn btn-sm btn-primary" onclick='window.copyPackageToJobCart(${JSON.stringify(pkg.services.map(s => s.service_id))})'>
                        <em class="icon ni ni-copy"></em> Copy to Job Cart
                    </button>
                </div>
            `).join("");

            panel?.classList.remove("d-none");
        } catch (error) {
            panel?.classList.add("d-none");
        } finally {
            loading?.classList.add("d-none");
        }
    }

    window.copyPackageToJobCart = function (serviceIds) {
        const serviceSelect = document.getElementById("cj-services");
        if (!serviceSelect) return;
        const idsAsStrings = serviceIds.map(String);
        let matched = 0;
        Array.from(serviceSelect.options).forEach(option => {
            if (idsAsStrings.includes(option.value)) {
                option.selected = true;
                matched++;
            }
        });
        updateJobCartSummary();
        if (matched < serviceIds.length) {
            alert("Copied " + matched + " of " + serviceIds.length + " services - some services in this package are no longer active and were skipped.");
        }
    };

    function setupCreateJobCartPage() {
        const now = new Date();
        const dateInput = document.getElementById("cj-date");
        const timeInput = document.getElementById("cj-time");
        if (dateInput) dateInput.value = now.toISOString().slice(0, 10);
        if (timeInput) timeInput.value = now.toTimeString().slice(0, 5);

        loadJobCartRefs();

        let packageLookupDebounce = null;
        const phoneInput = document.getElementById("cj-phone");
        if (phoneInput) {
            phoneInput.addEventListener("blur", loadExistingCustomerPackages);
            phoneInput.addEventListener("input", function () {
                clearTimeout(packageLookupDebounce);
                packageLookupDebounce = setTimeout(loadExistingCustomerPackages, 600);
            });
        }

        document.getElementById("cj-salon")?.addEventListener("change", loadJobCartRefs);
        document.getElementById("cj-services")?.addEventListener("change", updateJobCartSummary);

        document.getElementById("create-job-cart-form")?.addEventListener("submit", async function (e) {
            e.preventDefault();
            const alertBox = document.getElementById("cj-alert");
            alertBox.classList.add("d-none");

            const serviceIds = Array.from(document.getElementById("cj-services").selectedOptions).map(o => o.value);
            const payload = {
                salon_id: document.getElementById("cj-salon")?.value || salonId(),
                branch_id: document.getElementById("cj-branch").value,
                customer_name: document.getElementById("cj-customer-name").value.trim(),
                phone: document.getElementById("cj-phone").value.trim(),
                start_time: document.getElementById("cj-date").value + " " + document.getElementById("cj-time").value + ":00",
                staff_id: document.getElementById("cj-staff").value || null,
                service_ids: serviceIds,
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

            const serviceIds = Array.from(document.getElementById("cj-services").selectedOptions).map(o => o.value);
            const customerName = document.getElementById("cj-customer-name").value.trim();
            const phone = document.getElementById("cj-phone").value.trim();
            const packageName = document.getElementById("cj-package-name").value.trim();

            if (!customerName || !phone) {
                alert("Enter the customer's name and phone number first.");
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
                package_name: packageName
            };

            const btn = this;
            btn.disabled = true;
            try {
                const data = await apiJson("create_customer_package.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify(payload) });
                alertBox.textContent = (data.message || "Saved as package") + " for " + customerName + ".";
                alertBox.classList.remove("d-none");
                document.getElementById("cj-package-name").value = "";
            } catch (error) {
                alert(error.message || "Could not save package");
            } finally {
                btn.disabled = false;
            }
        });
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
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(item.customer_name || "—")}</span></div>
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
        if (salonId()) params.set("salon_id", salonId());
        if (jcListStatus) params.set("status", jcListStatus);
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

            if (!jcRefs.staff.length) await loadJobCartRefsForSalon(cart.salon_id);
            const staffSelect = document.getElementById("jd-staff");
            staffSelect.innerHTML = '<option value="">Unassigned</option>' +
                jcRefs.staff.map(s => `<option value="${s.id}" ${String(s.id) === String(cart.staff_id) ? "selected" : ""}>${escapeHtml(s.name)} — ${escapeHtml(s.job_role || "")}</option>`).join("");
            staffSelect.disabled = !isActive;

            const services = cart.services || [];
            document.getElementById("jd-services-body").innerHTML = services.length
                ? services.map(item => `
                    <tr>
                        <td>${escapeHtml(item.service_name)}</td>
                        <td>${escapeHtml(item.duration || "—")} min</td>
                        <td class="text-end">${money(item.price)}</td>
                        <td class="text-end">${isActive ? `<button type="button" class="btn btn-sm btn-outline-danger" onclick="window.removeJobCartService(${parseInt(item.real_id ?? item.id, 10) || 0})">Remove</button>` : ""}</td>
                    </tr>
                `).join("")
                : `<tr><td colspan="4" class="text-center text-soft py-4">No services added yet.</td></tr>`;

            document.getElementById("jd-add-service-wrap").style.display = isActive ? "" : "none";
            document.getElementById("jd-services-action-head").style.display = isActive ? "" : "none";
            document.getElementById("jd-actions").classList.toggle("d-none", !isActive);

            const invoiceBtn = document.getElementById("jd-invoice-btn");
            if (invoiceBtn) {
                if (cart.status === "COMPLETED" || cart.status === "CANCELLED") {
                    invoiceBtn.classList.remove("d-none");
                    invoiceBtn.href = new URL("html/crm/view-invoice.html", document.baseURI).href + "?job_cart_id=" + cartId;
                } else {
                    invoiceBtn.classList.add("d-none");
                }
            }

            if (isActive) {
                const existingIds = services.map(s => String(s.service_id));
                const addSelect = document.getElementById("jd-add-service");
                addSelect.innerHTML = '<option value="">Select a service</option>' +
                    jcRefs.services.filter(s => !existingIds.includes(String(s.id))).map(s => `<option value="${s.id}">${escapeHtml(s.name)} — ${money(s.price)}</option>`).join("");
            }

            const totalMinutes = services.reduce((sum, s) => sum + Number(s.duration || 0), 0);
            document.getElementById("jd-summary-count").textContent = services.length;
            document.getElementById("jd-summary-duration").textContent = totalMinutes + " min";
            document.getElementById("jd-summary-subtotal").textContent = money(cart.subtotal);

            const packages = cart.packages || [];
            const packagesCard = document.getElementById("jd-packages-card");
            if (packages.length) {
                packagesCard.style.display = "";
                document.getElementById("jd-packages-list").innerHTML = packages.map((pkg, idx) => {
                    const collapseId = "jd-pkg-collapse-" + idx;
                    return `
                    <div class="border rounded mb-2">
                        <button type="button" class="btn w-100 d-flex justify-content-between align-items-center text-start px-3 py-2" data-bs-toggle="collapse" data-bs-target="#${collapseId}" aria-expanded="false">
                            <span><em class="icon ni ni-package me-1"></em>${escapeHtml(pkg.package_name || pkg.package_code)}</span>
                            <span class="d-flex align-items-center gap-2">
                                <span class="badge ${pkg.status === "ACTIVE" ? "bg-success" : "bg-secondary"}">${escapeHtml(pkg.status)}</span>
                                <span class="text-soft">${money(pkg.total_price)}</span>
                                <em class="icon ni ni-chevron-down"></em>
                            </span>
                        </button>
                        <div class="collapse" id="${collapseId}">
                            <div class="p-3 pt-0">
                                <ul class="list-unstyled mb-2 mt-2">
                                    ${(pkg.services || []).map(s => `<li class="d-flex justify-content-between"><span>${escapeHtml(s.service_name)}</span><span>${money(s.price)}</span></li>`).join("")}
                                </ul>
                                <div class="d-flex justify-content-between fw-medium border-top pt-2">
                                    <span>Total</span>
                                    <span>${money(pkg.total_price)}</span>
                                </div>
                            </div>
                        </div>
                    </div>
                `;
                }).join("");
            } else {
                packagesCard.style.display = "none";
            }

            jcActiveCartId = cartId;
            document.getElementById("jd-loading").classList.add("d-none");
            document.getElementById("jd-content").classList.remove("d-none");
        } catch (error) {
            document.getElementById("jd-loading").classList.add("d-none");
            alertBox.textContent = error.message || "Could not load this job cart";
            alertBox.classList.remove("d-none");
        }
    }

    // ---- invoice details (view-invoice.html) ----
    async function loadInvoiceDetails() {
        const jobCartId = new URLSearchParams(location.search).get("job_cart_id");
        const alertBox = document.getElementById("inv-alert");
        alertBox.classList.add("d-none");

        if (!jobCartId) {
            alertBox.textContent = "No job cart selected.";
            alertBox.classList.remove("d-none");
            document.getElementById("inv-loading").classList.add("d-none");
            return;
        }

        try {
            const data = await apiJson("get_invoice_by_job_cart.php?job_cart_id=" + encodeURIComponent(jobCartId) + "&salon_id=" + encodeURIComponent(salonId()), { headers: authHeaders() });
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
        jcRefs = data.data || { salons: [], branches: [], staff: [], services: [] };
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

        document.getElementById("jd-add-service-btn")?.addEventListener("click", async function () {
            const serviceId = document.getElementById("jd-add-service").value;
            if (!serviceId || !jcActiveCartId) return;
            await apiJson("add_job_cart_service.php", { method: "POST", headers: authHeaders(true), body: JSON.stringify({ job_cart_id: jcActiveCartId, service_id: serviceId, salon_id: salonId() }) });
            loadJobCartDetails();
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

    document.addEventListener("DOMContentLoaded", function () {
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
    });
})();