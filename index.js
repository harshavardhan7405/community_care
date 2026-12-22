require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const cookieParser = require("cookie-parser");

const { HoldingsModel } = require("./model/HoldingsModel");
const { PositionsModel } = require("./model/PositionsModel");
const { OrdersModel } = require("./model/OrdersModel");
const { verifyToken } = require("./Util/AuthUtils");

const authRoute = require("./routes/AuthRoute");

const app = express();
const PORT = process.env.PORT || 3002;

const DEFAULT_ORIGINS = [
  "http://localhost:3000",
  "http://localhost:5173",
  "https://frontend-6qit.onrender.com",
  "https://dashboard-raam.onrender.com",
];

const allowedOrigins = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean)
  : DEFAULT_ORIGINS;

// Middleware
app.use(
  cors({
    origin: allowedOrigins,
    methods: ["GET", "POST", "PUT", "DELETE"],
    credentials: true,
  })
);

app.use(cookieParser());
app.use(express.json());

// Lazy cached DB connection for serverless runtimes (skips if already connected or in mocked tests)
let dbConnectPromise = null;
async function ensureDbConnection(req, res, next) {
  if (mongoose.connection.readyState === 1) return next();
  if (!process.env.MONGO_URL) {
    return res.status(503).json({
      error: "Database not configured. Set MONGO_URL in environment variables.",
    });
  }
  try {
    if (!dbConnectPromise) {
      dbConnectPromise = mongoose.connect(process.env.MONGO_URL).catch((err) => {
        dbConnectPromise = null;
        throw err;
      });
    }
    await dbConnectPromise;
    return next();
  } catch (err) {
    console.error("MongoDB connection error:", err);
    return res.status(503).json({ error: "Database connection failed" });
  }
}

// Routes
app.get("/", (req, res) => {
  res.json({ status: "ok", message: "Backend server is running!" });
});

app.use("/auth", (req, res, next) => {
  if (req.path === "/logout") return next();
  return ensureDbConnection(req, res, next);
}, authRoute);

// Holdings (protected)
app.get("/allHoldings", verifyToken, ensureDbConnection, async (req, res) => {
  try {
    const holdings = await HoldingsModel.find({});
    return res.json(holdings);
  } catch (err) {
    console.error("Holdings Error:", err);
    return res.status(500).json({ error: "Failed to fetch holdings" });
  }
});

// Positions (protected)
app.get("/allPositions", verifyToken, ensureDbConnection, async (req, res) => {
  try {
    const positions = await PositionsModel.find({});
    return res.json(positions);
  } catch (err) {
    console.error("Positions Error:", err);
    return res.status(500).json({ error: "Failed to fetch positions" });
  }
});

// Orders (protected + validated + linked to authenticated user)
app.post("/newOrder", verifyToken, ensureDbConnection, async (req, res) => {
  try {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    const qty = Number(req.body?.qty);
    const price = Number(req.body?.price);
    const mode = typeof req.body?.mode === "string" ? req.body.mode.trim().toUpperCase() : "";

    if (!name) {
      return res.status(400).json({ error: "Order name is required" });
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      return res.status(400).json({ error: "Quantity must be a positive number" });
    }
    if (!Number.isFinite(price) || price <= 0) {
      return res.status(400).json({ error: "Price must be a positive number" });
    }
    if (mode !== "BUY" && mode !== "SELL") {
      return res.status(400).json({ error: "Mode must be BUY or SELL" });
    }

    const newOrder = new OrdersModel({
      userId: req.userId,
      name,
      qty,
      price,
      mode,
    });
    const saved = await newOrder.save();
    return res.status(201).json({ message: "Order saved!", order: saved });
  } catch (err) {
    console.error("New Order Error:", err);
    return res.status(500).json({ error: "Failed to save order" });
  }
});

// 404 handler
app.use((req, res) => {
  return res.status(404).json({ error: "Route not found" });
});

// Global error handler
app.use((err, req, res, next) => {
  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Invalid JSON payload" });
  }
  console.error("Unhandled Error:", err);
  return res.status(500).json({ error: "Internal server error" });
});

async function startServer() {
  const missing = ["MONGO_URL", "JWT_SECRET"].filter((key) => !process.env[key]);
  if (missing.length > 0) {
    console.error(`Missing required environment variables: ${missing.join(", ")}`);
    process.exit(1);
  }

  try {
    await mongoose.connect(process.env.MONGO_URL);
    console.log("MongoDB connected");
  } catch (err) {
    console.error("MongoDB connection error:", err);
    process.exit(1);
  }

  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}

if (require.main === module) {
  startServer();
}

module.exports = app;
