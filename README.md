# Trading Backend API

Express 5 + MongoDB (Mongoose 8) REST API backend with JWT authentication (HTTP-only cookie and `Authorization: Bearer` header support).

> Note: This repository currently contains **only** the stock-trading backend (`holdings`, `positions`, `orders`, and `auth`). It does not yet include a frontend UI, Community Care models, or Google Maps integration.

## Setup

1. Copy `.env.example` to `.env` and fill in your values:
   - `MONGO_URL` (required) — MongoDB connection string
   - `JWT_SECRET` (required) — strong random secret string
   - `PORT` (optional, default `3002`)
   - `NODE_ENV` (optional, default `development`; set `production` for HTTPS `SameSite=None; Secure` cookies)
   - `CORS_ORIGINS` (optional) — comma-separated list of allowed frontend origins
2. Install dependencies (if needed):
   ```bash
   npm install
   ```
3. Run the server:
   ```bash
   npm start      # production
   npm run dev    # development with nodemon
   ```

## Run Tests

No database or `.env` is required to run the API smoke tests (models are mocked in memory):

```bash
node test/api.test.js
```

## API Endpoints

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/` | Public | Health check (`{ status: "ok", message }`) |
| `POST` | `/auth/signup` | Public | Register user (`username`, `email`, `password` >= 6 chars) |
| `POST` | `/auth/login` | Public | Authenticate user, sets HTTP-only cookie and returns `token` |
| `GET` | `/auth/verify` | Required | Returns authenticated user (without password) |
| `POST` | `/auth/logout` | Public | Clears auth cookie |
| `GET` | `/allHoldings` | Required | List stock holdings |
| `GET` | `/allPositions` | Required | List open positions |
| `POST` | `/newOrder` | Required | Save validated `BUY`/`SELL` order linked to `req.userId` |
