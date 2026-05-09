const mongoose = require("mongoose");
const dotenv = require("dotenv");
const logger = require('./utils/logger');
const app = require("./app");


dotenv.config();

const PORT = process.env.PORT || 5000;
const { recoverStuckPayments } = require("./jobs/recoveryJob");

setInterval(() => {
  recoverStuckPayments();
}, 60000);

mongoose.connect(process.env.MONGO_URI)
  .then(() => {
    app.listen(PORT, () => {
      logger.info(`Server running on port ${PORT}`);
    });
  })
  .catch((err) => {
    logger.error('MongoDB connection error', err);
  });