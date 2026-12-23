const jwt = require("jsonwebtoken");
const pool = require("../config/database");

async function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    return res.status(401).json({
      success: false,
      message: "Authorization token missing",
    });
  }

  const token = authHeader.split(" ")[1];

  try {
    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET
    );

    // Sync live role & status so promotions, demotions, and deactivations take effect immediately
    const liveRes = await pool.query(
      `SELECT p.status, r.name AS role
       FROM profiles p
       JOIN roles r ON r.id = p.role_id
       WHERE p.id = $1
       LIMIT 1`,
      [decoded.userId]
    );

    if (liveRes.rows.length === 0 || liveRes.rows[0].status !== "active") {
      return res.status(401).json({
        success: false,
        message: "Account is inactive or no longer exists",
      });
    }

    req.user = {
      ...decoded,
      role: liveRes.rows[0].role,
    };
    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired token",
    });
  }
}

function enforcePasswordChange(req, res, next) {
  if (req.user && req.user.mustChangePassword) {
    return res.status(403).json({
      success: false,
      message: "You must change your password before accessing this resource",
    });
  }
  next();
}

module.exports = {
  authenticate,
  enforcePasswordChange,
};