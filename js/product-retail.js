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

    function salonScope(prefix) {
        return isGlobalSuperAdmin() ? (prefix || "") : (prefix || "") + "salon_id=" + encodeURIComponent(salonId());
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
        // See product-purchases.js for why super_admin is exempt here.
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

    async function apiJson(endpoint, options) {
        options = options || {};
        options.headers = Object.assign({}, options.headers, authHeaders(!!options.body));

        let response = await fetch(API + endpoint, options);

        if (response.status === 401 && typeof tokenManager !== "undefined" && typeof tokenManager.refreshAccessToken === "function") {
            const refreshed = await tokenManager.refreshAccessToken().catch(function () { return false; });
            if (refreshed) {
                options.headers = Object.assign({}, options.headers, authHeaders(!!options.body));
                response = await fetch(API + endpoint, options);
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
        const el = document.getElementById("retail-alert");
        if (!el) return;
        el.className = "alert alert-" + type;
        el.textContent = message;
        el.classList.remove("d-none");
        window.scrollTo({ top: 0, behavior: "smooth" });
    }

    function hideAlert() {
        const el = document.getElementById("retail-alert");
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
    let refCustomers = [];
    let refBranches = [];
    let refStaff = [];
    let lineItems = [{ productId: "", staffId: "", quantity: 1, price: 0 }];

    // ------------------------------------------------------------------
    // REFERENCE DATA
    // ------------------------------------------------------------------
    async function loadReferenceData() {
        const [productsRes, customersRes, branchesRes, staffRes] = await Promise.all([
            apiJson("get_products.php?" + salonScope("")).catch(() => ({ data: [] })),
            apiJson("get_customers.php?" + salonScope("") + (isGlobalSuperAdmin() ? "status=1" : "&status=1")).catch(() => ({ data: [] })),
            apiJson("get_branches.php?" + salonScope("")).catch(() => ({ data: [] })),
            apiJson("get_staff.php?" + salonScope("")).catch(() => ([]))
        ]);

        refProducts = productsRes.data || [];
        refCustomers = customersRes.data || [];
        refBranches = branchesRes.data || [];
        refStaff = Array.isArray(staffRes) ? staffRes.filter(s => String(s.status || "Active").toLowerCase() === "active") : (staffRes.data || []).filter(s => String(s.status || "Active").toLowerCase() === "active");

        fillBranchOptions();
        fillCustomerOptions();
        renderLineItems();
    }

    function fillBranchOptions() {
        const select = document.getElementById("retail-branch");
        if (!select) return;
        const current = select.value;
        select.innerHTML = '<option value="">All branches</option>' +
            refBranches.map(b => `<option value="${b.real_id}">${escapeHtml(b.name)}</option>`).join("");
        select.value = current;

        const tokenBranchId = localStorage.getItem("branch_id");
        if (role() === "user" && tokenBranchId) {
            select.value = tokenBranchId;
            select.disabled = true;
        }
    }

    function fillCustomerOptions() {
        const select = document.getElementById("retail-customer");
        if (!select) return;
        const current = select.value;
        select.innerHTML = '<option value="">Walk-in customer</option>' +
            refCustomers.map(c => `<option value="${c.real_id}">${escapeHtml(c.name)}${c.phone ? " (" + escapeHtml(c.phone) + ")" : ""}</option>`).join("");
        select.value = current;
    }


    function staffOptionsHtml(selectedId) {
        return '<option value="">Select staff</option>' + refStaff.map(s => {
            const id = s.real_id || s.id;
            const rate = Number(s.commission_percent || 0);
            return `<option value="${escapeHtml(id)}" ${String(id) === String(selectedId || "") ? "selected" : ""}>${escapeHtml(s.staff_name || s.name || ("Staff " + id))} — ${rate.toFixed(2)}%</option>`;
        }).join("");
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
        const body = document.getElementById("retail-items-body");
        if (!body) return;

        body.innerHTML = lineItems.map((item, index) => `
            <tr>
                <td>
                    <select class="form-select line-product" data-index="${index}">
                        ${productOptionsHtml(item.productId)}
                    </select>
                </td>
                <td>
                    <select class="form-select line-staff" data-index="${index}">
                        ${staffOptionsHtml(item.staffId)}
                    </select>
                </td>
                <td class="align-middle line-commission" data-index="${index}">${(() => { const st=refStaff.find(x=>String(x.real_id||x.id)===String(item.staffId||"")); return st ? Number(st.commission_percent||0).toFixed(2)+"%" : "—"; })()}</td>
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
        body.querySelectorAll(".line-staff").forEach(el => el.addEventListener("change", onStaffSelect));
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
        lineItems[index].price = product ? Number(product.selling_price) || 0 : 0;
        renderLineItems();
    }


    function onStaffSelect(e) {
        const index = Number(e.target.dataset.index);
        lineItems[index].staffId = e.target.value || "";
        const st = refStaff.find(x => String(x.real_id || x.id) === String(e.target.value || ""));
        const cell = e.target.closest("tr")?.querySelector(`.line-commission[data-index="${index}"]`);
        if (cell) cell.textContent = st ? Number(st.commission_percent || 0).toFixed(2) + "%" : "—";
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

    function currentSubtotal() {
        return lineItems.reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.price || 0), 0);
    }

    function updateTotal() {
        const subtotal = currentSubtotal();
        const discount = Number(document.getElementById("retail-discount")?.value || 0);
        const total = Math.max(subtotal - discount, 0);
        const el = document.getElementById("retail-total");
        if (el) el.textContent = money(total);
    }

    document.getElementById("add-retail-line-btn")?.addEventListener("click", function () {
        lineItems.push({ productId: "", staffId: "", quantity: 1, price: 0 });
        renderLineItems();
    });

    document.getElementById("retail-discount")?.addEventListener("input", updateTotal);

    // ------------------------------------------------------------------
    // QUICK ADD CUSTOMER
    // ------------------------------------------------------------------
    document.getElementById("add-customer-btn")?.addEventListener("click", async function () {
        const name = prompt("Customer name:");
        if (!name || !name.trim()) return;
        const phone = prompt("Customer phone (optional):") || "";

        try {
            const data = await apiJson("add_customer.php", {
                method: "POST",
                headers: authHeaders(true),
                body: JSON.stringify({ salon_id: Number(salonId()), name: name.trim(), phone: phone.trim() })
            });
            refCustomers.unshift({ real_id: data.real_id, name: name.trim(), phone: phone.trim(), status: true });
            fillCustomerOptions();
            document.getElementById("retail-customer").value = data.real_id;
        } catch (err) {
            showAlert("danger", err.message || "Could not add customer");
        }
    });

    // ------------------------------------------------------------------
    // SUBMIT SALE
    // ------------------------------------------------------------------
    document.getElementById("retail-form")?.addEventListener("submit", async function (event) {
        event.preventDefault();
        hideAlert();

        if (!guardAuth() || !guardSalon()) return;

        if (lineItems.some(item => !item.productId || Number(item.quantity) <= 0)) {
            showAlert("danger", "Select a product and enter a positive quantity for every line.");
            return;
        }

        const saveBtn = document.getElementById("retail-save-btn");
        saveBtn.disabled = true;

        try {
            const payload = {
                salon_id: Number(salonId()),
                branch_id: document.getElementById("retail-branch").value || null,
                customer_id: document.getElementById("retail-customer").value || null,
                payment_method: document.getElementById("retail-payment-method").value,
                discount_amount: Number(document.getElementById("retail-discount").value || 0),
                note: document.getElementById("retail-note").value || null,
                items: lineItems.map(item => ({
                    product_id: Number(item.productId),
                    staff_id: item.staffId ? Number(item.staffId) : null,
                    quantity: Number(item.quantity),
                    unit_price: Number(item.price)
                }))
            };

            const data = await apiJson("add_retail_sale.php", {
                method: "POST",
                headers: authHeaders(true),
                body: JSON.stringify(payload)
            });

            showAlert("success", data.message || "Retail sale saved and stock decreased.");
            lineItems = [{ productId: "", staffId: "", quantity: 1, price: 0 }];
            document.getElementById("retail-note").value = "";
            document.getElementById("retail-discount").value = 0;
            renderLineItems();
            await loadSaleHistory();
            await loadReferenceData();
        } catch (err) {
            showAlert("danger", err.message || "Could not save retail sale");
        } finally {
            saveBtn.disabled = false;
        }
    });

    // ------------------------------------------------------------------
    // SALE HISTORY
    // ------------------------------------------------------------------
    let lastSaleHistoryRows = [];

    async function loadSaleHistory() {
        const table = document.getElementById("retail-history-table");
        if (!table) return;

        try {
            const data = await apiJson("get_retail_sales.php?salon_id=" + encodeURIComponent(salonId()), {
                headers: authHeaders()
            });
            lastSaleHistoryRows = data.data || [];
            renderSaleHistory(lastSaleHistoryRows);
        } catch (err) {
            lastSaleHistoryRows = [];
            renderSaleHistory([]);
        }
    }

    function renderSaleHistory(rows) {
        const table = document.getElementById("retail-history-table");
        const head = table.querySelector(".nk-tb-head");
        table.innerHTML = "";
        if (head) table.appendChild(head);

        if (!rows.length) {
            table.insertAdjacentHTML("beforeend", `
                <div class="nk-tb-item">
                    <div class="nk-tb-col"><span class="text-soft">No retail sales found</span></div>
                </div>
            `);
            return;
        }

        const html = rows.map(row => `
            <div class="nk-tb-item">
                <div class="nk-tb-col"><span class="tb-lead">${escapeHtml(row.sale_code)}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${escapeHtml(row.sale_date)}</span></div>
                <div class="nk-tb-col"><span>${escapeHtml(row.customer_name || "Walk-in")}</span></div>
                <div class="nk-tb-col tb-col-md"><span>${(row.items || []).length}</span></div>
                <div class="nk-tb-col tb-col-md text-center"><span class="badge bg-outline-primary">${escapeHtml(row.payment_method || "—")}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="tb-amount">${money(row.total_amount)}</span></div>
                <div class="nk-tb-col tb-col-md"><span class="tb-amount">${money(row.commission_total)}</span></div>
            </div>
        `).join("");

        table.insertAdjacentHTML("beforeend", html);
    }

    // ------------------------------------------------------------------
    // INIT
    // ------------------------------------------------------------------
    document.addEventListener("DOMContentLoaded", async function () {
        // Show the line-item row(s) immediately, regardless of auth/salon state
        renderLineItems();

        if (!guardAuth() || !guardSalon()) return;

        await loadReferenceData();
        await loadSaleHistory();

        document.getElementById("export-retail-btn")?.addEventListener("click", function (e) {
            e.preventDefault();
            downloadCSV("retail-sale-history.csv", [
                { label: "Sale Code", value: "sale_code" },
                { label: "Date", value: "sale_date" },
                { label: "Customer", value: row => row.customer_name || "Walk-in" },
                { label: "Items", value: row => (row.items || []).length },
                { label: "Payment Method", value: row => row.payment_method || "" },
                { label: "Total Amount", value: "total_amount" },
                { label: "Commission", value: "commission_total" }
            ], lastSaleHistoryRows);
        });
    });
})();
