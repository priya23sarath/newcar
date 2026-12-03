const express = require('express');
const router = express.Router();
const { upgradePremium, getActiveSubscription } = require('../controllers/subscriptionController');

router.post('/upgrade-premium', upgradePremium);
router.get("/active/:user_id", getActiveSubscription);
// router.post("/upgrade-premium", upgradePremium);

module.exports = router;