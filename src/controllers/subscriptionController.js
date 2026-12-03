const db = require("../config/database");

// GET /api/subscribe/active/:user_id
const getActiveSubscription = (req, res) => {
  const numericUserId = parseInt(req.params.user_id, 10);
  if (!numericUserId || isNaN(numericUserId)) {
    return res.status(400).json({
      success: false,
      message: "A valid numeric user_id is required.",
    });
  }

  const sql = `
    SELECT id, user_id, plan_id, amount, ads_allowed, ads_used, 
           (ads_allowed - ads_used) AS remaining_ads, 
           duration_days, max_photos, starts_at, expires_at, status
    FROM subscriptions
    WHERE user_id = ? 
      AND status = 'active' 
      AND expires_at > NOW()
    ORDER BY id DESC
    LIMIT 1
  `;

  db.query(sql, [numericUserId], (err, rows) => {
    if (err) {
      console.error("Failed to fetch active subscription:", err);
      return res.status(500).json({
        success: false,
        message: "Database error while checking active subscription.",
      });
    }

    return res.status(200).json({
      success: true,
      activePlan: rows.length > 0 ? rows[0] : null,
    });
  });
};

// POST /api/subscribe/upgrade-premium
const upgradePremium = (req, res) => {
  const { user_id, plan_id, amount, ads_allowed, duration_days, max_photos } = req.body;

  const numericUserId = parseInt(user_id, 10);
  if (!numericUserId || isNaN(numericUserId)) {
    return res.status(400).json({
      success: false,
      message: "A valid numeric user_id is required.",
    });
  }

  const duration = parseInt(duration_days, 10) || 30;
  const ads = parseInt(ads_allowed, 10) || 5;
  const photos = parseInt(max_photos, 10) || 5;
  const planPrice = parseFloat(amount) || 0;
  const plan = plan_id || "basic";

  // Step 0: Check if user already has an active, unexpired subscription
  const checkActiveSql = `
    SELECT id, plan_id, ads_allowed, ads_used, expires_at 
    FROM subscriptions 
    WHERE user_id = ? 
      AND status = 'active' 
      AND expires_at > NOW()
    ORDER BY id DESC 
    LIMIT 1
  `;

  db.query(checkActiveSql, [numericUserId], (checkErr, activeRows) => {
    if (checkErr) {
      console.error("Step 0 failed (check active):", checkErr);
      return res.status(500).json({
        success: false,
        message: "Failed to verify existing subscription.",
      });
    }

    let carryOverAds = 0;

    if (activeRows.length > 0) {
      const current = activeRows[0];
      const remainingAds = current.ads_allowed - current.ads_used;

      // Block 1: Same plan is already active with unused ads
      if (current.plan_id === plan && remainingAds > 0) {
        return res.status(400).json({
          success: false,
          message: `You already have an active ${plan.toUpperCase()} plan with ${remainingAds} ad(s) remaining.`,
        });
      }

      // Block 2: Premium is active and user tries to buy Basic
      if (current.plan_id === "premium" && plan === "basic" && remainingAds > 0) {
        return res.status(400).json({
          success: false,
          message: `You already have an active PREMIUM plan with ${remainingAds} ad(s) remaining. Downgrading is not allowed while active.`,
        });
      }

      // Upgrade: Basic -> Premium carries forward remaining unused ads
      if (current.plan_id === "basic" && plan === "premium" && remainingAds > 0) {
        carryOverAds = remainingAds;
      }
    }

    const totalAdsAllowed = ads + carryOverAds;

    // Step 1: Expire old active subscriptions
    const expireSql = "UPDATE subscriptions SET status = 'expired' WHERE user_id = ? AND status = 'active'";

    db.query(expireSql, [numericUserId], (expireErr) => {
      if (expireErr) {
        console.error("Step 1 failed (expire):", expireErr);
        return res.status(500).json({
          success: false,
          message: expireErr.sqlMessage || expireErr.message || "Failed to expire old subscriptions.",
        });
      }

      // Step 2: Insert new subscription
      const insertSql = `
        INSERT INTO subscriptions (
          user_id, plan_id, amount, ads_allowed, ads_used, duration_days, 
          starts_at, expires_at, status, max_photos
        ) 
        VALUES (?, ?, ?, ?, 0, ?, NOW(), DATE_ADD(NOW(), INTERVAL ? DAY), 'active', ?)
      `;

      db.query(
        insertSql,
        [numericUserId, plan, planPrice, totalAdsAllowed, duration, duration, photos],
        (insertErr, insertResult) => {
          if (insertErr) {
            console.error("Step 2 failed (insert):", insertErr);
            return res.status(500).json({
              success: false,
              message: insertErr.sqlMessage || insertErr.message || "Failed to create subscription record.",
            });
          }

          // Step 3: Update users_login table
          const updateUserSql = `
            UPDATE users_login 
            SET account_type = ?, 
                subscription_expires_at = DATE_ADD(NOW(), INTERVAL ? DAY)
            WHERE id = ?
          `;

          db.query(updateUserSql, [plan, duration, numericUserId], (userErr) => {
            if (userErr) {
              console.error("Step 3 warning (users_login update failed):", userErr);
            }

            return res.status(200).json({
              success: true,
              status: "success",
              message:
                carryOverAds > 0
                  ? `Upgraded to Premium! ${carryOverAds} unused Basic ad(s) carried over (Total: ${totalAdsAllowed} ads).`
                  : "Plan activated successfully!",
              subscription_id: insertResult.insertId,
              ads_allowed: totalAdsAllowed,
            });
          });
        }
      );
    });
  });
};

module.exports = { upgradePremium, getActiveSubscription };