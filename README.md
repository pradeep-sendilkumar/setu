# RaktSetu

A verified platform that connects blood requests with suitable nearby donors in Mandya district.
Team Matrix Infinity · Open Innovation track.

- **server/**: Node.js + Express REST API, MongoDB (Mongoose), Socket.IO for live updates
- **client/**: React (Vite), React Router, react-i18next (English / ಕನ್ನಡ), Leaflet map

## Run it on your computer

You need **Node.js 18.17 or newer** and **MongoDB running locally** (check with `mongosh`).

### 1. Backend

```bash
cd server
npm install
cp .env.example .env        # Windows: copy .env.example .env
npm run seed                # demo data: 3 blood centres, 180 donors, staff logins (wipes the raktsetu DB)
npm run dev                 # API on http://localhost:5000/api/v1
```

### 2. Frontend (in a second terminal)

```bash
cd client
npm install
npm run dev                 # open http://localhost:5173
```

The React dev server forwards `/api` and live updates to the backend, so nothing else needs configuring.

## Try the whole flow (demo mode)

`OTP_DEMO=true` shows the OTP on screen and prints every SMS in the server terminal, so no SMS account is needed.

1. **Patient:** go to *Need Blood*, log in with any 10-digit mobile number (e.g. `9876543210`), and raise a request for *MIMS Hospital, Mandya*.
2. **Staff:** open **http://localhost:5173/staff** in a private window (the page is not in the menu). Log in with `9000000001` (MIMS staff). Tick the checks and press **Verify & start donor search**.
3. **Watch:** in the patient window the map shows rings and donors being alerted 5 at a time. With `DEMO_AUTORESPOND=true` the fake donors accept or decline by themselves after a few seconds. For a quicker demo set `BATCH_WAIT_SEC=20` in `server/.env` so rings widen every 20 s.
4. **Donor:** log in with another number, open *Want to Donate*, register (blood group, taluk), then raise a request from a third number to see the alert with **I can donate / Not this time**.
5. **Staff → Donors arriving:** confirm a donation, or press **No-show** and watch the backup donor get promoted.
6. **SMS link:** each alert SMS in the server terminal contains a link like `http://localhost:5173/r/abc123`. Open it to answer without logging in.

Staff logins from the seed: `9000000001` MIMS, `9000000002` Adichunchanagiri, `9000000003` Sanjeevini.

## New features

### Mandya only
Donor locations must be inside Mandya district (a simplified district outline in `server/src/util.js`; tune it with the official map). Blood banks must be in one of the 7 taluks. The home page shows verified donors and blood banks per taluk.

### Donor verification and check-ups
- A new donor is **"Pending verification"** and is **not alerted** until blood bank staff check them.
- On **Want to Donate** the donor books a **check-up**: blood bank → day → time (30-minute slots, 2 donors per slot).
- Staff open **/staff → Donor check-ups**, pick the donor, enter the **tested blood group** (it replaces what the donor typed) and mark **Fit** or **Not eligible now** (reason + re-check date).
- **Walk-in at the counter:** staff find the donor by phone, or register a new one. An OTP goes to the donor's phone to confirm the number and consent, then the result is saved straight away.
- Staff can only verify donors who booked at **their own** blood bank (or walk in there).
- **Rare groups (O−, AB−, Bombay):** if no verified donor is left in the district, unverified donors are asked as a last resort, marked for staff, and tested before donating.

### Automatic calls
If an alerted donor doesn't answer in time (5 min normal, 2.5 min rare group, 1.5 min emergency), an automatic call says the request and asks **"Press 1 if you can donate, press 2 if you can't."** Pressing 1 counts exactly like tapping "I can donate".
- One call per donor per request; cancelled if they answer first or enough donors accept.
- No calls 22:00–06:00 unless the request is an emergency.
- `VOICE_PROVIDER=console` prints the call in the terminal; demo donors "press" a key by themselves. `twilio` makes real calls (needs `PUBLIC_API_URL`). Other providers post `{ token, digit }` to `/api/v1/voice/result` with the `x-voice-secret` header.

### Real alerts on donors' phones (Telegram, free) + "blood given to patient"
- **Demo / Real alerts**, chosen by staff when they verify a request (Demo is the default). Demo: messages appear only on screen (staff → Messages sent, server terminal). Real: the linked phones (any number of them) get a **Telegram notification with ✅ Yes / ❌ No buttons**, first, wherever they are in the district; all other donors stay demo.
- One tap answers the alert, exactly like the website. Follow-ups (confirmed, "you're needed now", thank-you) arrive on Telegram too.
- **Set up (once):**
  1. Telegram → open **@BotFather** → `/newbot` → choose a name and a username ending in `bot` → copy the **token**.
  2. In `server/.env`: `TELEGRAM_BOT_TOKEN=<token>` and `TELEGRAM_REAL_NUMBERS=98xxxxxxxx,99xxxxxxxx` (any number of mobiles, 10 digits, comma separated). Restart the server; it prints `📲 Telegram bot @YourBot ready`.
  3. Both numbers must be **verified donor accounts** on RaktSetu (register on the website, staff verify them).
  4. On each phone: open your bot → **Start** → **📱 Share my number**. It replies "Linked ✓".
- Works from your laptop: no public URL needed (the server polls Telegram).
- **After donation:** Arrivals tab → **✓ Donation successful** or **✗ Donation not successful** (the backup donor is alerted at once). When all units are donated, the request stays in Active with **"Blood given to the patient"**. Staff press it after the transfusion: the request closes, the family gets "patient received the blood", and the donors get "your blood reached the patient ❤️".

### Travel time and routes (OpenStreetMap, no Google billing)
- Staff → **Donors arriving**: each accepted donor shows **≈ minutes and km** to the blood bank, with **🗺️ Route** on an OpenStreetMap map.
- **Estimate (free):** straight line × 1.4 at 30 km/h. **Road route:** OpenRouteService (free key from openrouteservice.org → Dashboard → token) in `ORS_API_KEY`. If the route service fails, the estimate is shown.
- Uses the donor's **registered area**, never live location. Only donors who already accepted are routed, so the free daily limit lasts.
- Donors get **🧭 Directions** (opens Google Maps navigation, no key needed) on the website and on Telegram after they accept.

### Quick pulse check (wellness only, Demo / Real API)
- On **Want to Donate** (donor dashboard): **📷 Quick pulse check**. Look at the camera for 20 seconds.
- **Demo (free):** runs in the browser (POS algorithm on face colour changes); nothing is uploaded.
- **Real API (VitalLens):** pulse and breathing rate from the VitalLens API. Set `VITALLENS_API_KEY` in `server/.env`. The browser talks to our server's proxy (`/api/v1/vitals/proxy/<5-minute token>/…`), which adds the key, so the key is never sent to the browser. Frames go to VitalLens for processing; RaktSetu stores nothing.
- It never decides eligibility: the blood bank still checks haemoglobin and BP. Results above 100 or below 50 bpm suggest resting and mentioning it at the check-up.
- On Render, add `VITALLENS_API_KEY` to the Environment Variables too.

### Scan the requisition slip (AI fills the Need Blood form)
- On **Need Blood**, tap **📷 Scan slip** and photograph the hospital's blood requisition slip. Gemini reads it and fills the form: patient name, age, sex, ward, hospital, blood group, component (e.g. "PRBC" → packed red cells), units, requisition/IP number, needed-by time and reason.
- Filled fields are marked ✨. The family checks every field before submitting, and the blood bank still verifies the request. The AI never guesses a blood group: if it's unclear, the person chooses it.
- The photo is shrunk in the browser, sent once, and **not stored**. Limit: 15 photos per person per hour.
- For a demo, use `docs/sample-requisition-slip.jpg` (marked SAMPLE).
- Uses the same `GEMINI_API_KEY`; without a key the scan box is hidden.

### Chat assistant (every page + Chat page)
- A red **💬 Ask RaktSetu** button sits on every page, and **💬 Chat** in the menu opens it full size. Anyone can use it; logged-in people can also answer alerts, check their status and next eligible date, pause alerts, book a check-up or talk to staff, in English or Kannada.
- Two modes, switched at the top of the chat (like the OTP choice):
  - **Demo bot (free)**: built-in English / Kannada / mixed replies with buttons. No key, no limit. This is the default.
  - **✨ Real AI**: **Google Gemini** (free tier) understands any question and uses RaktSetu's own tools (stock, blood banks, my status, alerts, check-up slots and booking). RaktSetu's code checks every action, so the AI can't act for someone else, see phone numbers or give medical advice.
- Set up Real AI: in `server/.env` put `GEMINI_API_KEY=<key from aistudio.google.com>` (main model `GEMINI_MODEL=gemini-flash-lite-latest`, with `gemini-flash-latest` as automatic backup when Google is busy). Restart the server; it prints `Chat: demo bot + Real AI (Gemini …)`. Without a key the Real AI switch is greyed out.
- `AI_DAILY_LIMIT` (default 60) caps Real AI messages per person per day so the free quota lasts. If Google's free limit is reached, the chat says so and Demo bot keeps working.
- The bot always answers itself; there is no staff chat. Medical questions get a safe reply (the blood bank doctor decides; call the blood bank), and "talk to a person" points to the blood bank's phone.
- **Real WhatsApp:** needs the official WhatsApp Business Platform (a Meta Business account and a dedicated business number, not a personal WhatsApp). Set the `WHATSAPP_*` values in `.env`, point Meta's webhook to `https://<your-site>/api/v1/whatsapp/webhook`, and have a donor-alert template approved by Meta (`WHATSAPP_ALERT_TEMPLATE`).

### Several servers (if one fails, the other keeps serving)
```bash
docker compose -f deploy/docker-compose.yml up --build
```
This runs **2 RaktSetu servers behind an Nginx load balancer** with Redis and MongoDB, at http://localhost:8080. What makes it safe:
- Each server serves the website and the API (`CLIENT_DIST`), so any server can take over.
- The load balancer checks `/api/v1/health` and skips a server that stops answering.
- **Redis** (`REDIS_URL`) shares live updates and rate limits between servers.
- Only one server runs the donor-search timer at a time (a database lock), so no batch or call is sent twice.
- For real use, replace the bundled MongoDB with **MongoDB Atlas** (3 copies, automatic failover).

## Real OTP by SMS

Set `OTP_PROVIDER` in `server/.env` and restart the backend:

| `OTP_PROVIDER` | What happens | You need |
|---|---|---|
| `local` (default) | RaktSetu makes the code. Demo mode shows it on screen; the SMS is printed in the terminal | nothing |
| `twilio_verify` | **Twilio Verify** sends a real SMS and checks the code | `TWILIO_SID`, `TWILIO_TOKEN`, `TWILIO_VERIFY_SID` |
| `msg91` | **MSG91** (Indian provider) sends a real SMS and checks the code | `MSG91_AUTHKEY`, `MSG91_OTP_TEMPLATE_ID` (DLT-approved template with `##OTP##`) |

With a real provider the code is never shown on screen, only sent to the phone. A Twilio **trial** account only sends to phone numbers you verify in the Twilio Console, and trials expire after 30 days.

## Tests

```bash
cd server
npm test                                                             # rule tests (no database needed)
MONGO_TEST_URI=mongodb://127.0.0.1:27017/raktsetu_test npm test      # + full flow against MongoDB
```

On Windows PowerShell: `$env:MONGO_TEST_URI="mongodb://127.0.0.1:27017/raktsetu_test"; npm test`.
The flow test wipes the database it is given, and refuses to run unless the name contains "test".

## How the donor search works

`server/src/services/matcher.js`

1. Staff verify the request after the offline check, which starts the search.
2. Every `BATCH_WAIT_SEC` (default 180 s; 60 s for emergencies) the next **5 eligible donors** nearest the hospital are alerted, ring by ring: **0–3 km, 3–8 km, 8–15 km, then the whole district**. Rare groups (O−, AB−, Bombay) start with the whole district.
3. **Eligible** = compatible blood group (`compat.js`), "available" switched on, 90 days since last whole-blood donation for men / 120 for women (shorter for apheresis platelet donors), not already busy with another request.
4. Donors are ranked by: exact group first, platelet/dengue-standby donors for platelet requests, past response rate, then distance.
5. When **units + backups** have accepted, alerts stop and the other alerted donors get a thank-you SMS.
6. If a donor doesn't come, the first backup is alerted straight away and the search resumes to refill the backup place.
7. Requests expire at their deadline.

Patients never see donor names, numbers or locations: the map draws each donor at their real distance but in a made-up direction. Staff see names and numbers so the blood bank can coordinate.

## Main API routes (`/api/v1`)

| Route | Who | What |
|---|---|---|
| `POST /auth/otp/send`, `POST /auth/otp/verify` | anyone | OTP login, returns a JWT |
| `GET/PATCH /me`, `PUT/PATCH /me/donor` | logged in | profile, donor registration, availability |
| `GET /bloodbanks`, `/bloodbanks/stock`, `/bloodbanks/low-stock`, `/bloodbanks/stats` | public | directory, availability search, shortages |
| `POST /requests`, `GET /requests/mine`, `GET /requests/:id`, `POST /requests/:id/cancel` | patient | raise and track requests |
| `GET /donor/alerts`, `GET /donor/history`, `POST /alerts/:id/respond` | donor | alerts, accept / decline / can't come |
| `GET /r/:token`, `POST /r/:token` | SMS link | answer without logging in |
| `/staff/...` | staff | verify / reject, next batch, close, arrivals, confirm donation, no-show, stock, sign-ups |

## Before real use

- Set `OTP_DEMO=false`, `DEMO_AUTORESPOND=false` and a long random `JWT_SECRET`.
- SMS: set `SMS_PROVIDER=twilio` with Twilio keys, or add an Indian provider (MSG91 etc.) in `server/src/services/sms.js`. India needs **DLT registration** of the sender ID and every message template.
- Have the blood bank's medical officer review `compat.js` and the donation gaps in `eligibility.js`.
- Confirm MIMS's phone number and Sanjeevini Blood Centre's address and location (placeholders in `seed/seed.js`).
- Have a native speaker review the Kannada text in `client/src/locales/kn.json` and `server/src/services/messages.js`.
- Map tiles come from OpenStreetMap's public servers, which are fine for development but not for heavy production use.

## Not built yet

- Thalassaemia donor rotation (placeholder card on the donor dashboard)
- Two-way SMS replies ("1" / "2"): donors answer through the link in the SMS, the chat, or the automatic call instead
- e-RaktKosh API integration (needs API Setu approval)
- Penalties for fake requests and repeated no-shows (no-shows are counted per donor; nothing acts on them yet)
- Admin page for registering new hospitals (add them in the seed or directly in MongoDB for now)
