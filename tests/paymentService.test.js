const mongoose = require("mongoose");
require("dotenv").config();

const { Payment, PaymentStatus } = require("../models/Payment");
const { processPayment } = require("../services/paymentService");
const { simulateExternalGateway } = require("../services/simulateGateway");

jest.mock("../services/simulateGateway");

jest.setTimeout(30000);

describe("paymentService", () => {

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
    jest.clearAllMocks();
  });

  // ===============================
  // CLOSE DATABASE CONNECTION
  // ===============================

  afterAll(async () => {
    await mongoose.connection.close();
  });

  // ===============================
  // HELPER: create a pending payment
  // ===============================

  async function createPendingPayment() {
    const payment = new Payment({
      amount: 100,
      currency: "USD",
      idempotencyKey: `test-${Date.now()}-${Math.random()}`,
      status: PaymentStatus.PENDING,
    });
    await payment.save();
    return payment;
  }

  // ===============================
  // SUCCESS ON FIRST ATTEMPT
  // ===============================

  it("should mark payment SUCCESS when gateway succeeds on first attempt", async () => {

    simulateExternalGateway.mockResolvedValueOnce({
      success: true,
      externalId: "ext_123456",
    });

    const payment = await createPendingPayment();

    await processPayment(payment._id);

    const updated = await Payment.findById(payment._id);

    expect(updated.status).toBe(PaymentStatus.SUCCESS);

    expect(updated.externalId).toBe("ext_123456");

    expect(updated.attempts).toBe(0);

  });

  // ===============================
  // SUCCESS AFTER RETRY
  // ===============================

  it("should retry on gateway failure and mark SUCCESS when it eventually succeeds", async () => {

    simulateExternalGateway
      .mockResolvedValueOnce({ success: false, error: "Gateway error" })
      .mockResolvedValueOnce({ success: true, externalId: "ext_retried" });

    const payment = await createPendingPayment();

    await processPayment(payment._id);

    const updated = await Payment.findById(payment._id);

    expect(updated.status).toBe(PaymentStatus.SUCCESS);

    expect(updated.externalId).toBe("ext_retried");

    expect(updated.attempts).toBe(1);

  });

  // ===============================
  // MAX RETRIES REACHED → FAILED
  // ===============================

  it("should mark payment FAILED after max retries are exhausted", async () => {

    simulateExternalGateway.mockResolvedValue({
      success: false,
      error: "Persistent gateway error",
    });

    const payment = await createPendingPayment();

    await processPayment(payment._id);

    const updated = await Payment.findById(payment._id);

    expect(updated.status).toBe(PaymentStatus.FAILED);

    expect(updated.attempts).toBe(updated.maxAttempts);

    expect(updated.lastError).toBe("Persistent gateway error");

  });

  // ===============================
  // GATEWAY TIMEOUT → RETRY → FAILED
  // ===============================

  it("should handle gateway timeout (thrown error) and mark FAILED after max retries", async () => {

    simulateExternalGateway.mockRejectedValue(new Error("Gateway timeout"));

    const payment = await createPendingPayment();

    await processPayment(payment._id);

    const updated = await Payment.findById(payment._id);

    expect(updated.status).toBe(PaymentStatus.FAILED);

    expect(updated.lastError).toBe("Gateway timeout");

    expect(updated.attempts).toBe(updated.maxAttempts);

  });

  // ===============================
  // GATEWAY TIMEOUT → RETRY → SUCCESS
  // ===============================

  it("should recover from a gateway timeout and succeed on next attempt", async () => {

    simulateExternalGateway
      .mockRejectedValueOnce(new Error("Gateway timeout"))
      .mockResolvedValueOnce({ success: true, externalId: "ext_recovered" });

    const payment = await createPendingPayment();

    await processPayment(payment._id);

    const updated = await Payment.findById(payment._id);

    expect(updated.status).toBe(PaymentStatus.SUCCESS);

    expect(updated.externalId).toBe("ext_recovered");

  });

  // ===============================
  // SKIP NON-PENDING PAYMENTS
  // ===============================

  it("should skip processing if payment is not in PENDING status", async () => {

    const payment = new Payment({
      amount: 100,
      currency: "USD",
      idempotencyKey: `skip-${Date.now()}`,
      status: PaymentStatus.SUCCESS,
    });

    await payment.save();

    await processPayment(payment._id);

    expect(simulateExternalGateway).not.toHaveBeenCalled();

  });

  // ===============================
  // SKIP NON-EXISTENT PAYMENT
  // ===============================

  it("should do nothing for a non-existent payment ID", async () => {

    const fakeId = new mongoose.Types.ObjectId();

    await processPayment(fakeId);

    expect(simulateExternalGateway).not.toHaveBeenCalled();

  });

  // ===============================
  // CONCURRENCY: ONLY ONE WORKER PROCESSES
  // ===============================

  it("should not double-process when two workers race on the same payment", async () => {

    simulateExternalGateway.mockResolvedValue({
      success: true,
      externalId: "ext_concurrent",
    });

    const payment = await createPendingPayment();

    // Simulate two workers firing at the same time
    await Promise.all([
      processPayment(payment._id),
      processPayment(payment._id),
    ]);

    // Gateway should only have been called once (one worker won the atomic lock)
    expect(simulateExternalGateway).toHaveBeenCalledTimes(1);

    const updated = await Payment.findById(payment._id);

    expect(updated.status).toBe(PaymentStatus.SUCCESS);

  });

});
