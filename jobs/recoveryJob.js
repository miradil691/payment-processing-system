const { Payment, PaymentStatus } = require("../models/Payment");

const { processPayment } = require("../services/paymentService");

const logger = require("../utils/logger");

const { canTransition } = require("../utils/paymentState");

async function recoverStuckPayments() {

  logger.info("Starting stuck payment recovery job");

  // Find payments stuck in PROCESSING
  // for more than 5 minutes
  const stuckPayments = await Payment.find({
    status: PaymentStatus.PROCESSING,

    updatedAt: {
      $lt: new Date(Date.now() - 5 * 60 * 1000),
    },
  });

  logger.info(
    `Found ${stuckPayments.length} stuck payments`
  );

  for (const payment of stuckPayments) {

    logger.warn(
      `Attempting recovery for payment ${payment._id}`
    );

    // Validate transition:
    // PROCESSING -> PENDING
    if (
      canTransition(
        payment.status,
        PaymentStatus.PENDING
      )
    ) {

      // Reset status
      payment.status = PaymentStatus.PENDING;

      await payment.save();

      logger.info(
        `Payment reset to PENDING ${payment._id}`
      );

      // Restart payment processing
      processPayment(payment._id);

      logger.info(
        `Reprocessing started for ${payment._id}`
      );

    } else {

      logger.warn(
        `Invalid recovery transition for payment ${payment._id}`
      );
    }
  }

  logger.info("Recovery job completed");
}

module.exports = { recoverStuckPayments };