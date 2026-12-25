# TapFlow — RFID Tap-to-Pay & Attendance

A responsive React/Tailwind dashboard and Express/PostgreSQL API for RFID check-ins and M-Pesa STK Push payments. Designed for Kenyan gyms, events and Chamas.

## Requirements

- Node.js 22.13 or newer
- A PostgreSQL database (Neon Free works for development and demos)
- npm

## Run locally

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

Set `DATABASE_URL` in `.env` to your PostgreSQL connection string before starting. The app creates its tables automatically. Open the Vite URL shown in the terminal (normally `http://localhost:5173`); the frontend proxies `/api` requests to the Express API on port 3000. Development seeds three example members when the members table is empty.

## Sign-in and roles

On a new development database, the initial administrator defaults to **Luther** / **Luther@123** unless `INIT_ADMIN_USERNAME`, `INIT_ADMIN_NAME`, and `INIT_ADMIN_PASSWORD` are set. Production requires `INIT_ADMIN_PASSWORD`. Sign in, open **User accounts**, and create accounts for staff. Those accounts are always created as **viewers**: they can view the dashboard, member records, and transaction history, but the API rejects attempts to create, edit, or deactivate members. Only the administrator can create viewer accounts.

The initial administrator password is only used when the users table is first created. Existing databases do not have their administrator password silently replaced by environment changes. Passwords are stored as salted scrypt hashes; login uses expiring, HTTP-only, same-site session cookies. Login attempts are rate limited.

For production, configure `RFID_DEVICE_TOKEN` and send it as a bearer token from the ESP32. Without it, device calls are only allowed in development; production also allows the signed-in administrator to use the dashboard's tap simulator. Protect the Daraja callback and serve the app over HTTPS.

Without Daraja credentials, TapFlow runs in demo mode: use **Simulate card tap**, select a member, and the dashboard completes a demo payment after a short delay. Demo receipts are prefixed with `DEMO`. Set Daraja credentials in `.env` to send real sandbox or production STK requests instead.

## Daraja configuration

Set `MPESA_ENV` to `sandbox` or `production`, and fill `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_PASSKEY`, and `MPESA_SHORTCODE` in the deployment environment. The callback URL must be a publicly reachable HTTPS URL ending in `/api/mpesa/callback`. Render supplies this URL automatically unless `MPESA_CALLBACK_URL` is explicitly set.

The callback route processes the STK callback, saves the receipt number, and marks a successful transaction paid. Protect the callback with trusted network controls or a callback gateway before live deployment. Never expose the `.env` file.

## ESP32 API

### Register a card tap

`POST /api/rfid/tap`

```json
{ "card_uid": "04:A3:8F:2B", "device_id": "gym-door-01" }
```

An unlinked or inactive card is logged as `Unregistered` and returns `{"status":"unregistered"}`. A registered card creates a pending transaction and initiates an STK Push; the response includes `checkout_request_id`.

### Poll payment status

`GET /api/rfid/status/:checkout_request_id`

Poll no more frequently than every two seconds. Response status is `Paid`, `Pending`, or `Failed`; successful responses include `mpesa_receipt`.

### Daraja callback

`POST /api/mpesa/callback` accepts Safaricom's STK Push callback shape.

### ESP32 firmware

The Arduino sketch is in `firmware/esp32_rfid_terminal/esp32_rfid_terminal.ino`.
Install the libraries listed at the top of the sketch, configure its Wi-Fi
credentials, Render HTTPS URL, and device bearer token, then select an ESP32
DevKit V1 board and upload. The sketch validates server certificates using the
ESP32 core's built-in CA bundle. The firmware uses the pin mapping in its
header and sends device ID `GATE_01`.

## Other endpoints

- `GET /api/dashboard` — KPI totals, recent activity and last unregistered card
- `POST /api/auth/login`, `GET /api/auth/session`, `POST /api/auth/logout` — account session
- `GET /api/accounts`, `POST /api/accounts` — administrator-only viewer account management
- `GET /api/members?search=&status=active|inactive` — list members
- `POST /api/members` — register a member
- `PATCH /api/members/:id` — edit or deactivate a member/card
- `GET /api/transactions?status=&from=YYYY-MM-DD&to=YYYY-MM-DD` — reconciliation history
- `GET /api/health` — API and Daraja configuration status

## Deploy on Render with Neon

This repository includes a Render Blueprint in `render.yaml`.

1. Create a Neon PostgreSQL project and copy its pooled connection string with
   SSL enabled (`sslmode=require`).
2. Push this project to a Git repository and create a Render Blueprint from it.
3. Set the Blueprint's `DATABASE_URL`, `INIT_ADMIN_PASSWORD`, and
   `RFID_DEVICE_TOKEN` values. Set the Daraja secrets only if enabling STK Push.
4. After the first deploy, use the generated `https://<service>.onrender.com`
   URL in the ESP32 sketch's `SERVER_URL`.

Render's Free web service sleeps after inactivity, and Neon Free scales its
database to zero. The first request after idle can be slow, so this setup is
for development and demos, not a payment system that needs guaranteed response
times. Render and Neon start with empty application data; the existing local
SQLite database is not uploaded or migrated automatically. Add members again
or arrange an explicit data migration before switching over.

## Production build

```powershell
npm run build
npm start
```

Set `DATABASE_URL` to a persistent PostgreSQL database. Serve the API over
HTTPS and configure the public Daraja callback URL accordingly.
