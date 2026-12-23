const pool = require("../../config/database");
const { getActiveTenure } = require("../../utils/tenure.util");

async function getPendingApprovalsForUser(userId, role, tenure = null) {
  const activeTenure = tenure || getActiveTenure();
  const query = `
    SELECT
      a.id,
      a.status,
      a.approval_status,
      a.assessed_role_code,
      a.assessor_role_code,
      COALESCE(NULLIF(assessor.designation, ''), (CASE WHEN a.assessor_role_code = 'TI' AND s_assessor.station_code IS NOT NULL THEN 'TI ' || s_assessor.station_code ELSE a.assessor_role_code END)) as assessor_designation,
      s_assessor.station_code as assessor_station_code,
      s_assessor.station_name as assessor_station_name,

      assessed.full_name as assessed_name,
      assessed.hrms_id as assessed_hrms_id,

      assessor.full_name as assessor_name,
      assessor.hrms_id as assessor_hrms_id,

      a.total_score,
      a.percentage,
      a.evaluated_at,
      a.assessment_type,
      a.assessment_cycle,
      s.station_name,
      s.station_code

    FROM assessments a
    JOIN profiles assessed
      ON assessed.id = a.assessed_user_id
    JOIN profiles assessor
      ON assessor.id = a.assessor_user_id
    LEFT JOIN staff_station_postings ssp
      ON ssp.profile_id = assessed.id AND ssp.is_current = true
    LEFT JOIN stations s
      ON s.id = ssp.station_id
    LEFT JOIN staff_station_postings ssp_assessor
      ON ssp_assessor.profile_id = assessor.id AND ssp_assessor.is_current = true
    LEFT JOIN stations s_assessor
      ON s_assessor.id = ssp_assessor.station_id
    WHERE a.status = 'completed'
      AND a.approval_status = 'pending_approval'
      AND a.tenure_year = $3
      AND a.tenure_phase = $4
      AND (
        -- Train Managers and supervisory/station roles ALWAYS route to AOM for approval (even after transfers)
        ($1 = 'AOM' AND (
          a.assessed_role_code IN (
            'TM', 'Train Manager',
            'SM', 'Station Master',
            'TI', 'Traffic Inspector',
            'Station Master Supervisor', 'STATION MASTER SUPERVISOR', 'SMS',
            'Cabin Master', 'CABIN MASTER',
            'SS', 'Station Master Incharge', 'STATION MASTER INCHARGE', 'Station Superintendent'
          )
          OR EXISTS (
            SELECT 1 FROM profiles p_cand
            JOIN roles r_cand ON r_cand.id = p_cand.role_id
            WHERE p_cand.id = a.assessed_user_id
              AND (
                r_cand.name IN ('TM', 'Train Manager', 'SM', 'Station Master', 'TI', 'Traffic Inspector', 'SMS', 'Station Master Supervisor', 'STATION MASTER SUPERVISOR', 'SS', 'Station Master Incharge', 'STATION MASTER INCHARGE', 'Cabin Master', 'CABIN MASTER')
                OR p_cand.role_id IN (SELECT id FROM roles WHERE name IN ('TM', 'SM', 'TI', 'SMS', 'SS', 'Cabin Master'))
              )
          )
          OR a.assessor_user_id = $2
        ))
        OR
        -- Active Station Master Supervisor sees PM, Shunting Master, and SM Incharge (SS) posted at their current station
        ($1 IN ('Station Master Supervisor', 'STATION MASTER SUPERVISOR', 'SMS', 'Station Master Supervisior', 'Station Master Supervisio')
         AND a.assessed_role_code IN ('PM', 'Pointsman', 'Shunting Master', 'SHUNTING MASTER', 'SHM', 'SS', 'Station Master Incharge', 'STATION MASTER INCHARGE', 'Station Superintendent')
         AND ssp.station_id = (SELECT station_id FROM staff_station_postings WHERE profile_id = $2 AND is_current = true LIMIT 1)
        )
        OR
        -- TI sees PM, Shunting Master, and SM Incharge (SS) in their TI_AREA when no active Station Master Supervisor exists at that station
        ($1 = 'TI'
         AND a.assessed_role_code IN ('PM', 'Pointsman', 'Shunting Master', 'SHUNTING MASTER', 'SHM', 'SS', 'Station Master Incharge', 'STATION MASTER INCHARGE', 'Station Superintendent')
         AND ssp.station_id IN (
           SELECT sa.station_id
           FROM station_assignments sa
           WHERE sa.profile_id = $2
             AND sa.assignment_type = 'TI_AREA'
             AND (sa.assigned_to IS NULL OR sa.assigned_to >= CURRENT_DATE)
         )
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
        OR
        -- Fallback for explicit reporting officer on non-supervisory staff when no active SMS oversees the station
        (a.assessed_role_code IN ('PM', 'Pointsman', 'Shunting Master', 'SHUNTING MASTER', 'SHM')
         AND assessed.reporting_officer_id = $2
         AND $1 NOT IN ('TI', 'AOM', 'Station Master Supervisor', 'STATION MASTER SUPERVISOR', 'SMS', 'Station Master Supervisior', 'Station Master Supervisio')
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
      )
    ORDER BY a.evaluated_at DESC;
  `;

  const result = await pool.query(query, [
    role,
    userId,
    activeTenure.year,
    activeTenure.phase,
  ]);

  return result.rows;
}

async function approveAssessment(
  assessmentId,
  approverId,
  approvalRemark
) {
  const query = `
    UPDATE assessments
    SET
      approval_status = 'approved',
      approved_by = $2,
      approved_at = now(),
      approval_remark = $3
    WHERE id = $1
      AND approval_status = 'pending_approval'
    RETURNING *;
  `;

  const result = await pool.query(query, [
    assessmentId,
    approverId,
    approvalRemark,
  ]);

  return result.rows[0];
}

async function rejectAssessment(
  assessmentId,
  approverId,
  rejectionReason
) {
  const query = `
    UPDATE assessments
    SET
      approval_status = 'rejected',
      rejected_by = $2,
      rejected_at = now(),
      rejection_reason = $3
    WHERE id = $1
      AND approval_status = 'pending_approval'
    RETURNING *;
  `;

  const result = await pool.query(query, [
    assessmentId,
    approverId,
    rejectionReason,
  ]);

  return result.rows[0];
}

async function modifyAssessmentDuringApproval(
  assessmentId,
  approverId,
  scores,
  modificationRemark,
  questionAnswers = null
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const hasQuestionAnswers = Array.isArray(questionAnswers) && questionAnswers.length > 0;
    const computedSectionTotals = {
      ALERTNESS: Number(scores.alertnessScore || 0),
      SAFETY_RECORD: Number(scores.safetyRecordScore || 0),
      LEADERSHIP: Number(scores.leadershipScore || 0),
      DISCIPLINE: Number(scores.disciplineScore || 0),
      APPEARANCE: Number(scores.appearanceScore || 0),
    };

    if (hasQuestionAnswers) {
      const sumsBySection = {};
      for (const qa of questionAnswers) {
        const sec = qa.sectionCode;
        if (!sec) continue;
        const marks = Math.max(0, Number(qa.marksAwarded || 0));
        sumsBySection[sec] = (sumsBySection[sec] || 0) + marks;
      }
      for (const sec of Object.keys(computedSectionTotals)) {
        if (sumsBySection[sec] !== undefined) {
          computedSectionTotals[sec] = sumsBySection[sec];
        }
      }
    }

    const query = `
      UPDATE assessments
      SET
        alertness_score = $1::int,
        safety_record_score = $2::int,
        leadership_score = $3::int,
        discipline_score = $4::int,
        appearance_score = $5::int,

        evaluation_score =
          $1::int + $2::int + $3::int + $4::int + $5::int,

        yes_no_score =
          $1::int + $2::int + $3::int + $4::int + $5::int,

        total_score =
          mcq_score + $1::int + $2::int + $3::int + $4::int + $5::int,

        percentage =
          ((mcq_score + $1::int + $2::int + $3::int + $4::int + $5::int)::numeric / COALESCE(NULLIF(max_marks, 0), 100)) * 100,

        modified_by = $6,
        modified_at = now(),
        modification_remark = $7
      WHERE id = $8
        AND approval_status = 'pending_approval'
      RETURNING *;
    `;

    const result = await client.query(query, [
      computedSectionTotals.ALERTNESS,
      computedSectionTotals.SAFETY_RECORD,
      computedSectionTotals.LEADERSHIP,
      computedSectionTotals.DISCIPLINE,
      computedSectionTotals.APPEARANCE,
      approverId,
      modificationRemark || null,
      assessmentId,
    ]);

    const updatedAssessment = result.rows[0];
    if (!updatedAssessment) {
      await client.query("ROLLBACK");
      return null;
    }

    if (hasQuestionAnswers) {
      for (const qa of questionAnswers) {
        const marksAwarded = Math.max(0, Number(qa.marksAwarded || 0));
        const isYes = marksAwarded > 0;
        const updRes = await client.query(
          `UPDATE assessment_yes_no_answers
           SET answer = $1, marks_awarded = $2
           WHERE assessment_id = $3 AND question_id = $4;`,
          [isYes, marksAwarded, assessmentId, qa.questionId]
        );
        if (updRes.rowCount === 0 && qa.sectionCode) {
          await client.query(
            `INSERT INTO assessment_yes_no_answers (assessment_id, question_id, section_code, answer, marks_awarded)
             VALUES ($1, $2, $3, $4, $5);`,
            [assessmentId, qa.questionId, qa.sectionCode, isYes, marksAwarded]
          );
        }
      }
    } else {
      // Fallback: Update individual yes/no answers to match modified section score
      const answersQuery = `
        SELECT aya.question_id, aya.section_code, ynq.marks_per_question
        FROM assessment_yes_no_answers aya
        JOIN yes_no_questions ynq ON ynq.id = aya.question_id
        WHERE aya.assessment_id = $1;
      `;
      const answersRes = await client.query(answersQuery, [assessmentId]);
      const answers = answersRes.rows;

      const grouped = {};
      for (const ans of answers) {
        if (!grouped[ans.section_code]) {
          grouped[ans.section_code] = [];
        }
        grouped[ans.section_code].push(ans);
      }

      for (const sectionCode of Object.keys(computedSectionTotals)) {
        const secAnswers = grouped[sectionCode] || [];
        if (secAnswers.length === 0) continue;

        const newScore = computedSectionTotals[sectionCode];
        const marksPerQ = secAnswers[0].marks_per_question || 1;
        const numYes = Math.min(secAnswers.length, Math.max(0, Math.round(newScore / marksPerQ)));

        secAnswers.sort((a, b) => a.question_id.localeCompare(b.question_id));

        for (let i = 0; i < secAnswers.length; i++) {
          const ans = secAnswers[i];
          const isYes = i < numYes;
          const marksAwarded = isYes ? marksPerQ : 0;

          await client.query(`
            UPDATE assessment_yes_no_answers
            SET answer = $1, marks_awarded = $2
            WHERE assessment_id = $3 AND question_id = $4;
          `, [isYes, marksAwarded, assessmentId, ans.question_id]);
        }
      }
    }

    await client.query("COMMIT");
    return updatedAssessment;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  getPendingApprovalsForUser,
  approveAssessment,
  rejectAssessment,
  modifyAssessmentDuringApproval,
};