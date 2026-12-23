/**
 * Reusable SQL expression that resolves the dynamic ACTIVE Assessing Officer
 * for ANY operational role based on real station posting & division hierarchy
 * (never stale profiles.reporting_officer_id).
 *
 * Requires table aliases:
 *   profileAlias : e.g. 'p'
 *   roleAlias    : e.g. 'r'
 *   stationAlias : e.g. 's' or 'st'
 *   divAlias     : e.g. 'd' (optional; falls back to station.division_id)
 */
function buildAssessingOfficerSql(profileAlias = "p", roleAlias = "r", stationAlias = "s", divAlias = null) {
  const divExpr = divAlias ? `${divAlias}.id` : `${stationAlias}.division_id`;

  const smsSub = `(
    SELECT p_sms.full_name || ' (SMS)'
    FROM staff_station_postings ssp_sms
    JOIN profiles p_sms ON p_sms.id = ssp_sms.profile_id AND p_sms.status = 'active'
    JOIN roles r_sms ON r_sms.id = p_sms.role_id
    WHERE ssp_sms.station_id = ${stationAlias}.id
      AND ssp_sms.is_current = true
      AND r_sms.name IN ('SMS', 'Station Master Supervisor', 'STATION MASTER SUPERVISOR')
    LIMIT 1
  )`;

  const tiSub = `(
    SELECT p_ti.full_name || ' (TI)'
    FROM station_assignments sa_ti
    JOIN profiles p_ti ON p_ti.id = sa_ti.profile_id AND p_ti.status = 'active'
    WHERE sa_ti.station_id = ${stationAlias}.id
      AND sa_ti.assignment_type = 'TI_AREA'
      AND (sa_ti.assigned_to IS NULL OR sa_ti.assigned_to >= CURRENT_DATE)
    LIMIT 1
  )`;

  const aomSub = `(
    SELECT p_aom.full_name || ' (AOM)'
    FROM division_assignments da_aom
    JOIN profiles p_aom ON p_aom.id = da_aom.profile_id AND p_aom.status = 'active'
    JOIN roles r_aom ON r_aom.id = p_aom.role_id
    WHERE da_aom.division_id = ${divExpr}
      AND da_aom.is_current = true
      AND r_aom.name = 'AOM'
    LIMIT 1
  )`;

  const aomFallbackSub = `(
    SELECT p_aom2.full_name || ' (AOM)'
    FROM profiles p_aom2
    JOIN roles r_aom2 ON r_aom2.id = p_aom2.role_id
    WHERE p_aom2.status = 'active'
      AND r_aom2.name = 'AOM'
    LIMIT 1
  )`;

  const lobbySupSub = `(
    SELECT p_ls.full_name || ' (Lobby Supervisor)'
    FROM profiles p_ls
    WHERE p_ls.id = '439a8db6-2546-4858-abbc-3752f4acb536'
      AND p_ls.status = 'active'
    LIMIT 1
  )`;

  return `
    CASE
      WHEN ${roleAlias}.name IN ('PM', 'Pointsman', 'Shunting Master', 'SHUNTING MASTER', 'SHM')
        THEN COALESCE(${smsSub}, ${tiSub}, ${aomSub}, ${aomFallbackSub}, 'Not Assigned')
      WHEN ${roleAlias}.name IN ('SM', 'Station Master', 'STATION MASTER')
        THEN COALESCE(${smsSub}, ${tiSub}, ${aomSub}, ${aomFallbackSub}, 'Not Assigned')
      WHEN ${roleAlias}.name IN ('Cabin Master', 'CABIN MASTER')
        THEN COALESCE(${smsSub}, ${aomSub}, ${aomFallbackSub}, 'Not Assigned')
      WHEN ${roleAlias}.name IN ('SS', 'Station Master Incharge', 'STATION MASTER INCHARGE', 'Station Superintendent')
        THEN COALESCE(${smsSub}, ${tiSub}, ${aomSub}, ${aomFallbackSub}, 'Not Assigned')
      WHEN ${roleAlias}.name IN ('TM', 'Train Manager')
        THEN CASE
          WHEN ${stationAlias}.station_code = 'NGP' OR ${profileAlias}.reporting_officer_id = '439a8db6-2546-4858-abbc-3752f4acb536'
            THEN COALESCE(${lobbySupSub}, ${smsSub}, ${aomSub}, ${aomFallbackSub}, 'Not Assigned')
          ELSE COALESCE(${smsSub}, ${aomSub}, ${aomFallbackSub}, 'Not Assigned')
        END
      WHEN ${roleAlias}.name IN ('SMS', 'Station Master Supervisor', 'STATION MASTER SUPERVISOR', 'TI', 'Traffic Inspector')
        THEN COALESCE(${aomSub}, ${aomFallbackSub}, 'Not Assigned')
      WHEN ${roleAlias}.name IN ('AOM', 'SUPER_ADMIN')
        THEN 'Division / System Authority'
      ELSE COALESCE(${smsSub}, ${tiSub}, ${aomSub}, ${aomFallbackSub}, 'Not Assigned')
    END
  `;
}

module.exports = { buildAssessingOfficerSql };
