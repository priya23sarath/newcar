const db = require('../config/database'); 
const jwt = require('jsonwebtoken');

// Set a secret key in your .env or fallback string
const JWT_SECRET = process.env.JWT_SECRET || "your_super_secret_jwt_key_12345";

// Helper function to sign tokens (includes account_type)
const generateToken = (payload) => {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '30d' });
};

// ==========================================
// 1. CHECK IF USER EXISTS
// ==========================================
const checkUser = (req, res) => {
  const { phone } = req.body;
  if (!phone) {
    return res.status(400).json({ success: false, message: "Phone number is required" });
  }

  const sql = "SELECT id, phone, account_type FROM users_login WHERE phone = ?";
  db.query(sql, [phone], (err, result) => {
    if (err) {
      console.error("Error in checkUser:", err);
      return res.status(500).json({ success: false, error: "Database Error" });
    }
    res.json({ 
      exists: result.length > 0,
      account_type: result.length > 0 ? (result[0].account_type || 'free') : null
    });
  });
};

// ==========================================
// 2. REGISTER NEW USER (DEFAULTS TO 'free')
// ==========================================
const registerUser = (req, res) => {
  const { phone, name, email } = req.body;
  if (!phone || !name || !email) {
    return res.status(400).json({ success: false, message: "Missing fields" });
  }

  const defaultAccountType = 'free';
  const sql = "INSERT INTO users_login (phone, name, email, account_type) VALUES (?, ?, ?, ?)";
  
  db.query(sql, [phone, name, email, defaultAccountType], (err, result) => {
    if (err) {
      console.error("Error in registerUser:", err);
      return res.status(500).json({ success: false, error: err.code });
    }

    const userId = result.insertId;

    // Embed account_type into JWT payload
    const token = generateToken({ 
      id: userId, 
      phone, 
      email, 
      account_type: defaultAccountType 
    });

    res.json({
      success: true,
      message: "Registration successful",
      userId: userId,
      token: token,
      user: { 
        id: userId, 
        phone, 
        name, 
        email, 
        account_type: defaultAccountType 
      },
    });
  });
};

// ==========================================
// 3. LOGIN SUCCESS
// ==========================================
const loginSuccess = (req, res) => {
  const { phone } = req.body;
  if (!phone) {
    return res.status(400).json({ success: false, message: "Phone number is required" });
  }

  const sql = "SELECT id, name, email, phone, account_type, subscription_expires_at FROM users_login WHERE phone = ?";
  
  db.query(sql, [phone], (err, result) => {
    if (err) {
      console.error("Error in loginSuccess:", err);
      return res.status(500).json({ success: false, error: "Database error during login" });
    }

    if (result.length === 0) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const user = result[0];
    const accountType = user.account_type || 'free';

    // Include account_type in JWT payload
    const token = generateToken({ 
      id: user.id, 
      phone: user.phone, 
      email: user.email, 
      account_type: accountType 
    });

    res.json({ 
      success: true, 
      message: "Welcome back!", 
      userId: user.id,
      token: token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        account_type: accountType,
        subscription_expires_at: user.subscription_expires_at
      }
    });
  });
};

// ==========================================
// 4. GET LOGGED IN USER PROFILE
// ==========================================
const getLoggedInUserProfile = (req, res) => {
  const userId = req.body.userId || req.body.id || req.body.user_id;

  if (!userId) {
    return res.status(400).json({ success: false, message: "User ID is required" });
  }

  const sql = "SELECT * FROM users_login WHERE id = ?";

  db.query(sql, [userId], (err, result) => {
    if (err) {
      console.error("SQL Error in getLoggedInUserProfile:", err.message);
      return res.status(500).json({ success: false, error: err.message });
    }

    if (result.length === 0) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const row = result[0];

    const user = {
      id: row.id,
      name: row.name,
      email: row.email,
      phone: row.phone,
      avatarUrl: row.avatar_Url || row.avatar_url || row.avatar || row.profile_image || "",
      account_type: row.account_type || 'free',
      subscription_expires_at: row.subscription_expires_at || null,
      is_premium: row.account_type === 'premium' ? 1 : 0,
    };

    return res.json({ success: true, user });
  });
};

// ==========================================
// 5. UPDATE PROFILE IMAGE
// ==========================================
const updateProfileImage = (req, res) => {
  const { phone, avatarUrl } = req.body;

  if (!phone || !avatarUrl) {
    return res.status(400).json({ 
      success: false, 
      message: "Phone number and image string are required." 
    });
  }

  const sql = "UPDATE users_login SET avatar_Url = ? WHERE phone = ?";

  db.query(sql, [avatarUrl, phone], (err, result) => {
    if (err) {
      console.error("Database Error in updateProfileImage:", err);
      return res.status(500).json({ success: false, error: "Failed to update profile image." });
    }

    if (result.affectedRows === 0) {
      return res.status(404).json({ 
        success: false, 
        message: "No user found with this phone number." 
      });
    }

    return res.json({ 
      success: true, 
      message: "Profile image saved successfully!" 
    });
  });
};

// ==========================================
// 6. UPGRADE / UPDATE SUBSCRIPTION PLAN (PREMIUM ONLY)
// ==========================================
const updateSubscriptionPlan = (req, res) => {
  const { userId, plan, durationDays } = req.body;

  // Only allow 'premium' (or reverting back to 'free')
  const validPlans = ['free', 'premium'];
  if (!userId || !validPlans.includes(plan)) {
    return res.status(400).json({ 
      success: false, 
      message: "Valid userId and plan ('free' or 'premium') are required. Basic tier is not available." 
    });
  }

  // Calculate expiration date (30 days default for premium, null for free)
  let expiresAt = null;
  if (plan === 'premium') {
    const days = parseInt(durationDays, 10) || 30;
    expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + days);
  }

  const sql = "UPDATE users_login SET account_type = ?, subscription_expires_at = ? WHERE id = ?";

  db.query(sql, [plan, expiresAt, userId], (err, result) => {
    if (err) {
      console.error("Database Error in updateSubscriptionPlan:", err);
      return res.status(500).json({ success: false, error: "Failed to update subscription." });
    }

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: "User not found." });
    }

    return res.json({
      success: true,
      message: `Account successfully updated to ${plan}.`,
      account_type: plan,
      subscription_expires_at: expiresAt
    });
  });
};

module.exports = {
  checkUser,
  registerUser,
  loginSuccess,
  getLoggedInUserProfile,
  updateProfileImage,
  updateSubscriptionPlan,
};