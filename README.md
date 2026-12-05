# SOS Safety Button Website

Hold the SOS button for **3 seconds** and the site will:
1. Get the user's live GPS location (and keep updating it).
2. Show **nearby police stations** on a map and list (nearest first, with Directions / Call buttons).
3. Create a **live tracking link** (`track.html?id=...`) that trusted contacts / responders can open.
4. Let the user send that link by WhatsApp, SMS, share sheet, or copy. If Twilio is configured, SMS goes out automatically.

It also has 112 / 100 / 1091 one-tap call buttons and an "I'm safe" button to stop sharing.

## Run it
Requires **Node.js 18 or newer** (https://nodejs.org). No `npm install` needed.

1. Unzip the file. Open the folder that directly contains `server.js` and `index.html`.
2. Start the server (any one of these):
   - **Windows:** double-click `start.bat`
   - **Mac/Linux:** run `./start.sh`
   - **Any system:** open a terminal in that folder and run `node server.js`
3. Open the address printed in the terminal (normally http://localhost:3000; if that port is busy it picks the next free one and prints it).

**Seeing "Not found"?** (a) Do not open `index.html` by double-clicking or upload it to a plain static host - the backend (`server.js`) must be running; (b) make sure you run `node server.js` inside the folder that contains `server.js`; (c) use the exact address printed in the terminal.

## Important: location needs HTTPS
Browsers only allow GPS on `https://` or `http://localhost`. To test on a phone:
- Deploy to Render / Railway / Fly.io / any host with HTTPS, **or**
- Use a tunnel: `npx ngrok http 3000` (or Cloudflare Tunnel) and open the https URL on the phone.

## Optional settings (`.env`)
Copy `.env.example` to `.env`:
- `PORT` - server port.
- `DEVICE_KEY` - secret for the hardware band endpoint.
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` - automatic SMS to contacts.

## Files
| File | Purpose |
|---|---|
| `server.js` | Backend: API, police-station lookup (OpenStreetMap Overpass), live alert store, optional Twilio SMS |
| `index.html, style.css, app.js` | SOS page: 3-second hold, location, map, police list, sharing |
| `track.html, track.js` | Live tracking page for contacts/responders (auto-refreshes every 3 s) |

## API
| Method | Path | Purpose |
|---|---|---|
| GET | `/api/police?lat&lng&radius` | Nearby police stations |
| POST | `/api/sos` | Create alert `{name, contacts[], lat, lng, accuracy}` |
| POST | `/api/sos/:id/location` | Live update `{key, lat, lng, accuracy}` |
| POST | `/api/sos/:id/resolve` | Mark safe `{key}` |
| GET | `/api/sos/:id` | Read alert (tracking page) |
| POST | `/api/device/sos` | For the wearable band (header `x-device-key`) |

### Hardware band (ESP32 / LilyGO T-SIM) example
```
POST https://YOUR-SITE/api/device/sos
x-device-key: <DEVICE_KEY>
Content-Type: application/json

{"userId":"band-01","name":"Priya","lat":12.9237,"lng":77.4988,"contacts":["+919876543210"]}
```
The response contains `id` and `key`; send further GPS fixes to `/api/sos/<id>/location` with `{"key": "...", "lat": ..., "lng": ...}`.

## Notes / limits
- Police data comes from OpenStreetMap; coverage and phone numbers vary. The app falls back to 112/100 buttons if nothing is found.
- Alerts are stored **in memory** (lost on restart). For production, swap the `events` Map in `server.js` for a database.
- Police are not automatically notified by this site - the user (or contacts) must call 112/100. Do not rely on it as the only safety measure, and test with trusted contacts to avoid false alarms.
