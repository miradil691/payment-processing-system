const express = require('express');

const router = express.Router();

const mongoose = require("mongoose");

const logger = require('../utils/logger');

const { Payment, PaymentStatus } = require('../models/Payment');

const { processPayment } = require('../services/paymentService');

/**
 * @swagger
 * /api/payments/initiate:
 *   post:
 *     summary: Initiate a payment
 *     tags:
 *       - Payments
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               amount:
 *                 type: number
 *                 example: 100
 *               currency:
 *                 type: string
 *                 example: USD
 *               idempotencyKey:
 *                 type: string
 *                 example: payment-123
 *     responses:
 *       201:
 *         description: Payment initiated successfully
 */

// ===============================
// Initiate Payment
// ===============================
router.post('/initiate', async (req, res) => {

  try {

    const {
      amount,
      currency,
      idempotencyKey
    } = req.body;

    logger.info(
      'Received payment initiation request',
      req.body
    );

    // ===============================
    // Validation
    // ===============================

    // Validate amount
    if (
      typeof amount !== "number" ||
      amount <= 0
    ) {

      logger.warn("Invalid amount received");

      return res.status(400).json({
        error: "Invalid amount",
      });
    }

    // Validate currency
    const supportedCurrencies = [
      "USD",
      "EUR",
      "INR"
    ];

    if (
      !supportedCurrencies.includes(currency)
    ) {

      logger.warn("Unsupported currency received");

      return res.status(400).json({
        error: "Unsupported currency",
      });
    }

    // Validate idempotency key
    if (
      typeof idempotencyKey !== "string" ||
      idempotencyKey.trim().length < 5
    ) {

      logger.warn("Invalid idempotency key");

      return res.status(400).json({
        error: "Invalid idempotency key",
      });
    }

    // ===============================
    // Idempotency Check
    // ===============================

    let payment = await Payment.findOne({
      idempotencyKey
    });

    // Existing payment found
    if (payment) {

      logger.info(
        'Idempotent request detected',
        {
          paymentId: payment._id,
        }
      );

      return res.status(200).json(payment);
    }

    // ===============================
    // Create New Payment
    // ===============================

    payment = new Payment({
      amount,
      currency,
      idempotencyKey,
      status: PaymentStatus.PENDING,
    });

    await payment.save();

    logger.info(
      'Payment created successfully',
      {
        paymentId: payment._id,
      }
    );

    // ===============================
    // Start Async Processing
    // ===============================

    if (process.env.NODE_ENV !== "test") {

  processPayment(payment._id);

}

    logger.info(
      'Payment processing started',
      {
        paymentId: payment._id,
      }
    );

    return res.status(201).json(payment);

  } catch (err) {

    // ===============================
    // Duplicate Key Error
    // ===============================
    // Handles race conditions safely
    if (err.code === 11000) {

      const existingPayment =
        await Payment.findOne({
          idempotencyKey:
            req.body.idempotencyKey,
        });

      logger.warn(
        "Duplicate idempotency key detected"
      );

      return res.status(200).json(
        existingPayment
      );
    }

    // ===============================
    // Unexpected Errors
    // ===============================
    logger.error(
      "Payment initiation failed",
      {
        error: err.message,
      }
    );

    return res.status(500).json({
      error: err.message,
    });
  }
});


// ===============================
// Get Payment Status
// ===============================
/**
 * @swagger
 * /api/payments/{id}:
 *   get:
 *     summary: Get payment status
 *     tags:
 *       - Payments
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Payment ID
 *     responses:
 *       200:
 *         description: Payment details
 *       404:
 *         description: Payment not found
 */
router.get('/:id', async (req, res) => {

  try {

    logger.info(
      "Fetching payment status",
      {
        paymentId: req.params.id,
      }
    );

    // Validate MongoDB ObjectId
    if (
      !mongoose.Types.ObjectId.isValid(
        req.params.id
      )
    ) {

      logger.warn(
        "Invalid payment ID received"
      );

      return res.status(400).json({
        error: "Invalid payment ID",
      });
    }

    const payment =
      await Payment.findById(
        req.params.id
      );

    if (!payment) {

      logger.warn(
        "Payment not found",
        {
          paymentId: req.params.id,
        }
      );

      return res.status(404).json({
        error: 'Payment not found'
      });
    }

    logger.info(
      "Payment status fetched successfully",
      {
        paymentId: payment._id,
        status: payment.status,
      }
    );

    return res.json(payment);

  } catch (err) {

    logger.error(
      "Failed to fetch payment status",
      {
        error: err.message,
      }
    );

    return res.status(500).json({
      error: err.message
    });
  }
});

module.exports = router;