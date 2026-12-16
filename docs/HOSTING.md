# Hosting Mimitra (formerly Raahi) for testing: Render (backend) + Vercel (frontend)

This guide puts the backend on **Render** and the school / student website on **Vercel**, both on free
plans, for **testing with demo data**. Allow about an hour the first time.

> The product is being renamed from Raahi to **Mimitra**. The hosting names below already use Mimitra;
> the text inside the app is renamed later in one pass.

> **Demo data only.** Render's free servers are in Singapore, Bedrock may route outside India, and
> the free plan wipes uploaded files on every restart. Do not load real students (they are minors,
> DPDP Act 2023) until the backend runs in India on a paid plan with file storage on AWS S3.

## What you need before you start

| Account | What for | Cost |
|---|---|---|
| GitHub (already have) | Render and Vercel read the code from `ryandsouza23/careersaathi` | Free |
| MongoDB Atlas (already have, Mumbai) | The database | Free tier |
| Render | Runs the backend | Free |
| Vercel | Runs the website | Free |
| Brevo | Sends emails (sign-in codes, invites, password resets) | Free, 300 emails a day |
| AWS Bedrock key (from the organisers) | The AI | From the organisers |
| Hey Koala key (from the organisers) | Voice calls | From the organisers |
| UptimeRobot (optional) | Keeps the free backend awake | Free |

Keep every key in a password manager. **Never paste a key into chat, a document, or a file that goes to GitHub.**
The only places keys go: the Render dashboard, and `backend/.env` on your own Mac (git ignores that file).

---

## Step 1. A test database in MongoDB Atlas

1. Atlas → your project → **Database Access** → **Add New Database User**. Password authentication; use
   the "Autogenerate" button and save the password. Role: **Read and write to any database**.
2. Atlas → **Network Access** → **Add IP Address** → **Allow access from anywhere** (`0.0.0.0/0`).
   Render's free plan has no fixed address, so this is needed. The strong password protects the database.
3. Atlas → **Database** → **Connect** → **Drivers**. Copy the connection string. It looks like
   `mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority`.
4. Put the database name **`mimitra-test`** after `.net/`:
   `mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/mimitra-test?retryWrites=true&w=majority`.
   This is your **MONGODB_URI**. (The demo loader refuses online databases whose name doesn't contain
   test, demo, dev or staging, so a real database is never overwritten by mistake.)

## Step 2. Email with Brevo

> **Brevo needs a domain you own as the sender**; a Gmail address is not accepted. Render's free plan
> also blocks sending through Gmail directly (SMTP ports), so Brevo's web API is the way.
> `render.yaml` uses `EMAIL_PROVIDER=brevo`. To host without email, change it to `log` on Render:
> password sign-in still works; only emailed codes, invites and password resets wait.
> For testing, a personal address that Brevo has verified as a sender also works (Brevo may show its own
> sender address instead); use a domain before real schools.
>
> Getting a domain: cheapest is to buy one (a `.in` or `.xyz` often costs ₹100–900 the first year).
> Free options for testing only: DigitalPlat FreeDomain (free subdomains such as `name.dpdns.org`, you
> manage DNS in Cloudflare) or eu.org (free, but approval can take weeks). Free domains often land in
> spam; don't use them for real schools. Then: Cloudflare (free) for DNS and Email Routing, and in
> Brevo **Senders, Domains & Dedicated IPs → Domains → Add a domain**, add its DNS records, **Verify**.

1. Sign up at brevo.com (free plan).
2. Once the domain is verified: **Senders → Add a sender**, name `Mimitra`, address on your domain
   (for example `no-reply@mimitra.in`). This is your **EMAIL_FROM**.
3. **SMTP & API → API keys → Generate a new API key.** This is your **BREVO_API_KEY**.
4. Test it from your Mac. In VS Code, open `backend/.env` and add:
   ```
   BREVO_API_KEY=the-key
   EMAIL_FROM=no-reply@mimitra.in
   ```
   Then in the VS Code terminal:
   ```bash
   cd backend
   ```
   ```bash
   npm run check:email -- your-own@gmail.com
   ```
   You should get "Brevo accepted the email" and a test email (check spam too).

Without a free domain of your own, some emails may land in spam. That's fine for testing. Later, buy a
domain and verify it in Brevo.

## Step 3. Check the AI key from your Mac

The organisers give an **OpenRouter key** that is limited to Amazon Bedrock (as at the hackathon). In
`backend/.env` (change existing lines rather than adding second copies):
```
AI_PROVIDER=openrouter
OPENROUTER_API_KEY=the-openrouter-key
OPENROUTER_MODEL=anthropic/claude-haiku-5.5
OPENROUTER_PROVIDER=amazon-bedrock
```
`OPENROUTER_MODEL`: the model the organisers enabled for the key (the one that worked at the hackathon).
`OPENROUTER_PROVIDER=amazon-bedrock` makes every request go to Bedrock, with no fallback to other providers.

Then:
```bash
npm run check:bedrock
```
It should print `Reply: "OK"` and `Served by: Amazon Bedrock`.

If the organisers instead give a direct **Bedrock API key**: `AI_PROVIDER=bedrock`, `AWS_REGION`
(e.g. `ap-south-1`), `BEDROCK_MODEL_ID` (from the Bedrock console; an **India** inference profile keeps
data in India) and `AWS_BEARER_TOKEN_BEDROCK`. Same check command.

## Step 4. Load the demo data into the test database

From the `backend` folder on your Mac (one command; replace the three values in quotes):
```bash
MONGODB_URI="mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/mimitra-test?retryWrites=true&w=majority" SEED_DEMO_PASSWORD="choose-a-demo-password" SEED_EMAIL_INBOX="your-own@gmail.com" npm run seed
```
- `SEED_DEMO_PASSWORD`: the password every demo account gets. Pick a new one (not one you use anywhere).
- `SEED_EMAIL_INBOX`: the demo staff have made-up addresses (`admin@nexus.example`). With this set,
  their emails go to your Gmail as `your-own+admin.nexus@gmail.com` and so on; Gmail delivers those to
  you. Staff still **sign in with `admin@nexus.example` and the password**. (For "email me a code"
  sign-in, type the `+` address instead.)

The command prints the demo logins at the end.

## Step 5. The backend on Render

The repo has a `render.yaml` at the top level that tells Render how to build and run the backend.

1. Sign up at render.com with GitHub. Allow it to see `ryandsouza23/careersaathi`. If the repo belongs to
   your friend, they may need to approve Render's access.
2. **New → Blueprint** → pick the repo. Render reads `render.yaml` and shows a service called
   `mimitra-backend` (branch `claude/quirky-hopper-g4dhtm`, region Singapore, plan Free).
3. Render asks for the values marked "sync: false". Fill them in:

   | Setting | Value |
   |---|---|
   | `MONGODB_URI` | From step 1 |
   | `FRONTEND_URL` | For now `https://example.com`; you'll change it in step 7 |
   | `PUBLIC_BACKEND_URL` | `https://mimitra-backend.onrender.com` (check the real address in step 4 below and fix it if it differs) |
   | `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | From step 3 (same as your `backend/.env`) |
   | `HEYKOALA_API_KEY`, `HEYKOALA_WEBHOOK_SECRET` | From the organisers / your current `backend/.env` |
   | `HEYKOALA_PHONE_NUMBER`, `HEYKOALA_LIVEKIT_URL` | From your current `backend/.env`, or leave empty |
   | `BREVO_API_KEY`, `EMAIL_FROM` | From step 2 (same as your `backend/.env`) |

   `JWT_SECRET` and `DATA_ENCRYPTION_KEY` are generated by Render automatically. **Never change them
   later**: changing `JWT_SECRET` signs everyone out, and changing `DATA_ENCRYPTION_KEY` makes saved
   school-system passwords unreadable.
4. Click **Apply**. The first build takes 3–5 minutes. When it's live, the service page shows its address
   (for example `https://mimitra-backend.onrender.com`). If it differs from what you typed for
   `PUBLIC_BACKEND_URL`, fix it under **Environment** and save (Render redeploys).
5. Open `https://YOUR-BACKEND/api/health` in the browser. You should see `"status":"ok"` and
   `"database":"connected"`.

If the deploy fails, open **Logs**: the backend says exactly which setting is missing.

## Step 6. The website on Vercel

The code is ready: `frontend/vercel.json` forwards `/api` to `https://mimitra-backend.onrender.com`, so
the browser sees one site and sign-in works everywhere (iPhones block cookies between two sites). It also
keeps deep links working on refresh. **If your Render address is different**, change it in
`frontend/vercel.json` (and `company-admin/vercel.json`) and push.

1. Sign up at vercel.com with GitHub → **Add New → Project** → import `ryandsouza23/careersaathi`
   (if it isn't listed: **Adjust GitHub App Permissions**; the repo owner may need to approve).
2. **Project Name:** `mimitra`. **Framework Preset:** Vite. **Root Directory:** `frontend`.
   Leave the build settings as they are.
3. **Environment Variables:**

   | Name | Value |
   |---|---|
   | `VITE_USE_MOCK` | `false` |
   | `VITE_REALTIME_TRANSPORT` | `websocket` |
   | `VITE_REALTIME_URL` | `wss://mimitra-backend.onrender.com` (live call updates connect straight to Render; Vercel can't forward them) |
   | `VITE_LIVEKIT_URL` | Same LiveKit address as the backend, or leave it out |

   Leave `VITE_API_BASE_URL` out.
4. **Deploy.** The first build uses `main`.
5. **Settings → Git** (or **Settings → Environments → Production**): set the **Production Branch** to
   `claude/quirky-hopper-g4dhtm` and save. Then **Deployments → ⋯ → Redeploy**, or push any change.
   Check the deployment says branch `claude/quirky-hopper-g4dhtm`.
6. Vercel shows the address, for example `https://mimitra.vercel.app`.

Uploads (report cards, documents) also go through Vercel's forwarding. If a large upload fails online but
works locally, Vercel's size limit for forwarded requests is the likely cause; tell the backend owner.

## Step 7. Connect the two

1. Render → `mimitra-backend` → **Environment** → set `FRONTEND_URL` to the exact Vercel address
   (for example `https://mimitra.vercel.app`, no `/` at the end) → **Save**. Render redeploys.
2. Voice by phone (dial-in), only if you use it: from your Mac, with `PUBLIC_BACKEND_URL` in
   `backend/.env` set to the Render address, run `npm run phone:inbound` once. It points the event phone
   number at the hosted backend. (Web calls need nothing: the backend gives Hey Koala its address on every call.)

## Phone calls (dial-in and follow-up calls)

Web calls need nothing extra. Phone calls need these on **Render → Environment** (copy the values from
your working `backend/.env`; never paste them in chat):

| Setting | For | What it is |
|---|---|---|
| `HEYKOALA_PHONE_NUMBER` | Dial-in | The event number students call, e.g. `+91…` |
| `HEYKOALA_WEBHOOK_SECRET` | Both | Must be **the same** on Render and in the `.env` used for `phone:inbound` |
| `PHONE_INBOUND_ENABLED` | Dial-in | `true` (the default) |
| `HEYKOALA_SIP_TRUNK_ID`, `HEYKOALA_DISPATCH_RULE_ID` | Records | Printed by `npm run phone:inbound` |
| `HEYKOALA_OUTBOUND_SIP_TRUNK_ID` | Follow-up calls | The SIP trunk for calling students (from the organisers); falls back to `HEYKOALA_SIP_TRUNK_ID` |
| `HEYKOALA_FROM_NUMBER` | Follow-up calls | Number shown to the student; falls back to `HEYKOALA_PHONE_NUMBER` |
| `FOLLOWUP_AUTO_CALL` | Follow-up calls | `true` to ring students at their booked time |

A SIP trunk ID is **not** the LiveKit URL: `HEYKOALA_LIVEKIT_URL` is a `wss://…` address, or empty.

**Point the number at Render (once).** Hey Koala keeps the web address it was given when the number was
connected (during the hackathon: your Mac through ngrok). From your Mac, with
`PUBLIC_BACKEND_URL=https://mimitra-backend.onrender.com` and the same `HEYKOALA_WEBHOOK_SECRET`,
`HEYKOALA_API_KEY` and `HEYKOALA_PHONE_NUMBER` as Render in `backend/.env`:
```bash
npm run phone:inbound
```
Put the printed `sip_trunk_id` and `dispatch_rule_id` on Render. If Hey Koala says the number is already
configured, ask the organisers to remove the old set-up or for the update endpoint.

**Check while calling:** Render → Logs should show `Incoming phone call: waiting for the one-time code`.
Nothing at all → the number still points elsewhere. `Rejected webhook with an invalid key` → the secret
on Render differs from the one used for `phone:inbound`.

## Step 8. Keep the free backend awake (recommended)

Render's free plan sleeps after about 15 minutes without visitors. Then the first visit takes about a
minute (it may even fail through Vercel; refresh). While asleep, Hey Koala's end-of-call reports can be
missed and scheduled follow-up calls wait until it wakes.

Free fix for testing: uptimerobot.com → **New monitor** → HTTP(s) → URL `https://YOUR-BACKEND/api/health`
→ every 5 minutes. One always-on service fits in Render's free 750 hours a month.
Before the real demo, Render's **Starter** plan ($7 a month) removes the sleep properly.

## Step 9. Test it

Open the Vercel address and check:
- [ ] Student sign-in: student ID `1230085` (Ryan D'Souza) and the demo password.
- [ ] Staff sign-in: `admin@nexus.example` and the demo password; the school admin portal opens.
- [ ] (Once email is on) "Email me a code" sign-in with `your-own+admin.nexus@gmail.com`: the code arrives in your Gmail.
- [ ] A web call with Hey Koala: the call connects, the live transcript shows, and the summary appears after the call.
- [ ] Refresh a page deep in the site (for example the students list): it still loads.

If something fails, Render → **Logs** shows the backend's side.

## What changes for production (later)

- Move the backend to an India region (for example AWS Mumbai) on a paid plan, and uploaded files to S3 in Mumbai.
- Use the Bedrock **India** inference profile for `BEDROCK_MODEL_ID`.
- Buy a domain: `app.your-domain` on Vercel, `api.your-domain` on the backend, and verify it in Brevo.
- A separate, real database (not `mimitra-test`). Never run the demo loader against it.
- Host the company admin panel (`company-admin/`) as a second Vercel project with its own unlisted
  address, then set `PLATFORM_ENABLED=true` and `PLATFORM_FRONTEND_URL` on the backend. Its `company-admin/vercel.json` is ready (forwarding `/api`, hidden from search engines). Create the first owner with
  `npm run platform:create-owner`; no demo company accounts on a real database.

## Settings reference (backend on Render)

Set by `render.yaml` (no action needed): `NODE_ENV=production`, `TRUST_PROXY=2` (Vercel + Render sit in
front, so rate limits see each visitor), `COOKIE_SECURE=true`, `COOKIE_SAMESITE=lax`,
`VOICE_PROVIDER=heykoala`, `HEYKOALA_BASE_URL`, `EMAIL_PROVIDER=brevo` (or `log` to run without email), `AI_PROVIDER=openrouter` with `OPENROUTER_PROVIDER=amazon-bedrock`,
`PLATFORM_ENABLED=false`, `JWT_SECRET` and `DATA_ENCRYPTION_KEY` (generated).

The backend refuses to start in production if `RAAHI_DEMO_OTP` is set, if a mock voice or AI provider is
chosen, or if `PUBLIC_BACKEND_URL`, `HEYKOALA_WEBHOOK_SECRET`, `DATA_ENCRYPTION_KEY`, the AI key (or Bedrock region
and model), or the Brevo key and sender are missing. The log says which.
