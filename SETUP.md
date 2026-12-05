# Run CareerSaathi on your Mac: step by step

No programming needed. You will copy and paste a few commands into the **Terminal** app.
It takes about 30 minutes the first time and 1 minute after that.

**How to use Terminal:** press `Cmd + Space`, type **Terminal**, press Enter. To run a command, paste it
(`Cmd + V`) and press **Enter**. Wait until you see the prompt (a line ending in `%`) again before pasting the next one.

---

## Part 1: Install Node.js (once)

1. Go to **https://nodejs.org** and download the **LTS** version for macOS (version 22.12 or newer).
2. Open the downloaded file and click through the installer.
3. In Terminal, check it worked:
   ```bash
   node -v
   ```
   You should see something like `v22.x.x` or higher.

## Part 2: Download the project (once)

1. Open **https://github.com/ryandsouza23/careersaathi/tree/claude/quirky-hopper-g4dhtm** (you must be signed in to GitHub).
2. Click the green **Code** button, then **Download ZIP**.
3. Open the ZIP from your Downloads. Move the folder to your **Desktop** and rename it to **careersaathi**.

## Part 3: Create a free database (once)

CareerSaathi stores everything in MongoDB Atlas (free, in the browser). The screens may look slightly different.

1. Go to **https://www.mongodb.com/cloud/atlas/register** and sign up (signing in with Google is fine).
2. When asked to create a cluster, choose **M0 / Free**, provider **AWS**, region **Mumbai (ap-south-1)**,
   then **Create Deployment**.
3. A **Connect** window opens and shows a database **username** and **password**. Click **Copy** next to the
   password and keep it in a note. Click **Create Database User**.
4. Choose **Drivers**. Copy the connection string. It looks like
   `mongodb+srv://yourname:<db_password>@cluster0.abc12.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`
5. In your note, replace `<db_password>` (including the `< >`) with the password from step 3.
6. In the left menu open **Network Access**, then **Add IP Address**, then **Allow access from anywhere**, then **Confirm**.
   (Fine for testing at the event. Tighten it before hosting for real.)

Keep the finished connection string handy for Part 4.

## Part 4: Set up the backend (once)

Paste these into Terminal one at a time:

```bash
cd ~/Desktop/careersaathi/backend
```
```bash
npm install
```
(takes a minute; warnings are normal)
```bash
npm run setup
```
The setup assistant asks three questions:

1. **MongoDB connection string**: paste the one from Part 3.
2. **Use the real AI?** Type `no` for now (you can change this later), or `yes` and paste the
   **OpenRouter key** from the ForgeX email. Keys are not shown while you paste them; that is normal.
3. **Use real Hey Koala voice calls?** Type `no` for now (see Part 8).

It prints a **demo password**. Write it down: every demo account uses it.

Then load the demo school and students:
```bash
npm run seed
```
You should see a list of demo logins.

## Part 5: Start the system

You need **two Terminal windows** open the whole time.

**Window 1: backend**
```bash
cd ~/Desktop/careersaathi/backend
```
```bash
npm run dev
```
Wait for `CareerSaathi API listening`. Leave this window open.

**Window 2: website.** Press `Cmd + N` for a new Terminal window, then:
```bash
cd ~/Desktop/careersaathi/frontend
```
```bash
npm install
```
(only needed the first time)
```bash
npm run dev
```
Wait for `Local: http://localhost:5173`.

## Part 6: Use it

Open **http://localhost:5173** in Chrome. Sign in with the demo password from Part 4:

| Choose | Sign in with | What you see |
|---|---|---|
| Institution staff | `admin@nexus.example` | School dashboard, students, sessions |
| Institution staff | `instructor@nexus.example` | Same, limited to classes 11 and 12 |
| Student | `1230024` | Aisha Sharma's portal |
| Student | `1230031` | Rahul Menon's portal |

In demo mode, **Request a Call** creates a session, but no voice agent joins and summaries are placeholders.
That is expected.

## Part 7: Stop and start again

- **Stop:** click each Terminal window and press `Ctrl + C`.
- **Start again later:** repeat Part 5. You do not need to install or seed again.
- **Reset the demo data:** run `npm run seed` in the backend folder (this replaces the demo school's data).

---

## Part 8 (later): real AI and real voice calls

### Real AI summaries (OpenRouter → AWS Bedrock)
1. Stop the backend (`Ctrl + C`), then run `npm run setup` again, answer `yes` to the AI question and paste the OpenRouter key.
2. Check it:
   ```bash
   npm run check:bedrock
   ```
   It should end with `Served by: Amazon Bedrock`.
3. Run `npm run seed` (the password changes), then `npm run dev`.

The event key stops working on **6 December, 11:59 PM IST**, and the $50 budget is shared by the team.

### Real voice calls (Hey Koala)
Hey Koala's servers must be able to reach your laptop. For that you need **ngrok**:

1. Sign up at **https://ngrok.com**, download ngrok for macOS, and follow their "Connect your account" step
   (it gives you one command to paste).
2. Open a **third** Terminal window and run:
   ```bash
   ngrok http 5000
   ```
   Copy the `https://….ngrok-free.app` address it shows. Leave the window open.
3. Stop the backend, run `npm run setup` again, answer `yes` to the voice question, then paste the Hey Koala key
   and the ngrok address. Then run `npm run seed` and `npm run dev`.
4. You also need the **LiveKit URL** (starts with `wss://`). The guide does not list it. Check
   https://worker.heykoala.ai/docs or ask in #help-desk, then enter it when setup asks.

The ngrok address changes each time you restart ngrok, so run `npm run setup` again when it does.

---

## If something goes wrong

| You see | Do this |
|---|---|
| `command not found: node` or `npm` | Part 1 did not finish. Reinstall Node.js, then close and reopen Terminal. |
| `no such file or directory` after `cd` | The folder is not on the Desktop or is not named `careersaathi` (Part 2). |
| `MongooseServerSelectionError` or the backend stops right after starting | Network Access is not set (Part 3, step 6), or the password in the connection string is wrong. Run `npm run setup` again. |
| `Invalid environment configuration` | The settings file is missing or incomplete. Run `npm run setup`. |
| `EADDRINUSE` / port already in use | The system is already running in another window. Close the extra window, or restart the Mac. |
| Website shows a sign-in error | Use the password printed by the last `npm run setup`, and choose Student or Institution staff correctly. |
| A yellow **MOCK MODE** banner on the website | The website is using its own fake data. Make sure you did not set `VITE_USE_MOCK=true`. |

**Never share the `backend/.env` file or paste keys into chats.** It holds your passwords and keys.
