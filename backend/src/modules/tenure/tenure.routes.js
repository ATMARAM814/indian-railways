const express = require("express");
const pool = require("../../config/database");
const { authenticate } = require("../../middleware/auth.middleware");
const {
  getActiveTenure,
  formatTenureObject,
  isAllowedTenure,
} = require("../../utils/tenure.util");

const router = express.Router();

/**
 * GET /tenure/options
 * Returns the currently active tenure and all allowed (active + past archived) tenures.
 * Current/future unstarted calendar phases are NEVER included.
 */
router.get("/options", authenticate, async (req, res) => {
  try {
    const active = getActiveTenure();
    const dbRes = await pool.query(`
      SELECT DISTINCT tenure_year, tenure_phase
      FROM (
        SELECT tenure_year, tenure_phase FROM assessments WHERE tenure_year IS NOT NULL AND tenure_phase IS NOT NULL
        UNION
        SELECT tenure_year, tenure_phase FROM staff_counseling_status WHERE tenure_year IS NOT NULL AND tenure_phase IS NOT NULL
        UNION
        SELECT tenure_year, tenure_phase FROM manual_counseling_schedules WHERE tenure_year IS NOT NULL AND tenure_phase IS NOT NULL
      ) t
      ORDER BY tenure_year DESC, tenure_phase DESC;
    `);

    const map = new Map();
    map.set(active.key, active);

    for (const row of dbRes.rows) {
      const y = Number(row.tenure_year);
      const p = Number(row.tenure_phase);
      if (isAllowedTenure(y, p)) {
        const isAct = y === active.year && p === active.phase;
        const obj = formatTenureObject(y, p, isAct);
        if (!map.has(obj.key)) {
          map.set(obj.key, obj);
        }
      }
    }

    const options = Array.from(map.values()).sort((a, b) => {
      if (b.year !== a.year) return b.year - a.year;
      return b.phase - a.phase;
    });

    return res.status(200).json({
      success: true,
      data: {
        activeTenure: active,
        options,
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
});

module.exports = router;
