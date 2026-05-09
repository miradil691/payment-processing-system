# Payment Processing System

A backend system simulating a real-world payment gateway with retry logic, idempotency, concurrency control, webhook handling, and async recovery — built with Node.js, Express, and MongoDB.

---

## Table of Contents

- [Getting Started](#getting-started)
- [Architecture Overview](#architecture-overview)
- [API Reference](#api-reference)
- [Design Decisions](#design-decisions)
- [Testing](#testing)
- [Project Structure](#project-structure)

---

## Getting Started

### Prerequisites

- Node.js v18+
- MongoDB (local or Atlas)

### Installation

```bash
git clone <repo-url>
cd payment-processing-system
npm install
```

### Environment Setup

Copy the example env file and fill in your values:

```bash
cp .env.example .env
```

| Variable         | Description                        | Example                          |
|------------------|------------------------------------|----------------------------------|
| `MONGO_URI`      | MongoDB connection string          | `mongodb://localhost:27017/payments` |
| `PORT`           | Server port                        | `5000`                           |
| `NODE_ENV`       | Environment (`development`/`test`) | `development`                    |
| `WEBHOOK_SECRET` | Secret for webhook auth header     | `mysecretkey`                    |

### Running the Server

```bash
# Development
npm run dev

# Production
npm start
```

## Testing

```bash
npm test
```

Tests use Jest + Supertest against a real MongoDB test database configured via `MONGO_URI` in `.env`.

Server will be available at `http://localhost:5000`.

Swagger API docs available at `http://localhost:5000/api-docs`.

---

## Architecture Overview

```
Client
  │
  ▼
POST /api/payments/initiate
  │
  ├── Validate input (amount, currency, idempotency key)
  ├── Idempotency check → return existing payment if found
  ├── Create payment (status: PENDING)
  └── Trigger async processPayment()
            │
            ├── Atomic lock: PENDING → PROCESSING (findOneAndUpdate)
            ├── Call simulateExternalGateway()
            │     ├── Success (70%) → PROCESSING → SUCCESS
            │     ├── Failure (20%) → retry with exponential backoff
            │     └── Timeout (10%) → caught, retry with backoff
            └── Max retries exceeded → PROCESSING → FAILED

POST /api/webhooks/gateway-callback
  └── External gateway async update → update payment state (idempotent)

Recovery Job (every 60s)
  └── Find payments stuck in PROCESSING → re-trigger or mark FAILED
```

---

## API Reference

### Initiate a Payment

```
POST /api/payments/initiate
```

**Request body:**

```json
{
  "amount": 100,
  "currency": "USD",
  "idempotencyKey": "order-xyz-001"
}
```

**Supported currencies:** `USD`, `EUR`, `INR`

**Response (201 — new payment):**

```json
{
  "_id": "64f1a2b3c4d5e6f7a8b9c0d1",
  "amount": 100,
  "currency": "USD",
  "status": "Pending",
  "idempotencyKey": "order-xyz-001",
  "attempts": 0,
  "maxAttempts": 3,
  "createdAt": "2024-01-01T00:00:00.000Z"
}
```

**Response (200 — duplicate idempotency key, existing payment returned).**

---

### Get Payment Status

```
GET /api/payments/:id
```

**Response (200):**

```json
{
  "_id": "64f1a2b3c4d5e6f7a8b9c0d1",
  "status": "Success",
  "externalId": "ext_482910",
  "attempts": 1
}
```

**Possible statuses:** `Pending` · `Processing` · `Success` · `Failed`

---

### Webhook Callback

```
POST /api/webhooks/gateway-callback
```

**Headers:**

```
x-webhook-secret: <WEBHOOK_SECRET>
```

**Request body:**

```json
{
  "paymentId": "64f1a2b3c4d5e6f7a8b9c0d1",
  "status": "Success",
  "externalId": "ext_482910"
}
```

Duplicate callbacks on already-terminal payments (`Success`/`Failed`) are safely ignored.

---

## Design Decisions

### Idempotency

Every payment request requires a unique `idempotencyKey` supplied by the client. On duplicate requests:

1. The system first does a `findOne` lookup — if found, returns the existing payment immediately.
2. As a safety net for race conditions, a unique MongoDB index on `idempotencyKey` catches concurrent duplicate inserts, returning the existing record on `error.code === 11000`.

This means two simultaneous requests with the same key will never create two payments.

### Concurrency Control

Payment processing uses an atomic `findOneAndUpdate` that transitions `PENDING → PROCESSING` in a single DB operation with a condition on the current status:

```js
Payment.findOneAndUpdate(
  { _id: paymentId, status: 'Pending' },
  { status: 'Processing' }
)
```

If this returns `null`, another worker already claimed the payment — the current worker exits immediately. No locks, no queues required.

### Retry Logic with Exponential Backoff

Failed gateway calls are retried up to `maxAttempts` times (default: 3). The delay between attempts grows exponentially and is capped at 30 seconds:

```
delay = min(1000 × 2^attempt, 30000)
attempt 1 → 2s
attempt 2 → 4s
attempt 3 → 8s (capped at 30s for higher attempts)
```

Both gateway failures (non-success responses) and unexpected exceptions (e.g. timeouts) are caught and retried.

### State Machine

Valid transitions are enforced by `canTransition()` before every state change:

```
PENDING     → PROCESSING
PROCESSING  → SUCCESS | FAILED
SUCCESS     → (terminal, no transitions)
FAILED      → (terminal, no transitions)
```

This prevents invalid state mutations even if multiple code paths attempt concurrent updates.

### Recovery Job

A background job runs every 60 seconds to find payments stuck in `Processing` (e.g. after a server crash mid-flight) and re-trigger or mark them as `Failed`. This ensures no payment is permanently lost in an intermediate state.

### Rate Limiting

The API is rate-limited to 20 requests per IP per minute to prevent abuse. Returns `429 Too Many Requests` when exceeded.

---

## Testing

```bash
npm test
```

Tests use Jest + Supertest against a real MongoDB test database (configured via `MONGO_URI` in `.env`).

**Test coverage includes:**

- Payment creation (happy path)
- Idempotency (same key returns same payment)
- Input validation (missing amount, negative amount, unsupported currency, short idempotency key)
- Payment status fetch (found, not found, invalid ObjectId)
- Multiple unique payments
- Retry logic (gateway failure → retry → eventual success/failure)
- Max retries → FAILED transition
- Gateway timeout handling
- Webhook duplicate callback protection
- Webhook conflicting state handling

---

## Project Structure

```
├── src/
│   ├── models/
│   │   └── Payment.js          # Mongoose schema + PaymentStatus enum
│   ├── routes/
│   │   ├── payment.js          # POST /initiate, GET /:id
│   │   └── webhook.js          # POST /gateway-callback
│   ├── services/
│   │   ├── paymentService.js   # Core processing loop with retry logic
│   │   └── simulateGateway.js  # External gateway simulation
│   ├── jobs/
│   │   └── recoveryJob.js      # Stuck payment recovery (runs every 60s)
│   ├── utils/
│   │   ├── logger.js           # Winston logger
│   │   └── paymentState.js     # canTransition() state machine
│   ├── app.js                  # Express app setup
│   └── server.js               # Entry point, DB connection
├── tests/
│   ├── payment.test.js         # API-level tests
│   ├── paymentService.test.js  # Service-level retry/failure tests
│   └── webhook.test.js         # Webhook handler tests
├── logs/
│   ├── combined.log
│   └── error.log
├── .env.example
├── swagger.js
└── package.json
```
