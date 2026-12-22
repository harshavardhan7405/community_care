const express = require("express");
const router = express.Router();

const { User } = require("../model/UserModel");
const { createSecretToken, verifyToken } = require("../Util/AuthUtils");

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getCookieOptions(includeMaxAge = true) {
  const isProd = process.env.NODE_ENV === "production";
  const opts = {
    httpOnly: true,
    sameSite: isProd ? "none" : "lax",
    secure: isProd,
  };
  if (includeMaxAge) {
    opts.maxAge = 7 * 24 * 60 * 60 * 1000;
  }
  return opts;
}

// Signup
router.post("/signup", async (req, res) => {
  try {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const username = typeof req.body?.username === "string" ? req.body.username.trim() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";

    if (!email || !password || !username) {
      return res.status(400).json({ message: "Missing required fields" });
    }
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ message: "Invalid email format" });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters" });
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(409).json({ message: "User already exists" });
    }

    const user = new User({ email, password, username });
    await user.save();

    const token = createSecretToken(user._id);
    res.cookie("token", token, getCookieOptions(true));

    return res.status(201).json({
      message: "User signed up successfully",
      token,
      user: { email: user.email, username: user.username, _id: user._id },
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ message: "User already exists" });
    }
    console.error("Signup Error:", error);
    return res.status(500).json({ message: "Signup failed" });
  }
});

// Login
router.post("/login", async (req, res) => {
  try {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";

    if (!email || !password) {
      return res.status(400).json({ message: "Email and password required" });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const token = createSecretToken(user._id);
    res.cookie("token", token, getCookieOptions(true));

    return res.json({
      message: "Login successful",
      token,
      user: { email: user.email, username: user.username, _id: user._id },
    });
  } catch (error) {
    console.error("Login Error:", error);
    return res.status(500).json({ message: "Login failed" });
  }
});

// Verify user (protected route)
router.get("/verify", verifyToken, async (req, res) => {
  try {
    const user = await User.findById(req.userId).select("-password");
    if (!user) return res.status(404).json({ message: "User not found" });
    return res.json({ user });
  } catch (error) {
    console.error("Verify Error:", error);
    return res.status(500).json({ message: "Verification failed" });
  }
});

// Logout (clear cookie using matching flags so production cross-site cookies clear)
router.post("/logout", (req, res) => {
  res.cookie("token", "", {
    ...getCookieOptions(false),
    expires: new Date(0),
  });
  return res.json({ message: "Logged out successfully" });
});

module.exports = router;
