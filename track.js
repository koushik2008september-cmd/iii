"use strict";

(function () {
  var $ = function (id) { return document.getElementById(id); };
  var id = new URLSearchParams(location.search).get("id");
  var map = null, marker = null, line = null, first = true;

  if (!id || !/^[a-f0-9]{16}$/.test(id)) {
    $("who").textContent = "Invalid tracking link.";
    return;
  }

  function ensureMap(lat, lng) {
    if (map || typeof L === "undefined") return;
    map = L.map("map").setView([lat, lng], 16);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: "&copy; OpenStreetMap contributors"
    }).addTo(map);
    marker = L.circleMarker([lat, lng], { radius: 11, color: "#fff", weight: 3, fillColor: "#e53935", fillOpacity: 1 }).addTo(map);
    line = L.polyline([], { color: "#e53935", weight: 4, opacity: .7 }).addTo(map);
  }

  function update() {
    fetch("/api/sos/" + id, { cache: "no-store" })
      .then(function (r) {
        if (r.status === 404) throw new Error("This alert was not found (the server may have restarted).");
        if (!r.ok) throw new Error("Server error " + r.status);
        return r.json();
      })
      .then(function (d) {
        $("who").textContent = d.name + " needs help";
        var b = $("badge");
        b.textContent = d.status === "active" ? "ACTIVE" : "RESOLVED - person is safe";
        b.className = "badge " + (d.status === "active" ? "active" : "resolved");
        $("updated").textContent = new Date(d.updatedAt).toLocaleTimeString();
        $("acc").textContent = d.accuracy ? "~" + Math.round(d.accuracy) + " m" : "-";
        $("lat").textContent = d.lat.toFixed(6);
        $("lng").textContent = d.lng.toFixed(6);
        $("gmaps").href = "https://www.google.com/maps?q=" + d.lat + "," + d.lng;
        $("msg").textContent = "";
        ensureMap(d.lat, d.lng);
        if (map) {
          marker.setLatLng([d.lat, d.lng]);
          line.setLatLngs((d.trail || []).map(function (p) { return [p.lat, p.lng]; }));
          if (first) { map.setView([d.lat, d.lng], 16); first = false; }
          else map.panTo([d.lat, d.lng]);
        }
        if (d.status !== "active") clearInterval(timer);
      })
      .catch(function (e) { $("msg").textContent = e.message; });
  }

  update();
  var timer = setInterval(update, 3000);
})();
