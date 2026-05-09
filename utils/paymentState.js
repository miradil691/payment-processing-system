const { PaymentStatus } = require("../models/Payment");

function canTransition(current, next) {
  const allowed = {
    [PaymentStatus.PENDING]: [
      PaymentStatus.PROCESSING,
      PaymentStatus.FAILED,
      
    ],

    [PaymentStatus.PROCESSING]: [
      PaymentStatus.SUCCESS,
      PaymentStatus.FAILED,
        PaymentStatus.PENDING,
    ],

    [PaymentStatus.SUCCESS]: [],

    [PaymentStatus.FAILED]: [],
  };

  return allowed[current]?.includes(next);
}

module.exports = { canTransition };