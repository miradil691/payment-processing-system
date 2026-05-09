const request = require("supertest");

const mongoose = require("mongoose");

require("dotenv").config();

const app = require("../app");

const { Payment } = require("../models/Payment");

jest.setTimeout(30000);

describe("Payment API", () => {

  // ===============================
  // CONNECT DATABASE
  // ===============================

  beforeAll(async () => {

    if (mongoose.connection.readyState === 0) {

      await mongoose.connect(process.env.MONGO_URI);

      console.log("Test MongoDB Connected");

    }

  });

  // ===============================
  // CLEAR PAYMENTS BEFORE EACH TEST
  // ===============================

  beforeEach(async () => {

    await Payment.deleteMany({});

  });

  // ===============================
  // CLOSE DATABASE CONNECTION
  // ===============================

  afterAll(async () => {

    await mongoose.connection.close();

    console.log("Test MongoDB Connection Closed");

  });

  // ===============================
  // CREATE PAYMENT TEST
  // ===============================

  it("should create payment", async () => {

    const res = await request(app)
      .post("/api/payments/initiate")
      .send({
        amount: 100,
        currency: "USD",
        idempotencyKey: `test-${Date.now()}`
      });

    expect(res.statusCode).toBe(201);

    expect(res.body.amount).toBe(100);

    expect(res.body.currency).toBe("USD");

  });

  // ===============================
  // IDEMPOTENCY TEST
  // ===============================

  it("should return same payment for same idempotency key", async () => {

    const payload = {
      amount: 100,
      currency: "USD",
      idempotencyKey: "same-key"
    };

    const first = await request(app)
      .post("/api/payments/initiate")
      .send(payload);

    const second = await request(app)
      .post("/api/payments/initiate")
      .send(payload);

    expect(second.statusCode).toBe(200);

    expect(first.body._id).toBe(second.body._id);

  });

  // ===============================
  // MISSING AMOUNT TEST
  // ===============================

  it("should reject missing amount", async () => {

    const res = await request(app)
      .post("/api/payments/initiate")
      .send({
        currency: "USD",
        idempotencyKey: "missing"
      });

    expect(res.statusCode).toBe(400);

  });

  // ===============================
  // NEGATIVE AMOUNT TEST
  // ===============================

  it("should reject negative amount", async () => {

    const res = await request(app)
      .post("/api/payments/initiate")
      .send({
        amount: -100,
        currency: "USD",
        idempotencyKey: "negative"
      });

    expect(res.statusCode).toBe(400);

  });

  // ===============================
  // INVALID CURRENCY TEST
  // ===============================

  it("should reject unsupported currency", async () => {

    const res = await request(app)
      .post("/api/payments/initiate")
      .send({
        amount: 100,
        currency: "AAA",
        idempotencyKey: "currency"
      });

    expect(res.statusCode).toBe(400);

  });

  // ===============================
  // FETCH PAYMENT STATUS
  // ===============================

  it("should fetch payment status", async () => {

    const create = await request(app)
      .post("/api/payments/initiate")
      .send({
        amount: 100,
        currency: "USD",
        idempotencyKey: `status-${Date.now()}`
      });

    const paymentId = create.body._id;

    const res = await request(app)
      .get(`/api/payments/${paymentId}`);

    expect(res.statusCode).toBe(200);

    expect(res.body._id).toBe(paymentId);

  });

  // ===============================
  // PAYMENT NOT FOUND
  // ===============================

  it("should return 404 for missing payment", async () => {

    const res = await request(app)
      .get("/api/payments/507f1f77bcf86cd799439011");

    expect(res.statusCode).toBe(404);

  });

  // ===============================
  // INVALID OBJECT ID
  // ===============================

  it("should return 400 for invalid object id", async () => {

  const res = await request(app)
    .get("/api/payments/invalid-id");

  expect(res.statusCode).toBe(400);

});

  // ===============================
  // MULTIPLE PAYMENTS
  // ===============================

  it("should create multiple unique payments", async () => {

    const first = await request(app)
      .post("/api/payments/initiate")
      .send({
        amount: 100,
        currency: "USD",
        idempotencyKey: `multi-1-${Date.now()}`
      });

    const second = await request(app)
      .post("/api/payments/initiate")
      .send({
        amount: 200,
        currency: "EUR",
        idempotencyKey: `multi-2-${Date.now()}`
      });

    expect(first.statusCode).toBe(201);

    expect(second.statusCode).toBe(201);

    expect(first.body._id).not.toBe(second.body._id);

  });

});