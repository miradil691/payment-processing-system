const { Payment, PaymentStatus } = require('../models/Payment');
const { simulateExternalGateway } = require('./simulateGateway');

const logger = require('../utils/logger');
const { canTransition } = require("../utils/paymentState");

// Exponential backoff helper
function getBackoffDelay(attempt) {
  return Math.min(1000 * 2 ** attempt, 30000); // max 30s
}

async function processPayment(paymentId) {
  logger.info(`Starting payment processing for ${paymentId}`);

  let payment = await Payment.findById(paymentId);

  if (!payment || payment.status !== PaymentStatus.PENDING) {
    logger.warn(`Payment not found or not pending: ${paymentId}`);
    return;
  }

  // Concurrency control: atomic update to Processing
  const updated = await Payment.findOneAndUpdate(
    {
      _id: paymentId,
      status: PaymentStatus.PENDING
    },
    {
      status: PaymentStatus.PROCESSING
    },
     { returnDocument: "after" }
  );

  // Another worker/server already processing
  if (!updated) {
    logger.warn(`Payment already being processed: ${paymentId}`);
    return;
  }

  logger.info(`Payment moved to PROCESSING: ${paymentId}`);

  let attempt = updated.attempts;

  while (attempt < updated.maxAttempts) {
    try {

      logger.info(
        `Attempt ${attempt + 1} for payment ${paymentId}`
      );

      // Simulate external payment gateway
      const result = await simulateExternalGateway();

      // SUCCESS CASE
      if (result.success) {

        if (
          canTransition(
            updated.status,
            PaymentStatus.SUCCESS
          )
        ) {

          updated.status = PaymentStatus.SUCCESS;

          updated.externalId = result.externalId;

          updated.lastError = null;

          await updated.save();

          logger.info(
            `Payment successful: ${paymentId}`
          );

          return;
        } else {

          logger.warn(
            `Invalid transition from ${updated.status} to SUCCESS`
          );

          return;
        }

      } else {

        // FAILURE CASE
        logger.warn(
          `Gateway failure for payment ${paymentId}: ${result.error}`
        );

        updated.lastError = result.error;

        attempt++;

        updated.attempts = attempt;

        await updated.save();

        // Max retries reached
        if (attempt >= updated.maxAttempts) {

          if (
            canTransition(
              updated.status,
              PaymentStatus.FAILED
            )
          ) {

            updated.status = PaymentStatus.FAILED;

            await updated.save();

            logger.error(
              `Payment failed permanently: ${paymentId}`
            );

            return;
          }
        }

        // Retry with exponential backoff
        const delay = getBackoffDelay(attempt);

        logger.warn(
          `Retrying payment ${paymentId} in ${delay}ms`
        );

        await new Promise((r) =>
          setTimeout(r, delay)
        );
      }

    } catch (err) {

      logger.error(
        `Unexpected error processing payment ${paymentId}: ${err.message}`
      );

      updated.lastError = err.message;

      attempt++;

      updated.attempts = attempt;

      await updated.save();

      // Max retries reached
      if (attempt >= updated.maxAttempts) {

        if (
          canTransition(
            updated.status,
            PaymentStatus.FAILED
          )
        ) {

          updated.status = PaymentStatus.FAILED;

          await updated.save();

          logger.error(
            `Payment marked FAILED after max retries: ${paymentId}`
          );

          return;
        }
      }

      // Retry delay
      const delay = getBackoffDelay(attempt);

      logger.warn(
        `Retrying payment ${paymentId} after error in ${delay}ms`
      );

      await new Promise((r) =>
        setTimeout(r, delay)
      );
    }
  }
}

module.exports = { processPayment };