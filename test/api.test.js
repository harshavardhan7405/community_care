const assert = require("assert");
const mongoose = require("mongoose");

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.NODE_ENV = "test";

const { User } = require("../model/UserModel");
const { HoldingsModel } = require("../model/HoldingsModel");
const { PositionsModel } = require("../model/PositionsModel");
const { OrdersModel } = require("../model/OrdersModel");
const { getJwtSecret } = require("../Util/AuthUtils");
const app = require("../index");

// Simulate connected Mongoose state for mocked in-memory tests
Object.defineProperty(mongoose.connection, "readyState", { value: 1, configurable: true });

// In-memory mocks for Mongoose model operations
const users = [];
const holdings = [{ name: "INFY", qty: 5, avg: 1400, price: 1550, net: "+10%", day: "+1%" }];
const positions = [{ product: "CNC", name: "TCS", qty: 2, avg: 3200, price: 3300, net: "+3%", day: "+0.5%", isLoss: false }];
const orders = [];

User.findOne = async ({ email }) => users.find((u) => u.email === email) || null;
User.findById = (id) => ({
  select: async () => {
    const found = users.find((u) => String(u._id) === String(id));
    if (!found) return null;
    return { _id: found._id, username: found.username, email: found.email, createdAt: found.createdAt };
  },
});
User.prototype.save = async function () {
  await this.validate();
  // Trigger password hashing directly since pre("save") is skipped when save is stubbed
  if (this.isModified("password")) {
    const bcrypt = require("bcryptjs");
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
  }
  if (!this._id) this._id = new mongoose.Types.ObjectId();
  users.push(this);
  return this;
};

HoldingsModel.find = async () => holdings;
PositionsModel.find = async () => positions;
OrdersModel.prototype.save = async function () {
  await this.validate();
  if (!this._id) this._id = new mongoose.Types.ObjectId();
  orders.push(this.toObject());
  return this;
};

async function run() {
  // Verify no hardcoded JWT fallback
  const savedSecret = process.env.JWT_SECRET;
  delete process.env.JWT_SECRET;
  assert.throws(() => getJwtSecret(), /JWT_SECRET/);
  process.env.JWT_SECRET = savedSecret;

  const server = app.listen(0);
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Health check
    let res = await fetch(`${base}/`);
    assert.strictEqual(res.status, 200);
    let body = await res.json();
    assert.strictEqual(body.status, "ok");

    // 2. CORS allows whitelisted origin, omits unknown origin
    res = await fetch(`${base}/`, { headers: { Origin: "http://localhost:3000" } });
    assert.strictEqual(res.headers.get("access-control-allow-origin"), "http://localhost:3000");
    res = await fetch(`${base}/`, { headers: { Origin: "https://evil.example.com" } });
    assert.strictEqual(res.headers.get("access-control-allow-origin"), null);

    // 3. Signup validation errors
    res = await fetch(`${base}/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "not-an-email", username: "a", password: "123" }),
    });
    assert.strictEqual(res.status, 400);

    // 4. Signup success
    res = await fetch(`${base}/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "Test@Example.com", username: "harsha", password: "password123" }),
    });
    assert.strictEqual(res.status, 201);
    const signupCookie = res.headers.get("set-cookie");
    assert.ok(signupCookie && signupCookie.includes("token="), "Expected token cookie");
    body = await res.json();
    assert.ok(body.token, "Expected token in signup response");
    assert.strictEqual(body.user.email, "test@example.com");

    // 5. Duplicate signup -> 409
    res = await fetch(`${base}/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "test@example.com", username: "harsha", password: "password123" }),
    });
    assert.strictEqual(res.status, 409);

    // 6. Login wrong password -> 401
    res = await fetch(`${base}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "test@example.com", password: "wrong" }),
    });
    assert.strictEqual(res.status, 401);

    // 7. Login success -> 200
    res = await fetch(`${base}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "TEST@example.com", password: "password123" }),
    });
    assert.strictEqual(res.status, 200);
    body = await res.json();
    const token = body.token;
    const cookieHeader = res.headers.get("set-cookie").split(";")[0];
    assert.ok(token);

    // 8. Protected routes reject unauthenticated & bad token
    for (const path of ["/auth/verify", "/allHoldings", "/allPositions"]) {
      res = await fetch(`${base}${path}`);
      assert.strictEqual(res.status, 401, `${path} should return 401 without token`);
      res = await fetch(`${base}${path}`, { headers: { Authorization: "Bearer invalid.jwt.token" } });
      assert.strictEqual(res.status, 401, `${path} should return 401 with invalid token`);
    }
    res = await fetch(`${base}/newOrder`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "INFY", qty: 1, price: 100, mode: "BUY" }),
    });
    assert.strictEqual(res.status, 401);

    // 9. Verify works via both cookie and Bearer header
    res = await fetch(`${base}/auth/verify`, { headers: { Cookie: cookieHeader } });
    assert.strictEqual(res.status, 200);
    body = await res.json();
    assert.strictEqual(body.user.email, "test@example.com");
    assert.strictEqual(body.user.password, undefined);

    res = await fetch(`${base}/auth/verify`, { headers: { Authorization: `Bearer ${token}` } });
    assert.strictEqual(res.status, 200);

    // 10. Holdings & Positions with auth
    res = await fetch(`${base}/allHoldings`, { headers: { Authorization: `Bearer ${token}` } });
    assert.strictEqual(res.status, 200);
    assert.strictEqual((await res.json()).length, 1);

    res = await fetch(`${base}/allPositions`, { headers: { Cookie: cookieHeader } });
    assert.strictEqual(res.status, 200);
    assert.strictEqual((await res.json()).length, 1);

    // 11. Order validation rejects bad input
    for (const badOrder of [
      { name: "", qty: 1, price: 100, mode: "BUY" },
      { name: "INFY", qty: -2, price: 100, mode: "BUY" },
      { name: "INFY", qty: 1, price: 0, mode: "BUY" },
      { name: "INFY", qty: 1, price: 100, mode: "HOLD" },
    ]) {
      res = await fetch(`${base}/newOrder`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(badOrder),
      });
      assert.strictEqual(res.status, 400, `Expected 400 for ${JSON.stringify(badOrder)}`);
    }

    // 12. Valid order saves with userId
    res = await fetch(`${base}/newOrder`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: "INFY", qty: 3, price: 1550.5, mode: "buy" }),
    });
    assert.strictEqual(res.status, 201);
    body = await res.json();
    assert.strictEqual(body.order.mode, "BUY");
    assert.strictEqual(String(body.order.userId), String(users[0]._id));
    assert.strictEqual(orders.length, 1);

    // 13. Logout clears cookie
    res = await fetch(`${base}/auth/logout`, { method: "POST" });
    assert.strictEqual(res.status, 200);
    const logoutCookie = res.headers.get("set-cookie");
    assert.ok(logoutCookie && logoutCookie.includes("token=;"));

    // 14. 404 handler & malformed JSON handler
    res = await fetch(`${base}/does-not-exist`);
    assert.strictEqual(res.status, 404);
    res = await fetch(`${base}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad json",
    });
    assert.strictEqual(res.status, 400);

    // 15. Missing MONGO_URL returns clean 503 on DB routes (serverless safety)
    Object.defineProperty(mongoose.connection, "readyState", { value: 0, configurable: true });
    const savedMongo = process.env.MONGO_URL;
    delete process.env.MONGO_URL;
    res = await fetch(`${base}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "test@example.com", password: "password123" }),
    });
    assert.strictEqual(res.status, 503);
    Object.defineProperty(mongoose.connection, "readyState", { value: 1, configurable: true });
    if (savedMongo !== undefined) process.env.MONGO_URL = savedMongo;

    console.log("ALL 15 API SMOKE TEST GROUPS PASSED");
  } finally {
    server.close();
  }
}

run().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
