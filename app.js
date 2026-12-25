(function () {
  "use strict";

  var STORAGE_FAVORITES = "condoFinder.v1.favorites";
  var STORAGE_HIDDEN = "condoFinder.v1.hidden";
  var STORAGE_WEEKLY = "condoFinder.v1.weeklyNote";
  var STORAGE_PENDING = "condoFinder.v1.pending";
  var STORAGE_WEEKLY_PENDING = "condoFinder.v1.weeklyPending";
  var SUPABASE_URL = "https://mnlnfzryteiywlybdadn.supabase.co";
  var SUPABASE_KEY = "sb_publishable_OMwstZOO44DVyQz7-L-bAA_QySGX8YT";
  var SITE_SLUG = "parents";
  var REASONS = [
    "Too far north",
    "HOA too high",
    "Over budget",
    "Too small",
    "Stairs / floor plan",
    "Dated interior",
    "HOA / management concern",
    "Location / neighborhood"
  ];
  var CITY_ORDER = {
    Huntersville: 0,
    Cornelius: 1,
    Davidson: 2,
    Mooresville: 3,
    Troutman: 4,
    Statesville: 5
  };

  var state = {
    data: null,
    tab: "matches",
    sort: "distance",
    favorites: loadFavorites(),
    hidden: loadHidden(),
    dismissId: null,
    dismissReasons: [],
    editingHidden: false,
    weeklyNote: loadWeeklyNote(),
    weeklyUpdatedAt: "",
    weeklyDirty: false,
    weeklySaving: false,
    weeklyPending: false,
    dirtyIds: {},
    pendingIds: {},
    writeChains: {},
    syncing: false
  };

  var els = {
    listings: document.getElementById("listings"),
    sortBar: document.getElementById("sort-bar"),
    sortSelect: document.getElementById("sort-select"),
    statusLine: document.getElementById("status-line"),
    updatedBadge: document.getElementById("updated-badge"),
    notes: document.getElementById("search-notes"),
    notesBody: document.getElementById("search-notes-body"),
    dismissBackdrop: document.getElementById("dismiss-backdrop"),
    dismissSheet: document.getElementById("dismiss-sheet"),
    dismissAddress: document.getElementById("dismiss-address"),
    reasonChips: document.getElementById("reason-chips"),
    dismissNote: document.getElementById("dismiss-note"),
    dismissCancel: document.getElementById("dismiss-cancel"),
    dismissConfirm: document.getElementById("dismiss-confirm"),
    weeklyNote: document.getElementById("weekly-note"),
    weeklySave: document.getElementById("weekly-save"),
    weeklyStatus: document.getElementById("weekly-status"),
    toast: document.getElementById("toast")
  };

  function loadFavorites() {
    try {
      var raw = JSON.parse(localStorage.getItem(STORAGE_FAVORITES) || "[]");
      return Array.isArray(raw) ? raw.filter(Boolean) : [];
    } catch (err) {
      return [];
    }
  }

  function loadHidden() {
    try {
      var raw = JSON.parse(localStorage.getItem(STORAGE_HIDDEN) || "{}");
      return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    } catch (err) {
      return {};
    }
  }

  function loadWeeklyNote() {
    try {
      return localStorage.getItem(STORAGE_WEEKLY) || "";
    } catch (err) {
      return "";
    }
  }

  function loadPending() {
    try {
      var raw = JSON.parse(localStorage.getItem(STORAGE_PENDING) || "[]");
      return Array.isArray(raw) ? raw.filter(Boolean) : [];
    } catch (err) {
      return [];
    }
  }

  function savePending() {
    localStorage.setItem(STORAGE_PENDING, JSON.stringify(Object.keys(state.pendingIds)));
  }

  function markPending(id) {
    state.pendingIds[id] = true;
    savePending();
  }

  function clearPending(id) {
    delete state.pendingIds[id];
    savePending();
  }

  function saveFavorites() {
    localStorage.setItem(STORAGE_FAVORITES, JSON.stringify(state.favorites));
  }

  function saveHidden() {
    localStorage.setItem(STORAGE_HIDDEN, JSON.stringify(state.hidden));
  }

  function saveWeeklyCache() {
    localStorage.setItem(STORAGE_WEEKLY, state.weeklyNote || "");
  }

  function listings() {
    return (state.data && state.data.listings) || [];
  }

  function listingById(id) {
    return listings().find(function (item) { return item.id === id; }) || null;
  }

  function isFavorite(id) {
    return state.favorites.indexOf(id) !== -1;
  }

  function isHidden(id) {
    return Boolean(state.hidden[id]);
  }

  function supabaseHeaders(extra) {
    var headers = {
      apikey: SUPABASE_KEY,
      Authorization: "Bearer " + SUPABASE_KEY,
      "Content-Type": "application/json"
    };
    if (extra) {
      Object.keys(extra).forEach(function (key) {
        headers[key] = extra[key];
      });
    }
    return headers;
  }

  function parseJsonSafe(text) {
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch (err) {
      return null;
    }
  }

  function supabaseRequest(path, options) {
    return fetch(SUPABASE_URL + path, options).then(function (res) {
      return res.text().then(function (text) {
        var body = parseJsonSafe(text);
        if (!res.ok) {
          var message = (body && (body.message || body.error || body.hint)) || ("Request failed (" + res.status + ")");
          var error = new Error(message);
          error.status = res.status;
          throw error;
        }
        return { status: res.status, body: body };
      });
    });
  }

  function fetchListingFeedback() {
    return supabaseRequest("/rest/v1/listing_feedback?site_slug=eq." + SITE_SLUG + "&select=*", {
      method: "GET",
      headers: supabaseHeaders()
    }).then(function (result) {
      return Array.isArray(result.body) ? result.body : [];
    });
  }

  function upsertListingFeedback(listingId, status, reasons, note) {
    return supabaseRequest("/rest/v1/listing_feedback?on_conflict=site_slug,listing_id", {
      method: "POST",
      headers: supabaseHeaders({
        Prefer: "resolution=merge-duplicates,return=representation"
      }),
      body: JSON.stringify({
        site_slug: SITE_SLUG,
        listing_id: listingId,
        status: status,
        reasons: reasons || [],
        note: note || "",
        updated_at: new Date().toISOString()
      })
    });
  }

  function fetchWeeklyNotes() {
    return supabaseRequest("/rest/v1/weekly_search_notes?site_slug=eq." + SITE_SLUG + "&select=*", {
      method: "GET",
      headers: supabaseHeaders()
    }).then(function (result) {
      return Array.isArray(result.body) ? result.body : [];
    });
  }

  function upsertWeeklyNotes(note) {
    return supabaseRequest("/rest/v1/weekly_search_notes?on_conflict=site_slug", {
      method: "POST",
      headers: supabaseHeaders({
        Prefer: "resolution=merge-duplicates,return=representation"
      }),
      body: JSON.stringify({
        site_slug: SITE_SLUG,
        note: note || "",
        updated_at: new Date().toISOString()
      })
    });
  }

  function reasonsFromRow(row) {
    if (Array.isArray(row.reasons)) return row.reasons.filter(Boolean);
    if (typeof row.reasons === "string") {
      try {
        var parsed = JSON.parse(row.reasons);
        return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
      } catch (err) {
        return [];
      }
    }
    return [];
  }

  function localPayloadFor(id) {
    if (isHidden(id)) {
      var info = state.hidden[id] || {};
      return {
        status: "not_interested",
        reasons: info.reasons || [],
        note: info.note || ""
      };
    }
    if (isFavorite(id)) {
      return { status: "favorite", reasons: [], note: "" };
    }
    return { status: "none", reasons: [], note: "" };
  }

  function applyRemoteFeedback(rows) {
    var nextFavorites = [];
    var nextHidden = {};
    var remoteIds = {};

    rows.forEach(function (row) {
      if (!row || !row.listing_id) return;
      remoteIds[row.listing_id] = true;
      if (state.dirtyIds[row.listing_id] || state.pendingIds[row.listing_id]) {
        if (isFavorite(row.listing_id)) nextFavorites.push(row.listing_id);
        if (isHidden(row.listing_id)) nextHidden[row.listing_id] = state.hidden[row.listing_id];
        return;
      }
      if (row.status === "not_interested") {
        nextHidden[row.listing_id] = {
          reasons: reasonsFromRow(row),
          note: row.note || "",
          hiddenAt: row.updated_at || new Date().toISOString()
        };
        if (isFavorite(row.listing_id)) nextFavorites.push(row.listing_id);
      } else if (row.status === "favorite") {
        nextFavorites.push(row.listing_id);
      }
    });

    Object.keys(state.dirtyIds).concat(Object.keys(state.pendingIds)).forEach(function (id) {
      if (isFavorite(id) && nextFavorites.indexOf(id) === -1) nextFavorites.push(id);
      if (isHidden(id)) nextHidden[id] = state.hidden[id];
      if (!isFavorite(id)) {
        nextFavorites = nextFavorites.filter(function (item) { return item !== id; });
      }
      if (!isHidden(id)) delete nextHidden[id];
    });

    state.favorites = nextFavorites;
    state.hidden = nextHidden;
    saveFavorites();
    saveHidden();
  }

  function persistListing(id) {
    state.dirtyIds[id] = true;
    markPending(id);
    var previous = state.writeChains[id] || Promise.resolve();
    var next = previous.catch(function () {}).then(function () {
      var payload = localPayloadFor(id);
      return upsertListingFeedback(id, payload.status, payload.reasons, payload.note);
    }).then(function () {
      delete state.dirtyIds[id];
      clearPending(id);
      showToast("Saved");
      return true;
    }).catch(function () {
      showToast("Saved on this phone. Sync will retry.");
      return false;
    });
    state.writeChains[id] = next;
    return next;
  }

  function formatMoney(value, cents) {
    if (value == null || value === "") return "Not listed";
    var num = Number(value);
    if (!isFinite(num)) return String(value);
    return num.toLocaleString("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: cents ? 2 : 0,
      maximumFractionDigits: cents ? 2 : 0
    });
  }

  function formatHoa(value) {
    var num = Number(value);
    var needsCents = isFinite(num) && Math.round(num) !== num;
    return formatMoney(value, needsCents) + "/mo";
  }

  function formatDate(iso) {
    if (!iso) return "Dec 24, 2026";
    var parts = String(iso).split("-");
    if (parts.length !== 3) return iso;
    var date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }

  function formatTimestamp(iso) {
    if (!iso) return "";
    var date = new Date(iso);
    if (isNaN(date.getTime())) return "";
    return date.toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit"
    });
  }

  function accessBadge(listing) {
    var text = String(listing.floor_or_elevator || "").toLowerCase();
    if (text.indexOf("elevator") !== -1) return "Elevator Verified";
    return "1st Floor · No Steps";
  }

  function hostLabel(url) {
    try {
      var host = new URL(url).hostname.replace(/^www\./, "");
      if (host.indexOf("zillow") !== -1) return "Zillow";
      if (host.indexOf("realtor") !== -1) return "Realtor.com";
      if (host.indexOf("coldwellbanker") !== -1) return "Coldwell Banker";
      if (host.indexOf("housesincharlotte") !== -1) return "View Full Listing";
      return host;
    } catch (err) {
      return "Listing";
    }
  }

  function photoList(listing) {
    var local = listing.photo_files || [];
    var remote = listing.photo_urls || [];
    var count = Math.max(local.length, remote.length, 1);
    var photos = [];
    for (var i = 0; i < count; i += 1) {
      photos.push({
        src: local[i] || remote[i] || "",
        fallback: remote[i] || ""
      });
    }
    return photos.filter(function (photo) { return photo.src; });
  }

  function convenienceItems(text) {
    return String(text || "")
      .split(";")
      .map(function (item) { return item.trim(); })
      .filter(Boolean);
  }

  function cityRank(listing) {
    var city = listing.city || "";
    return Object.prototype.hasOwnProperty.call(CITY_ORDER, city) ? CITY_ORDER[city] : 50;
  }

  function sortListings(items) {
    var copy = items.slice();
    copy.sort(function (a, b) {
      if (state.sort === "price") return (a.price || 0) - (b.price || 0);
      if (state.sort === "sqft") return (b.sqft || 0) - (a.sqft || 0);
      if (state.sort === "hoa") return (a.hoa_monthly || 0) - (b.hoa_monthly || 0);
      var cityDiff = cityRank(a) - cityRank(b);
      if (cityDiff !== 0) return cityDiff;
      return (a.rank || 99) - (b.rank || 99);
    });
    return copy;
  }

  function visibleForTab(tab) {
    var all = listings();
    if (tab === "matches") {
      return sortListings(all.filter(function (item) {
        return item.category === "match" && !isHidden(item.id);
      }));
    }
    if (tab === "near") {
      return sortListings(all.filter(function (item) {
        return item.category === "near_miss" && !isHidden(item.id);
      }));
    }
    if (tab === "favorites") {
      return all.filter(function (item) {
        return isFavorite(item.id) && !isHidden(item.id);
      });
    }
    return all.filter(function (item) { return isHidden(item.id); });
  }

  function counts() {
    return {
      matches: listings().filter(function (item) {
        return item.category === "match" && !isHidden(item.id);
      }).length,
      favorites: listings().filter(function (item) {
        return isFavorite(item.id) && !isHidden(item.id);
      }).length,
      near: listings().filter(function (item) {
        return item.category === "near_miss" && !isHidden(item.id);
      }).length,
      hidden: listings().filter(function (item) { return isHidden(item.id); }).length
    };
  }

  function updateCounts() {
    document.getElementById("count-matches").textContent = String(counts().matches);
    document.getElementById("count-favorites").textContent = String(counts().favorites);
    document.getElementById("count-near").textContent = String(counts().near);
    document.getElementById("count-hidden").textContent = String(counts().hidden);
  }

  function setTab(tab) {
    state.tab = tab;
    document.querySelectorAll(".tab").forEach(function (btn) {
      var active = btn.getAttribute("data-tab") === tab;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
    var showSort = tab === "matches" || tab === "near";
    els.sortBar.hidden = !showSort;
    render();
  }

  function emptyCopy(tab) {
    if (tab === "favorites") {
      return { title: "No favorites yet", body: "Tap Favorite on a home you like. It will wait here for you." };
    }
    if (tab === "hidden") {
      return { title: "Nothing hidden", body: "If a home is not a fit, tap Not for Us and tell us why." };
    }
    if (tab === "near") {
      return { title: "No near misses right now", body: "When a home is close but misses one requirement, it will show up here." };
    }
    return { title: "No matches right now", body: "Check back after the next weekly refresh." };
  }

  function renderNotes() {
    if (!state.data) return;
    var html = "";
    if (state.data.criteria) {
      html += "<p><strong>Looking for:</strong> " + escapeHtml(state.data.criteria) + "</p>";
    }
    if (state.data.notes && state.data.notes.length) {
      html += "<ul>" + state.data.notes.map(function (note) {
        return "<li>" + escapeHtml(note) + "</li>";
      }).join("") + "</ul>";
    }
    if (state.data.excluded_upper_floor && state.data.excluded_upper_floor.length) {
      html += "<p><strong>Skipped because of stairs or upper floors:</strong></p><ul>";
      html += state.data.excluded_upper_floor.map(function (item) {
        return "<li>" + escapeHtml(item.address) + " — " + escapeHtml(item.reason) + "</li>";
      }).join("");
      html += "</ul>";
    }
    els.notesBody.innerHTML = html;
  }

  function setWeeklyStatus(message, kind) {
    els.weeklyStatus.textContent = message;
    els.weeklyStatus.classList.toggle("is-saved", kind === "saved");
    els.weeklyStatus.classList.toggle("is-error", kind === "error");
  }

  function renderWeeklyNote() {
    if (!state.weeklyDirty) {
      els.weeklyNote.value = state.weeklyNote || "";
    }
    if (state.weeklyNote && state.weeklyUpdatedAt) {
      setWeeklyStatus("Last saved: " + formatTimestamp(state.weeklyUpdatedAt), "saved");
    } else if (!state.weeklyNote) {
      setWeeklyStatus("No weekly note saved yet.", "");
    }
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function galleryHtml(listing) {
    var photos = photoList(listing);
    var slides = photos.map(function (photo, index) {
      return (
        '<div class="gallery-slide">' +
          '<img src="' + escapeHtml(photo.src) + '" alt="' + escapeHtml(listing.address) + " photo " + (index + 1) + '" ' +
          'data-fallback="' + escapeHtml(photo.fallback) + '" loading="' + (index === 0 ? "eager" : "lazy") + '">' +
        "</div>"
      );
    }).join("");
    var dots = photos.map(function (_, index) {
      return '<button type="button" class="dot' + (index === 0 ? " is-active" : "") + '" data-goto="' + index + '" aria-label="Photo ' + (index + 1) + '"></button>';
    }).join("");
    return (
      '<div class="gallery" data-gallery="' + escapeHtml(listing.id) + '">' +
        '<div class="gallery-track">' + slides + "</div>" +
        (photos.length > 1 ? '<button type="button" class="gallery-nav prev" aria-label="Previous photo">‹</button>' : "") +
        (photos.length > 1 ? '<button type="button" class="gallery-nav next" aria-label="Next photo">›</button>' : "") +
        '<div class="dots">' + dots + "</div>" +
        '<div class="photo-counter">1/' + photos.length + "</div>" +
      "</div>"
    );
  }

  function linksHtml(listing) {
    var html = '<div class="link-row">';
    if (listing.listing_url) {
      html += '<a class="btn-link" href="' + escapeHtml(listing.listing_url) + '" target="_blank" rel="noopener noreferrer">View Full Listing</a>';
    }
    (listing.other_urls || []).forEach(function (url) {
      html += '<a class="btn-link-secondary" href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(hostLabel(url)) + "</a>";
    });
    html += "</div>";
    return html;
  }

  function vettingHtml(listing) {
    var flags = listing.red_flags || [];
    var html = '<section class="panel"><h3>HOA &amp; Community Vetting</h3>';
    if (listing.hoa_includes) {
      html += "<p><strong>What the HOA covers:</strong> " + escapeHtml(listing.hoa_includes) + "</p>";
    }
    if (listing.hoa_vetting) {
      html += "<p>" + escapeHtml(listing.hoa_vetting) + "</p>";
    }
    if (flags.length) {
      html += '<div class="watch-list"><strong>Watch-outs</strong>';
      flags.forEach(function (flag) {
        html += '<p class="watch-item">' + escapeHtml(flag) + "</p>";
      });
      html += "</div>";
    }
    html += '<p class="good-note"><strong>Ask before an offer:</strong> inspection report, HOA budget, and reserve study.</p>';
    html += "</section>";
    return html;
  }

  function conveniencesHtml(listing) {
    var items = convenienceItems(listing.conveniences);
    var html = '<section class="panel"><h3>Nearby Conveniences</h3>';
    if (!items.length) {
      html += "<p>No nearby places listed yet.</p>";
    } else {
      html += '<ul class="convenience-list">' + items.map(function (item) {
        return "<li>" + escapeHtml(item) + "</li>";
      }).join("") + "</ul>";
    }
    html += "</section>";
    return html;
  }

  function hiddenMetaHtml(listing) {
    var info = state.hidden[listing.id] || { reasons: [], note: "" };
    var reasons = info.reasons || [];
    var html = '<div class="hidden-meta"><h3>Why this was hidden</h3>';
    if (reasons.length) {
      html += '<div class="reason-pills">' + reasons.map(function (reason) {
        return '<span class="reason-pill">' + escapeHtml(reason) + "</span>";
      }).join("") + "</div>";
    } else {
      html += "<p>No quick reason selected.</p>";
    }
    if (info.note) {
      html += '<p class="hidden-note"><strong>Note:</strong> ' + escapeHtml(info.note) + "</p>";
    }
    html += "</div>";
    html += '<div class="hidden-actions">';
    html += '<button type="button" class="btn btn-secondary" data-edit="' + escapeHtml(listing.id) + '">Edit Reason</button>';
    html += '<button type="button" class="btn btn-restore" data-restore="' + escapeHtml(listing.id) + '">Restore</button>';
    html += "</div>";
    return html;
  }

  function hiddenCardHtml(listing) {
    var photos = photoList(listing);
    var photo = photos[0] || { src: "", fallback: "" };
    var html = '<article class="card card-hidden" data-id="' + escapeHtml(listing.id) + '">';
    if (photo.src) {
      html += '<div class="hidden-photo"><img src="' + escapeHtml(photo.src) + '" alt="' + escapeHtml(listing.address) + '" data-fallback="' + escapeHtml(photo.fallback) + '"></div>';
    }
    html += '<div class="card-body">';
    html += '<div class="price-row">';
    html += '<div class="price-block"><span class="price-label">Asking Price</span><span class="price-value">' + escapeHtml(formatMoney(listing.price, false)) + "</span></div>";
    html += '<div class="hoa-block"><span class="hoa-label">Monthly HOA Dues</span><span class="hoa-value">' + escapeHtml(formatHoa(listing.hoa_monthly)) + "</span></div>";
    html += "</div>";
    html += '<p class="place">' + escapeHtml(listing.city) + " · " + escapeHtml(listing.community) + "</p>";
    html += '<p class="address">' + escapeHtml(listing.address) + "</p>";
    html += hiddenMetaHtml(listing);
    html += "</div></article>";
    return html;
  }

  function cardHtml(listing) {
    if (state.tab === "hidden") return hiddenCardHtml(listing);
    var fav = isFavorite(listing.id);
    var near = listing.category === "near_miss";
    var html = '<article class="card" data-id="' + escapeHtml(listing.id) + '">';
    html += galleryHtml(listing);
    html += '<div class="card-body">';
    html += '<div class="price-row">';
    html += '<div class="price-block"><span class="price-label">Asking Price</span><span class="price-value">' + escapeHtml(formatMoney(listing.price, false)) + "</span></div>";
    html += '<div class="hoa-block"><span class="hoa-label">Monthly HOA Dues</span><span class="hoa-value">' + escapeHtml(formatHoa(listing.hoa_monthly)) + "</span></div>";
    html += "</div>";
    if (listing.hoa_includes) {
      html += '<p class="hoa-includes">' + escapeHtml(listing.hoa_includes) + "</p>";
    }
    html += '<div class="badge-row">';
    html += '<span class="badge badge-access">' + escapeHtml(accessBadge(listing)) + "</span>";
    if (near && listing.near_miss_note) {
      html += '<span class="badge badge-near">' + escapeHtml(listing.near_miss_note) + "</span>";
    } else if (!near && listing.near_miss_note) {
      html += '<span class="badge badge-near">' + escapeHtml(listing.near_miss_note) + "</span>";
    }
    if (listing.status && listing.status !== "Active") {
      html += '<span class="badge badge-status">' + escapeHtml(listing.status) + "</span>";
    }
    html += "</div>";
    html += '<p class="facts">' + listing.beds + " bed · " + listing.baths + " bath · " + Number(listing.sqft).toLocaleString("en-US") + " sq ft</p>";
    html += '<p class="place">' + escapeHtml(listing.city) + " · " + escapeHtml(listing.community) + "</p>";
    html += '<p class="address">' + escapeHtml(listing.address) + "</p>";
    if (listing.summary) html += '<p class="summary">' + escapeHtml(listing.summary) + "</p>";
    html += linksHtml(listing);
    html += vettingHtml(listing);
    html += conveniencesHtml(listing);
    html += '<div class="card-actions">';
    html += '<button type="button" class="btn btn-fav' + (fav ? " is-on" : "") + '" data-fav="' + escapeHtml(listing.id) + '">' + (fav ? "♥ Favorited" : "♥ Favorite") + "</button>";
    html += '<button type="button" class="btn btn-hide" data-hide="' + escapeHtml(listing.id) + '">✕ Not for Us</button>';
    html += "</div>";
    html += "</div></article>";
    return html;
  }

  function render() {
    updateCounts();
    var items = visibleForTab(state.tab);
    if (!items.length) {
      var empty = emptyCopy(state.tab);
      els.listings.innerHTML = '<div class="empty-state"><h2>' + empty.title + "</h2><p>" + empty.body + "</p></div>";
      return;
    }
    els.listings.innerHTML = items.map(cardHtml).join("");
    bindGalleries();
    els.listings.querySelectorAll(".hidden-photo img").forEach(function (img) {
      img.addEventListener("error", function () {
        var fallback = img.getAttribute("data-fallback");
        if (fallback && img.getAttribute("src") !== fallback) {
          img.setAttribute("src", fallback);
        }
      });
    });
  }

  function bindGalleries() {
    document.querySelectorAll(".gallery").forEach(function (gallery) {
      var track = gallery.querySelector(".gallery-track");
      var slides = gallery.querySelectorAll(".gallery-slide");
      var dots = gallery.querySelectorAll(".dot");
      var counter = gallery.querySelector(".photo-counter");
      var index = 0;

      function show(next) {
        if (!slides.length) return;
        index = (next + slides.length) % slides.length;
        track.scrollTo({ left: slides[index].offsetLeft, behavior: "smooth" });
        dots.forEach(function (dot, i) { dot.classList.toggle("is-active", i === index); });
        if (counter) counter.textContent = (index + 1) + "/" + slides.length;
      }

      gallery.querySelectorAll("img").forEach(function (img) {
        img.addEventListener("error", function () {
          var fallback = img.getAttribute("data-fallback");
          if (fallback && img.getAttribute("src") !== fallback) {
            img.setAttribute("src", fallback);
          }
        });
      });

      var prev = gallery.querySelector(".prev");
      var next = gallery.querySelector(".next");
      if (prev) prev.addEventListener("click", function () { show(index - 1); });
      if (next) next.addEventListener("click", function () { show(index + 1); });
      dots.forEach(function (dot) {
        dot.addEventListener("click", function () {
          show(Number(dot.getAttribute("data-goto")));
        });
      });
      track.addEventListener("scroll", function () {
        var width = track.clientWidth || 1;
        var current = Math.round(track.scrollLeft / width);
        if (current !== index && current >= 0 && current < slides.length) {
          index = current;
          dots.forEach(function (dot, i) { dot.classList.toggle("is-active", i === index); });
          if (counter) counter.textContent = (index + 1) + "/" + slides.length;
        }
      }, { passive: true });
    });
  }

  function toggleFavorite(id) {
    if (isFavorite(id)) {
      state.favorites = state.favorites.filter(function (item) { return item !== id; });
    } else {
      state.favorites.push(id);
    }
    saveFavorites();
    render();
    persistListing(id);
  }

  function openDismiss(id, editing) {
    var listing = listingById(id);
    if (!listing) return;
    state.dismissId = id;
    state.editingHidden = Boolean(editing);
    var existing = state.hidden[id] || { reasons: [], note: "" };
    state.dismissReasons = (existing.reasons || []).slice();
    els.dismissAddress.textContent = listing.address + " · " + listing.community;
    els.dismissNote.value = existing.note || "";
    els.dismissConfirm.textContent = editing ? "Save Changes" : "Hide Listing";
    renderChips();
    els.dismissBackdrop.hidden = false;
    els.dismissSheet.hidden = false;
    document.body.style.overflow = "hidden";
    els.dismissNote.focus();
  }

  function closeDismiss() {
    state.dismissId = null;
    state.editingHidden = false;
    els.dismissBackdrop.hidden = true;
    els.dismissSheet.hidden = true;
    document.body.style.overflow = "";
  }

  function renderChips() {
    els.reasonChips.innerHTML = REASONS.map(function (reason) {
      var on = state.dismissReasons.indexOf(reason) !== -1;
      return '<button type="button" class="chip' + (on ? " is-on" : "") + '" data-reason="' + escapeHtml(reason) + '">' + escapeHtml(reason) + "</button>";
    }).join("");
  }

  function confirmDismiss() {
    if (!state.dismissId) return;
    var id = state.dismissId;
    state.hidden[id] = {
      reasons: state.dismissReasons.slice(),
      note: els.dismissNote.value.trim(),
      hiddenAt: new Date().toISOString()
    };
    saveHidden();
    closeDismiss();
    render();
    persistListing(id);
  }

  function restoreListing(id) {
    delete state.hidden[id];
    saveHidden();
    render();
    persistListing(id);
  }

  function showToast(message) {
    els.toast.textContent = message;
    els.toast.hidden = false;
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(function () {
      els.toast.hidden = true;
    }, 2800);
  }

  function saveWeeklyNote() {
    var note = els.weeklyNote.value.trim();
    state.weeklyNote = note;
    state.weeklyDirty = false;
    state.weeklyPending = true;
    saveWeeklyCache();
    localStorage.setItem(STORAGE_WEEKLY_PENDING, "1");
    state.weeklySaving = true;
    els.weeklySave.disabled = true;
    setWeeklyStatus("Saving…", "");
    upsertWeeklyNotes(note)
      .then(function (result) {
        var row = Array.isArray(result.body) ? result.body[0] : result.body;
        state.weeklyUpdatedAt = (row && row.updated_at) || new Date().toISOString();
        state.weeklyPending = false;
        localStorage.removeItem(STORAGE_WEEKLY_PENDING);
        setWeeklyStatus("Saved. Last saved: " + formatTimestamp(state.weeklyUpdatedAt), "saved");
        showToast("Saved");
      })
      .catch(function () {
        setWeeklyStatus("Saved on this phone. Please tap Save again to sync.", "error");
        showToast("Saved on this phone. Sync will retry.");
      })
      .then(function () {
        state.weeklySaving = false;
        els.weeklySave.disabled = false;
      });
  }

  function pushLocalOnlyFeedback(rows) {
    var remoteIds = {};
    rows.forEach(function (row) {
      if (row && row.listing_id) remoteIds[row.listing_id] = true;
    });
    var ids = {};
    state.favorites.forEach(function (id) { ids[id] = true; });
    Object.keys(state.hidden).forEach(function (id) { ids[id] = true; });
    Object.keys(state.pendingIds).forEach(function (id) { ids[id] = true; });
    var jobs = Object.keys(ids).filter(function (id) {
      return !remoteIds[id] || state.pendingIds[id];
    }).map(function (id) {
      var payload = localPayloadFor(id);
      return upsertListingFeedback(id, payload.status, payload.reasons, payload.note).then(function () {
        clearPending(id);
      });
    });
    return Promise.all(jobs).then(function () {
      return jobs.length > 0;
    });
  }

  function syncListingFeedback() {
    return fetchListingFeedback().then(function (rows) {
      return pushLocalOnlyFeedback(rows).then(function (pushed) {
        if (!pushed) return rows;
        return fetchListingFeedback();
      });
    }).then(function (rows) {
      applyRemoteFeedback(rows);
      if (state.data) render();
    });
  }

  function syncWeeklyNotes() {
    if (state.weeklyPending) {
      return upsertWeeklyNotes(state.weeklyNote || "").then(function (result) {
        var saved = Array.isArray(result.body) ? result.body[0] : result.body;
        state.weeklyPending = false;
        localStorage.removeItem(STORAGE_WEEKLY_PENDING);
        state.weeklyUpdatedAt = (saved && saved.updated_at) || new Date().toISOString();
        if (!state.weeklyDirty) renderWeeklyNote();
      });
    }
    return fetchWeeklyNotes().then(function (rows) {
      var row = rows[0] || { note: "", updated_at: "" };
      if (!state.weeklyDirty && !state.weeklySaving) {
        state.weeklyNote = row.note || "";
        state.weeklyUpdatedAt = row.updated_at || "";
        saveWeeklyCache();
        renderWeeklyNote();
      }
    });
  }

  function syncFromServer() {
    if (state.syncing) return Promise.resolve();
    state.syncing = true;
    return Promise.all([
      syncListingFeedback(),
      syncWeeklyNotes()
    ]).catch(function () {
      setWeeklyStatus("Could not refresh saved notes. Your phone copy is still here.", "error");
    }).then(function () {
      state.syncing = false;
    });
  }

  function bindUi() {
    document.querySelectorAll(".tab").forEach(function (btn) {
      btn.addEventListener("click", function () {
        setTab(btn.getAttribute("data-tab"));
      });
    });
    els.sortSelect.addEventListener("change", function () {
      state.sort = els.sortSelect.value;
      render();
    });
    els.listings.addEventListener("click", function (event) {
      var fav = event.target.closest("[data-fav]");
      var hide = event.target.closest("[data-hide]");
      var edit = event.target.closest("[data-edit]");
      var restore = event.target.closest("[data-restore]");
      if (fav) toggleFavorite(fav.getAttribute("data-fav"));
      if (hide) openDismiss(hide.getAttribute("data-hide"), false);
      if (edit) openDismiss(edit.getAttribute("data-edit"), true);
      if (restore) restoreListing(restore.getAttribute("data-restore"));
    });
    els.reasonChips.addEventListener("click", function (event) {
      var chip = event.target.closest("[data-reason]");
      if (!chip) return;
      var reason = chip.getAttribute("data-reason");
      var idx = state.dismissReasons.indexOf(reason);
      if (idx === -1) state.dismissReasons.push(reason);
      else state.dismissReasons.splice(idx, 1);
      renderChips();
    });
    els.dismissCancel.addEventListener("click", closeDismiss);
    els.dismissBackdrop.addEventListener("click", closeDismiss);
    els.dismissConfirm.addEventListener("click", confirmDismiss);
    els.weeklyNote.addEventListener("input", function () {
      state.weeklyDirty = true;
      setWeeklyStatus("Tap Save for Weekly Checks when you are ready.", "");
    });
    els.weeklySave.addEventListener("click", saveWeeklyNote);
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") closeDismiss();
    });
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") syncFromServer();
    });
  }

  function showLoadError() {
    els.statusLine.hidden = false;
    els.statusLine.textContent = "Could not load this week's listings. Please refresh the page.";
    els.listings.innerHTML = '<div class="empty-state"><h2>Listings unavailable</h2><p>Please refresh, or ask Mario to check the latest update.</p></div>';
  }

  loadPending().forEach(function (id) {
    state.pendingIds[id] = true;
    state.dirtyIds[id] = true;
  });
  try {
    state.weeklyPending = localStorage.getItem(STORAGE_WEEKLY_PENDING) === "1";
  } catch (err) {
    state.weeklyPending = false;
  }
  bindUi();
  renderWeeklyNote();
  fetch("data/listings.json", { cache: "no-store" })
    .then(function (res) {
      if (!res.ok) throw new Error("Failed to load listings");
      return res.json();
    })
    .then(function (data) {
      state.data = data;
      els.updatedBadge.textContent = "Last updated: " + formatDate(data.generated);
      renderNotes();
      render();
      return syncFromServer();
    })
    .catch(showLoadError);
})();
