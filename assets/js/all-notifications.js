(function () {
  "use strict";

  function token() {
    try { return localStorage.getItem("access_token") || ""; } catch (e) { return ""; }
  }

  function salon() {
    try { return localStorage.getItem("selected_salon") || localStorage.getItem("salon_id") || ""; } catch (e) { return ""; }
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
      return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#039;"}[c];
    });
  }

  function dateText(value) {
    if (!value) return "Time unavailable";
    var raw = String(value).trim();
    var date = new Date(raw.indexOf("T") >= 0 ? raw : raw.replace(" ", "T"));
    if (isNaN(date.getTime())) return escapeHtml(raw);
    try {
      return new Intl.DateTimeFormat("en-IN", {
        dateStyle: "medium", timeStyle: "short", hour12: true
      }).format(date);
    } catch (e) { return escapeHtml(raw); }
  }

  function icon(type) {
    if (type === "job") return "ni-briefcase";
    if (type === "stock") return "ni-package";
    if (type === "appointment") return "ni-calendar-alt";
    return "ni-bell";
  }

  function iconClass(type) {
    if (type === "job") return "bg-primary-dim";
    if (type === "stock") return "bg-danger-dim";
    if (type === "appointment") return "bg-success-dim";
    return "bg-warning-dim";
  }

  function readKey() {
    var sid = salon() || "all";
    return "live_crm_notification_read_" + sid;
  }

  function readIds() {
    try {
      var v = JSON.parse(localStorage.getItem(readKey()) || "[]");
      return Array.isArray(v) ? v : [];
    } catch (e) { return []; }
  }

  function saveReadIds(ids) {
    try {
      localStorage.setItem(readKey(), JSON.stringify(Array.from(new Set(ids)).slice(-500)));
    } catch (e) {}
  }

  var list, countEl, pageInfo, prev, next, refresh, markRead, alertEl;
  var page = 1;
  var totalPages = 1;
  var notifications = [];

  function showAlert(message) {
    if (!alertEl) return;
    if (!message) { alertEl.classList.add("d-none"); alertEl.textContent = ""; return; }
    alertEl.textContent = message;
    alertEl.classList.remove("d-none");
  }

  function render(items) {
    notifications = Array.isArray(items) ? items : [];
    var read = readIds();

    if (!notifications.length) {
      list.innerHTML = '<div class="all-notifications-empty"><em class="icon ni ni-bell" style="font-size:32px;opacity:.45"></em><div class="mt-2">No notifications found.</div></div>';
      return;
    }

    list.innerHTML = notifications.map(function (item) {
      var id = String(item.id || "");
      var isNew = read.indexOf(id) === -1;
      var type = String(item.type || "");
      var message = escapeHtml(item.message || "");
      var customerId = Number(item.customer_id || 0);

      // Notification links are type-specific:
      //   Job created      -> Active Job Cart page for that customer
      //   Appointment      -> Appointments page for that customer
      //   Low stock        -> Low Stocks page
      // This prevents appointment/stock notifications from incorrectly
      // opening the job-cart page.
      var targetUrl = null;
      if (type === "job" && customerId > 0) {
        targetUrl = new URL("html/crm/view-job-cart.html", document.baseURI);
        targetUrl.searchParams.set("customer_id", String(customerId));
      } else if (type === "appointment" && customerId > 0) {
        targetUrl = new URL("html/crm/appointments.html", document.baseURI);
        targetUrl.searchParams.set("customer_id", String(customerId));
      } else if (type === "stock") {
        targetUrl = new URL("html/crm/low-stocks.html", document.baseURI);
      }

      if (targetUrl) {
        message = '<a class="all-notifications-customer-link text-primary fw-medium" href="' + escapeHtml(targetUrl.href) + '">' + message + '</a>';
      }

      return '<div class="all-notifications-item ' + (isNew ? "all-notifications-new" : "") + '">' +
        '<div class="all-notifications-icon ' + iconClass(type) + '"><em class="icon ni ' + icon(type) + '"></em></div>' +
        '<div class="all-notifications-content">' +
          '<div class="all-notifications-title">' + escapeHtml(item.title || "Notification") + '</div>' +
          '<div class="all-notifications-message">' + message + '</div>' +
          (item.detail ? '<div class="all-notifications-detail">' + escapeHtml(item.detail) + '</div>' : '') +
          '<div class="all-notifications-time">' + dateText(item.display_time || item.event_time) + '</div>' +
        '</div>' +
      '</div>';
    }).join("");
  }

  function updatePager(meta) {
    totalPages = Math.max(1, Number(meta.total_pages || 1));
    page = Math.max(1, Number(meta.page || page));
    prev.disabled = page <= 1;
    next.disabled = page >= totalPages;
    pageInfo.textContent = "Page " + page + " of " + totalPages;
    countEl.textContent = "Showing " + notifications.length + " of " + Number(meta.total || 0) + " notifications";
  }

  function load(targetPage) {
    var t = token();
    if (!t) {
      render([]);
      countEl.textContent = "Please sign in to view notifications.";
      return Promise.resolve();
    }

    page = Math.max(1, Number(targetPage || 1));
    list.innerHTML = '<div class="all-notifications-loading">Loading notifications...</div>';
    showAlert("");

    var url = new URL("api/get_notifications.php", document.baseURI);
    url.searchParams.set("page", String(page));
    url.searchParams.set("limit", "50");
    url.searchParams.set("_ts", String(Date.now()));
    var sid = salon();
    if (sid) url.searchParams.set("salon_id", sid);

    return fetch(url.href, {
      method: "GET",
      headers: {"Authorization": "Bearer " + t},
      credentials: "same-origin",
      cache: "no-store"
    }).then(function (response) {
      return response.text().then(function (text) {
        var data = {};
        try { data = text ? JSON.parse(text) : {}; } catch (e) { throw new Error("Invalid notification response"); }
        if (!response.ok || data.status === false) throw new Error(data.message || "Unable to load notifications");
        return data;
      });
    }).then(function (data) {
      var meta = data && data.data ? data.data : {};
      render(Array.isArray(meta.notifications) ? meta.notifications : []);
      updatePager(meta);
    }).catch(function (err) {
      render([]);
      showAlert(err && err.message ? err.message : "Unable to load notifications.");
    });
  }

  function setup() {
    list = document.getElementById("all-notifications-list");
    countEl = document.getElementById("all-notifications-count");
    pageInfo = document.getElementById("all-notifications-page-info");
    prev = document.getElementById("all-notifications-prev");
    next = document.getElementById("all-notifications-next");
    refresh = document.getElementById("all-notifications-refresh");
    markRead = document.getElementById("all-notifications-mark-read");
    alertEl = document.getElementById("all-notifications-alert");
    if (!list) return;

    refresh.addEventListener("click", function () { load(page); });
    prev.addEventListener("click", function () { if (page > 1) load(page - 1); });
    next.addEventListener("click", function () { if (page < totalPages) load(page + 1); });
    markRead.addEventListener("click", function () {
      var ids = readIds();
      notifications.forEach(function (item) { ids.push(String(item.id)); });
      saveReadIds(ids);
      render(notifications);
    });

    load(1);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup);
  else setup();
})();
