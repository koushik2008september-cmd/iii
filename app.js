"use strict";

(function () {
  var HOLD_MS = 3000;
  var CIRC = 565.49;
  var SEARCH_RADII = [3000, 8000, 20000];
  var LOCATION_PUSH_MS = 5000;

  var $ = function (id) { return document.getElementById(id); };
  var sosBtn = $("sosBtn"), ringFg = $("ringFg"), statusEl = $("status"), holdHint = $("holdHint");
  var resultSection = $("resultSection"), shareButtons = $("shareButtons"), trackLink = $("trackLink");
  var smsInfo = $("smsInfo"), liveInfo = $("liveInfo"), policeStatus = $("policeStatus"), policeList = $("policeList");
  var stopBtn = $("stopBtn"), shareBox = $("shareBox");

  var holdStart = 0, rafId = null, holding = false, active = false;
  var watchId = null, lastPos = null, lastPush = 0;
  var alertId = null, alertKey = null, trackUrl = "";
  var map = null, userMarker = null, stationLayer = null;

  /* ---------------- settings (localStorage, safe) ---------------- */
  function store(key, val) {
    try { if (val === undefined) return localStorage.getItem(key); localStorage.setItem(key, val); } catch (e) { return null; }
    return null;
  }
  function getName() { return (store("sos_name") || "").trim() || "Someone"; }
  function getContacts() {
    return (store("sos_contacts") || "").split(",").map(function (s) { return s.replace(/[^\d+]/g, ""); })
      .filter(function (s) { return s.length >= 6; });
  }
  $("nameInput").value = store("sos_name") || "";
  $("contactsInput").value = store("sos_contacts") || "";
  $("saveSettings").addEventListener("click", function () {
    store("sos_name", $("nameInput").value.trim());
    store("sos_contacts", $("contactsInput").value.trim());
    $("saveMsg").textContent = "Saved.";
    setTimeout(function () { $("saveMsg").textContent = ""; }, 2000);
  });

  function setStatus(msg, cls) {
    statusEl.textContent = msg || "";
    statusEl.className = "status" + (cls ? " " + cls : "");
  }

  /* ---------------- 3-second hold button ---------------- */
  function setProgress(frac) {
    ringFg.style.strokeDashoffset = String(CIRC * (1 - Math.min(Math.max(frac, 0), 1)));
  }

  function tick() {
    if (!holding) return;
    var frac = (performance.now() - holdStart) / HOLD_MS;
    setProgress(frac);
    if (frac >= 1) {
      holding = false;
      sosBtn.classList.remove("holding");
      triggerSOS();
      return;
    }
    rafId = requestAnimationFrame(tick);
  }

  function startHold() {
    if (holding || active) return;
    holding = true;
    holdStart = performance.now();
    sosBtn.classList.add("holding");
    setStatus("Keep holding...");
    if (navigator.vibrate) { try { navigator.vibrate(60); } catch (e) {} }
    rafId = requestAnimationFrame(tick);
  }

  function cancelHold() {
    if (!holding) return;
    holding = false;
    if (rafId) cancelAnimationFrame(rafId);
    sosBtn.classList.remove("holding");
    setProgress(0);
    setStatus("Released too early. Hold for the full 3 seconds.", "err");
  }

  sosBtn.addEventListener("pointerdown", function (e) {
    e.preventDefault();
    try { sosBtn.setPointerCapture(e.pointerId); } catch (err) {}
    startHold();
  });
  sosBtn.addEventListener("pointerup", cancelHold);
  sosBtn.addEventListener("pointercancel", cancelHold);
  sosBtn.addEventListener("lostpointercapture", cancelHold);
  sosBtn.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  sosBtn.addEventListener("keydown", function (e) {
    if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); startHold(); }
  });
  sosBtn.addEventListener("keyup", function (e) {
    if (e.key === " " || e.key === "Enter") { e.preventDefault(); cancelHold(); }
  });
  sosBtn.addEventListener("blur", cancelHold);

  /* ---------------- location ---------------- */
  function getPosition() {
    return new Promise(function (resolve, reject) {
      if (!navigator.geolocation) { reject(new Error("Geolocation is not supported by this browser.")); return; }
      navigator.geolocation.getCurrentPosition(resolve, function (err) {
        var msg = "Could not get your location.";
        if (err && err.code === 1) msg = "Location permission denied. Please allow location access and try again.";
        else if (err && err.code === 3) msg = "Location request timed out. Move to an open area and try again.";
        reject(new Error(msg));
      }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
    });
  }

  function startWatching() {
    if (!navigator.geolocation || watchId !== null) return;
    watchId = navigator.geolocation.watchPosition(onPosition, function () {
      liveInfo.textContent = "Live location signal weak - retrying...";
    }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }

  function onPosition(pos) {
    lastPos = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy };
    if (userMarker) userMarker.setLatLng([lastPos.lat, lastPos.lng]);
    liveInfo.textContent = "Sharing live location (accuracy ~" + Math.round(lastPos.accuracy) + " m)";
    var now = Date.now();
    if (alertId && alertKey && now - lastPush >= LOCATION_PUSH_MS) {
      lastPush = now;
      postJson("/api/sos/" + alertId + "/location", {
        key: alertKey, lat: lastPos.lat, lng: lastPos.lng, accuracy: lastPos.accuracy
      }).catch(function () { /* ignore temporary network errors */ });
    }
  }

  /* ---------------- network helpers ---------------- */
  function postJson(url, body) {
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) throw new Error(data.error || ("HTTP " + r.status));
        return data;
      });
    });
  }

  /* ---------------- main SOS flow ---------------- */
  function triggerSOS() {
    active = true;
    setProgress(1);
    sosBtn.classList.add("active");
    sosBtn.textContent = "SENT";
    holdHint.textContent = "SOS triggered";
    if (navigator.vibrate) { try { navigator.vibrate([200, 100, 200, 100, 400]); } catch (e) {} }
    setStatus("Getting your live location...");

    getPosition().then(function (pos) {
      lastPos = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy };
      setStatus("SOS active. Location found.", "ok");
      resultSection.classList.remove("hidden");
      initMap();
      startWatching();
      createAlert();
      loadPolice();
      resultSection.scrollIntoView({ behavior: "smooth", block: "start" });
    }).catch(function (err) {
      setStatus(err.message + " Use the call buttons below.", "err");
      resetButton();
    });
  }

  function resetButton() {
    active = false;
    sosBtn.classList.remove("active");
    sosBtn.textContent = "SOS";
    holdHint.textContent = "Hold for 3 seconds to send alert";
    setProgress(0);
  }

  function mapsLink(lat, lng) { return "https://www.google.com/maps?q=" + lat + "," + lng; }

  function buildMessage() {
    var link = trackUrl || mapsLink(lastPos.lat, lastPos.lng);
    return "SOS! " + getName() + " needs help. Live location: " + link +
      " (Current spot: " + mapsLink(lastPos.lat, lastPos.lng) + ")";
  }

  function createAlert() {
    var body = {
      name: getName(), contacts: getContacts(),
      lat: lastPos.lat, lng: lastPos.lng, accuracy: lastPos.accuracy
    };
    postJson("/api/sos", body).then(function (data) {
      alertId = data.id; alertKey = data.key; trackUrl = data.trackUrl;
      lastPush = Date.now();
      if (data.sms && data.sms.enabled) smsInfo.textContent = "Automatic SMS sent to " + data.sms.sent + " contact(s).";
      else smsInfo.textContent = "Tap a button below to send your live tracking link to someone you trust.";
      renderShare();
    }).catch(function () {
      smsInfo.textContent = "Server not reachable - sending a one-time location link instead.";
      renderShare();
    });
  }

  function renderShare() {
    var msg = buildMessage();
    var enc = encodeURIComponent(msg);
    var contacts = getContacts();
    shareButtons.innerHTML = "";
    trackLink.value = trackUrl || mapsLink(lastPos.lat, lastPos.lng);

    function addLink(text, href, cls, newTab) {
      var a = document.createElement("a");
      a.textContent = text; a.href = href;
      if (cls) a.className = cls;
      if (newTab) { a.target = "_blank"; a.rel = "noopener"; }
      shareButtons.appendChild(a);
    }

    contacts.slice(0, 3).forEach(function (c) {
      addLink("WhatsApp " + c, "https://wa.me/" + c.replace(/\D/g, "") + "?text=" + enc, "", true);
    });
    addLink("WhatsApp (choose contact)", "https://wa.me/?text=" + enc, "", true);
    addLink(contacts.length ? "SMS to all contacts" : "Send SMS", "sms:" + contacts.join(",") + "?body=" + enc, "sms", false);

    if (navigator.share) {
      var sb = document.createElement("button");
      sb.type = "button"; sb.textContent = "Share..."; sb.className = "copy";
      sb.addEventListener("click", function () {
        navigator.share({ title: "SOS", text: buildMessage() }).catch(function () {});
      });
      shareButtons.appendChild(sb);
    }

    var cb = document.createElement("button");
    cb.type = "button"; cb.textContent = "Copy message"; cb.className = "copy";
    cb.addEventListener("click", function () {
      var text = buildMessage();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { cb.textContent = "Copied!"; });
      } else {
        trackLink.value = text; trackLink.select();
        try { document.execCommand("copy"); cb.textContent = "Copied!"; } catch (e) {}
      }
    });
    shareButtons.appendChild(cb);
  }

  /* ---------------- map + police stations ---------------- */
  function initMap() {
    if (typeof L === "undefined") {
      $("map").innerHTML = "<p class='muted' style='padding:12px'>Map library could not load (check internet). The station list below still works.</p>";
      return;
    }
    if (!map) {
      map = L.map("map").setView([lastPos.lat, lastPos.lng], 14);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, attribution: "&copy; OpenStreetMap contributors"
      }).addTo(map);
      stationLayer = L.layerGroup().addTo(map);
    }
    if (userMarker) map.removeLayer(userMarker);
    userMarker = L.circleMarker([lastPos.lat, lastPos.lng], {
      radius: 10, color: "#fff", weight: 3, fillColor: "#e53935", fillOpacity: 1
    }).addTo(map).bindPopup("You are here");
    map.setView([lastPos.lat, lastPos.lng], 14);
    setTimeout(function () { map.invalidateSize(); }, 300);
  }

  function overpassDirect(lat, lng, radius) {
    var q = '[out:json][timeout:20];nwr["amenity"="police"](around:' + radius + "," + lat + "," + lng + ");out center tags 60;";
    var urls = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
    function attempt(i) {
      if (i >= urls.length) return Promise.reject(new Error("unavailable"));
      return fetch(urls[i], {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "data=" + encodeURIComponent(q)
      }).then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      }).then(function (json) {
        var out = [];
        (json.elements || []).forEach(function (el) {
          var sLat = el.lat !== undefined ? el.lat : (el.center && el.center.lat);
          var sLng = el.lon !== undefined ? el.lon : (el.center && el.center.lon);
          if (typeof sLat !== "number" || typeof sLng !== "number") return;
          var t = el.tags || {};
          out.push({
            name: t.name || t["name:en"] || "Police Station",
            lat: sLat, lng: sLng,
            phone: t.phone || t["contact:phone"] || null,
            address: [t["addr:housenumber"], t["addr:street"], t["addr:city"]].filter(Boolean).join(", ") || null,
            distance: Math.round(distanceM(lat, lng, sLat, sLng))
          });
        });
        out.sort(function (a, b) { return a.distance - b.distance; });
        return out.slice(0, 15);
      }).catch(function () { return attempt(i + 1); });
    }
    return attempt(0);
  }

  function distanceM(lat1, lon1, lat2, lon2) {
    var R = 6371000, rad = Math.PI / 180;
    var dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  function fetchPolice(lat, lng, radius) {
    return fetch("/api/police?lat=" + lat + "&lng=" + lng + "&radius=" + radius)
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) { return d.stations || []; })
      .catch(function () { return overpassDirect(lat, lng, radius); });
  }

  function loadPolice() {
    var lat = lastPos.lat, lng = lastPos.lng;
    policeStatus.textContent = "Searching for police stations near you...";
    policeList.innerHTML = "";

    function tryRadius(i) {
      if (i >= SEARCH_RADII.length) {
        policeStatus.textContent = "No police stations found nearby in map data. Call 112 or 100 immediately.";
        return;
      }
      fetchPolice(lat, lng, SEARCH_RADII[i]).then(function (stations) {
        if (stations.length) renderStations(stations, SEARCH_RADII[i]);
        else tryRadius(i + 1);
      }).catch(function () {
        policeStatus.textContent = "Could not load police stations (no internet or service busy). Call 112 or 100 immediately.";
      });
    }
    tryRadius(0);
  }

  function fmtDist(m) { return m < 1000 ? m + " m" : (m / 1000).toFixed(1) + " km"; }

  function renderStations(stations, radius) {
    policeStatus.textContent = stations.length + " police station(s) found within " + (radius / 1000) + " km, nearest first.";
    policeList.innerHTML = "";
    if (stationLayer) stationLayer.clearLayers();
    var bounds = [];
    if (lastPos) bounds.push([lastPos.lat, lastPos.lng]);

    stations.forEach(function (s) {
      var li = document.createElement("li");
      var name = document.createElement("div"); name.className = "name"; name.textContent = s.name;
      var meta = document.createElement("div"); meta.className = "meta";
      meta.textContent = fmtDist(s.distance) + (s.address ? " - " + s.address : "") + (s.phone ? " - " + s.phone : "");
      var actions = document.createElement("div"); actions.className = "actions";

      var dir = document.createElement("a");
      dir.textContent = "Directions";
      dir.href = "https://www.google.com/maps/dir/?api=1&destination=" + s.lat + "," + s.lng + "&travelmode=driving";
      dir.target = "_blank"; dir.rel = "noopener";
      actions.appendChild(dir);

      if (s.phone) {
        var call = document.createElement("a");
        call.className = "call"; call.textContent = "Call";
        call.href = "tel:" + String(s.phone).split(/[;,\/]/)[0].replace(/[^\d+]/g, "");
        actions.appendChild(call);
      }
      li.appendChild(name); li.appendChild(meta); li.appendChild(actions);
      policeList.appendChild(li);

      if (map && typeof L !== "undefined") {
        L.circleMarker([s.lat, s.lng], { radius: 8, color: "#fff", weight: 2, fillColor: "#2979ff", fillOpacity: 1 })
          .addTo(stationLayer).bindPopup("<strong>" + escapeHtml(s.name) + "</strong><br>" + fmtDist(s.distance));
        bounds.push([s.lat, s.lng]);
      }
    });
    if (map && bounds.length > 1) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 16 });
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* ---------------- stop sharing ---------------- */
  stopBtn.addEventListener("click", function () {
    if (watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
    if (alertId && alertKey) {
      postJson("/api/sos/" + alertId + "/resolve", { key: alertKey }).catch(function () {});
    }
    alertId = null; alertKey = null; trackUrl = "";
    resultSection.classList.add("hidden");
    resetButton();
    setStatus("Sharing stopped. Stay safe.", "ok");
  });
})();
