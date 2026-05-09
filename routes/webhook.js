const express = require("express");
const router = express.Router();

const { Payment, PaymentStatus } = require("../models/Payment");

router.post("/gateway-callback", async (req, res) => {
  try {
    const { paymentId, status, externalId } = req.body;
 // Auth check
  const secret = req.headers["x-webhook-secret"];
  if (secret !== process.env.WEBHOOK_SECRET) {
    return res.status(401).json({ error: "Unauthorized" });
  }
    const payment = await Payment.findById(paymentId);

    if (!payment) {
      return res.status(404).json({
        error: "Payment not found",
      });
    }

    // Ignore duplicate callbacks
    if (
      payment.status === PaymentStatus.SUCCESS ||
      payment.status === PaymentStatus.FAILED
    ) {
      return res.status(200).json({
        message: "Callback already processed",
      });
    }

    // Update payment status
    if (status === "Success") {
      payment.status = PaymentStatus.SUCCESS;
      payment.externalId = externalId;
    } else {
      payment.status = PaymentStatus.FAILED;
    }

    await payment.save();

    console.log("Webhook processed:", payment._id);

    res.json({
      success: true,
    });
  } catch (err) {
    res.status(500).json({
      error: err.message,
    });
  }
});

module.exports = router;