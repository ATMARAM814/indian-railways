const pool = require("../config/database");
const { getActiveTenure } = require("./tenure.util");

/**
 * Ensures tenure_year & tenure_phase columns exist on operational tables,
 * creates composite indexes, and backfills all existing NULL records to
 * Phase 1 of 2026 (1 Jan 2026 – 30 Jun 2026).
 */
async function ensureTenureColumnsAndBackfill() {
  const tables = [
    "assessments",
    "staff_counseling_status",
    "staff_counseling_history",
    "manual_counseling_schedules",
    "category_history",
    "employee_categories",
  ];

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    for (const table of tables) {
      await client.query(`
        ALTER TABLE ${table}
        ADD COLUMN IF NOT EXISTS tenure_year INT;
      `);
      await client.query(`
        ALTER TABLE ${table}
        ADD COLUMN IF NOT EXISTS tenure_phase SMALLINT;
      `);
      // Backfill all existing NULL records to 2026 Phase 1
      await client.query(`
        UPDATE ${table}
        SET tenure_year = 2026, tenure_phase = 1
        WHERE tenure_year IS NULL OR tenure_phase IS NULL;
      `);
      // Add index for fast tenure-scoped queries
      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_${table}_tenure
        ON ${table} (tenure_year, tenure_phase);
      `);
    }

    await client.query("COMMIT");
    const active = getActiveTenure();
    console.log(
      `[Tenure Migration] Verified tenure columns, indexes & 2026-P1 backfill across ${tables.length} tables. Active tenure: ${active.key}`
    );
    return { tables, active };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { ensureTenureColumnsAndBackfill };
