const request = require("supertest");
const mongoose = require("mongoose");
require("dotenv").config();

const app = require("../app");
const { Payment, PaymentStatus } = require("../models/Payment");

jest.setTimeout(30000);

describe("Webhook Handler", () => {

  // ===============================
  // CONNECT DATABASE
  // ===============================

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(process.env.MONGO_URI);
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
  });

  // ===============================
  // HELPER: create a payment with given status
  // ===============================

  async function createPayment(status = PaymentStatus.PROCESSING) {
    const payment = new Payment({
      amount: 100,
      currency: "USD",
      idempotencyKey: `webhook-test-${Date.now()}-${Math.random()}`,
      status,
    });
    await payment.save();
    return payment;
  }

  const webhookHeaders = () => ({
    "x-webhook-secret": process.env.WEBHOOK_SECRET || "test-secret",
  });

  // ===============================
  // SUCCESS CALLBACK
  // ===============================

  it("should update payment to SUCCESS on a valid success callback", async () => {

    const payment = await createPayment(PaymentStatus.PROCESSING);

    const res = await request(app)
      .post("/api/webhooks/gateway-callback")
      .set(webhookHeaders())
      .send({
        paymentId: payment._id.toString(),
        status: "Success",
        externalId: "ext_webhook_001",
      });

    expect(res.statusCode).toBe(200);

    expect(res.body.success).toBe(true);

    const updated = await Payment.findById(payment._id);

    expect(updated.status).toBe(PaymentStatus.SUCCESS);

    expect(updated.externalId).toBe("ext_webhook_001");

  });

  // ===============================
  // FAILURE CALLBACK
  // ===============================

  it("should update payment to FAILED on a failure callback", async () => {

    const payment = await createPayment(PaymentStatus.PROCESSING);

    const res = await request(app)
      .post("/api/webhooks/gateway-callback")
      .set(webhookHeaders())
      .send({
        paymentId: payment._id.toString(),
        status: "Failed",
      });

    expect(res.statusCode).toBe(200);

    const updated = await Payment.findById(payment._id);

    expect(updated.status).toBe(PaymentStatus.FAILED);

  });

  // ===============================
  // DUPLICATE SUCCESS CALLBACK (idempotent)
  // ===============================

  it("should ignore a duplicate SUCCESS callback on an already-succeeded payment", async () => {

    const payment = await createPayment(PaymentStatus.SUCCESS);

    const res = await request(app)
      .post("/api/webhooks/gateway-callback")
      .set(webhookHeaders())
      .send({
        paymentId: payment._id.toString(),
        status: "Success",
        externalId: "ext_duplicate",
      });

    expect(res.statusCode).toBe(200);

    expect(res.body.message).toBe("Callback already processed");

    // Status must not have changed
    const updated = await Payment.findById(payment._id);

    expect(updated.status).toBe(PaymentStatus.SUCCESS);

  });

  // ===============================
  // DUPLICATE FAILURE CALLBACK (idempotent)
  // ===============================

  it("should ignore a duplicate callback on an already-failed payment", async () => {

    const payment = await createPayment(PaymentStatus.FAILED);

    const res = await request(app)
      .post("/api/webhooks/gateway-callback")
      .set(webhookHeaders())
      .send({
        paymentId: payment._id.toString(),
        status: "Success",
        externalId: "ext_conflict",
      });

    expect(res.statusCode).toBe(200);

    expect(res.body.message).toBe("Callback already processed");

    // Must stay FAILED — a late success callback cannot override terminal state
    const updated = await Payment.findById(payment._id);

    expect(updated.status).toBe(PaymentStatus.FAILED);

  });

  // ===============================
  // PAYMENT NOT FOUND
  // ===============================

  it("should return 404 for a callback on a non-existent payment", async () => {

    const fakeId = new mongoose.Types.ObjectId();

    const res = await request(app)
      .post("/api/webhooks/gateway-callback")
      .set(webhookHeaders())
      .send({
        paymentId: fakeId.toString(),
        status: "Success",
        externalId: "ext_missing",
      });

    expect(res.statusCode).toBe(404);

  });

  // ===============================
  // UNAUTHORIZED (missing/wrong secret)
  // ===============================

  it("should return 401 when webhook secret is missing", async () => {

    const payment = await createPayment(PaymentStatus.PROCESSING);

    const res = await request(app)
      .post("/api/webhooks/gateway-callback")
      .send({
        paymentId: payment._id.toString(),
        status: "Success",
        externalId: "ext_unauth",
      });

    expect(res.statusCode).toBe(401);

  });

  it("should return 401 when webhook secret is wrong", async () => {

    const payment = await createPayment(PaymentStatus.PROCESSING);

    const res = await request(app)
      .post("/api/webhooks/gateway-callback")
      .set("x-webhook-secret", "wrong-secret")
      .send({
        paymentId: payment._id.toString(),
        status: "Success",
        externalId: "ext_wrong_secret",
      });

    expect(res.statusCode).toBe(401);

  });

});