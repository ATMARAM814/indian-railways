const pool = require("../../config/database");
const { buildAssessingOfficerSql } = require("../../utils/assessingOfficer.util");
const { getRequestTenure } = require("../../utils/tenure.util");

async function getAllStations() {
  const query = `
    SELECT
      id,
      station_code,
      station_name
    FROM stations
    ORDER BY station_code;
  `;

  const result = await pool.query(query);
  return result.rows;
}

async function getStationStaff(stationId) {
  const query = `
    SELECT
      p.id,
      p.full_name,
      p.full_name as "fullName",
      p.hrms_id,
      p.hrms_id as "hrmsId",
      p.phone,
      p.email,
      p.employee_id as employee_id,
      p.employee_id as "employeeId",
      p.designation,
      p.status,
      r.name as role,
      s.station_name as "stationName",
      s.station_name as station_name,
      d.name as "divisionName",
      d.name as division_name,
      d.zone as "zoneName",
      d.zone as zone_name,
      (${buildAssessingOfficerSql('p', 'r', 's', 'd')}) as "reportingOfficer",
      (${buildAssessingOfficerSql('p', 'r', 's', 'd')}) as "assessingOfficer",
      COALESCE(
        (
          SELECT ro.full_name || ' (' || r_ro.name || ')'
          FROM profiles ro
          JOIN roles r_ro ON r_ro.id = ro.role_id
          WHERE ro.id = p.reporting_officer_id
          LIMIT 1
        ),
        (
          SELECT p_ti.full_name || ' (TI)'
          FROM station_assignments sa
          JOIN profiles p_ti ON p_ti.id = sa.profile_id
          WHERE sa.station_id = s.id 
            AND sa.assignment_type = 'TI_AREA'
            AND sa.assigned_to IS NULL
          LIMIT 1
        )
      ) as reporting_officer,
      COALESCE(
        (
          SELECT sc.category_code
          FROM employee_categories ec
          JOIN staff_categories sc ON sc.id = ec.category_id
          WHERE ec.profile_id = p.id
            AND ec.tenure_year = ${getRequestTenure().year}
            AND ec.tenure_phase = ${getRequestTenure().phase}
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
      ) as category_code,
      COALESCE(
        (
          SELECT sc.category_code
          FROM employee_categories ec
          JOIN staff_categories sc ON sc.id = ec.category_id
          WHERE ec.profile_id = p.id
            AND ec.tenure_year = ${getRequestTenure().year}
            AND ec.tenure_phase = ${getRequestTenure().phase}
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
      ) as category,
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
    WHERE ssp.station_id = $1
      AND ssp.is_current = true
      AND p.status = 'active'
    ORDER BY p.designation, p.full_name;
  `;

  const result = await pool.query(query, [stationId]);
  return result.rows;
}

async function getStationStaffSummary(stationId) {
  const query = `
    SELECT
      COUNT(DISTINCT p.id) as total_staff,
      COUNT(DISTINCT p.id) FILTER (WHERE r.name = 'SM') as total_sm,
      COUNT(DISTINCT p.id) FILTER (WHERE r.name = 'PM') as total_pm,
      COUNT(DISTINCT p.id) FILTER (WHERE eff_cat.category_code = 'A' AND r.name = 'PM') as category_a,
      COUNT(DISTINCT p.id) FILTER (WHERE eff_cat.category_code = 'B' AND r.name = 'PM') as category_b,
      COUNT(DISTINCT p.id) FILTER (WHERE eff_cat.category_code = 'C' AND r.name = 'PM') as category_c,
      COUNT(DISTINCT p.id) FILTER (WHERE eff_cat.category_code = 'D' AND r.name = 'PM') as category_d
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
          AND ec_inner.tenure_year = ${getRequestTenure().year}
          AND ec_inner.tenure_phase = ${getRequestTenure().phase}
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
    WHERE ssp.station_id = $1
      AND ssp.is_current = true
      AND p.status = 'active';
  `;

  const result = await pool.query(query, [stationId]);
  return result.rows[0];
}

async function getStationStaffGrouped(stationId) {
  const staff = await getStationStaff(stationId);

  const stationMasters = staff.filter(
    (person) => person.role === "SM"
  );

  const pointsmen = staff.filter(
    (person) => person.role === "PM"
  );

  return {
    stationMasters,
    pointsmen,
  };
}

async function getAllDivisions() {
  const query = `
    SELECT id, name, code, zone
    FROM divisions
    ORDER BY name;
  `;
  const result = await pool.query(query);
  return result.rows;
}

// ==========================================
// STATION INTELLIGENCE NEW QUERIES
// ==========================================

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

async function getStationsListDb(userId, role, filters) {
  const conditions = [];
  const values = [];

  if (role === 'TI') {
    values.push(userId);
    conditions.push(`s.id = ANY(
      SELECT station_id FROM station_assignments 
      WHERE profile_id = $${values.length} AND assignment_type = 'TI_AREA' AND assigned_to IS NULL
    )`);
  } else if (role === 'AOM') {
    values.push(userId);
    conditions.push(`s.division_id = (
      SELECT division_id FROM division_assignments 
      WHERE profile_id = $${values.length} AND is_current = true LIMIT 1
    )`);
  }

  if (filters.stationName) {
    values.push(`%${filters.stationName}%`);
    conditions.push(`s.station_name ILIKE $${values.length}`);
  }
  if (filters.stationCode) {
    values.push(`%${filters.stationCode}%`);
    conditions.push(`s.station_code ILIKE $${values.length}`);
  }
  if (filters.assignedTI) {
    values.push(`%${filters.assignedTI}%`);
    conditions.push(`ti.full_name ILIKE $${values.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const query = `
    SELECT 
      s.id as "id",
      s.id as "stationId",
      s.station_name as "station_name",
      s.station_name as "stationName",
      s.station_code as "station_code",
      s.station_code as "stationCode",
      s.division_id as "divisionId",
      (
        SELECT p_sm.id FROM staff_station_postings ssp_sm
        JOIN profiles p_sm ON p_sm.id = ssp_sm.profile_id
        JOIN roles r_sm ON r_sm.id = p_sm.role_id
        WHERE ssp_sm.station_id = s.id AND ssp_sm.is_current = true AND (r_sm.name = 'SM' OR r_sm.name = 'SS')
        LIMIT 1
      ) as "assignedSMId",
      (
        SELECT p_sm.full_name FROM staff_station_postings ssp_sm
        JOIN profiles p_sm ON p_sm.id = ssp_sm.profile_id
        JOIN roles r_sm ON r_sm.id = p_sm.role_id
        WHERE ssp_sm.station_id = s.id AND ssp_sm.is_current = true AND (r_sm.name = 'SM' OR r_sm.name = 'SS')
        LIMIT 1
      ) as "assignedSMName",
      (
        SELECT COALESCE(array_agg(p_sm.id::text), ARRAY[]::text[])
        FROM staff_station_postings ssp_sm
        JOIN profiles p_sm ON p_sm.id = ssp_sm.profile_id
        JOIN roles r_sm ON r_sm.id = p_sm.role_id
        WHERE ssp_sm.station_id = s.id AND ssp_sm.is_current = true AND (r_sm.name = 'SM' OR r_sm.name = 'SS')
      ) as "assignedSMIds",
      (
        SELECT COALESCE(string_agg(p_sm.full_name, ', '), '')
        FROM staff_station_postings ssp_sm
        JOIN profiles p_sm ON p_sm.id = ssp_sm.profile_id
        JOIN roles r_sm ON r_sm.id = p_sm.role_id
        WHERE ssp_sm.station_id = s.id AND ssp_sm.is_current = true AND (r_sm.name = 'SM' OR r_sm.name = 'SS')
      ) as "assignedSMNames",
      ti.full_name as "assignedTI",
      ti.id as "assignedTiId",
      COUNT(DISTINCT p.id)::int as "totalStaff",
      CASE 
        WHEN COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code IN ('A', 'B', 'C', 'D')) > 0
        THEN ROUND((COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code IN ('A', 'B'))::float / COUNT(DISTINCT p.id) FILTER (WHERE sc.category_code IN ('A', 'B', 'C', 'D'))::float * 100)::numeric, 0)
        ELSE 100
      END::int as "safetyCompliance",
      COALESCE(pending_counts.count, 0)::int as "pendingAssessments",
      EXISTS (
        SELECT 1 FROM staff_station_postings ssp_sms
        JOIN profiles p_sms ON p_sms.id = ssp_sms.profile_id
        JOIN roles r_sms ON r_sms.id = p_sms.role_id
        WHERE ssp_sms.station_id = s.id 
          AND ssp_sms.is_current = true 
          AND r_sms.name IN ('Station Master Supervisor', 'STATION MASTER SUPERVISOR', 'SMS', 'Station Master Supervisior', 'Station Master Supervisio')
      ) as "hasSupervisor"
    FROM stations s
    LEFT JOIN staff_station_postings ssp ON ssp.station_id = s.id AND ssp.is_current = true
    LEFT JOIN profiles p ON p.id = ssp.profile_id AND p.status = 'active'
    LEFT JOIN LATERAL (
      SELECT category_id FROM employee_categories ec_inner
      WHERE ec_inner.profile_id = p.id
        AND ec_inner.tenure_year = ${getRequestTenure().year}
        AND ec_inner.tenure_phase = ${getRequestTenure().phase}
      ORDER BY ec_inner.created_at DESC
      LIMIT 1
    ) ec ON true
    LEFT JOIN staff_categories sc ON sc.id = ec.category_id
    LEFT JOIN station_assignments sa ON sa.station_id = s.id AND sa.assignment_type = 'TI_AREA' AND sa.assigned_to IS NULL
    LEFT JOIN profiles ti ON ti.id = sa.profile_id
    LEFT JOIN (
      SELECT ssp_inner.station_id, COUNT(DISTINCT a.assessed_user_id) as count
      FROM assessments a
      JOIN staff_station_postings ssp_inner ON ssp_inner.profile_id = a.assessed_user_id AND ssp_inner.is_current = true
      JOIN profiles p_assess ON p_assess.id = a.assessed_user_id AND p_assess.status = 'active'
      WHERE a.status IN ('scheduled', 'mcq_access_sent', 'mcq_pending', 'mcq_submitted', 'evaluation_pending', 'evaluation_submitted', 'created') 
         OR (a.status = 'completed' AND a.approval_status = 'pending_approval')
      GROUP BY ssp_inner.station_id
    ) pending_counts ON pending_counts.station_id = s.id
    ${whereClause}
    GROUP BY s.id, s.station_name, s.station_code, s.division_id, ti.full_name, ti.id, pending_counts.count
    ORDER BY s.station_code;
  `;

  const result = await pool.query(query, values);
  return result.rows;
}

async function getStationSummaryDb(stationId) {
  const query = `
    SELECT 
      s.id as "stationId", 
      s.station_name as "stationName", 
      s.station_code as "stationCode", 
      d.name as "divisionName", 
      d.code as "divisionCode"
    FROM stations s
    JOIN divisions d ON d.id = s.division_id
    WHERE s.id = $1;
  `;
  const result = await pool.query(query, [stationId]);
  return result.rows[0] || null;
}

async function getStationAssignedTIDb(stationId) {
  const query = `
    SELECT p.id, p.full_name as "fullName", p.hrms_id as "hrmsId", p.phone, p.email
    FROM station_assignments sa
    JOIN profiles p ON p.id = sa.profile_id
    WHERE sa.station_id = $1 
      AND sa.assignment_type = 'TI_AREA' 
      AND sa.assigned_to IS NULL
    LIMIT 1;
  `;
  const result = await pool.query(query, [stationId]);
  return result.rows[0] || null;
}

async function getStationOverviewStatsDb(stationId) {
  const query = `
    SELECT
      COUNT(DISTINCT p.id)::int as "totalWorkforce",
      COUNT(DISTINCT p.id) FILTER (WHERE eff_cat.category_code = 'D')::int as "categoryDStaff",
      -- pending assessments
      (
        SELECT COUNT(DISTINCT a.assessed_user_id)::int 
        FROM assessments a
        JOIN staff_station_postings ssp_inner ON ssp_inner.profile_id = a.assessed_user_id AND ssp_inner.is_current = true
        JOIN profiles p_sub ON p_sub.id = a.assessed_user_id AND p_sub.status = 'active'
        WHERE ssp_inner.station_id = $1
          AND (
            a.status IN ('scheduled', 'mcq_access_sent', 'mcq_pending', 'mcq_submitted', 'evaluation_pending', 'evaluation_submitted', 'created') 
            OR (a.status = 'completed' AND a.approval_status = 'pending_approval')
          )
      ) as "pendingAssessments",
      -- completed assessments
      (
        SELECT COUNT(DISTINCT a.assessed_user_id)::int 
        FROM assessments a
        JOIN staff_station_postings ssp_inner ON ssp_inner.profile_id = a.assessed_user_id AND ssp_inner.is_current = true
        JOIN profiles p_sub ON p_sub.id = a.assessed_user_id AND p_sub.status = 'active'
        WHERE ssp_inner.station_id = $1
          AND a.status = 'completed' AND a.approval_status = 'approved'
      ) as "completedAssessments",
      -- compliance count
      COUNT(DISTINCT p.id) FILTER (WHERE eff_cat.category_code IN ('A', 'B'))::int as safe_count,
      COUNT(DISTINCT p.id) FILTER (WHERE eff_cat.category_code IN ('A', 'B', 'C', 'D'))::int as categorized_count,
      -- high risk count
      COUNT(DISTINCT p.id) FILTER (
        WHERE eff_cat.category_code = 'D' OR p.id IN (
          SELECT assessed_user_id FROM assessments WHERE status = 'completed' AND percentage <= 25
        )
      )::int as "highRiskStaff"
    FROM staff_station_postings ssp
    JOIN profiles p ON p.id = ssp.profile_id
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
          AND ec_inner.tenure_year = ${getRequestTenure().year}
          AND ec_inner.tenure_phase = ${getRequestTenure().phase}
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
  const row = result.rows[0];
  if (!row) return null;

  const safe = Number(row.safe_count || 0);
  const totalCat = Number(row.categorized_count || 0);
  const safetyCompliance = totalCat > 0 ? Math.round((safe / totalCat) * 100) : 100;

  return {
    totalWorkforce: row.totalWorkforce,
    pendingAssessments: row.pendingAssessments,
    completedAssessments: row.completedAssessments,
    safetyCompliance,
    highRiskStaff: row.highRiskStaff,
    categoryDStaff: row.categoryDStaff
  };
}

async function getStationCategoryDistributionDb(stationId) {
  const query = `
    SELECT 
      COALESCE(eff_cat.category_code, 'Unassigned') as name,
      COUNT(DISTINCT p.id)::int as count
    FROM staff_station_postings ssp
    JOIN profiles p ON p.id = ssp.profile_id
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
          AND ec_inner.tenure_year = ${getRequestTenure().year}
          AND ec_inner.tenure_phase = ${getRequestTenure().phase}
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
    GROUP BY eff_cat.category_code;
  `;
  const result = await pool.query(query, [stationId]);
  const categories = { A: 0, B: 0, C: 0, D: 0 };
  result.rows.forEach(r => {
    if (categories[r.name] !== undefined) {
      categories[r.name] = Number(r.count);
    }
  });
  return Object.keys(categories).map(key => ({
    name: `Category ${key}`,
    count: categories[key]
  }));
}

async function getStationRiskDistributionDb(stationId) {
  const query = `
    SELECT 
      p.id,
      eff_cat.category_code,
      lca.percentage as latest_score
    FROM staff_station_postings ssp
    JOIN profiles p ON p.id = ssp.profile_id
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
          AND ec_inner.tenure_year = ${getRequestTenure().year}
          AND ec_inner.tenure_phase = ${getRequestTenure().phase}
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
      SELECT percentage FROM assessments
      WHERE assessed_user_id = p.id AND status = 'completed' AND approval_status = 'approved'
      ORDER BY created_at DESC
      LIMIT 1
    ) lca ON true
    WHERE ssp.station_id = $1 AND ssp.is_current = true AND p.status = 'active';
  `;
  const result = await pool.query(query, [stationId]);
  const segments = { "Low Risk": 0, "Medium Risk": 0, "High Risk": 0, "Critical Risk": 0 };

  result.rows.forEach(row => {
    if (row.category_code === 'D') {
      segments["Critical Risk"]++;
    } else if (row.latest_score !== null && Number(row.latest_score) < 60) {
      segments["High Risk"]++;
    } else if (row.category_code === 'B' || row.category_code === 'C') {
      segments["Medium Risk"]++;
    } else {
      segments["Low Risk"]++;
    }
  });

  return Object.keys(segments).map(key => ({
    name: key,
    value: segments[key]
  }));
}

async function getStationPerformanceTrendDb(stationId) {
  const query = `
    SELECT 
      TO_CHAR(a.created_at, 'Mon YYYY') as month,
      DATE_TRUNC('month', a.created_at) as month_date,
      COALESCE(AVG(a.percentage) FILTER (WHERE a.status = 'completed' AND a.approval_status = 'approved'), 0)::numeric(10,2) as avg_score,
      COUNT(a.id) FILTER (WHERE a.status = 'completed' AND a.approval_status = 'approved') as completed_count,
      COUNT(a.id) as total_count
    FROM assessments a
    JOIN staff_station_postings ssp ON ssp.profile_id = a.assessed_user_id AND ssp.is_current = true
    JOIN profiles p_sub ON p_sub.id = a.assessed_user_id AND p_sub.status = 'active'
    WHERE ssp.station_id = $1 
      AND a.created_at >= DATE_TRUNC('month', NOW() - INTERVAL '5 months')
    GROUP BY month, month_date
    ORDER BY month_date ASC;
  `;
  const result = await pool.query(query, [stationId]);
  
  // Calculate dynamic 6 months range
  const months = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const tempDate = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const mStr = tempDate.toLocaleString('en-US', { month: 'short' });
    const yStr = tempDate.getFullYear();
    months.push(`${mStr} ${yStr}`);
  }

  return months.map(m => {
    const found = result.rows.find(row => row.month === m);
    let compliance = 100;
    if (found) {
      const tc = Number(found.total_count || 0);
      const cc = Number(found.completed_count || 0);
      compliance = tc > 0 ? Math.round((cc / tc) * 100) : 100;
    }
    return {
      month: m,
      averageScore: found ? parseFloat(found.avg_score) : 0,
      safetyCompliance: compliance
    };
  });
}

async function getStationOperationalReadinessDb(stationId) {
  const pmeQuery = `
    SELECT COUNT(DISTINCT p.id)::int
    FROM staff_station_postings ssp
    JOIN profiles p ON p.id = ssp.profile_id
    JOIN assessments a ON a.assessed_user_id = p.id
    WHERE ssp.station_id = $1 
      AND ssp.is_current = true
      AND p.status = 'active'
      AND a.pme_status IS NOT NULL
      AND a.pme_status != ''
      AND (a.due_date < NOW() OR a.pme_status = 'DUE');
  `;
  const refQuery = `
    SELECT COUNT(DISTINCT p.id)::int
    FROM staff_station_postings ssp
    JOIN profiles p ON p.id = ssp.profile_id
    JOIN assessments a ON a.assessed_user_id = p.id
    WHERE ssp.station_id = $1 
      AND ssp.is_current = true
      AND p.status = 'active'
      AND a.ref_status IS NOT NULL
      AND a.ref_status != ''
      AND (a.due_date < NOW() OR a.ref_status = 'DUE');
  `;
  const counsellingQuery = `
    SELECT COUNT(DISTINCT p.id)::int
    FROM staff_station_postings ssp
    JOIN profiles p ON p.id = ssp.profile_id
    JOIN assessments a ON a.assessed_user_id = p.id
    WHERE ssp.station_id = $1 
      AND ssp.is_current = true
      AND p.status = 'active'
      AND a.counselling_required = true
      AND (a.counselling_status IS NULL OR a.counselling_status != 'completed');
  `;
  const trainingQuery = `
    SELECT COUNT(DISTINCT p.id)::int
    FROM staff_station_postings ssp
    JOIN profiles p ON p.id = ssp.profile_id
    JOIN assessments a ON a.assessed_user_id = p.id
    WHERE ssp.station_id = $1 
      AND ssp.is_current = true
      AND p.status = 'active'
      AND a.training_required = true
      AND (a.training_status IS NULL OR a.training_status != 'completed');
  `;

  const [pmeRes, refRes, counsRes, trainRes] = await Promise.all([
    pool.query(pmeQuery, [stationId]),
    pool.query(refQuery, [stationId]),
    pool.query(counsellingQuery, [stationId]),
    pool.query(trainingQuery, [stationId])
  ]);

  return {
    pmeDue: pmeRes.rows[0].count || 0,
    refDue: refRes.rows[0].count || 0,
    counsellingRequired: counsRes.rows[0].count || 0,
    trainingRequired: trainRes.rows[0].count || 0
  };
}

async function getStationWorkforceDb(stationId) {
  const query = `
    SELECT 
      p.id as "userId",
      p.id as "profileId",
      p.full_name as "fullName",
      r.name as "role",
      COALESCE(p.designation, r.name) as "designation",
      p.hrms_id as "hrmsId",
      p.hrms_id as "employeeId",
      p.phone,
      p.email,
      COALESCE(p.status, 'Active') as "status",
      p.pme_due as "pmeDue",
      p.pme_done as "pmeDone",
      p.ref_due as "refDue",
      p.ref_done as "refDone",
      eff_cat.category_code as "category",
      lca.status as "latestStatus",
      lca.approval_status as "latestApprovalStatus",
      lca.percentage as "latestScore",
      lca.total_score as "totalScore",
      lca.evaluated_at as "lastAssessmentDate",
      lca.evaluated_at as "evaluatedAt",
      st.station_name as "stationName",
      st.station_code as "stationCode",
      d.name as "divisionName",
      d.zone as "zoneName",
      (${buildAssessingOfficerSql('p', 'r', 'st', 'd')}) as "reportingOfficer",
      (${buildAssessingOfficerSql('p', 'r', 'st', 'd')}) as "assessingOfficer"
    FROM staff_station_postings ssp
    JOIN profiles p ON p.id = ssp.profile_id
    JOIN roles r ON r.id = p.role_id
    JOIN stations st ON st.id = ssp.station_id
    JOIN divisions d ON d.id = st.division_id
    LEFT JOIN profiles ro ON ro.id = p.reporting_officer_id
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
          AND ec_inner.tenure_year = ${getRequestTenure().year}
          AND ec_inner.tenure_phase = ${getRequestTenure().phase}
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
      SELECT status, approval_status, percentage, total_score, evaluated_at 
      FROM assessments
      WHERE assessed_user_id = p.id
      ORDER BY created_at DESC
      LIMIT 1
    ) lca ON true
    WHERE ssp.station_id = $1 
      AND ssp.is_current = true
      AND p.status = 'active'
    ORDER BY p.full_name ASC;
  `;
  const result = await pool.query(query, [stationId]);
  return result.rows;
}

async function getStationHighRiskWatchlistDb(stationId) {
  const query = `
    SELECT 
      p.id as "userId",
      p.full_name as "fullName",
      r.name as "role",
      eff_cat.category_code as "category",
      lca.percentage as "latestScore",
      lca.evaluated_at as "lastAssessmentDate",
      CASE
        WHEN eff_cat.category_code = 'D' THEN 'Category D / Critical Risk'
        WHEN lca.alcoholic_status = 'Alcoholic' THEN 'Alcoholic Status'
        WHEN lca.percentage <= 25 THEN 'Low Assessment Score (<= 25%)'
        ELSE 'Risk Watchlist'
      END as "reason"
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
          AND ec_inner.tenure_year = ${getRequestTenure().year}
          AND ec_inner.tenure_phase = ${getRequestTenure().phase}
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
      SELECT percentage, evaluated_at, alcoholic_status FROM assessments
      WHERE assessed_user_id = p.id AND status = 'completed' AND approval_status = 'approved'
      ORDER BY created_at DESC
      LIMIT 1
    ) lca ON true
    WHERE ssp.station_id = $1 
      AND ssp.is_current = true
      AND p.status = 'active'
      AND (eff_cat.category_code = 'D' OR lca.percentage <= 25 OR lca.alcoholic_status = 'Alcoholic')
    ORDER BY lca.percentage ASC NULLS LAST;
  `;
  const result = await pool.query(query, [stationId]);
  return result.rows;
}

async function getStationRecentActivitiesDb(stationId) {
  const query = `
    SELECT 
      a.id,
      a.created_at as "timestamp",
      a.action_type as "action",
      a.remarks as "details",
      p.full_name as "performedBy",
      target.full_name as "targetEmployee"
    FROM audit_logs a
    LEFT JOIN profiles p ON p.id = a.performed_by
    LEFT JOIN profiles target ON target.hrms_id = a.target_hrms_id
    WHERE 
      a.performed_by IN (
        SELECT profile_id FROM staff_station_postings WHERE station_id = $1 AND is_current = true
      )
      OR a.target_hrms_id IN (
        SELECT p_inner.hrms_id 
        FROM staff_station_postings ssp_inner 
        JOIN profiles p_inner ON p_inner.id = ssp_inner.profile_id 
        WHERE ssp_inner.station_id = $1 AND ssp_inner.is_current = true
      )
      OR a.entity_id IN (
        SELECT profile_id FROM staff_station_postings WHERE station_id = $1 AND is_current = true
      )
    ORDER BY a.created_at DESC
    LIMIT 20;
  `;
  const result = await pool.query(query, [stationId]);
  return result.rows;
}

async function createStationDb(divisionId, stationName, stationCode) {
  const query = `
    INSERT INTO stations (division_id, station_name, station_code)
    VALUES ($1, $2, $3)
    RETURNING *;
  `;
  const result = await pool.query(query, [divisionId, stationName, stationCode]);
  return result.rows[0];
}

async function assignTiToStationDb(profileId, stationId) {
  const query = `
    INSERT INTO station_assignments (
      profile_id,
      station_id,
      assignment_type,
      is_primary,
      assigned_from,
      assigned_to
    )
    VALUES ($1, $2, 'TI_AREA', true, CURRENT_DATE, NULL)
    RETURNING *;
  `;
  const result = await pool.query(query, [profileId, stationId]);
  return result.rows[0];
}

async function closeCurrentSmPostingDb(profileId) {
  const query = `
    UPDATE staff_station_postings
    SET is_current = false, posted_to = CURRENT_DATE
    WHERE profile_id = $1 AND is_current = true
    RETURNING *;
  `;
  const result = await pool.query(query, [profileId]);
  return result.rows;
}

async function assignSmToStationDb(profileId, stationId) {
  const query = `
    INSERT INTO staff_station_postings (
      profile_id,
      station_id,
      posted_from,
      posted_to,
      is_current,
      posting_type,
      remarks
    )
    VALUES ($1, $2, CURRENT_DATE, NULL, true, 'REGULAR', 'Assigned during station creation')
    RETURNING *;
  `;
  const result = await pool.query(query, [profileId, stationId]);
  return result.rows[0];
}

async function getStationCategoryCWatchlistDb(stationId) {
  const query = `
    SELECT 
      p.id as "userId",
      p.full_name as "fullName",
      r.name as "role",
      sc.category_code as "category",
      lca.percentage as "latestScore",
      lca.evaluated_at as "lastAssessmentDate",
      CASE
        WHEN sc.category_code = 'C' THEN 'Category C / Medium Risk'
        WHEN lca.mcq_score < 15 OR lca.alertness_score < 15 THEN 'Score < 60% in Critical Parameter(s)'
        WHEN lca.percentage >= 26 AND lca.percentage < 50 THEN 'Medium Assessment Score (26-49%)'
        ELSE 'Medium Risk Watchlist'
      END as "reason"
    FROM staff_station_postings ssp
    JOIN profiles p ON p.id = ssp.profile_id
    JOIN roles r ON r.id = p.role_id
    LEFT JOIN LATERAL (
      SELECT category_id FROM employee_categories ec_inner
      WHERE ec_inner.profile_id = p.id
        AND ec_inner.tenure_year = ${getRequestTenure().year}
        AND ec_inner.tenure_phase = ${getRequestTenure().phase}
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
    WHERE ssp.station_id = $1 
      AND ssp.is_current = true
      AND p.status = 'active'
      AND (
        sc.category_code = 'C' 
        OR 
        (
          COALESCE(lca.alcoholic_status, '') != 'Alcoholic' 
          AND COALESCE(lca.percentage, 0) > 25 
          AND (COALESCE(lca.mcq_score, 0) < 15 OR COALESCE(lca.alertness_score, 0) < 15 OR (lca.percentage >= 26 AND lca.percentage < 50))
        )
      )
    ORDER BY lca.percentage ASC NULLS LAST;
  `;
  const result = await pool.query(query, [stationId]);
  return result.rows;
}

async function getDivisionCategoryCandidatesDb(divisionId, categoryCode) {
  const query = `
    SELECT 
      p.id as "userId",
      p.full_name as "fullName",
      r.name as "role",
      sc.category_code as "category",
      lca.percentage as "latestScore",
      lca.evaluated_at as "lastAssessmentDate",
      s.station_name as "stationName"
    FROM staff_station_postings ssp
    JOIN stations s ON s.id = ssp.station_id
    JOIN profiles p ON p.id = ssp.profile_id
    JOIN roles r ON r.id = p.role_id
    LEFT JOIN LATERAL (
      SELECT category_id FROM employee_categories ec_inner
      WHERE ec_inner.profile_id = p.id
        AND ec_inner.tenure_year = ${getRequestTenure().year}
        AND ec_inner.tenure_phase = ${getRequestTenure().phase}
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
    WHERE s.division_id = $1 
      AND ssp.is_current = true
      AND p.status = 'active'
      AND (
        ($2 = 'C' AND (
          sc.category_code = 'C' 
          OR 
          (
            COALESCE(lca.alcoholic_status, '') != 'Alcoholic' 
            AND COALESCE(lca.percentage, 0) > 25 
            AND (COALESCE(lca.mcq_score, 0) < 15 OR COALESCE(lca.alertness_score, 0) < 15 OR (lca.percentage >= 26 AND lca.percentage < 50))
          )
        ))
        OR
        ($2 = 'D' AND (
          sc.category_code = 'D' 
          OR COALESCE(lca.percentage, 0) <= 25 
          OR COALESCE(lca.alcoholic_status, '') = 'Alcoholic'
        ))
      )
    ORDER BY lca.percentage ASC NULLS LAST, p.full_name ASC;
  `;
  const result = await pool.query(query, [divisionId, categoryCode]);
  return result.rows;
}

async function getTiCategoryCandidatesDb(stationIds, categoryCode) {
  if (!stationIds || stationIds.length === 0) return [];
  const query = `
    SELECT 
      p.id as "userId",
      p.full_name as "fullName",
      r.name as "role",
      sc.category_code as "category",
      lca.percentage as "latestScore",
      lca.evaluated_at as "lastAssessmentDate",
      s.station_name as "stationName"
    FROM staff_station_postings ssp
    JOIN stations s ON s.id = ssp.station_id
    JOIN profiles p ON p.id = ssp.profile_id
    JOIN roles r ON r.id = p.role_id
    LEFT JOIN LATERAL (
      SELECT category_id FROM employee_categories ec_inner
      WHERE ec_inner.profile_id = p.id
        AND ec_inner.tenure_year = ${getRequestTenure().year}
        AND ec_inner.tenure_phase = ${getRequestTenure().phase}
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
    WHERE ssp.station_id = ANY($1) 
      AND ssp.is_current = true
      AND p.status = 'active'
      AND (
        ($2 = 'C' AND (
          sc.category_code = 'C' 
          OR 
          (
            COALESCE(lca.alcoholic_status, '') != 'Alcoholic' 
            AND COALESCE(lca.percentage, 0) > 25 
            AND (COALESCE(lca.mcq_score, 0) < 15 OR COALESCE(lca.alertness_score, 0) < 15 OR (lca.percentage >= 26 AND lca.percentage < 50))
          )
        ))
        OR
        ($2 = 'D' AND (
          sc.category_code = 'D' 
          OR COALESCE(lca.percentage, 0) <= 25 
          OR COALESCE(lca.alcoholic_status, '') = 'Alcoholic'
        ))
      )
    ORDER BY lca.percentage ASC NULLS LAST, p.full_name ASC;
  `;
  const result = await pool.query(query, [stationIds, categoryCode]);
  return result.rows;
}

module.exports = {
  getStationStaff,
  getStationStaffSummary,
  getStationStaffGrouped,
  getAllDivisions,
  getTiStations,
  getAomDivision,
  getStationsListDb,
  getStationSummaryDb,
  getStationAssignedTIDb,
  getStationOverviewStatsDb,
  getStationCategoryDistributionDb,
  getStationRiskDistributionDb,
  getStationPerformanceTrendDb,
  getStationOperationalReadinessDb,
  getStationWorkforceDb,
  getStationHighRiskWatchlistDb,
  getStationCategoryCWatchlistDb,
  getDivisionCategoryCandidatesDb,
  getTiCategoryCandidatesDb,
  getStationRecentActivitiesDb,
  createStationDb,
  assignTiToStationDb,
  closeCurrentSmPostingDb,
  assignSmToStationDb,
  updateStationDb,
  deassignTiFromStationDb,
  deassignSmFromStationDb
};

async function updateStationDb(stationId, divisionId, stationName, stationCode) {
  const query = `
    UPDATE stations
    SET division_id = $1, station_name = $2, station_code = $3, updated_at = CURRENT_TIMESTAMP
    WHERE id = $4
    RETURNING *;
  `;
  const result = await pool.query(query, [divisionId, stationName, stationCode, stationId]);
  return result.rows[0];
}

async function deassignTiFromStationDb(stationId) {
  const query = `
    UPDATE station_assignments
    SET assigned_to = CURRENT_DATE
    WHERE station_id = $1 AND assignment_type = 'TI_AREA' AND assigned_to IS NULL;
  `;
  await pool.query(query, [stationId]);
}

async function deassignSmFromStationDb(stationId) {
  const query = `
    UPDATE staff_station_postings
    SET is_current = false, posted_to = CURRENT_DATE
    WHERE station_id = $1 AND is_current = true AND profile_id IN (
      SELECT p.id FROM profiles p
      JOIN roles r ON r.id = p.role_id
      WHERE r.name = 'SM' OR r.name = 'SS'
    );
  `;
  await pool.query(query, [stationId]);
}