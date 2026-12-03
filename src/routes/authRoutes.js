const express = require("express");
const router = express.Router();
const jwt = require("jsonwebtoken");

const JWT_SECRET = process.env.JWT_SECRET || "your_super_secret_jwt_key_12345";

const {
  checkUser,
  registerUser,
  loginSuccess,
  updateProfileImage,
  getLoggedInUserProfile,

} = require("../controllers/authController");

router.post("/check-user", checkUser);
router.post("/register", registerUser);
router.post("/login-success", loginSuccess);

// Token Verification
router.post("/verify-token", (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ valid: false, message: "No token provided" });
  }
  const token = authHeader.split(" ")[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    return res.json({ valid: true, user: decoded });
  } catch (err) {
    return res.status(401).json({ valid: false, message: "Invalid or expired token" });
  }
});

// Profile Fetch (handles both endpoints)
router.post("/profile", getLoggedInUserProfile);
router.post("/get-profile", getLoggedInUserProfile);

// Profile & Image Update (handles both endpoints)
router.post("/update-avatar", updateProfileImage);
router.post("/update-profile", updateProfileImage);


module.exports = router;