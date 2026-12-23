const rawPool = require("../../config/database");
const { getRequestTenure } = require("../../utils/tenure.util");
const { buildAssessingOfficerSql } = require("../../utils/assessingOfficer.util");

const SQL_KEYWORDS = new Set([
  "WHERE", "ORDER", "GROUP", "HAVING", "LIMIT", "OFFSET", "JOIN",
  "LEFT", "RIGHT", "INNER", "FULL", "CROSS", "ON", "UNION", "INTERSECT",
  "EXCEPT", "SET", "VALUES", "AND", "OR", "FETCH", "FOR"
]);

function scopeTableByTenure(sql, tableName, year, phase) {
  const re = new RegExp(`\\b(FROM|JOIN)\\s+${tableName}\\b(\\s+(?:AS\\s+)?([a-zA-Z_][a-zA-Z0-9_]*))?`, "gi");
  return sql.replace(re, (match, kw, fullAlias, alias) => {
    const sub = `(SELECT * FROM ${tableName} WHERE tenure_year = ${year} AND tenure_phase = ${phase})`;
    if (alias && !SQL_KEYWORDS.has(alias.toUpperCase())) {
      return `${kw} ${sub}${fullAlias}`;
    }
    return `${kw} ${sub} AS ${tableName}${fullAlias || ""}`;
  });
}

const pool = {
  query(text, params) {
    if (typeof text === "string") {
      const t = getRequestTenure();
      const y = Number(t.year);
      const p = Number(t.phase);
      let scoped = scopeTableByTenure(text, "assessments", y, p);
      scoped = scopeTableByTenure(scoped, "category_history", y, p);
      scoped = scopeTableByTenure(scoped, "employee_categories", y, p);
      return rawPool.query(scoped, params);
    }
    return rawPool.query(text, params);
  },
};

// ==========================================
// SCOPE / IDENTIFIER HELPERS
// ==========================================

async function getSmStation(profileId) {
  const query = `
    SELECT ssp.station_id, s.station_name, s.station_code
    FROM staff_station_postings ssp
    JOIN stations s ON s.id = ssp.station_id
    WHERE ssp.profile_id = $1 AND ssp.is_current = true
    LIMIT 1;
  `;
  const result = await pool.query(query, [profileId]);
  return result.rows[0];
}

async function getTiStations(profileId) {
  const query = `
    SELECT station_id
    FROM station_assignments
    WHERE profile_id = $1
      AND assignment_type = 'TI_AREA'
      AND assigned_to IS NULL;
  `;
  const result = await pool.query(query, [profileId]);
  return result.rows.map((row) => row.station_id);
}

async function getAomDivision(profileId) {
  const query = `
    SELECT division_id
    FROM division_assignments
    WHERE profile_id = $1 AND is_current = true
    LIMIT 1;
  `;
  const result = await pool.query(query, [profileId]);
  return result.rows[0] ? result.rows[0].division_id : null;
}

// ==========================================
// PM DASHBOARD QUERIES
// ==========================================

async function getPmSummary(profileId) {
  const query = `
    SELECT 
      (
        SELECT percentage 
        FROM assessments 
        WHERE assessed_user_id = $1 AND status = 'completed'
        ORDER BY created_at DESC 
        LIMIT 1
      ) as latest_score,
      COALESCE(
        (
          SELECT 
            CASE 
              WHEN a.alcoholic_status = 'Alcoholic' OR a.percentage <= 25 THEN 'D'
              WHEN a.mcq_score < 15 OR a.alertness_score < 15 THEN 'C'
              WHEN a.percentage >= 80 THEN 'A'
              WHEN a.percentage >= 50 THEN 'B'
              WHEN a.percentage >= 26 THEN 'C'
              ELSE 'D'
            END
          FROM assessments a
          WHERE a.assessed_user_id = $1 AND a.status = 'completed'
          ORDER BY a.created_at DESC
          LIMIT 1
        ),
        (
          SELECT sc.category_code
          FROM employee_categories ec
          JOIN staff_categories sc ON sc.id = ec.category_id
          WHERE ec.profile_id = $1
          ORDER BY ec.created_at DESC
          LIMIT 1
        )
      ) as current_category,
      (
        SELECT COUNT(*)::int
        FROM assessments
        WHERE assessed_user_id = $1 AND status = 'completed'
      ) as total_assessments,
      (
        SELECT COALESCE(evaluated_at, created_at)
        FROM assessments
        WHERE assessed_user_id = $1 AND status = 'completed'
        ORDER BY created_at DESC
        LIMIT 1
      ) as last_assessment_date,
      (
        SELECT assessment_cycle
        FROM assessments
        WHERE assessed_user_id = $1 AND status != 'cancelled'
        ORDER BY created_at DESC
        LIMIT 1
      ) as latest_assessment_cycle;
  `;
  const result = await pool.query(query, [profileId]);
  return result.rows[0];
}

async function getPmPerformanceTrend(profileId) {
  const query = `
    SELECT 
      percentage,
      COALESCE(evaluated_at, created_at) as "assessmentDate"
    FROM assessments
    WHERE assessed_user_id = $1 AND status = 'completed'
    ORDER BY COALESCE(evaluated_at, created_at) ASC;
  `;
  const result = await pool.query(query, [profileId]);
  return result.rows;
}

async function getPmSectionWisePerformance(profileId) {
  const query = `
    SELECT
      AVG(mcq_score)::numeric(10,2) as mcq_score,
      AVG(alertness_score)::numeric(10,2) as alertness,
      AVG(safety_record_score)::numeric(10,2) as safety_record,
      AVG(leadership_score)::numeric(10,2) as leadership,
      AVG(discipline_score)::numeric(10,2) as discipline,
      AVG(appearance_score)::numeric(10,2) as appearance
    FROM assessments
    WHERE assessed_user_id = $1 AND status = 'completed';
  `;
  const result = await pool.query(query, [profileId]);
  return result.rows[0];
}

async function getPmCategoryHistory(profileId) {
  const query = `
    SELECT date, category, status, percentage, assessment_cycle FROM (
      SELECT
        ec.created_at as date,
        sc.category_code as category,
        'Done'::text as status,
        NULL::numeric as percentage,
        'Category Assignment'::text as assessment_cycle
      FROM employee_categories ec
      JOIN staff_categories sc ON sc.id = ec.category_id
      WHERE ec.profile_id = $1
        AND NOT EXISTS (
          SELECT 1 FROM assessments a_match
          WHERE a_match.assessed_user_id = $1
            AND a_match.status = 'completed'
            AND COALESCE(a_match.evaluated_at, a_match.created_at) >= ec.created_at - INTERVAL '5 seconds'
            AND COALESCE(a_match.evaluated_at, a_match.created_at) <= ec.created_at + INTERVAL '5 seconds'
        )
      UNION ALL
      SELECT
        COALESCE(a.evaluated_at, a.scheduled_date, a.created_at) as date,
        CASE
          WHEN a.status = 'completed' THEN
            CASE
              WHEN a.alcoholic_status = 'Alcoholic' OR a.percentage <= 25 THEN 'D'
              WHEN a.mcq_score < 15 OR a.alertness_score < 15 THEN 'C'
              WHEN a.percentage >= 80 THEN 'A'
              WHEN a.percentage >= 50 THEN 'B'
              WHEN a.percentage >= 26 THEN 'C'
              ELSE 'D'
            END
          ELSE NULL
        END as category,
        CASE
          WHEN a.status = 'completed' AND (a.approval_status = 'approved' OR a.approval_status IS NULL) THEN 'Done'
          WHEN a.status != 'completed' AND a.due_date IS NOT NULL AND a.due_date < NOW() THEN 'Overdue'
          ELSE 'Pending'
        END as status,
        a.percentage,
        a.assessment_cycle
      FROM assessments a
      WHERE a.assessed_user_id = $1
        AND a.status != 'cancelled'
    ) combined
    ORDER BY date DESC;
  `;
  const result = await pool.query(query, [profileId]);
  return result.rows;
}

// ==========================================
// TM DASHBOARD QUERIES
// ==========================================

async function getTmSummary(profileId) {
  const query = `
      SELECT 
        (
          SELECT percentage 
          FROM assessments 
          WHERE assessed_user_id = $1 AND status = 'completed'
          ORDER BY created_at DESC 
          LIMIT 1
        ) as latest_score,
        COALESCE(
          (
            SELECT 
              CASE 
                WHEN a.alcoholic_status = 'Alcoholic' OR a.percentage <= 25 THEN 'D'
                WHEN a.mcq_score < 15 OR a.alertness_score < 15 THEN 'C'
                WHEN a.percentage >= 80 THEN 'A'
                WHEN a.percentage >= 50 THEN 'B'
                WHEN a.percentage >= 26 THEN 'C'
                ELSE 'D'
              END
            FROM assessments a
            WHERE a.assessed_user_id = $1 AND a.status = 'completed'
            ORDER BY a.created_at DESC
            LIMIT 1
          ),
          (
            SELECT sc.category_code
            FROM employee_categories ec
            JOIN staff_categories sc ON sc.id = ec.category_id
            WHERE ec.profile_id = $1
            ORDER BY ec.created_at DESC
            LIMIT 1
          )
        ) as current_category,
        (
          SELECT COUNT(*)::int
          FROM assessments
          WHERE assessed_user_id = $1 AND status = 'completed'
        ) as total_assessments,
        (
          SELECT COALESCE(evaluated_at, created_at)
          FROM assessments
          WHERE assessed_user_id = $1 AND status = 'completed'
          ORDER BY created_at DESC
          LIMIT 1
        ) as last_assessment_date,
        (
          SELECT assessment_cycle
          FROM assessments
          WHERE assessed_user_id = $1 AND status != 'cancelled'
          ORDER BY created_at DESC
          LIMIT 1
        ) as latest_assessment_cycle;
    `;
  const result = await pool.query(query, [profileId]);
  return result.rows[0];
}

async function getTmPerformanceTrend(profileId) {
  const query = `
      SELECT 
        percentage,
        COALESCE(evaluated_at, created_at) as "assessmentDate"
      FROM assessments
      WHERE assessed_user_id = $1 AND status = 'completed'
      ORDER BY COALESCE(evaluated_at, created_at) ASC;
    `;
  const result = await pool.query(query, [profileId]);
  return result.rows;
}

async function getTmSectionWisePerformance(profileId) {
  const query = `
      SELECT
        AVG(mcq_score)::numeric(10,2) as mcq_score,
        AVG(alertness_score)::numeric(10,2) as alertness,
        AVG(safety_record_score)::numeric(10,2) as safety_record,
        AVG(leadership_score)::numeric(10,2) as leadership,
        AVG(discipline_score)::numeric(10,2) as discipline,
        AVG(appearance_score)::numeric(10,2) as appearance
      FROM assessments
      WHERE assessed_user_id = $1 AND status = 'completed';
    `;
  const result = await pool.query(query, [profileId]);
  return result.rows[0];
}

async function getTmCategoryHistory(profileId) {
  return getPmCategoryHistory(profileId);
}

// ==========================================
// SM DASHBOARD QUERIES
// ==========================================

async function getSmSummary(stationId) {
  const query = `
    SELECT
      COUNT(DISTINCT p.id) FILTER (WHERE r.name = 'PM')::int as total_pm,
      COUNT(DISTINCT p.id) FILTER (WHERE eff_cat.category_code = 'A' AND r.name = 'PM')::int as category_a,
      COUNT(DISTINCT p.id) FILTER (WHERE eff_cat.category_code = 'B' AND r.name = 'PM')::int as category_b,
      COUNT(DISTINCT p.id) FILTER (WHERE eff_cat.category_code = 'C' AND r.name = 'PM')::int as category_c,
      COUNT(DISTINCT p.id) FILTER (WHERE eff_cat.category_code = 'D' AND r.name = 'PM')::int as category_d,
      (
        SELECT COUNT(*)::int
        FROM assessments a
        JOIN profiles p_sub ON p_sub.id = a.assessed_user_id
        WHERE a.status = 'completed' AND p_sub.status = 'active'
          AND a.assessed_user_id IN (
            SELECT profile_id FROM staff_station_postings WHERE station_id = $1 AND is_current = true
          )
      ) as completed_assessments,
      (
        SELECT COUNT(*)::int
        FROM assessments a
        JOIN profiles p_sub ON p_sub.id = a.assessed_user_id
        WHERE a.status IN ('created', 'mcq_submitted') AND p_sub.status = 'active'
          AND a.assessed_user_id IN (
            SELECT profile_id FROM staff_station_postings WHERE station_id = $1 AND is_current = true
          )
      ) as pending_assessments,
      COUNT(DISTINCT p.id) FILTER (WHERE eff_cat.category_code = 'D' AND r.name = 'PM')::int as high_risk_staff
    FROM staff_station_postings ssp
    JOIN profiles p ON p.id = ssp.profile_id
    JOIN roles r ON r.id = p.role_id
    LEFT JOIN LATERAL (
      SELECT 
        COALESCE(
          sc_inner.category_code,
          CASE
            WHEN a_inner.alcoholic_status = 'Alcoholic' OR a_inner.percentage <= 25 THEN 'D'
            WHEN a_inner.mcq_score < 15 OR a_inner.alertness_score < 15 THEN 'C'
            WHEN a_inner.percentage >= 80 THEN 'A'
            WHEN a_inner.percentage >= 50 THEN 'B'
            WHEN a_inner.percentage >= 26 THEN 'C'
            WHEN a_inner.percentage IS NOT NULL THEN 'D'
            ELSE NULL
          END
        ) as category_code
      FROM profiles p_inner
      LEFT JOIN LATERAL (
        SELECT category_id FROM employee_categories ec_inner
        WHERE ec_inner.profile_id = p_inner.id
        ORDER BY ec_inner.created_at DESC
        LIMIT 1
      ) ec ON true
      LEFT JOIN staff_categories sc_inner ON sc_inner.id = ec.category_id
      LEFT JOIN LATERAL (
        SELECT percentage, alcoholic_status, mcq_score, alertness_score
        FROM assessments
        WHERE assessed_user_id = p_inner.id AND status = 'completed' AND (approval_status = 'approved' OR approval_status IS NULL)
        ORDER BY created_at DESC
        LIMIT 1
      ) a_inner ON true
      WHERE p_inner.id = p.id
    ) eff_cat ON true
    WHERE ssp.station_id = $1 AND ssp.is_current = true AND p.status = 'active';
  `;
  const result = await pool.query(query, [stationId]);
  return result.rows[0];
}

async function getSmRoleWiseStaff(stationId) {
  const query = `
    SELECT r.name as role, COUNT(DISTINCT p.id)::int as count
    FROM staff_station_postings ssp
    JOIN profiles p ON p.id = ssp.profile_id
    JOIN roles r ON r.id = p.role_id
    WHERE ssp.station_id = $1 AND ssp.is_current = true AND p.status = 'active'
    GROUP BY r.name;
  `;
  const result = await pool.query(query, [stationId]);
  return result.rows;
}

async function getSmCategoryDistribution(stationId) {
  const query = `
    SELECT eff_cat.category_code as category, COUNT(DISTINCT p.id)::int as count
    FROM staff_station_postings ssp
    JOIN profiles p ON p.id = ssp.profile_id
    JOIN roles r ON r.id = p.role_id
    LEFT JOIN LATERAL (
      SELECT 
        COALESCE(
          sc_inner.category_code,
          CASE
            WHEN a_inner.alcoholic_status = 'Alcoholic' OR a_inner.percentage <= 25 THEN 'D'
            WHEN a_inner.mcq_score < 15 OR a_inner.alertness_score < 15 THEN 'C'
            WHEN a_inner.percentage >= 80 THEN 'A'
            WHEN a_inner.percentage >= 50 THEN 'B'
            WHEN a_inner.percentage >= 26 THEN 'C'
            WHEN a_inner.percentage IS NOT NULL THEN 'D'
            ELSE NULL
          END
        ) as category_code
      FROM profiles p_inner
      LEFT JOIN LATERAL (
        SELECT category_id FROM employee_categories ec_inner
        WHERE ec_inner.profile_id = p_inner.id
        ORDER BY ec_inner.created_at DESC
        LIMIT 1
      ) ec ON true
      LEFT JOIN staff_categories sc_inner ON sc_inner.id = ec.category_id
      LEFT JOIN LATERAL (
        SELECT percentage, alcoholic_status, mcq_score, alertness_score
        FROM assessments
        WHERE assessed_user_id = p_inner.id AND status = 'completed' AND (approval_status = 'approved' OR approval_status IS NULL)
        ORDER BY created_at DESC
        LIMIT 1
      ) a_inner ON true
      WHERE p_inner.id = p.id
    ) eff_cat ON true
    WHERE ssp.station_id = $1 AND ssp.is_current = true AND r.name = 'PM' AND eff_cat.category_code IS NOT NULL AND p.status = 'active'
    GROUP BY eff_cat.category_code;
  `;
  const result = await pool.query(query, [stationId]);
  return result.rows;
}

async function getSmStationCategoryDistribution(stationId) {
  const query = `
    SELECT
      s.station_name as "stationName",
      s.station_code as "stationCode",
      COUNT(DISTINCT p.id) FILTER (WHERE eff_cat.category_code = 'A' AND r.name = 'PM')::int as "categoryA",
      COUNT(DISTINCT p.id) FILTER (WHERE eff_cat.category_code = 'B' AND r.name = 'PM')::int as "categoryB",
      COUNT(DISTINCT p.id) FILTER (WHERE eff_cat.category_code = 'C' AND r.name = 'PM')::int as "categoryC",
      COUNT(DISTINCT p.id) FILTER (WHERE eff_cat.category_code = 'D' AND r.name = 'PM')::int as "categoryD"
    FROM staff_station_postings ssp
    JOIN stations s ON s.id = ssp.station_id
    JOIN profiles p ON p.id = ssp.profile_id
    JOIN roles r ON r.id = p.role_id
    LEFT JOIN LATERAL (
      SELECT 
        COALESCE(
          sc_inner.category_code,
          CASE
            WHEN a_inner.alcoholic_status = 'Alcoholic' OR a_inner.percentage <= 25 THEN 'D'
            WHEN a_inner.mcq_score < 15 OR a_inner.alertness_score < 15 THEN 'C'
            WHEN a_inner.percentage >= 80 THEN 'A'
            WHEN a_inner.percentage >= 50 THEN 'B'
            WHEN a_inner.percentage >= 26 THEN 'C'
            WHEN a_inner.percentage IS NOT NULL THEN 'D'
            ELSE NULL
          END
        ) as category_code
      FROM profiles p_inner
      LEFT JOIN LATERAL (
        SELECT category_id FROM employee_categories ec_inner
        WHERE ec_inner.profile_id = p_inner.id
        ORDER BY ec_inner.created_at DESC
        LIMIT 1
      ) ec ON true
      LEFT JOIN staff_categories sc_inner ON sc_inner.id = ec.category_id
      LEFT JOIN LATERAL (
        SELECT percentage, alcoholic_status, mcq_score, alertness_score
        FROM assessments
        WHERE assessed_user_id = p_inner.id AND status = 'completed' AND (approval_status = 'approved' OR approval_status IS NULL)
        ORDER BY created_at DESC
        LIMIT 1
      ) a_inner ON true
      WHERE p_inner.id = p.id
    ) eff_cat ON true
    WHERE ssp.station_id = $1 AND ssp.is_current = true AND p.status = 'active'
    GROUP BY s.station_name, s.station_code;
  `;
  const result = await pool.query(query, [stationId]);
  return result.rows;
}

async function getSmAssessments(stationId) {
  const query = `
    SELECT
      created_at,
      evaluated_at,
      approved_at,
      status,
      approval_status,
      percentage
    FROM assessments
    WHERE assessed_user_id IN (
      SELECT profile_id 
      FROM staff_station_postings 
      WHERE station_id = $1 AND is_current = true
    );
  `;
  const result = await pool.query(query, [stationId]);
  return result.rows;
}

// ==========================================
// TI DASHBOARD QUERIES
// ==========================================

async function getTiSummary(stationIds, profileId) {
  // Return summary counters:
  // totalStations, totalPM, totalSM, totalTM, totalSS, pendingApprovals, completedApprovals, highRiskStaff
  const query = `
    SELECT
      (SELECT COUNT(*)::int FROM stations WHERE id = ANY($1::uuid[])) as total_stations,
      (
        SELECT COUNT(DISTINCT p.id)::int
        FROM staff_station_postings ssp
        JOIN profiles p ON p.id = ssp.profile_id
        JOIN roles r ON r.id = p.role_id
        WHERE ssp.station_id = ANY($1::uuid[]) AND ssp.is_current = true AND r.name = 'PM' AND p.status = 'active'
      ) as total_pm,
      (
        SELECT COUNT(DISTINCT p.id)::int
        FROM staff_station_postings ssp
        JOIN profiles p ON p.id = ssp.profile_id
        JOIN roles r ON r.id = p.role_id
        WHERE ssp.station_id = ANY($1::uuid[]) AND ssp.is_current = true AND r.name = 'SM' AND p.status = 'active'
      ) as total_sm,
      0::int as total_tm,
      (
        SELECT COUNT(DISTINCT p.id)::int
        FROM staff_station_postings ssp
        JOIN profiles p ON p.id = ssp.profile_id
        JOIN roles r ON r.id = p.role_id
        WHERE ssp.station_id = ANY($1::uuid[]) AND ssp.is_current = true AND r.name = 'SS' AND p.status = 'active'
      ) as total_ss,
      (
        SELECT COUNT(*)::int
        FROM assessments a
        JOIN profiles assessed ON assessed.id = a.assessed_user_id
        LEFT JOIN staff_station_postings ssp ON ssp.profile_id = assessed.id AND ssp.is_current = true
        WHERE a.status = 'completed'
          AND a.approval_status = 'pending_approval'
          AND assessed.status = 'active'
          AND (
            a.assessed_role_code IN ('PM', 'Pointsman', 'Shunting Master', 'SHUNTING MASTER', 'SHM')
            AND ssp.station_id = ANY($1::uuid[])
            AND NOT EXISTS (
              SELECT 1 
              FROM staff_station_postings ssp_sms
              JOIN profiles p_sms ON p_sms.id = ssp_sms.profile_id
              JOIN roles r_sms ON r_sms.id = p_sms.role_id
              WHERE ssp_sms.station_id = ssp.station_id 
                AND ssp_sms.is_current = true 
                AND p_sms.status = 'active'
                AND r_sms.name IN ('Station Master Supervisor', 'STATION MASTER SUPERVISOR', 'SMS', 'Station Master Supervisior', 'Station Master Supervisio')
            )
          )
      ) as pending_approvals,
      (
        SELECT COUNT(*)::int
        FROM assessments a
        JOIN profiles assessed ON assessed.id = a.assessed_user_id
        LEFT JOIN staff_station_postings ssp ON ssp.profile_id = assessed.id AND ssp.is_current = true
        WHERE a.approval_status = 'approved'
          AND assessed.status = 'active'
          AND (
            (a.assessed_role_code != 'TM' AND assessed.reporting_officer_id = $2)
            OR
            (
              a.assessed_role_code IN ('PM', 'Shunting Master', 'SHUNTING MASTER', 'SHM')
              AND ssp.station_id = ANY($1::uuid[])
              AND (
                a.approved_by = $2
                OR NOT EXISTS (
                  SELECT 1 
                  FROM staff_station_postings ssp_sms
                  JOIN profiles p_sms ON p_sms.id = ssp_sms.profile_id
                  JOIN roles r_sms ON r_sms.id = p_sms.role_id
                  WHERE ssp_sms.station_id = ssp.station_id 
                    AND ssp_sms.is_current = true 
                    AND p_sms.status = 'active'
                    AND r_sms.name IN ('Station Master Supervisor', 'STATION MASTER SUPERVISOR', 'SMS', 'Station Master Supervisior', 'Station Master Supervisio')
                )
              )
            )
            OR
            (a.approved_by = $2)
          )
      ) as completed_approvals,
      (
        SELECT COUNT(*)::int
        FROM assessments a
        JOIN profiles p ON p.id = a.assessed_user_id
        JOIN roles r ON r.id = p.role_id
        WHERE a.status = 'completed'
          AND p.status = 'active'
          AND r.name NOT IN ('TM', 'AOM', 'SUPER_ADMIN', 'Assistant Operations Manager', 'Super Admin')
          AND a.assessed_user_id IN (
            SELECT ssp.profile_id
            FROM staff_station_postings ssp
            WHERE ssp.station_id = ANY($1::uuid[]) AND ssp.is_current = true
          )
      ) as completed_assessments,
      (
        SELECT COUNT(*)::int
        FROM assessments a
        JOIN profiles p ON p.id = a.assessed_user_id
        JOIN roles r ON r.id = p.role_id
        WHERE a.status IN ('created', 'scheduled', 'mcq_access_sent', 'mcq_pending', 'mcq_submitted', 'evaluation_pending', 'evaluation_submitted')
          AND p.status = 'active'
          AND r.name NOT IN ('TM', 'AOM', 'SUPER_ADMIN', 'Assistant Operations Manager', 'Super Admin')
          AND a.assessed_user_id IN (
            SELECT ssp.profile_id
            FROM staff_station_postings ssp
            WHERE ssp.station_id = ANY($1::uuid[]) AND ssp.is_current = true
          )
      ) as pending_assessments,
      (
        SELECT COUNT(DISTINCT p.id)::int
        FROM staff_station_postings ssp
        JOIN profiles p ON p.id = ssp.profile_id
        LEFT JOIN LATERAL (
          SELECT category_id FROM employee_categories ec_inner
          WHERE ec_inner.profile_id = p.id
          ORDER BY ec_inner.created_at DESC
          LIMIT 1
        ) ec ON true
        LEFT JOIN staff_categories sc ON sc.id = ec.category_id
        WHERE ssp.station_id = ANY($1::uuid[]) AND ssp.is_current = true AND sc.category_code = 'D' AND p.status = 'active'
      ) as high_risk_staff;
  `;
  const result = await pool.query(query, [stationIds, profileId]);
  return result.rows[0];
}

async function getTiStationProgress(stationIds) {
  const query = `
    SELECT
      s.station_name as "stationName",
      s.station_code as "stationCode",
      COUNT(DISTINCT a.id) FILTER (WHERE a.status = 'completed')::int as completed,
      COUNT(DISTINCT a.id) FILTER (WHERE a.status IN ('created', 'mcq_submitted'))::int as pending
    FROM stations s
    LEFT JOIN staff_station_postings ssp ON ssp.station_id = s.id AND ssp.is_current = true
    LEFT JOIN profiles p ON p.id = ssp.profile_id AND p.status = 'active'
    LEFT JOIN assessments a ON a.assessed_user_id = p.id
    WHERE s.id = ANY($1::uuid[])
    GROUP BY s.id, s.station_name, s.station_code
    ORDER BY s.station_code;
  `;
  const result = await pool.query(query, [stationIds]);
  return result.rows;
}

async function getTiStationAvgScore(stationIds) {
  const query = `
    SELECT
      s.station_name as "stationName",
      s.station_code as "stationCode",
      AVG(a.percentage)::numeric(10,2) as "averageScore"
    FROM stations s
    LEFT JOIN staff_station_postings ssp ON ssp.station_id = s.id AND ssp.is_current = true
    LEFT JOIN profiles p ON p.id = ssp.profile_id AND p.status = 'active'
    LEFT JOIN assessments a ON a.assessed_user_id = p.id AND a.status = 'completed'
    WHERE s.id = ANY($1::uuid[])
    GROUP BY s.id, s.station_name, s.station_code
    ORDER BY s.station_code;
  `;
  const result = await pool.query(query, [stationIds]);
  return result.rows;
}

async function getTiRoleDistribution(stationIds) {
  const query = `
    SELECT r.name as role, COUNT(DISTINCT p.id)::int as count
    FROM staff_station_postings ssp
    JOIN profiles p ON p.id = ssp.profile_id
    JOIN roles r ON r.id = p.role_id
    WHERE ssp.station_id = ANY($1::uuid[]) AND ssp.is_current = true AND r.name NOT IN ('TM', 'AOM', 'SUPER_ADMIN', 'Assistant Operations Manager', 'Super Admin') AND p.status = 'active'
    GROUP BY r.name;
  `;
  const result = await pool.query(query, [stationIds]);
  return result.rows;
}

async function getTiCategoryDistribution(stationIds) {
  const query = `
    SELECT sc.category_code as category, COUNT(DISTINCT p.id)::int as count
    FROM staff_station_postings ssp
    JOIN profiles p ON p.id = ssp.profile_id
    JOIN roles r ON r.id = p.role_id
    LEFT JOIN LATERAL (
      SELECT category_id FROM employee_categories ec_inner
      WHERE ec_inner.profile_id = p.id
      ORDER BY ec_inner.created_at DESC
      LIMIT 1
    ) ec ON true
    LEFT JOIN staff_categories sc ON sc.id = ec.category_id
    WHERE ssp.station_id = ANY($1::uuid[]) AND ssp.is_current = true AND sc.category_code IS NOT NULL AND r.name != 'TM' AND p.status = 'active'
    GROUP BY sc.category_code;
  `;
  const result = await pool.query(query, [stationIds]);
  return result.rows;
}

async function getTiAssessments(stationIds) {
  const query = `
    SELECT
      assessed_user_id,
      created_at,
      evaluated_at,
      approved_at,
      rejected_at,
      modified_at,
      status,
      approval_status,
      percentage
    FROM assessments
    WHERE assessed_user_id IN (
      SELECT ssp.profile_id 
      FROM staff_station_postings ssp
      JOIN profiles p ON p.id = ssp.profile_id
      JOIN roles r ON r.id = p.role_id
      WHERE ssp.station_id = ANY($1::uuid[]) AND ssp.is_current = true AND r.name != 'TM' AND p.status = 'active'
    );
  `;
  const result = await pool.query(query, [stationIds]);
  return result.rows;
}

async function getTiStationCategoryDistribution(stationIds) {
  const query = `
    SELECT
      s.station_name as "stationName",
      s.station_code as "stationCode",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'A')::int as "categoryA",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'B')::int as "categoryB",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'C')::int as "categoryC",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'D')::int as "categoryD"
    FROM stations s
    LEFT JOIN staff_station_postings ssp ON ssp.station_id = s.id AND ssp.is_current = true
    LEFT JOIN profiles p ON p.id = ssp.profile_id AND p.status = 'active'
    LEFT JOIN LATERAL (
      SELECT category_id FROM employee_categories ec_inner
      WHERE ec_inner.profile_id = p.id
      ORDER BY ec_inner.created_at DESC
      LIMIT 1
    ) ec ON true
    LEFT JOIN staff_categories sc ON sc.id = ec.category_id
    WHERE s.id = ANY($1::uuid[])
    GROUP BY s.id, s.station_name, s.station_code
    ORDER BY s.station_code;
  `;
  const result = await pool.query(query, [stationIds]);
  return result.rows;
}

// ==========================================
// AOM DASHBOARD QUERIES
// ==========================================

async function getAomSummary(divisionId) {
  // Returns summary counters:
  // totalStations, pendingApprovals, averageDivisionScore, highRiskStaff
  const query = `
    SELECT
      (SELECT COUNT(*)::int FROM stations WHERE division_id = $1) as total_stations,
      (
        SELECT COUNT(*)::int
        FROM assessments a
        JOIN profiles p_sub ON p_sub.id = a.assessed_user_id
        WHERE (a.status = 'completed' OR a.status = 'evaluated')
          AND a.approval_status = 'pending_approval'
          AND p_sub.status = 'active'
          AND a.assessed_role_code IN ('SM', 'TM', 'TI', 'Station Master Supervisor', 'STATION MASTER SUPERVISOR', 'SMS', 'Cabin Master', 'CABIN MASTER', 'SS', 'Station Master Incharge', 'STATION MASTER INCHARGE', 'Station Superintendent')
          AND (
            a.assessed_role_code = 'TM'
            OR a.assessed_user_id IN (
              SELECT ssp.profile_id
              FROM staff_station_postings ssp
              JOIN stations s ON s.id = ssp.station_id
              WHERE s.division_id = $1 AND ssp.is_current = true
            )
          )
      ) as pending_approvals,
      (
        SELECT COALESCE(AVG(a.percentage)::numeric(10,2), 0)
        FROM assessments a
        JOIN profiles p_sub ON p_sub.id = a.assessed_user_id
        WHERE a.status = 'completed'
          AND p_sub.status = 'active'
          AND COALESCE(a.evaluated_at, a.created_at) >= CASE 
            WHEN EXTRACT(MONTH FROM CURRENT_DATE) <= 6 
            THEN make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 1, 1)::timestamp
            ELSE make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 7, 1)::timestamp
          END
          AND COALESCE(a.evaluated_at, a.created_at) <= CASE 
            WHEN EXTRACT(MONTH FROM CURRENT_DATE) <= 6 
            THEN (make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 6, 30) + time '23:59:59')::timestamp
            ELSE (make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 12, 31) + time '23:59:59')::timestamp
          END
          AND a.assessed_user_id IN (
            SELECT ssp.profile_id
            FROM staff_station_postings ssp
            JOIN stations s ON s.id = ssp.station_id
            WHERE s.division_id = $1 AND ssp.is_current = true
          )
      ) as average_division_score,
      (
        SELECT COUNT(*)::int
        FROM assessments a
        JOIN profiles p ON p.id = a.assessed_user_id
        JOIN roles r ON r.id = p.role_id
        WHERE a.status = 'completed'
          AND p.status = 'active'
          AND r.name NOT IN ('AOM', 'SUPER_ADMIN', 'Assistant Operations Manager', 'Super Admin')
          AND a.assessed_user_id IN (
            SELECT ssp.profile_id
            FROM staff_station_postings ssp
            JOIN stations s ON s.id = ssp.station_id
            WHERE s.division_id = $1 AND ssp.is_current = true
          )
      ) as completed_assessments,
      (
        SELECT COUNT(*)::int
        FROM assessments a
        JOIN profiles p ON p.id = a.assessed_user_id
        JOIN roles r ON r.id = p.role_id
        WHERE a.status IN ('created', 'scheduled', 'mcq_access_sent', 'mcq_pending', 'mcq_submitted', 'evaluation_pending', 'evaluation_submitted')
          AND p.status = 'active'
          AND r.name NOT IN ('AOM', 'SUPER_ADMIN', 'Assistant Operations Manager', 'Super Admin')
          AND a.assessed_user_id IN (
            SELECT ssp.profile_id
            FROM staff_station_postings ssp
            JOIN stations s ON s.id = ssp.station_id
            WHERE s.division_id = $1 AND ssp.is_current = true
          )
      ) as pending_assessments,
      (
        SELECT COUNT(DISTINCT p.id)::int
        FROM staff_station_postings ssp
        JOIN stations s ON s.id = ssp.station_id
        JOIN profiles p ON p.id = ssp.profile_id
        LEFT JOIN LATERAL (
          SELECT category_id FROM employee_categories ec_inner
          WHERE ec_inner.profile_id = p.id
          ORDER BY ec_inner.created_at DESC
          LIMIT 1
        ) ec ON true
        LEFT JOIN staff_categories sc ON sc.id = ec.category_id
        WHERE s.division_id = $1 AND ssp.is_current = true AND sc.category_code = 'D' AND p.status = 'active'
      ) as high_risk_staff;
  `;
  const result = await pool.query(query, [divisionId]);
  return result.rows[0];
}

async function getAomStationProgress(divisionId) {
  const query = `
    SELECT
      s.station_name as "stationName",
      s.station_code as "stationCode",
      COUNT(DISTINCT a.id) FILTER (WHERE a.status = 'completed')::int as completed,
      COUNT(DISTINCT a.id) FILTER (WHERE a.status IN ('created', 'mcq_submitted'))::int as pending
    FROM stations s
    LEFT JOIN staff_station_postings ssp ON ssp.station_id = s.id AND ssp.is_current = true
    LEFT JOIN profiles p ON p.id = ssp.profile_id AND p.status = 'active'
    LEFT JOIN assessments a ON a.assessed_user_id = p.id
    WHERE s.division_id = $1
    GROUP BY s.id, s.station_name, s.station_code
    ORDER BY s.station_code;
  `;
  const result = await pool.query(query, [divisionId]);
  return result.rows;
}

async function getAomStationAvgScore(divisionId) {
  const query = `
    SELECT
      s.station_name as "stationName",
      s.station_code as "stationCode",
      AVG(a.percentage)::numeric(10,2) as "averageScore"
    FROM stations s
    LEFT JOIN staff_station_postings ssp ON ssp.station_id = s.id AND ssp.is_current = true
    LEFT JOIN profiles p ON p.id = ssp.profile_id AND p.status = 'active'
    LEFT JOIN assessments a ON a.assessed_user_id = p.id AND a.status = 'completed'
    WHERE s.division_id = $1
    GROUP BY s.id, s.station_name, s.station_code
    ORDER BY s.station_code;
  `;
  const result = await pool.query(query, [divisionId]);
  return result.rows;
}

async function getAomRoleDistribution(divisionId) {
  const query = `
    SELECT r.name as role, COUNT(DISTINCT p.id)::int as count
    FROM staff_station_postings ssp
    JOIN stations s ON s.id = ssp.station_id
    JOIN profiles p ON p.id = ssp.profile_id
    JOIN roles r ON r.id = p.role_id
    WHERE s.division_id = $1 AND ssp.is_current = true AND p.status = 'active' AND r.name NOT IN ('AOM', 'SUPER_ADMIN', 'Assistant Operations Manager', 'Super Admin')
    GROUP BY r.name;
  `;
  const result = await pool.query(query, [divisionId]);
  return result.rows;
}

async function getAomCategoryDistribution(divisionId) {
  const query = `
    SELECT sc.category_code as category, COUNT(DISTINCT p.id)::int as count
    FROM staff_station_postings ssp
    JOIN stations s ON s.id = ssp.station_id
    JOIN profiles p ON p.id = ssp.profile_id
    JOIN roles r ON r.id = p.role_id
    LEFT JOIN LATERAL (
      SELECT category_id FROM employee_categories ec_inner
      WHERE ec_inner.profile_id = p.id
      ORDER BY ec_inner.created_at DESC
      LIMIT 1
    ) ec ON true
    LEFT JOIN staff_categories sc ON sc.id = ec.category_id
    WHERE s.division_id = $1 AND ssp.is_current = true AND sc.category_code IS NOT NULL AND p.status = 'active' AND r.name NOT IN ('AOM', 'SUPER_ADMIN')
    GROUP BY sc.category_code;
  `;
  const result = await pool.query(query, [divisionId]);
  return result.rows;
}

async function getAomTiPerformance(divisionId) {
  const query = `
    SELECT
      p.full_name as "tiName",
      COALESCE(AVG(a.percentage)::numeric(10,2), 0) as "averageScore"
    FROM station_assignments sa
    JOIN profiles p ON p.id = sa.profile_id
    JOIN stations s ON s.id = sa.station_id
    LEFT JOIN staff_station_postings ssp ON ssp.station_id = s.id AND ssp.is_current = true
    LEFT JOIN profiles p_staff ON p_staff.id = ssp.profile_id AND p_staff.status = 'active'
    LEFT JOIN assessments a ON a.assessed_user_id = p_staff.id AND a.status = 'completed'
    WHERE s.division_id = $1
      AND sa.assignment_type = 'TI_AREA'
      AND sa.assigned_to IS NULL
      AND p.status = 'active'
    GROUP BY sa.profile_id, p.full_name;
  `;
  const result = await pool.query(query, [divisionId]);
  return result.rows;
}

async function getAomStationCategoryDistribution(divisionId) {
  const query = `
    SELECT
      s.station_name as "stationName",
      s.station_code as "stationCode",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'A')::int as "categoryA",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'B')::int as "categoryB",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'C')::int as "categoryC",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'D')::int as "categoryD"
    FROM stations s
    LEFT JOIN staff_station_postings ssp ON ssp.station_id = s.id AND ssp.is_current = true
    LEFT JOIN profiles p ON p.id = ssp.profile_id AND p.status = 'active'
    LEFT JOIN LATERAL (
      SELECT category_id FROM employee_categories ec_inner
      WHERE ec_inner.profile_id = p.id
      ORDER BY ec_inner.created_at DESC
      LIMIT 1
    ) ec ON true
    LEFT JOIN staff_categories sc ON sc.id = ec.category_id
    WHERE s.division_id = $1
    GROUP BY s.id, s.station_name, s.station_code
    ORDER BY s.station_code;
  `;
  const result = await pool.query(query, [divisionId]);
  return result.rows;
}

async function getAomAssessments(divisionId) {
  const query = `
    SELECT
      a.created_at,
      a.evaluated_at,
      a.approved_at,
      a.rejected_at,
      a.modified_at,
      a.status,
      a.approval_status,
      a.percentage
    FROM assessments a
    WHERE a.assessed_user_id IN (
      SELECT ssp.profile_id
      FROM staff_station_postings ssp
      JOIN stations s ON s.id = ssp.station_id
      WHERE s.division_id = $1 AND ssp.is_current = true
    );
  `;
  const result = await pool.query(query, [divisionId]);
  return result.rows;
}

// ==========================================
// SUPER ADMIN DASHBOARD QUERIES
// ==========================================

async function getSuperAdminSummary() {
  const query = `
    SELECT
      (SELECT COUNT(*)::int FROM divisions) as total_divisions,
      (SELECT COUNT(*)::int FROM stations) as total_stations,
      (
        SELECT COUNT(*)::int
        FROM assessments a
        JOIN profiles p ON p.id = a.assessed_user_id
        JOIN roles r ON r.id = p.role_id
        WHERE a.status = 'completed' AND p.status = 'active' AND r.name NOT IN ('AOM', 'SUPER_ADMIN', 'Assistant Operations Manager', 'Super Admin')
      ) as total_assessments,
      (
        SELECT COUNT(*)::int
        FROM assessments a
        JOIN profiles p ON p.id = a.assessed_user_id
        JOIN roles r ON r.id = p.role_id
        WHERE a.status IN ('created', 'scheduled', 'mcq_access_sent', 'mcq_pending', 'mcq_submitted', 'evaluation_pending', 'evaluation_submitted')
          AND p.status = 'active'
          AND r.name NOT IN ('AOM', 'SUPER_ADMIN', 'Assistant Operations Manager', 'Super Admin')
      ) as pending_assessments,
      (
        SELECT COUNT(*)::int
        FROM assessments a
        JOIN profiles p ON p.id = a.assessed_user_id
        JOIN roles r ON r.id = p.role_id
        WHERE (a.status = 'completed' OR a.status = 'evaluated') AND a.approval_status = 'pending_approval' AND p.status = 'active' AND r.name NOT IN ('AOM', 'SUPER_ADMIN', 'Assistant Operations Manager', 'Super Admin')
      ) as pending_approvals,
      (
        SELECT COUNT(DISTINCT p.id)::int
        FROM staff_station_postings ssp
        JOIN profiles p ON p.id = ssp.profile_id
        JOIN roles r ON r.id = p.role_id
        LEFT JOIN LATERAL (
          SELECT category_id FROM employee_categories ec_inner
          WHERE ec_inner.profile_id = p.id
          ORDER BY ec_inner.created_at DESC
          LIMIT 1
        ) ec ON true
        LEFT JOIN staff_categories sc ON sc.id = ec.category_id
        WHERE ssp.is_current = true AND sc.category_code = 'D' AND p.status = 'active' AND r.name NOT IN ('AOM', 'SUPER_ADMIN')
      ) as high_risk_staff;
  `;
  const result = await pool.query(query);
  return result.rows[0];
}

async function getSuperAdminStationProgress() {
  const query = `
    SELECT
      s.station_name as "stationName",
      s.station_code as "stationCode",
      COUNT(DISTINCT a.id) FILTER (WHERE a.status = 'completed')::int as completed,
      COUNT(DISTINCT a.id) FILTER (WHERE a.status IN ('created', 'mcq_submitted'))::int as pending
    FROM stations s
    LEFT JOIN staff_station_postings ssp ON ssp.station_id = s.id AND ssp.is_current = true
    LEFT JOIN profiles p ON p.id = ssp.profile_id AND p.status = 'active'
    LEFT JOIN assessments a ON a.assessed_user_id = p.id
    GROUP BY s.id, s.station_name, s.station_code
    ORDER BY s.station_code;
  `;
  const result = await pool.query(query);
  return result.rows;
}

async function getSuperAdminStationAvgScore() {
  const query = `
    SELECT
      s.station_name as "stationName",
      s.station_code as "stationCode",
      COALESCE(AVG(a.percentage)::numeric(10,2), 0) as "averageScore"
    FROM stations s
    LEFT JOIN staff_station_postings ssp ON ssp.station_id = s.id AND ssp.is_current = true
    LEFT JOIN profiles p ON p.id = ssp.profile_id AND p.status = 'active'
    LEFT JOIN assessments a ON a.assessed_user_id = p.id AND a.status = 'completed'
      AND COALESCE(a.evaluated_at, a.created_at) >= CASE 
        WHEN EXTRACT(MONTH FROM CURRENT_DATE) <= 6 
        THEN make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 1, 1)::timestamp
        ELSE make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 7, 1)::timestamp
      END
      AND COALESCE(a.evaluated_at, a.created_at) <= CASE 
        WHEN EXTRACT(MONTH FROM CURRENT_DATE) <= 6 
        THEN (make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 6, 30) + time '23:59:59')::timestamp
        ELSE (make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 12, 31) + time '23:59:59')::timestamp
      END
    GROUP BY s.id, s.station_name, s.station_code
    ORDER BY s.station_code;
  `;
  const result = await pool.query(query);
  return result.rows;
}

async function getSuperAdminRoleDistribution() {
  const query = `
    SELECT r.name as role, COUNT(p.id)::int as count
    FROM profiles p
    JOIN roles r ON r.id = p.role_id
    WHERE p.status = 'active' AND r.name IN ('PM', 'SM', 'TM', 'SS', 'TI', 'Station Master Supervisor', 'STATION MASTER SUPERVISOR', 'SMS', 'Station Master Supervisior', 'Station Master Supervisio', 'Cabin Master', 'CABIN MASTER', 'Shunting Master', 'SHUNTING MASTER', 'SHM', 'AOM', 'SUPER_ADMIN')
    GROUP BY r.name;
  `;
  const result = await pool.query(query);
  return result.rows;
}

async function getSuperAdminCategoryDistribution() {
  const query = `
    SELECT sc.category_code as category, COUNT(DISTINCT p.id)::int as count
    FROM staff_station_postings ssp
    JOIN profiles p ON p.id = ssp.profile_id
    JOIN roles r ON r.id = p.role_id
    LEFT JOIN LATERAL (
      SELECT category_id FROM employee_categories ec_inner
      WHERE ec_inner.profile_id = p.id
      ORDER BY ec_inner.created_at DESC
      LIMIT 1
    ) ec ON true
    LEFT JOIN staff_categories sc ON sc.id = ec.category_id
    WHERE ssp.is_current = true AND sc.category_code IS NOT NULL AND p.status = 'active' AND r.name NOT IN ('AOM', 'SUPER_ADMIN')
    GROUP BY sc.category_code;
  `;
  const result = await pool.query(query);
  return result.rows;
}

async function getSuperAdminTiPerformance() {
  const query = `
    SELECT
      p.full_name as "tiName",
      COALESCE(AVG(a.percentage)::numeric(10,2), 0) as "averageScore"
    FROM station_assignments sa
    JOIN profiles p ON p.id = sa.profile_id
    JOIN stations s ON s.id = sa.station_id
    LEFT JOIN staff_station_postings ssp ON ssp.station_id = s.id AND ssp.is_current = true
    LEFT JOIN profiles p_staff ON p_staff.id = ssp.profile_id AND p_staff.status = 'active'
    LEFT JOIN assessments a ON a.assessed_user_id = p_staff.id AND a.status = 'completed'
    WHERE sa.assignment_type = 'TI_AREA'
      AND sa.assigned_to IS NULL
      AND p.status = 'active'
    GROUP BY sa.profile_id, p.full_name;
  `;
  const result = await pool.query(query);
  return result.rows;
}

async function getSuperAdminStationCategoryDistribution() {
  const query = `
    SELECT
      s.station_name as "stationName",
      s.station_code as "stationCode",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'A')::int as "categoryA",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'B')::int as "categoryB",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'C')::int as "categoryC",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'D')::int as "categoryD"
    FROM stations s
    LEFT JOIN staff_station_postings ssp ON ssp.station_id = s.id AND ssp.is_current = true
    LEFT JOIN profiles p ON p.id = ssp.profile_id AND p.status = 'active'
    LEFT JOIN LATERAL (
      SELECT category_id FROM employee_categories ec_inner
      WHERE ec_inner.profile_id = p.id
      ORDER BY ec_inner.created_at DESC
      LIMIT 1
    ) ec ON true
    LEFT JOIN staff_categories sc ON sc.id = ec.category_id
    GROUP BY s.id, s.station_name, s.station_code
    ORDER BY s.station_code;
  `;
  const result = await pool.query(query);
  return result.rows;
}

async function getSuperAdminAssessments() {
  const query = `
    SELECT
      created_at,
      evaluated_at,
      approved_at,
      rejected_at,
      modified_at,
      status,
      approval_status,
      percentage
    FROM assessments;
  `;
  const result = await pool.query(query);
  return result.rows;
}

async function getStationStaff(stationId, profileId = null) {
  const query = `
    SELECT 
      p.id, 
      p.full_name as "fullName", 
      p.hrms_id as "hrmsId", 
      p.phone, 
      p.email,
      p.employee_id as "employeeId",
      p.designation,
      p.status,
      p.reporting_officer_id as "reportingOfficerId",
      r.name as "role",
      s.station_name as "stationName",
      s.station_code as "stationCode",
      d.name as "divisionName",
      d.zone as "zoneName",
      (${buildAssessingOfficerSql('p', 'r', 's', 'd')}) as "reportingOfficer",
      (${buildAssessingOfficerSql('p', 'r', 's', 'd')}) as "assessingOfficer",
      COALESCE(
        (
          SELECT sc.category_code
          FROM employee_categories ec
          JOIN staff_categories sc ON sc.id = ec.category_id
          WHERE ec.profile_id = p.id
          ORDER BY ec.created_at DESC
          LIMIT 1
        ),
        (
          SELECT 
            CASE
              WHEN a.alcoholic_status = 'Alcoholic' OR a.percentage <= 25 THEN 'D'
              WHEN a.mcq_score < 15 OR a.alertness_score < 15 THEN 'C'
              WHEN a.percentage >= 80 THEN 'A'
              WHEN a.percentage >= 50 THEN 'B'
              WHEN a.percentage >= 26 THEN 'C'
              WHEN a.percentage IS NOT NULL THEN 'D'
              ELSE NULL
            END
          FROM assessments a
          WHERE a.assessed_user_id = p.id 
            AND a.status = 'completed'
            AND (a.approval_status = 'approved' OR a.approval_status IS NULL)
          ORDER BY a.created_at DESC
          LIMIT 1
        )
      ) as "category",
      (
        SELECT a.percentage
        FROM assessments a
        WHERE a.assessed_user_id = p.id AND a.status = 'completed'
        ORDER BY a.created_at DESC
        LIMIT 1
      ) as "latestScore",
      (
        SELECT a.total_score
        FROM assessments a
        WHERE a.assessed_user_id = p.id AND a.status = 'completed'
        ORDER BY a.created_at DESC
        LIMIT 1
      ) as "totalScore",
      (
        SELECT a.approval_status
        FROM assessments a
        WHERE a.assessed_user_id = p.id AND a.status = 'completed'
        ORDER BY a.created_at DESC
        LIMIT 1
      ) as "approvalStatus",
      (
        SELECT a.status
        FROM assessments a
        WHERE a.assessed_user_id = p.id
        ORDER BY a.created_at DESC
        LIMIT 1
      ) as "latestAssessmentStatus",
      (
        SELECT a.evaluated_at
        FROM assessments a
        WHERE a.assessed_user_id = p.id AND a.status = 'completed'
        ORDER BY a.created_at DESC
        LIMIT 1
      ) as "evaluatedAt"
    FROM staff_station_postings ssp
    JOIN profiles p ON p.id = ssp.profile_id
    JOIN roles r ON r.id = p.role_id
    JOIN stations s ON s.id = ssp.station_id
    LEFT JOIN divisions d ON d.id = s.division_id
    WHERE ssp.is_current = true
      AND p.status = 'active'
      AND (ssp.station_id = $1::uuid OR ($2::uuid IS NOT NULL AND p.reporting_officer_id = $2::uuid))
      AND ($2::uuid != '75524970-3891-4321-9e96-2c0002d601a3'::uuid OR r.name != 'TM')
    ORDER BY p.full_name;
  `;
  const result = await pool.query(query, [stationId, profileId]);
  return result.rows;
}



async function getSuperAdminWorkforceActivity(filters) {
  const { fromDate, toDate, roleCode, actionType, stationId, stationName, category, search, page = 1, limit = 10 } = filters;

  let query = `
    FROM audit_logs al
    JOIN profiles p ON p.id = al.entity_id
    JOIN roles r ON r.id = p.role_id
    LEFT JOIN staff_station_postings ssp ON ssp.profile_id = p.id AND ssp.is_current = true
    LEFT JOIN stations s ON s.id = ssp.station_id
    LEFT JOIN LATERAL (
      SELECT category_id FROM employee_categories ec_inner
      WHERE ec_inner.profile_id = p.id
      ORDER BY ec_inner.created_at DESC
      LIMIT 1
    ) ec ON true
    LEFT JOIN staff_categories sc ON sc.id = ec.category_id
    LEFT JOIN profiles perf ON perf.id = al.performed_by
    WHERE al.action_type IN ('USER_CREATED', 'EMPLOYEE_TRANSFERRED', 'USER_DEACTIVATED', 'USER_ACTIVATED')
  `;

  const params = [];
  let paramCount = 0;

  if (fromDate) {
    paramCount++;
    query += ` AND al.created_at >= $${paramCount}`;
    params.push(fromDate);
  }
  if (toDate) {
    paramCount++;
    query += ` AND al.created_at <= $${paramCount}`;
    params.push(toDate);
  }
  if (roleCode) {
    paramCount++;
    query += ` AND r.name = $${paramCount}`;
    params.push(roleCode);
  }
  if (actionType) {
    paramCount++;
    let matchedAction = actionType;
    if (actionType === 'Created') matchedAction = 'USER_CREATED';
    else if (actionType === 'Transferred') matchedAction = 'EMPLOYEE_TRANSFERRED';
    else if (actionType === 'Deactivated') matchedAction = 'USER_DEACTIVATED';
    else if (actionType === 'Reactivated') matchedAction = 'USER_ACTIVATED';
    query += ` AND al.action_type = $${paramCount}`;
    params.push(matchedAction);
  }
  if (stationId) {
    paramCount++;
    query += ` AND (ssp.station_id = $${paramCount} OR (al.old_data->>'stationId') = $${paramCount} OR (al.new_data->>'stationId') = $${paramCount})`;
    params.push(stationId);
  }
  if (stationName) {
    paramCount++;
    query += ` AND (s.station_name ILIKE $${paramCount} OR s.station_code ILIKE $${paramCount})`;
    params.push(`%${stationName}%`);
  }
  if (category) {
    paramCount++;
    query += ` AND sc.category_code = $${paramCount}`;
    params.push(category);
  }
  if (search) {
    paramCount++;
    query += ` AND (p.full_name ILIKE $${paramCount} OR p.hrms_id ILIKE $${paramCount} OR perf.full_name ILIKE $${paramCount} OR perf.hrms_id ILIKE $${paramCount})`;
    params.push(`%${search}%`);
  }

  const countQuery = `SELECT COUNT(*)::int as total ` + query;
  const countRes = await pool.query(countQuery, params);
  const total = countRes.rows[0]?.total || 0;

  let selectQuery = `
    SELECT 
      al.id,
      al.created_at as "date",
      al.action_type as "actionType",
      p.full_name as "employeeName",
      p.hrms_id as "hrmsId",
      r.name as "role",
      perf.hrms_id as "performedBy",
      (al.old_data->>'stationId') as "fromStationId",
      (al.new_data->>'stationId') as "toStationId",
      s.station_name as "currentStationName"
  ` + query;

  selectQuery += ` ORDER BY al.created_at DESC LIMIT $${paramCount + 1} OFFSET $${paramCount + 2}`;
  const offset = (page - 1) * limit;
  const recordsRes = await pool.query(selectQuery, [...params, limit, offset]);

  const records = [];
  for (const row of recordsRes.rows) {
    let fromStation = '--';
    let toStation = '--';
    if (row.actionType === 'EMPLOYEE_TRANSFERRED') {
      if (row.fromStationId) {
        const sRes = await pool.query('SELECT station_name FROM stations WHERE id = $1', [row.fromStationId]);
        fromStation = sRes.rows[0]?.station_name || '--';
      }
      if (row.toStationId) {
        const sRes = await pool.query('SELECT station_name FROM stations WHERE id = $1', [row.toStationId]);
        toStation = sRes.rows[0]?.station_name || '--';
      }
    }

    let readableAction = row.actionType;
    if (row.actionType === 'USER_CREATED') readableAction = 'Created';
    else if (row.actionType === 'EMPLOYEE_TRANSFERRED') readableAction = 'Transferred';
    else if (row.actionType === 'USER_DEACTIVATED') readableAction = 'Deactivated';
    else if (row.actionType === 'USER_ACTIVATED') readableAction = 'Reactivated';

    records.push({
      id: row.id,
      date: row.date,
      employeeName: row.employeeName,
      hrmsId: row.hrmsId,
      role: row.role,
      actionType: readableAction,
      fromStation,
      toStation,
      performedBy: row.performedBy || 'System'
    });
  }

  const monthlyQuery = `
    SELECT 
      TO_CHAR(al.created_at, 'YYYY-MM') as month_key,
      COUNT(*) FILTER (WHERE al.action_type = 'USER_CREATED')::int as created_count,
      COUNT(*) FILTER (WHERE al.action_type = 'EMPLOYEE_TRANSFERRED')::int as transferred_count,
      COUNT(*) FILTER (WHERE al.action_type = 'USER_DEACTIVATED')::int as deactivated_count,
      COUNT(*) FILTER (WHERE al.action_type = 'USER_ACTIVATED')::int as reactivated_count
    ` + query + `
    GROUP BY month_key
    ORDER BY month_key ASC
  `;
  const monthlyRes = await pool.query(monthlyQuery, params);
  const monthlyCounts = monthlyRes.rows.map(row => {
    const parts = row.month_key.split('-');
    const year = parts[0];
    const monthIndex = parseInt(parts[1], 10) - 1;
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const monthName = `${months[monthIndex]} ${year}`;

    return {
      month: monthName,
      created: row.created_count,
      transferred: row.transferred_count,
      deactivated: row.deactivated_count,
      reactivated: row.reactivated_count
    };
  });

  const kpiQuery = `
    SELECT
      COUNT(*) FILTER (WHERE al.action_type = 'USER_CREATED')::int as created_total,
      COUNT(*) FILTER (WHERE al.action_type = 'EMPLOYEE_TRANSFERRED')::int as transferred_total,
      COUNT(*) FILTER (WHERE al.action_type = 'USER_DEACTIVATED')::int as deactivated_total,
      COUNT(*) FILTER (WHERE al.action_type = 'USER_ACTIVATED')::int as reactivated_total
  ` + query;
  const kpiRes = await pool.query(kpiQuery, params);
  const kpis = {
    createdUsers: kpiRes.rows[0]?.created_total || 0,
    transfers: kpiRes.rows[0]?.transferred_total || 0,
    deactivations: kpiRes.rows[0]?.deactivated_total || 0,
    reactivations: kpiRes.rows[0]?.reactivated_total || 0
  };

  return { records, total, monthlyCounts, kpis };
}

function formatDateDdMmmYyyy(dateVal) {
  if (!dateVal) return "--";
  let d = new Date(dateVal);
  if (isNaN(d.getTime())) return "--";
  if (typeof dateVal === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateVal)) {
    const parts = dateVal.split('T')[0].split('-');
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);
    d = new Date(year, month, day);
  }
  const dayStr = String(d.getDate()).padStart(2, "0");
  const months = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
  ];
  const monthStr = months[d.getMonth()];
  const yearStr = d.getFullYear();
  return `${dayStr}-${monthStr}-${yearStr}`;
}

async function getSuperAdminHighRiskStaff(filters) {
  const { fromDate, toDate, stationId, stationName, roleCode, category, riskLevel, search, page = 1, limit = 10, userId, role } = filters;

  let aomDivisionId = null;
  let tiStationIds = null;
  if (role === 'AOM' && userId) {
    aomDivisionId = await getAomDivision(userId);
    if (!aomDivisionId) {
      return {
        records: [],
        total: 0,
        stationCounts: [],
        kpis: {
          totalHighRiskStaff: 0,
          highRiskStations: 0,
          highestRiskStation: '--',
          averageDivisionRisk: 'LOW'
        }
      };
    }
  } else if (role === 'TI' && userId) {
    tiStationIds = await getTiStations(userId);
    if (!tiStationIds || tiStationIds.length === 0) {
      return {
        records: [],
        total: 0,
        stationCounts: [],
        kpis: {
          totalHighRiskStaff: 0,
          highRiskStations: 0,
          highestRiskStation: '--',
          averageDivisionRisk: 'LOW'
        }
      };
    }
  }

  let query = `
    FROM staff_station_postings ssp
    JOIN profiles p ON p.id = ssp.profile_id
    JOIN roles r ON r.id = p.role_id
    JOIN stations s ON s.id = ssp.station_id
    LEFT JOIN LATERAL (
      SELECT category_id, created_at FROM employee_categories ec_inner
      WHERE ec_inner.profile_id = p.id
      ORDER BY ec_inner.created_at DESC
      LIMIT 1
    ) ec ON true
    LEFT JOIN staff_categories sc ON sc.id = ec.category_id
    WHERE ssp.is_current = true AND sc.category_code = 'D' AND p.status = 'active'
  `;

  const params = [];
  let paramCount = 0;

  if (aomDivisionId) {
    paramCount++;
    query += ` AND s.division_id = $${paramCount}`;
    params.push(aomDivisionId);
  }
  if (tiStationIds) {
    paramCount++;
    query += ` AND s.id = ANY($${paramCount}::uuid[]) AND r.name != 'TM'`;
    params.push(tiStationIds);
  }

  if (fromDate) {
    paramCount++;
    query += ` AND ec.created_at >= $${paramCount}`;
    params.push(fromDate);
  }
  if (toDate) {
    paramCount++;
    query += ` AND ec.created_at <= $${paramCount}`;
    params.push(toDate);
  }
  if (stationId) {
    paramCount++;
    query += ` AND ssp.station_id = $${paramCount}`;
    params.push(stationId);
  }
  if (stationName) {
    paramCount++;
    query += ` AND (s.station_name ILIKE $${paramCount} OR s.station_code ILIKE $${paramCount})`;
    params.push(`%${stationName}%`);
  }
  if (roleCode) {
    paramCount++;
    query += ` AND r.name = $${paramCount}`;
    params.push(roleCode);
  }

  const countQuery = `SELECT COUNT(*)::int as total ` + query;
  const countRes = await pool.query(countQuery, params);
  const total = countRes.rows[0]?.total || 0;

  let selectQuery = `
    SELECT 
      p.id,
      p.full_name as "employeeName",
      p.hrms_id as "hrmsId",
      r.name as "role",
      sc.category_code as "category",
      s.station_name as "stationName",
      s.station_code as "stationCode",
      (
        SELECT p_sm.full_name
        FROM staff_station_postings ssp_sm
        JOIN profiles p_sm ON p_sm.id = ssp_sm.profile_id
        JOIN roles r_sm ON r_sm.id = p_sm.role_id
        WHERE ssp_sm.station_id = s.id 
          AND ssp_sm.is_current = true
          AND r_sm.name = 'SM'
        LIMIT 1
      ) as "assignedSm",
      (
        SELECT p_ti.full_name
        FROM station_assignments sa
        JOIN profiles p_ti ON p_ti.id = sa.profile_id
        WHERE sa.station_id = s.id 
          AND sa.assignment_type = 'TI_AREA'
          AND sa.assigned_to IS NULL
        LIMIT 1
      ) as "assignedTi",
      (
        SELECT p_aom.full_name
        FROM division_assignments da
        JOIN profiles p_aom ON p_aom.id = da.profile_id
        WHERE da.division_id = s.division_id AND da.is_current = true
        LIMIT 1
      ) as "assignedAom",
      (
        SELECT percentage FROM assessments a 
        WHERE a.assessed_user_id = p.id AND a.status = 'completed'
        ORDER BY a.evaluated_at DESC LIMIT 1
      ) as "latestScore",
      (
        SELECT evaluated_at FROM assessments a 
        WHERE a.assessed_user_id = p.id AND a.status = 'completed'
        ORDER BY a.evaluated_at DESC LIMIT 1
      ) as "lastAssessmentDate"
  ` + query;

  selectQuery += ` ORDER BY s.station_name, p.full_name LIMIT $${paramCount + 1} OFFSET $${paramCount + 2}`;
  const offset = (page - 1) * limit;
  const recordsRes = await pool.query(selectQuery, [...params, limit, offset]);

  const records = recordsRes.rows.map(row => ({
    id: row.id,
    stationName: row.stationName,
    stationCode: row.stationCode || '--',
    employeeName: row.employeeName,
    hrmsId: row.hrmsId,
    role: row.role,
    category: row.category || 'N/A',
    assignedSm: row.assignedSm || '--',
    assignedTi: row.assignedTi || '--',
    assignedAom: row.assignedAom || '--',
    latestScore: row.latestScore !== null ? `${row.latestScore}%` : '--',
    riskLevel: 'HIGH',
    lastAssessmentDate: formatDateDdMmmYyyy(row.lastAssessmentDate)
  }));

  let chartQuery = `
    SELECT 
      s.station_name as "stationName",
      s.station_code as "stationCode",
      COUNT(DISTINCT p.id) FILTER (
        WHERE sc.category_code = 'D'
  `;

  const chartParams = [];
  let chartParamCount = 0;

  if (fromDate) {
    chartParamCount++;
    chartQuery += ` AND ec.created_at >= $${chartParamCount}`;
    chartParams.push(fromDate);
  }
  if (toDate) {
    chartParamCount++;
    chartQuery += ` AND ec.created_at <= $${chartParamCount}`;
    chartParams.push(toDate);
  }
  if (roleCode) {
    chartParamCount++;
    chartQuery += ` AND r.name = $${chartParamCount}`;
    chartParams.push(roleCode);
  }
  if (tiStationIds) {
    chartQuery += ` AND r.name != 'TM'`;
  }

  chartQuery += `
      )::int as count
    FROM stations s
    LEFT JOIN staff_station_postings ssp ON ssp.station_id = s.id AND ssp.is_current = true
    LEFT JOIN profiles p ON p.id = ssp.profile_id AND p.role_id IS NOT NULL AND p.status = 'active'
    LEFT JOIN roles r ON r.id = p.role_id
    LEFT JOIN LATERAL (
      SELECT category_id, created_at FROM employee_categories ec_inner
      WHERE ec_inner.profile_id = p.id
      ORDER BY ec_inner.created_at DESC
      LIMIT 1
    ) ec ON true
    LEFT JOIN staff_categories sc ON sc.id = ec.category_id
    WHERE 1=1
  `;

  if (aomDivisionId) {
    chartParamCount++;
    chartQuery += ` AND s.division_id = $${chartParamCount}`;
    chartParams.push(aomDivisionId);
  }
  if (tiStationIds) {
    chartParamCount++;
    chartQuery += ` AND s.id = ANY($${chartParamCount}::uuid[])`;
    chartParams.push(tiStationIds);
  }

  if (stationId) {
    chartParamCount++;
    chartQuery += ` AND s.id = $${chartParamCount}`;
    chartParams.push(stationId);
  }
  if (stationName) {
    chartParamCount++;
    chartQuery += ` AND (s.station_name ILIKE $${chartParamCount} OR s.station_code ILIKE $${chartParamCount})`;
    chartParams.push(`%${stationName}%`);
  }

  chartQuery += `
    GROUP BY s.id, s.station_name, s.station_code
    ORDER BY count DESC, s.station_name ASC
  `;
  const chartRes = await pool.query(chartQuery, chartParams);
  const stationCounts = chartRes.rows.map(row => ({
    stationName: row.stationName,
    stationCode: row.stationCode,
    count: row.count
  }));

  const kpisQuery = `
    SELECT 
      COUNT(DISTINCT p.id)::int as total_high_risk_staff,
      COUNT(DISTINCT s.id)::int as high_risk_stations
    ` + query;
  const kpisRes = await pool.query(kpisQuery, params);

  const highestRiskStation = stationCounts.find(sc => sc.count > 0)?.stationCode || '--';
  const totalHighRiskStaff = kpisRes.rows[0]?.total_high_risk_staff || 0;
  const highRiskStations = kpisRes.rows[0]?.high_risk_stations || 0;

  let avgRisk = 'LOW';
  if (totalHighRiskStaff > 10) avgRisk = 'HIGH';
  else if (totalHighRiskStaff > 2) avgRisk = 'MEDIUM';

  const kpis = {
    totalHighRiskStaff,
    highRiskStations,
    highestRiskStation,
    averageDivisionRisk: avgRisk
  };

  return { records, total, stationCounts, kpis };
}

async function getSuperAdminTiAssessmentStats() {
  const query = `
    SELECT
      p.id as "tiId",
      p.full_name as "tiName",
      p.hrms_id as "tiHrmsId",
      COALESCE(
        (
          SELECT s.station_name || ' (' || s.station_code || ')'
          FROM staff_station_postings ssp
          JOIN stations s ON s.id = ssp.station_id
          WHERE ssp.profile_id = p.id AND ssp.is_current = true
          LIMIT 1
        ),
        (
          SELECT STRING_AGG(DISTINCT s.station_name, ', ')
          FROM station_assignments sa_sub
          JOIN stations s ON s.id = sa_sub.station_id
          WHERE sa_sub.profile_id = p.id
        ),
        'N/A'
      ) as "stationName",
      COALESCE(
        (
          SELECT s.station_code
          FROM staff_station_postings ssp
          JOIN stations s ON s.id = ssp.station_id
          WHERE ssp.profile_id = p.id AND ssp.is_current = true
          LIMIT 1
        ),
        'N/A'
      ) as "stationCode",
      COUNT(DISTINCT CASE WHEN r_staff.id IS NOT NULL THEN p_staff.id END)::int as "totalEmployees",
      COUNT(DISTINCT CASE WHEN r_staff.id IS NOT NULL THEN p_staff.id END) FILTER (WHERE latest_a.status = 'completed' AND (latest_a.approval_status = 'approved' OR latest_a.approval_status = 'rejected'))::int as "completedAssessments",
      COUNT(DISTINCT CASE WHEN r_staff.id IS NOT NULL THEN p_staff.id END) FILTER (WHERE latest_a.status IN ('created', 'mcq_pending', 'mcq_submitted', 'evaluation_pending', 'evaluation_submitted', 'scheduled', 'mcq_access_sent'))::int as "pendingAssessments",
      COUNT(DISTINCT CASE WHEN r_staff.id IS NOT NULL AND r_staff.name IN ('PM', 'Pointsman', 'Shunting Master', 'SHUNTING MASTER', 'SHM') THEN p_staff.id END) FILTER (WHERE (latest_a.status = 'completed' OR latest_a.status = 'evaluated') AND (latest_a.approval_status = 'pending_approval' OR latest_a.approval_status IS NULL))::int as "approvalPending"
    FROM station_assignments sa
    JOIN profiles p ON p.id = sa.profile_id
    LEFT JOIN staff_station_postings ssp ON ssp.station_id = sa.station_id AND ssp.is_current = true
    LEFT JOIN profiles p_staff ON (p_staff.id = ssp.profile_id OR p_staff.reporting_officer_id = p.id) AND p_staff.status = 'active' AND p_staff.id != p.id
    LEFT JOIN roles r_staff ON r_staff.id = p_staff.role_id AND r_staff.name IN ('PM', 'SM', 'TM', 'SS', 'Station Master Supervisor', 'STATION MASTER SUPERVISOR', 'SMS', 'Cabin Master', 'CABIN MASTER', 'Shunting Master', 'SHUNTING MASTER', 'SHM')
    LEFT JOIN LATERAL (
      SELECT id, status, approval_status, evaluated_at, created_at
      FROM assessments
      WHERE assessed_user_id = p_staff.id
      ORDER BY created_at DESC
      LIMIT 1
    ) latest_a ON true
    WHERE sa.assignment_type = 'TI_AREA' AND sa.assigned_to IS NULL
      AND p.status = 'active'
    GROUP BY p.id, p.full_name, p.hrms_id
    ORDER BY p.full_name;
  `;
  const result = await pool.query(query);
  return result.rows;
}

async function getSmSupervisorSummary(stationId, profileId) {
  const query = `
    SELECT
      COUNT(DISTINCT p.id) FILTER (WHERE r.name = 'PM')::int as total_pm,
      COUNT(DISTINCT p.id) FILTER (WHERE r.name IN ('SM', 'STATION MASTER'))::int as total_sm,
      COUNT(DISTINCT p.id) FILTER (WHERE r.name IN ('TM', 'TRAIN MANAGER') AND $2::uuid != '75524970-3891-4321-9e96-2c0002d601a3'::uuid)::int as total_tm,
      COUNT(DISTINCT p.id) FILTER (WHERE r.name = 'SS')::int as total_ss,
      COUNT(DISTINCT p.id) FILTER (WHERE r.name IN ('Cabin Master', 'CABIN MASTER'))::int as total_cm,
      COUNT(DISTINCT p.id) FILTER (WHERE r.name IN ('Shunting Master', 'SHUNTING MASTER', 'SHM'))::int as total_shm,
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'A' AND ($2::uuid != '75524970-3891-4321-9e96-2c0002d601a3'::uuid OR r.name != 'TM'))::int as category_a,
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'B' AND ($2::uuid != '75524970-3891-4321-9e96-2c0002d601a3'::uuid OR r.name != 'TM'))::int as category_b,
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'C' AND ($2::uuid != '75524970-3891-4321-9e96-2c0002d601a3'::uuid OR r.name != 'TM'))::int as category_c,
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'D' AND ($2::uuid != '75524970-3891-4321-9e96-2c0002d601a3'::uuid OR r.name != 'TM'))::int as category_d,
      (
        SELECT COUNT(*)::int
        FROM assessments a
        JOIN profiles p_sub ON p_sub.id = a.assessed_user_id
        JOIN roles r_sub ON r_sub.id = p_sub.role_id
        WHERE a.status = 'completed'
          AND p_sub.status = 'active'
          AND ($2::uuid != '75524970-3891-4321-9e96-2c0002d601a3'::uuid OR r_sub.name != 'TM')
          AND a.assessed_user_id IN (
            SELECT profile_id FROM staff_station_postings WHERE station_id = $1::uuid AND is_current = true
          )
      ) as completed_assessments,
      (
        SELECT COUNT(*)::int
        FROM assessments a
        JOIN profiles p_sub ON p_sub.id = a.assessed_user_id
        JOIN roles r_sub ON r_sub.id = p_sub.role_id
        WHERE a.status IN ('created', 'mcq_submitted')
          AND p_sub.status = 'active'
          AND ($2::uuid != '75524970-3891-4321-9e96-2c0002d601a3'::uuid OR r_sub.name != 'TM')
          AND a.assessed_user_id IN (
            SELECT profile_id FROM staff_station_postings WHERE station_id = $1::uuid AND is_current = true
          )
      ) as pending_assessments,
      (
        SELECT COUNT(*)::int
        FROM assessments a
        JOIN profiles assessed ON assessed.id = a.assessed_user_id
        LEFT JOIN staff_station_postings ssp ON ssp.profile_id = assessed.id AND ssp.is_current = true
        WHERE a.status = 'completed'
          AND a.approval_status = 'pending_approval'
          AND assessed.status = 'active'
          AND (
            (
              a.assessed_role_code IN ('PM', 'Pointsman', 'Shunting Master', 'SHUNTING MASTER', 'SHM')
              AND ssp.station_id = $1::uuid
            )
            OR (a.assessed_role_code NOT IN ('TM', 'Train Manager') AND assessed.reporting_officer_id = $2::uuid)
          )
      ) as pending_approvals,
      (
        SELECT COUNT(*)::int
        FROM assessments
        WHERE approved_by = $2::uuid AND approval_status = 'approved'
      ) as completed_approvals,
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'D' AND ($2::uuid != '75524970-3891-4321-9e96-2c0002d601a3'::uuid OR r.name != 'TM'))::int as high_risk_staff,
      (
        SELECT COUNT(DISTINCT p_sub.id)::int
        FROM staff_station_postings ssp_sub
        JOIN profiles p_sub ON p_sub.id = ssp_sub.profile_id
        JOIN roles r_sub ON r_sub.id = p_sub.role_id
        WHERE ssp_sub.station_id = $1::uuid
          AND ssp_sub.is_current = true
          AND p_sub.status = 'active'
          AND r_sub.name NOT IN ('AOM', 'SUPER_ADMIN')
          AND ($2::uuid != '75524970-3891-4321-9e96-2c0002d601a3'::uuid OR r_sub.name != 'TM')
          AND ((p_sub.pme_due IS NOT NULL AND p_sub.pme_due < NOW()) OR (p_sub.ref_due IS NOT NULL AND p_sub.ref_due < NOW()))
      ) as pme_ref_overdue
    FROM staff_station_postings ssp
    JOIN profiles p ON p.id = ssp.profile_id
    JOIN roles r ON r.id = p.role_id
    LEFT JOIN LATERAL (
      SELECT category_id FROM employee_categories ec_inner
      WHERE ec_inner.profile_id = p.id
      ORDER BY ec_inner.created_at DESC
      LIMIT 1
    ) ec ON true
    LEFT JOIN staff_categories sc ON sc.id = ec.category_id
    WHERE ssp.station_id = $1::uuid AND ssp.is_current = true AND p.status = 'active';
  `;
  const result = await pool.query(query, [stationId, profileId]);
  return result.rows[0];
}

async function getDashboardCategoryCandidatesDb({
  role,
  userId,
  category,
  search,
  stationSearch,
  targetRole,
  limit
}) {
  let conditions = [];
  let values = [];

  if (role === 'TI') {
    const tiStations = await getTiStations(userId);
    if (!tiStations || tiStations.length === 0) return [];
    values.push(tiStations);
    conditions.push(`ssp.station_id = ANY($${values.length})`);
  } else if (role === 'AOM') {
    const aomDiv = await getAomDivision(userId);
    if (!aomDiv) return [];
    values.push(aomDiv);
    conditions.push(`s.division_id = $${values.length}`);
  }

  if (category) {
    values.push(category.toUpperCase());
    conditions.push(`COALESCE(sc.category_code, CASE 
      WHEN lca.alcoholic_status = 'Alcoholic' OR lca.percentage <= 25 THEN 'D' 
      WHEN lca.mcq_score < 15 OR lca.alertness_score < 15 THEN 'C' 
      WHEN lca.percentage >= 80 THEN 'A' 
      WHEN lca.percentage >= 50 THEN 'B' 
      WHEN lca.percentage >= 26 THEN 'C' 
      ELSE NULL 
    END) = $${values.length}`);
  }

  if (targetRole && targetRole.trim()) {
    values.push(targetRole.trim());
    conditions.push(`r.name = $${values.length}`);
  }

  if (search && search.trim()) {
    values.push(`%${search.trim().toLowerCase()}%`);
    conditions.push(`(LOWER(p.full_name) LIKE $${values.length} OR LOWER(p.hrms_id) LIKE $${values.length})`);
  }

  if (stationSearch && stationSearch.trim()) {
    values.push(`%${stationSearch.trim().toLowerCase()}%`);
    conditions.push(`(LOWER(s.station_name) LIKE $${values.length} OR LOWER(s.station_code) LIKE $${values.length})`);
  }

  let query = `
    SELECT 
      p.id as "userId",
      p.full_name as "fullName",
      p.hrms_id as "hrmsId",
      r.name as "role",
      COALESCE(sc.category_code, CASE 
        WHEN lca.alcoholic_status = 'Alcoholic' OR lca.percentage <= 25 THEN 'D' 
        WHEN lca.mcq_score < 15 OR lca.alertness_score < 15 THEN 'C' 
        WHEN lca.percentage >= 80 THEN 'A' 
        WHEN lca.percentage >= 50 THEN 'B' 
        WHEN lca.percentage >= 26 THEN 'C' 
        ELSE NULL 
      END) as "category",
      lca.percentage as "latestScore",
      lca.evaluated_at as "lastAssessmentDate",
      s.station_name as "stationName",
      s.station_code as "stationCode",
      CASE
        WHEN sc.category_code = 'D' THEN 'Category D / Critical Risk'
        WHEN sc.category_code = 'C' THEN 'Category C / Medium Risk'
        WHEN sc.category_code = 'B' THEN 'Category B / Normal'
        WHEN sc.category_code = 'A' THEN 'Category A / Excellent'
        WHEN lca.alcoholic_status = 'Alcoholic' THEN 'Alcoholic Status'
        WHEN lca.percentage <= 25 THEN 'Low Assessment Score (<= 25%)'
        WHEN lca.mcq_score < 15 OR lca.alertness_score < 15 THEN 'Score < 60% in Critical Parameter(s)'
        WHEN lca.percentage >= 80 THEN 'Assessment Score >= 80%'
        WHEN lca.percentage >= 50 THEN 'Assessment Score 50-79%'
        WHEN lca.percentage >= 26 AND lca.percentage < 50 THEN 'Medium Assessment Score (26-49%)'
        ELSE 'Assigned Category'
      END as "reason"
    FROM staff_station_postings ssp
    JOIN stations s ON s.id = ssp.station_id
    JOIN profiles p ON p.id = ssp.profile_id
    JOIN roles r ON r.id = p.role_id
    LEFT JOIN LATERAL (
      SELECT category_id FROM employee_categories ec_inner
      WHERE ec_inner.profile_id = p.id
      ORDER BY ec_inner.created_at DESC
      LIMIT 1
    ) ec ON true
    LEFT JOIN staff_categories sc ON sc.id = ec.category_id
    LEFT JOIN LATERAL (
      SELECT percentage, evaluated_at, alcoholic_status, mcq_score, alertness_score FROM assessments
      WHERE assessed_user_id = p.id AND status = 'completed' AND approval_status = 'approved'
      ORDER BY created_at DESC
      LIMIT 1
    ) lca ON true
    WHERE ssp.is_current = true AND p.status = 'active'
  `;

  if (conditions.length > 0) {
    query += ` AND ` + conditions.join(' AND ');
  }

  query += ` ORDER BY lca.percentage ASC NULLS LAST, p.full_name ASC`;

  if (limit) {
    values.push(limit);
    query += ` LIMIT $${values.length}`;
  }

  const result = await pool.query(query, values);
  return result.rows;
}

// ==========================================
// OPTIMIZED COMBINED STATS & AGGREGATE QUERIES
// ==========================================

async function getSuperAdminStationStats() {
  const query = `
    SELECT
      s.station_name as "stationName",
      s.station_code as "stationCode",
      COUNT(DISTINCT a.id) FILTER (WHERE a.status = 'completed')::int as completed,
      COUNT(DISTINCT a.id) FILTER (WHERE a.status IN ('created', 'mcq_submitted'))::int as pending,
      COALESCE(AVG(a.percentage) FILTER (WHERE a.status = 'completed')::numeric(10,2), 0) as "averageScore",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'A')::int as "categoryA",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'B')::int as "categoryB",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'C')::int as "categoryC",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'D')::int as "categoryD"
    FROM stations s
    LEFT JOIN staff_station_postings ssp ON ssp.station_id = s.id AND ssp.is_current = true
    LEFT JOIN profiles p ON p.id = ssp.profile_id
    LEFT JOIN LATERAL (
      SELECT category_id FROM employee_categories ec_inner
      WHERE ec_inner.profile_id = p.id
      ORDER BY ec_inner.created_at DESC
      LIMIT 1
    ) ec ON true
    LEFT JOIN staff_categories sc ON sc.id = ec.category_id
    LEFT JOIN assessments a ON a.assessed_user_id = ssp.profile_id
      AND COALESCE(a.evaluated_at, a.created_at) >= CASE 
        WHEN EXTRACT(MONTH FROM CURRENT_DATE) <= 6 
        THEN make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 1, 1)::timestamp
        ELSE make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 7, 1)::timestamp
      END
      AND COALESCE(a.evaluated_at, a.created_at) <= CASE 
        WHEN EXTRACT(MONTH FROM CURRENT_DATE) <= 6 
        THEN (make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 6, 30) + time '23:59:59')::timestamp
        ELSE (make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 12, 31) + time '23:59:59')::timestamp
      END
    GROUP BY s.id, s.station_name, s.station_code
    ORDER BY s.station_code;
  `;
  const result = await pool.query(query);
  return result.rows;
}

async function getAomStationStats(divisionId) {
  const query = `
    SELECT
      s.station_name as "stationName",
      s.station_code as "stationCode",
      COUNT(DISTINCT a.id) FILTER (WHERE a.status = 'completed')::int as completed,
      COUNT(DISTINCT a.id) FILTER (WHERE a.status IN ('created', 'mcq_submitted'))::int as pending,
      COALESCE(AVG(a.percentage) FILTER (WHERE a.status = 'completed')::numeric(10,2), 0) as "averageScore",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'A')::int as "categoryA",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'B')::int as "categoryB",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'C')::int as "categoryC",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'D')::int as "categoryD"
    FROM stations s
    LEFT JOIN staff_station_postings ssp ON ssp.station_id = s.id AND ssp.is_current = true
    LEFT JOIN profiles p ON p.id = ssp.profile_id
    LEFT JOIN LATERAL (
      SELECT category_id FROM employee_categories ec_inner
      WHERE ec_inner.profile_id = p.id
      ORDER BY ec_inner.created_at DESC
      LIMIT 1
    ) ec ON true
    LEFT JOIN staff_categories sc ON sc.id = ec.category_id
    LEFT JOIN assessments a ON a.assessed_user_id = ssp.profile_id
      AND COALESCE(a.evaluated_at, a.created_at) >= CASE 
        WHEN EXTRACT(MONTH FROM CURRENT_DATE) <= 6 
        THEN make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 1, 1)::timestamp
        ELSE make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 7, 1)::timestamp
      END
      AND COALESCE(a.evaluated_at, a.created_at) <= CASE 
        WHEN EXTRACT(MONTH FROM CURRENT_DATE) <= 6 
        THEN (make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 6, 30) + time '23:59:59')::timestamp
        ELSE (make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 12, 31) + time '23:59:59')::timestamp
      END
    WHERE s.division_id = $1
    GROUP BY s.id, s.station_name, s.station_code
    ORDER BY s.station_code;
  `;
  const result = await pool.query(query, [divisionId]);
  return result.rows;
}

async function getTiStationStats(stationIds) {
  const query = `
    SELECT
      s.station_name as "stationName",
      s.station_code as "stationCode",
      COUNT(DISTINCT a.id) FILTER (WHERE a.status = 'completed')::int as completed,
      COUNT(DISTINCT a.id) FILTER (WHERE a.status IN ('created', 'mcq_submitted'))::int as pending,
      COALESCE(AVG(a.percentage) FILTER (WHERE a.status = 'completed')::numeric(10,2), 0) as "averageScore",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'A')::int as "categoryA",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'B')::int as "categoryB",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'C')::int as "categoryC",
      COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code = 'D')::int as "categoryD"
    FROM stations s
    LEFT JOIN staff_station_postings ssp ON ssp.station_id = s.id AND ssp.is_current = true
    LEFT JOIN profiles p ON p.id = ssp.profile_id
    LEFT JOIN LATERAL (
      SELECT category_id FROM employee_categories ec_inner
      WHERE ec_inner.profile_id = p.id
      ORDER BY ec_inner.created_at DESC
      LIMIT 1
    ) ec ON true
    LEFT JOIN staff_categories sc ON sc.id = ec.category_id
    LEFT JOIN assessments a ON a.assessed_user_id = ssp.profile_id
      AND COALESCE(a.evaluated_at, a.created_at) >= CASE 
        WHEN EXTRACT(MONTH FROM CURRENT_DATE) <= 6 
        THEN make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 1, 1)::timestamp
        ELSE make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 7, 1)::timestamp
      END
      AND COALESCE(a.evaluated_at, a.created_at) <= CASE 
        WHEN EXTRACT(MONTH FROM CURRENT_DATE) <= 6 
        THEN (make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 6, 30) + time '23:59:59')::timestamp
        ELSE (make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 12, 31) + time '23:59:59')::timestamp
      END
    WHERE s.id = ANY($1)
    GROUP BY s.id, s.station_name, s.station_code
    ORDER BY s.station_code;
  `;
  const result = await pool.query(query, [stationIds]);
  return result.rows;
}

function buildScopeQuery(baseQuery, scope) {
  let whereClause = "";
  const params = [];

  if (scope && scope.type === 'division') {
    whereClause = `
      AND a.assessed_user_id IN (
        SELECT ssp.profile_id
        FROM staff_station_postings ssp
        JOIN stations s ON s.id = ssp.station_id
        JOIN profiles p_scope ON p_scope.id = ssp.profile_id
        WHERE s.division_id = $1 AND ssp.is_current = true AND p_scope.status = 'active'
      )
    `;
    params.push(scope.value);
  } else if (scope && scope.type === 'stations') {
    whereClause = `
      AND a.assessed_user_id IN (
        SELECT ssp.profile_id
        FROM staff_station_postings ssp
        JOIN profiles p_scope ON p_scope.id = ssp.profile_id
        WHERE ssp.station_id = ANY($1) AND ssp.is_current = true AND p_scope.status = 'active'
      )
    `;
    params.push(scope.value);
  } else if (scope && scope.type === 'station') {
    whereClause = `
      AND a.assessed_user_id IN (
        SELECT ssp.profile_id
        FROM staff_station_postings ssp
        JOIN profiles p_scope ON p_scope.id = ssp.profile_id
        WHERE ssp.station_id = $1 AND ssp.is_current = true AND p_scope.status = 'active'
      )
    `;
    params.push(scope.value);
  } else if (scope && scope.type === 'all') {
    whereClause = `
      AND a.assessed_user_id IN (
        SELECT p_scope.id
        FROM profiles p_scope
        WHERE p_scope.status = 'active'
      )
    `;
  }

  const sql = baseQuery.split("__SCOPE_FILTER__").join(whereClause);
  return { sql, params };
}

async function getMonthlyCompletionTrendDb(scope) {
  const baseQuery = `
    WITH created_stats AS (
      SELECT TO_CHAR(created_at, 'YYYY-MM') as month, COUNT(*)::int as count
      FROM assessments a
      WHERE created_at IS NOT NULL __SCOPE_FILTER__
      GROUP BY month
    ),
    completed_stats AS (
      SELECT TO_CHAR(evaluated_at, 'YYYY-MM') as month, COUNT(*)::int as count
      FROM assessments a
      WHERE status = 'completed' AND evaluated_at IS NOT NULL __SCOPE_FILTER__
      GROUP BY month
    ),
    approved_stats AS (
      SELECT TO_CHAR(approved_at, 'YYYY-MM') as month, COUNT(*)::int as count
      FROM assessments a
      WHERE approval_status = 'approved' AND approved_at IS NOT NULL __SCOPE_FILTER__
      GROUP BY month
    )
    SELECT 
      COALESCE(c.month, comp.month, app.month) as month,
      COALESCE(c.count, 0) as "createdCount",
      COALESCE(comp.count, 0) as "completedCount",
      COALESCE(app.count, 0) as "approvedCount"
    FROM created_stats c
    FULL OUTER JOIN completed_stats comp ON comp.month = c.month
    FULL OUTER JOIN approved_stats app ON app.month = COALESCE(c.month, comp.month)
    ORDER BY month;
  `;
  const { sql, params } = buildScopeQuery(baseQuery, scope);
  const result = await pool.query(sql, params);
  return result.rows;
}

async function getAssessmentPipelineDb(scope) {
  const baseQuerySummary = `
    SELECT 
      COUNT(*) FILTER (WHERE approval_status = 'approved')::int as approved,
      COUNT(*) FILTER (WHERE approval_status = 'pending_approval')::int as pending,
      COUNT(*) FILTER (WHERE approval_status = 'rejected')::int as rejected
    FROM assessments a
    WHERE 1=1 __SCOPE_FILTER__;
  `;
  const baseQueryMonthly = `
    WITH approved_stats AS (
      SELECT TO_CHAR(approved_at, 'YYYY-MM') as month, COUNT(*)::int as count
      FROM assessments a
      WHERE approval_status = 'approved' AND approved_at IS NOT NULL __SCOPE_FILTER__
      GROUP BY month
    ),
    pending_stats AS (
      SELECT TO_CHAR(evaluated_at, 'YYYY-MM') as month, COUNT(*)::int as count
      FROM assessments a
      WHERE approval_status = 'pending_approval' AND evaluated_at IS NOT NULL __SCOPE_FILTER__
      GROUP BY month
    ),
    rejected_stats AS (
      SELECT TO_CHAR(rejected_at, 'YYYY-MM') as month, COUNT(*)::int as count
      FROM assessments a
      WHERE approval_status = 'rejected' AND rejected_at IS NOT NULL __SCOPE_FILTER__
      GROUP BY month
    )
    SELECT 
      COALESCE(a.month, p.month, r.month) as month,
      COALESCE(a.count, 0) as approved,
      COALESCE(p.count, 0) as pending,
      COALESCE(r.count, 0) as rejected
    FROM approved_stats a
    FULL OUTER JOIN pending_stats p ON p.month = a.month
    FULL OUTER JOIN rejected_stats r ON r.month = COALESCE(a.month, p.month)
    ORDER BY month;
  `;

  const qSummary = buildScopeQuery(baseQuerySummary, scope);
  const qMonthly = buildScopeQuery(baseQueryMonthly, scope);

  const [resSummary, resMonthly] = await Promise.all([
    pool.query(qSummary.sql, qSummary.params),
    pool.query(qMonthly.sql, qMonthly.params)
  ]);

  return {
    summary: {
      approved: resSummary.rows[0]?.approved || 0,
      pending: resSummary.rows[0]?.pending || 0,
      rejected: resSummary.rows[0]?.rejected || 0,
      overdue: 0
    },
    monthly: resMonthly.rows
  };
}

async function getApprovalTrendDb(scope) {
  const baseQuery = `
    WITH approved_stats AS (
      SELECT TO_CHAR(approved_at, 'YYYY-MM') as month, COUNT(*)::int as count
      FROM assessments a
      WHERE approval_status = 'approved' AND approved_at IS NOT NULL __SCOPE_FILTER__
      GROUP BY month
    ),
    rejected_stats AS (
      SELECT TO_CHAR(rejected_at, 'YYYY-MM') as month, COUNT(*)::int as count
      FROM assessments a
      WHERE approval_status = 'rejected' AND rejected_at IS NOT NULL __SCOPE_FILTER__
      GROUP BY month
    ),
    modified_stats AS (
      SELECT TO_CHAR(modified_at, 'YYYY-MM') as month, COUNT(*)::int as count
      FROM assessments a
      WHERE modified_at IS NOT NULL __SCOPE_FILTER__
      GROUP BY month
    )
    SELECT 
      COALESCE(a.month, r.month, m.month) as month,
      COALESCE(a.count, 0) as "approvedCount",
      COALESCE(r.count, 0) as "rejectedCount",
      COALESCE(m.count, 0) as "modifiedCount"
    FROM approved_stats a
    FULL OUTER JOIN rejected_stats r ON r.month = a.month
    FULL OUTER JOIN modified_stats m ON m.month = COALESCE(a.month, r.month)
    ORDER BY month;
  `;
  const { sql, params } = buildScopeQuery(baseQuery, scope);
  const result = await pool.query(sql, params);
  return result.rows;
}

async function getPerformanceTrendDb(scope) {
  const baseQuery = `
    SELECT 
      TO_CHAR(COALESCE(evaluated_at, created_at), 'YYYY-MM') as month,
      ROUND(AVG(percentage), 2)::numeric as "averageScore"
    FROM assessments a
    WHERE status = 'completed' AND percentage IS NOT NULL
      AND COALESCE(evaluated_at, created_at) >= CASE 
        WHEN EXTRACT(MONTH FROM CURRENT_DATE) <= 6 
        THEN make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 1, 1)::timestamp
        ELSE make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 7, 1)::timestamp
      END
      AND COALESCE(evaluated_at, created_at) <= CASE 
        WHEN EXTRACT(MONTH FROM CURRENT_DATE) <= 6 
        THEN (make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 6, 30) + time '23:59:59')::timestamp
        ELSE (make_date(EXTRACT(YEAR FROM CURRENT_DATE)::int, 12, 31) + time '23:59:59')::timestamp
      END
      __SCOPE_FILTER__
    GROUP BY month
    ORDER BY month;
  `;
  const { sql, params } = buildScopeQuery(baseQuery, scope);
  const result = await pool.query(sql, params);
  return result.rows;
}

async function getSafetyComplianceDb(scope) {
  const baseQuery = `
    SELECT
      COUNT(*) FILTER (WHERE status = 'completed')::int as completed_count,
      COUNT(*) FILTER (WHERE status IN ('created', 'mcq_submitted'))::int as pending_count
    FROM assessments a
    WHERE 1=1 __SCOPE_FILTER__;
  `;
  const { sql, params } = buildScopeQuery(baseQuery, scope);
  const result = await pool.query(sql, params);
  return result.rows[0] || { completed_count: 0, pending_count: 0 };
}

async function getTiAverageSectionScoreDb(stationIds) {
  const query = `
    WITH user_averages AS (
      SELECT assessed_user_id, AVG(percentage) as avg_score
      FROM assessments a
      WHERE a.status = 'completed' AND a.percentage IS NOT NULL
        AND a.assessed_user_id IN (
          SELECT ssp.profile_id
          FROM staff_station_postings ssp
          WHERE ssp.station_id = ANY($1::uuid[]) AND ssp.is_current = true
        )
      GROUP BY assessed_user_id
    )
    SELECT COALESCE(ROUND(AVG(avg_score)), 0)::int as average_section_score
    FROM user_averages;
  `;
  const result = await pool.query(query, [stationIds]);
  return result.rows[0]?.average_section_score || 0;
}

async function getOverdueStaffDb({ userId, role }) {
  const roleUpper = (role || "").toUpperCase();
  let scopeCondition = "";
  let queryParams = [];

  if (roleUpper === "SUPER_ADMIN" || roleUpper.includes("SUPER")) {
    scopeCondition = "";
    queryParams = [];
  } else if (roleUpper === "TI" || roleUpper.includes("TI")) {
    const tiStationsRes = await pool.query(
      `SELECT station_id 
       FROM station_assignments 
       WHERE profile_id = $1 
         AND assignment_type = 'TI_AREA' 
         AND assigned_to IS NULL`,
      [userId]
    );
    const tiStations = tiStationsRes.rows.map(r => r.station_id);
    if (tiStations.length === 0) return [];
    scopeCondition = "AND ssp.station_id = ANY($1::uuid[])";
    queryParams = [tiStations];
  } else {
    // AOM
    const divRes = await pool.query(
      `SELECT division_id 
       FROM division_assignments 
       WHERE profile_id = $1 AND is_current = true 
       LIMIT 1`,
      [userId]
    );
    const divisionId = divRes.rows[0]?.division_id || null;
    if (!divisionId) return [];
    scopeCondition = "AND s.division_id = $1";
    queryParams = [divisionId];
  }

  const query = `
    SELECT 
      p.id as "userId",
      p.full_name as "fullName",
      p.hrms_id as "hrmsId",
      r.name as "role",
      eff_cat.category_code as "category",
      lca.percentage as "latestScore",
      s.station_name as "stationName",
      s.station_code as "stationCode",
      d.name as "divisionName",
      (
        SELECT MAX(completed_at) 
        FROM staff_counseling_history 
        WHERE profile_id = p.id
      ) as "prevCounselingDate",
      (
        SELECT COUNT(*)::int 
        FROM staff_counseling_history 
        WHERE profile_id = p.id
      ) as "historyCount",
      lca.evaluated_at as "lastAssessmentDate"
    FROM staff_station_postings ssp
    JOIN stations s ON s.id = ssp.station_id
    JOIN divisions d ON d.id = s.division_id
    JOIN profiles p ON p.id = ssp.profile_id
    JOIN roles r ON r.id = p.role_id
    LEFT JOIN LATERAL (
      SELECT 
        COALESCE(
          sc_inner.category_code,
          CASE
            WHEN a_inner.alcoholic_status = 'Alcoholic' OR a_inner.percentage <= 25 THEN 'D'
            WHEN a_inner.mcq_score < 15 OR a_inner.alertness_score < 15 THEN 'C'
            WHEN a_inner.percentage >= 80 THEN 'A'
            WHEN a_inner.percentage >= 50 THEN 'B'
            WHEN a_inner.percentage >= 26 THEN 'C'
            WHEN a_inner.percentage IS NOT NULL THEN 'D'
            ELSE NULL
          END
        ) as category_code
      FROM profiles p_inner
      LEFT JOIN LATERAL (
        SELECT category_id FROM employee_categories ec_inner
        WHERE ec_inner.profile_id = p_inner.id
        ORDER BY ec_inner.created_at DESC
        LIMIT 1
      ) ec ON true
      LEFT JOIN staff_categories sc_inner ON sc_inner.id = ec.category_id
      LEFT JOIN LATERAL (
        SELECT percentage, alcoholic_status, mcq_score, alertness_score
        FROM assessments
        WHERE assessed_user_id = p_inner.id AND status = 'completed' AND (approval_status = 'approved' OR approval_status IS NULL)
        ORDER BY created_at DESC
        LIMIT 1
      ) a_inner ON true
      WHERE p_inner.id = p.id
    ) eff_cat ON true
    LEFT JOIN LATERAL (
      SELECT percentage, evaluated_at, due_date FROM assessments
      WHERE assessed_user_id = p.id AND status = 'completed' AND approval_status = 'approved'
      ORDER BY created_at DESC
      LIMIT 1
    ) lca ON true
    WHERE ssp.is_current = true
      AND p.status = 'active'
      AND r.name NOT IN ('AOM', 'SUPER_ADMIN')
      AND eff_cat.category_code IN ('C', 'D')
      AND NOT EXISTS (
        SELECT 1 FROM assessments a_active
        WHERE a_active.assessed_user_id = p.id
          AND a_active.status IN ('scheduled', 'mcq_access_sent', 'mcq_pending', 'mcq_submitted', 'evaluation_pending', 'evaluation_submitted', 'pending_approval', 'created')
      )
      ${scopeCondition}
    ORDER BY p.full_name ASC;
  `;

  const result = await pool.query(query, queryParams);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return result.rows.map(cand => {
    let nextDueDate = null;
    let nextDueDateStr = 'Immediate';
    let isOverdue = true;

    if (cand.prevCounselingDate) {
      const prevDate = new Date(cand.prevCounselingDate);
      const monthsToAdd = cand.category === 'D' ? 1 : 3;
      nextDueDate = new Date(prevDate);
      nextDueDate.setMonth(nextDueDate.getMonth() + monthsToAdd);
      nextDueDate.setHours(0, 0, 0, 0);

      const diffTime = nextDueDate.getTime() - today.getTime();
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

      if (diffDays < 0) {
        isOverdue = true;
        nextDueDateStr = nextDueDate.toISOString();
      } else {
        isOverdue = false;
        nextDueDateStr = nextDueDate.toISOString();
      }
    } else {
      isOverdue = true;
      nextDueDate = null;
      nextDueDateStr = 'Immediate';
    }

    return {
      ...cand,
      nextDueDate,
      nextDueDateStr,
      status: isOverdue ? 'overdue' : 'scheduled'
    };
  }).filter(c => c.status === 'overdue');
}

async function getPendingScheduleStaffDb({ userId, role }) {
  const roleUpper = (role || "").toUpperCase();
  let scopeCondition = "";
  let queryParams = [];

  if (roleUpper === "SUPER_ADMIN" || roleUpper.includes("SUPER")) {
    scopeCondition = "";
    queryParams = [];
  } else if (roleUpper === "TI" || roleUpper.includes("TI")) {
    const tiStationsRes = await pool.query(
      `SELECT station_id 
       FROM station_assignments 
       WHERE profile_id = $1 
         AND assignment_type = 'TI_AREA' 
         AND assigned_to IS NULL`,
      [userId]
    );
    const tiStations = tiStationsRes.rows.map(r => r.station_id);
    if (tiStations.length === 0) return [];
    scopeCondition = "AND ssp.station_id = ANY($1::uuid[]) AND r.name != 'TM'";
    queryParams = [tiStations];
  } else {
    // AOM
    const divRes = await pool.query(
      `SELECT division_id 
       FROM division_assignments 
       WHERE profile_id = $1 AND is_current = true 
       LIMIT 1`,
      [userId]
    );
    const divisionId = divRes.rows[0]?.division_id || null;
    if (!divisionId) return [];
    scopeCondition = "AND s.division_id = $1";
    queryParams = [divisionId];
  }

  const query = `
    SELECT
      p.id as "userId",
      p.full_name as "fullName",
      p.hrms_id as "hrmsId",
      p.designation,
      p.phone,
      r.name as "role",
      sc.category_code as "category",
      s.station_name as "stationName",
      s.station_code as "stationCode",
      d.name as "divisionName",
      p.created_at as "joinedAt",
      last_cancelled.status as "lastAssessmentStatus",
      last_cancelled.cancellation_reason as "cancellationReason",
      last_cancelled.created_at as "lastCancelledAt",
      CASE
        WHEN last_cancelled.id IS NOT NULL THEN 'Cancelled (Not Rescheduled)'
        ELSE 'Not Scheduled'
      END as "scheduleStatus"
    FROM profiles p
    JOIN roles r ON r.id = p.role_id
    LEFT JOIN staff_station_postings ssp ON ssp.profile_id = p.id AND ssp.is_current = true
    LEFT JOIN stations s ON s.id = ssp.station_id
    LEFT JOIN divisions d ON d.id = s.division_id
    LEFT JOIN LATERAL (
      SELECT category_id FROM employee_categories ec_inner
      WHERE ec_inner.profile_id = p.id
      ORDER BY ec_inner.created_at DESC
      LIMIT 1
    ) ec ON true
    LEFT JOIN staff_categories sc ON sc.id = ec.category_id
    LEFT JOIN LATERAL (
      SELECT id, status, cancellation_reason, created_at
      FROM assessments a_cancel
      WHERE a_cancel.assessed_user_id = p.id AND a_cancel.status = 'cancelled'
      ORDER BY a_cancel.created_at DESC, a_cancel.id DESC
      LIMIT 1
    ) last_cancelled ON true
    WHERE p.status = 'active'
      AND r.name NOT IN ('AOM', 'SUPER_ADMIN')
      AND NOT EXISTS (
        SELECT 1 FROM assessments a_any
        WHERE a_any.assessed_user_id = p.id
          AND a_any.status != 'cancelled'
      )
      ${scopeCondition}
    ORDER BY p.full_name ASC;
  `;

  const result = await pool.query(query, queryParams);
  return result.rows;
}

async function getEmployeeAssessmentOverviewDb({ userId, role }) {
  const activeTenure = getRequestTenure();
  const roleUpper = (role || "").toUpperCase();
  const queryParams = [activeTenure.year, activeTenure.phase];
  let scopeCondition = "";

  if (roleUpper === "AOM") {
    const divRes = await pool.query(
      `SELECT s.division_id
       FROM staff_station_postings ssp
       JOIN stations s ON s.id = ssp.station_id
       WHERE ssp.profile_id = $1 AND ssp.is_current = true
       LIMIT 1`,
      [userId]
    );
    const divisionId = divRes.rows[0]?.division_id || null;
    if (divisionId) {
      queryParams.push(divisionId);
      scopeCondition = `AND s.division_id = $${queryParams.length}`;
    }
  }

  const query = `
    SELECT
      p.id as "userId",
      p.full_name as "fullName",
      p.hrms_id as "hrmsId",
      p.designation,
      r.name as "role",
      s.station_name as "stationName",
      s.station_code as "stationCode",
      sc.category_code as "category",
      latest_a.id as "assessmentId",
      latest_a.status as "assessmentStatus",
      latest_a.approval_status as "approvalStatus",
      latest_a.percentage as "latestScore",
      latest_a.assessment_cycle as "assessmentCycle",
      latest_a.evaluated_at as "evaluatedAt",
      latest_a.approved_at as "approvedAt",
      latest_a.created_at as "assessmentCreatedAt",
      EXISTS (
        SELECT 1 FROM assessments a_comp
        WHERE a_comp.assessed_user_id = p.id
          AND a_comp.status = 'completed'
          AND a_comp.approval_status = 'approved'
          AND a_comp.tenure_year = $1
          AND a_comp.tenure_phase = $2
      ) as "hasCompletedApproved"
    FROM profiles p
    JOIN roles r ON r.id = p.role_id
    LEFT JOIN staff_station_postings ssp ON ssp.profile_id = p.id AND ssp.is_current = true
    LEFT JOIN stations s ON s.id = ssp.station_id
    LEFT JOIN LATERAL (
      SELECT ec_inner.category_id
      FROM employee_categories ec_inner
      WHERE ec_inner.profile_id = p.id
        AND ec_inner.tenure_year = $1
        AND ec_inner.tenure_phase = $2
      ORDER BY ec_inner.created_at DESC
      LIMIT 1
    ) ec ON true
    LEFT JOIN staff_categories sc ON sc.id = ec.category_id
    LEFT JOIN LATERAL (
      SELECT
        a.id, a.status, a.approval_status, a.percentage, a.assessment_cycle,
        a.evaluated_at, a.approved_at, a.created_at
      FROM assessments a
      WHERE a.assessed_user_id = p.id
        AND a.status != 'cancelled'
        AND a.tenure_year = $1
        AND a.tenure_phase = $2
      ORDER BY a.created_at DESC, a.id DESC
      LIMIT 1
    ) latest_a ON true
    WHERE p.status = 'active'
      AND r.name NOT IN ('AOM', 'SUPER_ADMIN')
      ${scopeCondition}
    ORDER BY p.full_name ASC;
  `;

  const result = await pool.query(query, queryParams);

  const rows = result.rows.map((row) => {
    const isCompleted = row.assessmentStatus === "completed";
    const isApproved = isCompleted && row.approvalStatus === "approved";
    const isPendingApproval = isCompleted && row.approvalStatus === "pending_approval";
    const isRejected = isCompleted && row.approvalStatus === "rejected";
    const isInProgress = ["created", "scheduled", "mcq_access_sent", "mcq_pending", "mcq_submitted", "evaluation_pending", "evaluation_submitted"].includes(row.assessmentStatus);

    let bucket = "pending";
    if (isApproved) {
      bucket = "approved";
    } else if (isCompleted) {
      bucket = "completed";
    }

    const showCategory = isCompleted || row.hasCompletedApproved;
    const showScore = isApproved && row.latestScore !== null && row.latestScore !== undefined;

    return {
      userId: row.userId,
      fullName: row.fullName,
      hrmsId: row.hrmsId,
      designation: row.designation,
      role: row.role,
      stationName: row.stationName || "Unassigned",
      stationCode: row.stationCode || "-",
      category: showCategory ? row.category || null : null,
      latestScore: showScore ? Number(row.latestScore) : null,
      assessmentId: row.assessmentId,
      assessmentStatus: row.assessmentStatus || null,
      approvalStatus: isApproved ? "Approved" : "-",
      rawApprovalStatus: row.approvalStatus || null,
      assessmentCycle: row.assessmentCycle || null,
      evaluatedAt: row.evaluatedAt || null,
      approvedAt: row.approvedAt || null,
      assessmentCreatedAt: row.assessmentCreatedAt || null,
      isCompleted,
      isApproved,
      isPendingApproval,
      isRejected,
      isInProgress,
      isNotStarted: !row.assessmentStatus,
      bucket,
    };
  });

  const roleOrder = [
    { role: "PM", label: "Pointsmen" },
    { role: "Shunting Master", label: "Shunting Masters" },
    { role: "Cabin Master", label: "Cabin Masters" },
    { role: "SM", label: "Station Masters" },
    { role: "SS", label: "SM Incharges" },
    { role: "TM", label: "Train Managers" },
    { role: "SMS", label: "SM Supervisors" },
    { role: "TI", label: "Traffic Inspectors" },
  ];

  const roleMap = {};
  for (const r of rows) {
    if (!roleMap[r.role]) {
      const meta = roleOrder.find((x) => x.role === r.role);
      roleMap[r.role] = {
        role: r.role,
        label: meta ? meta.label : r.role,
        total: 0,
        completed: 0,
        approved: 0,
        pending: 0,
        pendingApproval: 0,
        inProgress: 0,
        notStarted: 0,
      };
    }
    const entry = roleMap[r.role];
    entry.total += 1;
    if (r.isCompleted) entry.completed += 1;
    if (r.isApproved) entry.approved += 1;
    if (!r.isApproved) entry.pending += 1;
    if (r.isPendingApproval) entry.pendingApproval += 1;
    if (r.isInProgress) entry.inProgress += 1;
    if (r.isNotStarted) entry.notStarted += 1;
  }

  const roleSummary = Object.values(roleMap).sort((a, b) => {
    const idxA = roleOrder.findIndex((x) => x.role === a.role);
    const idxB = roleOrder.findIndex((x) => x.role === b.role);
    return (idxA === -1 ? 999 : idxA) - (idxB === -1 ? 999 : idxB);
  });

  // Match SuperAdmin / AOM dashboard assessment record counts identically
  const dashCountQuery = `
    SELECT
      (
        SELECT COUNT(*)::int
        FROM assessments a
        JOIN profiles p ON p.id = a.assessed_user_id
        JOIN roles r ON r.id = p.role_id
        LEFT JOIN staff_station_postings ssp ON ssp.profile_id = p.id AND ssp.is_current = true
        LEFT JOIN stations s ON s.id = ssp.station_id
        WHERE a.status = 'completed'
          AND p.status = 'active'
          AND r.name NOT IN ('AOM', 'SUPER_ADMIN', 'Assistant Operations Manager', 'Super Admin')
          ${scopeCondition.replace("$2", "$1")}
      ) as dashboard_completed,
      (
        SELECT COUNT(*)::int
        FROM assessments a
        JOIN profiles p ON p.id = a.assessed_user_id
        JOIN roles r ON r.id = p.role_id
        LEFT JOIN staff_station_postings ssp ON ssp.profile_id = p.id AND ssp.is_current = true
        LEFT JOIN stations s ON s.id = ssp.station_id
        WHERE a.status IN ('created', 'scheduled', 'mcq_access_sent', 'mcq_pending', 'mcq_submitted', 'evaluation_pending', 'evaluation_submitted')
          AND p.status = 'active'
          AND r.name NOT IN ('AOM', 'SUPER_ADMIN', 'Assistant Operations Manager', 'Super Admin')
          ${scopeCondition.replace("$2", "$1")}
      ) as dashboard_pending,
      (
        SELECT COUNT(*)::int
        FROM assessments a
        JOIN profiles p ON p.id = a.assessed_user_id
        JOIN roles r ON r.id = p.role_id
        LEFT JOIN staff_station_postings ssp ON ssp.profile_id = p.id AND ssp.is_current = true
        LEFT JOIN stations s ON s.id = ssp.station_id
        WHERE (a.status = 'completed' OR a.status = 'evaluated')
          AND a.approval_status = 'pending_approval'
          AND p.status = 'active'
          AND r.name NOT IN ('AOM', 'SUPER_ADMIN', 'Assistant Operations Manager', 'Super Admin')
          ${scopeCondition.replace("$2", "$1")}
      ) as dashboard_pending_approvals;
  `;
  const dashCountParams = queryParams.length > 2 ? [queryParams[2]] : [];
  const dashCountQueryFixed = scopeCondition
    ? dashCountQuery.replace(/\$3/g, "$1")
    : dashCountQuery;
  const dashCountRes = await pool.query(dashCountQueryFixed, dashCountParams);
  const dashCounts = dashCountRes.rows[0] || {};

  const summary = {
    total: rows.length,
    completed: rows.filter((r) => r.isCompleted).length,
    approved: rows.filter((r) => r.isApproved).length,
    pending: rows.filter((r) => !r.isApproved).length,
    pendingApproval: rows.filter((r) => r.isPendingApproval).length,
    inProgress: rows.filter((r) => r.isInProgress).length,
    notStarted: rows.filter((r) => r.isNotStarted).length,
    dashboardCompleted: dashCounts.dashboard_completed ?? rows.filter((r) => r.isCompleted).length,
    dashboardPending: dashCounts.dashboard_pending ?? rows.filter((r) => r.isInProgress).length,
    dashboardPendingApprovals: dashCounts.dashboard_pending_approvals ?? rows.filter((r) => r.isPendingApproval).length,
  };

  return { summary, roleSummary, rows };
}

module.exports = {
  getOverdueStaffDb,
  getPendingScheduleStaffDb,
  getEmployeeAssessmentOverviewDb,
  getSmStation,
  getTiStations,
  getAomDivision,
  getStationStaff,

  getPmSummary,
  getPmPerformanceTrend,
  getPmSectionWisePerformance,
  getPmCategoryHistory,

  getTmSummary,
  getTmPerformanceTrend,
  getTmSectionWisePerformance,
  getTmCategoryHistory,

  getSmSummary,
  getSmRoleWiseStaff,
  getSmCategoryDistribution,
  getSmStationCategoryDistribution,
  getSmAssessments,
  getSmSupervisorSummary,

  getTiSummary,
  getTiStationProgress,
  getTiStationAvgScore,
  getTiRoleDistribution,
  getTiCategoryDistribution,
  getTiAssessments,
  getTiStationCategoryDistribution,

  getAomSummary,
  getAomStationProgress,
  getAomStationAvgScore,
  getAomRoleDistribution,
  getAomCategoryDistribution,
  getAomTiPerformance,
  getAomStationCategoryDistribution,
  getAomAssessments,

  getSuperAdminSummary,
  getSuperAdminStationProgress,
  getSuperAdminStationAvgScore,
  getSuperAdminRoleDistribution,
  getSuperAdminCategoryDistribution,
  getSuperAdminTiPerformance,
  getSuperAdminStationCategoryDistribution,
  getSuperAdminAssessments,
  getSuperAdminWorkforceActivity,
  getSuperAdminHighRiskStaff,
  getDashboardCategoryCandidatesDb,
  getSuperAdminTiAssessmentStats,

  // Optimized combined stats & aggregates
  getSuperAdminStationStats,
  getAomStationStats,
  getTiStationStats,
  getMonthlyCompletionTrendDb,
  getAssessmentPipelineDb,
  getApprovalTrendDb,
  getPerformanceTrendDb,
  getSafetyComplianceDb,
  getTiAverageSectionScoreDb,
};
