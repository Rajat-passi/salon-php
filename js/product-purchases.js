(function () {
    "use strict";

    const API = new URL("api/", document.baseURI).href;

    function token() {
        return localStorage.getItem("access_token") || "";
    }

    function role() {
        return localStorage.getItem("role") || "";
    }

    function isGlobalSuperAdmin() {
        return role().toLowerCase().trim() === "super_admin" &&
            new URLSearchParams(window.location.search).get("global") === "1";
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
        // super_admin has no fixed salon_id, and login intentionally clears
        // salon_id/selected_salon for that role. The backend already treats
        // a missing salon_id as "show all salons" for super_admin (see
        // invSalonId() in inventory_helpers.php), so don't hard-block the
        // whole page here - only non-super_admin accounts truly need a
        // resolved salon before anything can load.
        if (role() === "super_admin") return true;

        if (!salonId()) {
            showAlert("danger", "Please select a salon first (use the salon switcher), or log in with a salon-specific account.");
            return false;
        }
        return true;
    }

    function escapeHtml(value) {
        return String(value ?? "").replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    }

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

    async function performFetch(endpoint, options) {
        const opts = options || {};
        opts.headers = Object.assign({}, opts.headers, authHeaders(!!opts.body));
        return fetch(API + endpoint, opts);
    }

    async function apiJson(endpoint, options) {
        let response = await performFetch(endpoint, options);

        // Access token may have expired mid-session (10-minute TTL). Try one
        // silent refresh via the shared TokenManager (assets/js/token-manager.js)
        // before treating this as a real logout — matches crm-api-pages.js.
        if (response.status === 401 && typeof tokenManager !== "undefined" && typeof tokenManager.refreshAccessToken === "function") {
            const refreshed = await tokenManager.refreshAccessToken().catch(function () { return false; });
            if (refreshed) {
                response = await performFetch(endpoint, options);
            }
        }

        let data = null;

        try {
            data = await response.json();
        } catch (e) {
            throw new Error("Invalid server response");
        }

        if (response.status === 401 || response.status === 403) {
            localStorage.removeItem("access_token");
            localStorage.removeItem("access_token_expiry");
            location.href = new URL("auth-login-v3.php", document.baseURI).href;
            throw new Error(data?.message || "Session expired");
        }

        if (!response.ok && data && data.message) {
            throw new Error(data.message);
        }

        return data;
    }

    function showAlert(type, message) {
        const el = document.getElementById("purchase-alert");
        if (!el) return;
        el.className = "alert alert-" + type;
        el.textContent = message;
        el.classList.remove("d-none");
        window.scrollTo({ top: 0, behavior: "smooth" });
    }

    function hideAlert() {
        const el = document.getElementById("purchase-alert");
        if (!el) return;
        el.classList.add("d-none");
    }

    function money(value) {
        const n = Number(value || 0);
        return "₹" + n.toFixed(2);
    }

    // ------------------------------------------------------------------
    // STATE
    // ------------------------------------------------------------------
    let refProducts = [];
    let refVendors = [];
    let refBranches = [];
    let lineItems = [{ productId: "", quantity: 1, price: 0 }];

    // ------------------------------------------------------------------
    // REFERENCE DATA
    // ------------------------------------------------------------------
    async function loadReferenceData() {
        const [productsRes, vendorsRes, branchesRes] = await Promise.all([
            apiJson("get_products.php?" + (isGlobalSuperAdmin() ? "" : "salon_id=" + encodeURIComponent(salonId()))).catch(() => ({ data: [] })),
            apiJson("get_vendors.php?" + (isGlobalSuperAdmin() ? "" : "salon_id=" + encodeURIComponent(salonId()) + "&") + "status=1").catch(() => ({ data: [] })),
            apiJson("get_branches.php?" + (isGlobalSuperAdmin() ? "" : "salon_id=" + encodeURIComponent(salonId()))).catch(() => ({ data: [] }))
        ]);

        refProducts = productsRes.data || [];
        refVendors = vendorsRes.data || [];
        refBranches = branchesRes.data || [];

        fillBranchOptions();
        fillVendorOptions();
        renderLineItems();
    }

    function fillBranchOptions() {
        const select = document.getElementById("purchase-branch");
        if (!select) return;
        const current = select.value;
        select.innerHTML = '<option value="">All branches</option>' +
            refBranches.map(b => `<option value="${b.real_id}">${escapeHtml(b.name)}</option>`).join("");
        select.value = current;

        // RECEPTIONIST ("user") is locked to their own branch, same rule as other pages
        const tokenBranchId = localStorage.getItem("branch_id");
        if (role() === "user" && tokenBranchId) {
            select.value = tokenBranchId;
            select.disabled = true;
        }
    }

    function fillVendorOptions() {
        const select = document.getElementById("purchase-vendor");
        if (!select) return;
        const current = select.value;
        select.innerHTML = '<option value="">Select vendor (optional)</option>' +
            refVendors.map(v => `<option value="${v.real_id}">${escapeHtml(v.name)}</option>`).join("");
        select.value = current;
    }

    // ------------------------------------------------------------------
    // LINE ITEMS
    // ------------------------------------------------------------------
    function productOptionsHtml(selectedId) {
        return '<option value="">Select product</option>' +
            refProducts.map(p =>
                `<option value="${p.real_id}" ${String(p.real_id) === String(selectedId) ? "selected" : ""}>${escapeHtml(p.name)} (${p.current_stock} ${escapeHtml(p.unit)})</option>`
            ).join("");
    }

    function renderLineItems() {
        const body = document.getElementById("purchase-items-body");
        if (!body) return;

        body.innerHTML = lineItems.map((item, index) => `
            <tr>
                <td>
                    <select class="form-select line-product" data-index="${index}">
                        ${productOptionsHtml(item.productId)}
                    </select>
                </td>
                <td><input type="number" min="0.01" step="0.01" class="form-control line-quantity" data-index="${index}" value="${item.quantity}"></td>
                <td><input type="number" min="0" step="0.01" class="form-control line-price" data-index="${index}" value="${item.price}"></td>
                <td class="align-middle line-total" data-index="${index}">${money(Number(item.quantity || 0) * Number(item.price || 0))}</td>
                <td class="align-middle">
                    <button type="button" class="btn btn-icon btn-outline-danger btn-sm line-remove" data-index="${index}" ${lineItems.length === 1 ? "disabled" : ""}>
                        <em class="icon ni ni-trash"></em>
                    </button>
                </td>
            </tr>
        `).join("");

        body.querySelectorAll(".line-product").forEach(el => el.addEventListener("change", onProductSelect));
        body.querySelectorAll(".line-quantity").forEach(el => el.addEventListener("input", onLineFieldChange));
        body.querySelectorAll(".line-price").forEach(el => el.addEventListener("input", onLineFieldChange));
        body.querySelectorAll(".line-remove").forEach(el => el.addEventListener("click", onRemoveLine));

        updateTotal();
    }

    function onProductSelect(e) {
        const index = Number(e.target.dataset.index);
        const productId = e.target.value;
        const product = refProducts.find(p => String(p.real_id) === String(productId));
        lineItems[index].productId = productId;
        lineItems[index].price = product ? Number(product.cost_price) || 0 : 0;
        renderLineItems();
    }

    function onLineFieldChange(e) {
        const index = Number(e.target.dataset.index);
        const field = e.target.classList.contains("line-quantity") ? "quantity" : "price";
        lineItems[index][field] = e.target.value;

        const row = e.target.closest("tr");
        const totalCell = row ? row.querySelector(`.line-total[data-index="${index}"]`) : null;
        if (totalCell) {
            totalCell.textContent = money(Number(lineItems[index].quantity || 0) * Number(lineItems[index].price || 0));
        }

        updateTotal();
    }

    function onRemoveLine(e) {
        const index = Number(e.currentTarget.dataset.index);
        if (lineItems.length === 1) return;
        lineItems.splice(index, 1);
        renderLineItems();
    }

    function updateTotal() {
        const total = lineItems.reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.price || 0), 0);
        const el = document.getElementById("purchase-total");
        if (el) el.textContent = money(total);
    }

    document.getElementById("add-line-btn")?.addEventListener("click", function () {
        lineItems.push({ productId: "", quantity: 1, price: 0 });
        renderLineItems();
    });

    // ------------------------------------------------------------------
    // QUICK ADD VENDOR / PRODUCT
    // ------------------------------------------------------------------
    document.getElementById("add-vendor-btn")?.addEventListener("click", async function () {
        const name = prompt("Vendor name:");
        if (!name || !name.trim()) return;

        try {
            const data = await apiJson("add_vendor.php", {
                method: "POST",
                headers: authHeaders(true),
                body: JSON.stringify({ salon_id: Number(salonId()), name: name.trim() })
            });
            refVendors.unshift({ real_id: data.real_id, name: name.trim(), status: true });
            fillVendorOptions();
            document.getElementById("purchase-vendor").value = data.real_id;
        } catch (err) {
            showAlert("danger", err.message || "Could not add vendor");
        }
    });

    document.getElementById("add-product-btn")?.addEventListener("click", function () {
        openQuickAddProductModal();
    });

    // Builds (once) and shows a small Bootstrap modal for adding a master
    // catalog product, since a browser prompt() has no way to collect a
    // cost price - which is why "available products" always showed 0 cost
    // when quick-added that way.
    function ensureQuickAddProductModal() {
        if (document.getElementById("quick-add-product-modal")) return;

        const wrapper = document.createElement("div");
        wrapper.innerHTML = `
            <div class="modal fade" id="quick-add-product-modal" tabindex="-1" aria-hidden="true">
                <div class="modal-dialog modal-dialog-centered">
                    <div class="modal-content">
                        <div class="modal-header">
                            <h5 class="modal-title">Quick Add Product</h5>
                            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
                        </div>
                        <form id="quick-add-product-form">
                            <div class="modal-body">
                                <div class="row g-gs">
                                    <div class="col-md-12"><label class="form-label">Product Name</label><input type="text" class="form-control" id="qap-name" required></div>
                                    <div class="col-md-6"><label class="form-label">Category</label>
                                        <select class="form-select" id="qap-category">
                                            <option value="">Loading...</option>
                                        </select>
                                    </div>
                                    <div class="col-md-6">
                                        <label class="form-label">Unit</label>
                                        <select class="form-select" id="qap-unit">
                                            <option value="PCS">PCS</option>
                                            <option value="BOX">BOX</option>
                                            <option value="BOTTLE">BOTTLE</option>
                                            <option value="TUBE">TUBE</option>
                                        </select>
                                    </div>
                                    <div class="col-md-6"><label class="form-label">Cost Price</label><input type="number" min="0" step="0.01" class="form-control" id="qap-cost" required></div>
                                    <div class="col-md-6"><label class="form-label">Selling Price</label><input type="number" min="0" step="0.01" class="form-control" id="qap-price"></div>
                                </div>
                            </div>
                            <div class="modal-footer">
                                <button type="button" class="btn btn-outline-light" data-bs-dismiss="modal">Cancel</button>
                                <button type="submit" class="btn btn-primary">Add Product</button>
                            </div>
                        </form>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(wrapper.firstElementChild);

        document.getElementById("quick-add-product-form").addEventListener("submit", async function (event) {
            event.preventDefault();

            const name = document.getElementById("qap-name").value.trim();
            const category = document.getElementById("qap-category").value.trim();
            const unit = document.getElementById("qap-unit").value;
            const costPrice = document.getElementById("qap-cost").value;
            const sellingPrice = document.getElementById("qap-price").value;

            if (!name) {
                showAlert("danger", "Product name is required");
                return;
            }
            if (costPrice === "" || Number(costPrice) < 0) {
                showAlert("danger", "Please enter a valid cost price");
                return;
            }

            try {
                const data = await apiJson("add_product.php", {
                    method: "POST",
                    headers: authHeaders(true),
                    body: JSON.stringify({
                        salon_id: Number(salonId()),
                        name: name,
                        category: category,
                        unit: unit,
                        cost_price: costPrice,
                        selling_price: sellingPrice || 0
                    })
                });

                refProducts.unshift({
                    real_id: data.real_id,
                    name: name,
                    current_stock: 0,
                    unit: unit,
                    cost_price: Number(costPrice)
                });
                renderLineItems();

                bootstrap.Modal.getInstance(document.getElementById("quick-add-product-modal"))?.hide();
                document.getElementById("quick-add-product-form").reset();
            } catch (err) {
                showAlert("danger", err.message || "Could not add product");
            }
        });
    }

    async function populateQapCategoryOptions() {
        const select = document.getElementById("qap-category");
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
        } catch (err) {
            select.innerHTML = '<option value="">Failed to load brands</option>';
        }
    }

    function openQuickAddProductModal() {
        ensureQuickAddProductModal();
        populateQapCategoryOptions();
        new bootstrap.Modal(document.getElementById("quick-add-product-modal")).show();
    }

    // ------------------------------------------------------------------
    // SUBMIT PURCHASE
    // ------------------------------------------------------------------
    document.getElementById("purchase-form")?.addEventListener("submit", async function (event) {
        event.preventDefault();
        hideAlert();

        if (!guardAuth() || !guardSalon()) return;

        if (lineItems.some(item => !item.productId || Number(item.quantity) <= 0)) {
            showAlert("danger", "Select a product and enter a positive quantity for every line.");
            return;
        }

        const saveBtn = document.getElementById("purchase-save-btn");
        saveBtn.disabled = true;

        try {
            const payload = {
                salon_id: Number(salonId()),
                branch_id: document.getElementById("purchase-branch").value || null,
                vendor_id: document.getElementById("purchase-vendor").value || null,
                purchase_date: document.getElementById("purchase-date").value || null,
                supplier_name: document.getElementById("purchase-supplier-name").value || null,
                supplier_phone: document.getElementById("purchase-supplier-phone").value || null,
                invoice_no: document.getElementById("purchase-invoice-no").value || null,
                note: document.getElementById("purchase-note").value || null,
                items: lineItems.map(item => ({
                    product_id: Number(item.productId),
                    quantity: Number(item.quantity),
                    unit_cost: Number(item.price)
                }))
            };

            const data = await apiJson("add_product_purchase.php", {
                method: "POST",
                headers: authHeaders(true),
                body: JSON.stringify(payload)
            });

            showAlert("success", data.message || "Purchase saved and stock increased.");
            lineItems = [{ productId: "", quantity: 1, price: 0 }];
            document.getElementById("purchase-note").value = "";
            document.getElementById("purchase-invoice-no").value = "";
            renderLineItems();
            await loadPurchaseHistory();
            await loadReferenceData();
        } catch (err) {
            showAlert("danger", err.message || "Could not save purchase");
        } finally {
            saveBtn.disabled = false;
        }
    });

    // ------------------------------------------------------------------
    // PURCHASE HISTORY
    // ------------------------------------------------------------------
    let lastPurchaseHistoryRows = [];

    async function loadPurchaseHistory() {
        const table = document.getElementById("purchase-history-table");
        if (!table) return;

        try {
            const data = await apiJson("get_product_purchases.php?" + (isGlobalSuperAdmin() ? "" : "salon_id=" + encodeURIComponent(salonId())), {
                headers: authHeaders()
            });
            lastPurchaseHistoryRows = data.data || [];
            renderPurchaseHistory(lastPurchaseHistoryRows);
        } catch (err) {
            lastPurchaseHistoryRows = [];
            renderPurchaseHistory([]);
        }
    }

    function renderPurchaseHistory(rows) {
        const table = document.getElementById("purchase-history-table");
        const head = table.querySelector(".nk-tb-head");
        table.innerHTML = "";
        if (head) table.appendChild(head);

        if (!rows.length) {
            table.insertAdjacentHTML("beforeend", `
                <div class="nk-tb-item">
                    <div class="nk-tb-col"><span class="text-soft">No purchases found</span></div>
                </div>
            `);
            return;
        }

        const html = rows.map(row => `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(row.purchase_code)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(row.purchase_date)}</span></div>
                <div class="nk-tb-col"><span>${escapeHtml(row.supplier_name || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${(row.items || []).length}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="tb-amount">${money(row.total_amount)}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="badge badge-dot ${row.payment_status === 'PAID' ? 'bg-success' : row.payment_status === 'PARTIALLY_PAID' ? 'bg-warning' : 'bg-danger'}">${escapeHtml(row.payment_status)}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="tb-amount">${money(row.balance_amount)}</span></div>
            </div>
        `).join("");

        table.insertAdjacentHTML("beforeend", html);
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
        document.querySelectorAll('[data-bs-toggle="offcanvas"], [data-bs-toggle="modal"]').forEach(function (el) {
            el.style.display = "none";
        });
        document.querySelectorAll(".nk-tb-col-tools").forEach(function (el) {
            el.style.display = "none";
        });
        var target = document.querySelector(".nk-content .container-fluid, .nk-content .container");
        if (target && !document.getElementById("global-super-admin-banner")) {
            var banner = document.createElement("div");
            banner.id = "global-super-admin-banner";
            banner.className = "alert alert-primary mt-2 mb-3";
            banner.innerHTML = "<strong>Global Super Admin View</strong> — Showing product data across all salons and branches.";
            target.insertBefore(banner, target.firstChild);
        }
    }

    // ------------------------------------------------------------------
    // INIT
    // ------------------------------------------------------------------
    document.addEventListener("DOMContentLoaded", async function () {
        // Show the line-item row(s) immediately, regardless of auth/salon state
        renderLineItems();

        if (!guardAuth() || !guardSalon()) return;

        const dateInput = document.getElementById("purchase-date");
        if (dateInput) dateInput.value = new Date().toISOString().slice(0, 10);

        await loadReferenceData();
        await loadPurchaseHistory();

        document.getElementById("export-purchase-btn")?.addEventListener("click", function (e) {
            e.preventDefault();
            downloadCSV("purchase-history.csv", [
                { label: "Purchase Code", value: "purchase_code" },
                { label: "Date", value: "purchase_date" },
                { label: "Supplier", value: row => row.supplier_name || "" },
                { label: "Items", value: row => (row.items || []).length },
                { label: "Total Amount", value: "total_amount" },
                { label: "Payment Status", value: "payment_status" },
                { label: "Balance Amount", value: "balance_amount" }
            ], lastPurchaseHistoryRows);
        });

        applyGlobalSuperAdminReadOnly();
    });
})();