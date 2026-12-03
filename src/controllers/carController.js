const db = require("../config/database");

// Helper: Resolve max allowed cars per account_type
const getMaxCarsForPlan = (accountType) => {
  const plan = String(accountType || "free").trim().toLowerCase();
  if (plan === "premium" || plan === "perium") return 10; // Unlimited
  if (plan === "basic") return 5;
  return 2; // Default: free
};

// --- GET API: Fetch All Car Listings ---
const getCar = (req, res) => {
  const sql = `
    SELECT
      c.*,
      GROUP_CONCAT(i.image_url SEPARATOR ',') AS images
    FROM car_listings c
    LEFT JOIN car_images i ON c.id = i.car_id
    WHERE c.status = 'active'
    GROUP BY c.id
    ORDER BY c.id DESC`;

  db.query(sql, (err, result) => {
    if (err) {
      console.error("getCar SQL Error:", err);
      return res.status(500).json({ error: err.message });
    }

    const cars = result.map((car) => ({
      ...car,
      images: car.images ? car.images.split(",") : [],
    }));

    res.json(cars);
  });
};

// --- GET API: Get Car Count for a Specific User ---
const getCarCount = (req, res) => {
  const { userId } = req.params;

  if (!userId) {
    return res.status(400).json({ success: false, message: "User ID is required." });
  }

  const countSql = `SELECT COUNT(*) AS count FROM car_listings WHERE user_id = ?`;

  db.query(countSql, [userId], (err, result) => {
    if (err) {
      console.error("getCarCount SQL Error:", err);
      return res.status(500).json({ success: false, error: err.message });
    }

    const count = result[0]?.count || 0;
    res.json({ success: true, count });
  });
};

// --- POST API: Save Car Listing (Enforces Plan Limit) ---
const addCar = (req, res) => {
  const {
    user_id,
    account_type,
    brand,
    model,
    variant,
    mfg_year,
    fuel_type,
    transmission,
    km_driven,
    no_of_owners,
    description,
    price,
    location,
    imageUrls,
  } = req.body;

  if (!user_id) {
    return res.status(400).json({
      success: false,
      message: "User ID is required to list this car.",
    });
  }

  // 1. Check existing listings count in car_listings
  const countSql = `SELECT COUNT(*) AS count FROM car_listings WHERE user_id = ?`;

  db.query(countSql, [user_id], (err, countResult) => {
    if (err) {
      console.error("addCar Count SQL Error:", err);
      return res.status(500).json({
        success: false,
        message: "Database error checking car limit",
        error: err.message,
      });
    }

    const currentCarCount = countResult[0]?.count || 0;
    const plan = String(account_type || "free").trim().toLowerCase();
    const maxAllowed = getMaxCarsForPlan(plan);

    // 2. Reject if user hit their plan limit (skipped for premium)
    if (maxAllowed !== null && currentCarCount >= maxAllowed) {
      return res.status(403).json({
        success: false,
        limitReached: true,
        count: currentCarCount,
        limit: maxAllowed,
        account_type: plan,
        message: `You have already listed ${currentCarCount} of ${maxAllowed} cars allowed on your ${plan.toUpperCase()} plan. Upgrade to premium to post more listings.`,
      });
    }

    // 3. Insert listing and images
    db.beginTransaction((err) => {
      if (err) {
        console.error("Transaction Error:", err);
        return res.status(500).json({ message: "Transaction Error", error: err.message });
      }

      const carSql = `INSERT INTO car_listings (user_id, brand, model, variant, mfg_year, fuel_type, transmission, km_driven, no_of_owners, description, price, location) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
      const carValues = [
        user_id,
        brand,
        model,
        variant,
        mfg_year,
        fuel_type,
        transmission,
        km_driven,
        no_of_owners,
        description,
        price,
        location,
      ];

      db.query(carSql, carValues, (err, result) => {
        if (err) {
          console.error("Car Insert SQL Error:", err);
          return db.rollback(() =>
            res.status(500).json({ message: "Car insert failed", error: err.message })
          );
        }

        const carId = result.insertId;

        if (imageUrls && imageUrls.length > 0) {
          const imgSql = "INSERT INTO car_images (car_id, image_url) VALUES ?";
          const imgValues = imageUrls.map((url) => [carId, url]);

          db.query(imgSql, [imgValues], (err) => {
            if (err) {
              console.error("Image Insert SQL Error:", err);
              return db.rollback(() =>
                res.status(500).json({ message: "Image insert failed", error: err.message })
              );
            }
            db.commit((err) => {
              if (err) {
                return db.rollback(() =>
                  res.status(500).json({ message: "Commit failed", error: err.message })
                );
              }
              res.status(201).json({
                success: true,
                message: "Car listed successfully!",
                carId,
                newCount: currentCarCount + 1,
              });
            });
          });
        } else {
          db.commit(() =>
            res.status(201).json({
              success: true,
              message: "Car listed successfully without images!",
              carId,
              newCount: currentCarCount + 1,
            })
          );
        }
      });
    });
  });
};

// --- DELETE API: Delete Car Listing ---
const deleteCar = (req, res) => {
  const { id } = req.params;

  if (!id) {
    return res.status(400).json({ success: false, message: "Car ID is required." });
  }

  const sql = `DELETE FROM car_listings WHERE id = ?`;

  db.query(sql, [id], (err, result) => {
    if (err) {
      return res.status(500).json({ success: false, error: err.message });
    }

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: "Car listing not found." });
    }

    res.json({
      success: true,
      message: "Car listing and associated images deleted successfully.",
    });
  });
};

module.exports = {
  getCar,
  getCarCount,
  addCar,
  deleteCar,
};