# Put RaktSetu online (Render.com + MongoDB Atlas)

The website and the API run as **one service**. The database stays on MongoDB Atlas.

## 1. Atlas: allow the hosting server
Atlas → **Network Access** → **Add IP Address** → **Allow Access from Anywhere** (`0.0.0.0/0`) → Confirm.
(Render's server address changes, so a single IP won't work. Your password still protects the database.)

## 2. GitHub: upload the code (no secrets)
1. github.com → **New repository** → name `raktsetu` → **Private** → Create.
2. **uploading an existing file** → drag in everything from the unzipped **share** folder
   (`client`, `server`, `deploy`, `docs`, `package.json`, `render.yaml`, `.gitignore`, `README.md`, `DEPLOY.md`).
   Never upload `server/.env` or `node_modules`.
3. **Commit changes**.

## 3. Render: create the web service
1. render.com → sign up with GitHub → **New +** → **Web Service** → pick the `raktsetu` repo.
2. Settings:
   - Root Directory: *(leave empty)*
   - Runtime: **Node**
   - Build Command: `npm run build`
   - Start Command: `npm start`
   - Instance type: **Free** (sleeps after 15 min without visitors) or **Starter** (always on, ~$7/month)
3. **Environment Variables**: copy these from your own `server/.env` (values stay private on Render):
   `MONGO_URI`, `JWT_SECRET`, `OTP_DEMO`, `OTP_PROVIDER`, `TWILIO_SID`, `TWILIO_TOKEN`, `TWILIO_VERIFY_SID`,
   `GEMINI_API_KEY`, `GEMINI_MODEL`, `VITALLENS_API_KEY`, `ORS_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_REAL_NUMBERS`, and add `NODE_VERSION` = `22`.
   Do **not** add `PORT` (Render sets it).
4. **Create Web Service**. The first build takes ~3–5 minutes. The log ends with `✅ MongoDB connected` and `🩸 RaktSetu API on …`.
5. Copy your address (e.g. `https://raktsetu.onrender.com`), add env var `CLIENT_URL` = that address, and **Save** (it redeploys).
   Links inside SMS/Telegram messages use it.

## 4. Important
- **Stop the server on your laptop** while the online one runs: both would read the same Telegram bot.
- Free plan sleeps when nobody visits for 15 min: open the site a minute before a demo. While asleep, donor batches, calls and Telegram replies pause.
- Staff page: `https://<your-address>/staff`.
- To update later: upload the changed files to GitHub; Render redeploys by itself.
