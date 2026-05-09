// Payment Status Enum
const PaymentStatus = Object.freeze({
  PENDING: 'Pending',
  PROCESSING: 'Processing',
  SUCCESS: 'Success',
  FAILED: 'Failed',
});

const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema({
  amount: { type: Number, required: true },
  currency: { type: String, required: true },
  status: { type: String, enum: Object.values(PaymentStatus), default: PaymentStatus.PENDING },
  attempts: { type: Number, default: 0 },
  maxAttempts: { type: Number, default: 3 },
  idempotencyKey: { type: String, required: true, unique: true },
  externalId: { type: String },
  lastError: { type: String },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
}, { timestamps: true });

module.exports = {
  Payment: mongoose.model('Payment', paymentSchema),
  PaymentStatus,
};
