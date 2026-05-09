const express = require("express");
const morgan = require("morgan");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const webhookRoutes = require('./routes/webhook');

const swaggerUi = require("swagger-ui-express");
const swaggerSpec = require("./swagger");



const paymentRoutes = require("./routes/payment");

const app = express();

const limiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 20, // limit each IP to 20 requests per minute

  message: {
    success: false,
    error: "Too many requests. Please try again after 1 minute.",
  },

  standardHeaders: true,
  legacyHeaders: false,
});

app.use(limiter);
app.use(
  "/api-docs",
  swaggerUi.serve,
  swaggerUi.setup(swaggerSpec)
);
app.use(express.json());

app.use(morgan("dev"));

app.use(cors());
app.use('/api/webhooks', webhookRoutes);

app.use("/api/payments", paymentRoutes);

app.get("/", (req, res) => {
  res.send("Payment Processing System Backend");
});

module.exports = app;