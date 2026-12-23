const { logAction } = require("../audit/audit.service");
const { assertRecordInActiveTenure } = require("../../utils/tenure.util");
const {
  countActiveQuestions,
  createAssessmentRecord,
  getRandomQuestions,
  saveAssessmentQuestions,
  getAssessmentQuestions,
  getQuestionsWithCorrectAnswers,
  saveMcqAnswers,
  updateMcqScore,
  getYesNoQuestionsWithSections,
  saveYesNoAnswers,
  updateEvaluationScore,
  getAssessmentById,
  getAssessmentResult,
  getAssessmentsCreatedByUser,
  getPendingAssessmentsForUser,
  getPendingEvaluationsForAssessor,
  getAssessmentResultsForUser,
  saveEvaluationDraftAnswers,
  getEvaluationDraftAnswers,
  getEligibleStaff,
  getAssessorRoleStats,
  updateAssessmentOperationalDetails,
  getYesNoAnswersForAssessment,
  deleteAssessmentRecord,
  cancelAssessmentRecord,
  hasActiveAssessment,
  getEmployeeAssessmentHistory,
  getPmeRefStatusRepository,
  hasStationSupervisor,
} = require("./assessment.repository");

async function createAssessment({
  assessedUserId,
  assessorUserId,
  assessedRoleCode,
  assessorRoleCode,
  assessmentCycle,
  assessmentType,
  scheduledDate,
  dueDate,
  instructionsRemarks,
}) {

  const pool = require("../../config/database");
  const checkReportingRes = await pool.query(
    `SELECT p.reporting_officer_id, ro.status as reporting_officer_status, r.name as reporting_officer_role
     FROM profiles p
     LEFT JOIN profiles ro ON ro.id = p.reporting_officer_id
     LEFT JOIN roles r ON r.id = ro.role_id
     WHERE p.id = $1`,
    [assessedUserId]
  );
  const rawReportingOfficerId = checkReportingRes.rows[0]?.reporting_officer_id;
  const reportingOfficerStatus = checkReportingRes.rows[0]?.reporting_officer_status;
  const reportingOfficerRole = checkReportingRes.rows[0]?.reporting_officer_role;
  const reportingOfficerId = reportingOfficerStatus === 'active' ? rawReportingOfficerId : null;

  // Station In-Charge (SS / Cabin Master / SM) cannot create or conduct assessments for Station Masters
  if (assessedRoleCode === 'SM' && ['SS', 'Station Master Incharge', 'STATION MASTER INCHARGE', 'Cabin Master', 'CABIN MASTER', 'SM', 'Station Master', 'STATION MASTER'].includes(assessorRoleCode)) {
    throw new Error("The Station Master assessment must not be conducted by the Station In-Charge. Assessments must be conducted by the Traffic Inspector (TI).");
  }

  let finalAssessorUserId = assessorUserId;
  let finalAssessorRoleCode = assessorRoleCode;

  // AOM and SUPER_ADMIN are division authorities scheduling assessments.
  // Their creator identity must NEVER be replaced by the candidate's subordinate reporting officer.
  if (['AOM', 'SUPER_ADMIN'].includes(assessorRoleCode)) {
    finalAssessorUserId = assessorUserId;
    finalAssessorRoleCode = assessorRoleCode;
  } else if (reportingOfficerId && (assessmentType === 'Retest' || assessorRoleCode === 'TI')) {
    // If the assessed employee is an SM, ensure the assessor is NOT an SS / Cabin Master / SM
    if (assessedRoleCode === 'SM' && ['SS', 'Station Master Incharge', 'STATION MASTER INCHARGE', 'Cabin Master', 'CABIN MASTER', 'SM', 'Station Master', 'STATION MASTER'].includes(reportingOfficerRole)) {
      if (assessorRoleCode === 'TI') {
        finalAssessorUserId = assessorUserId;
        finalAssessorRoleCode = 'TI';
      } else {
        // Find the station's assigned TI
        const tiLookupRes = await pool.query(
          `SELECT sa.profile_id, r.name as role_name
           FROM staff_station_postings ssp
           JOIN station_assignments sa ON sa.station_id = ssp.station_id AND sa.assignment_type = 'TI_AREA' AND sa.assigned_to IS NULL
           JOIN profiles p ON p.id = sa.profile_id AND p.status = 'active'
           JOIN roles r ON r.id = p.role_id
           WHERE ssp.profile_id = $1 AND ssp.is_current = true
           LIMIT 1`,
          [assessedUserId]
        );
        if (tiLookupRes.rows[0]) {
          finalAssessorUserId = tiLookupRes.rows[0].profile_id;
          finalAssessorRoleCode = tiLookupRes.rows[0].role_name || 'TI';
        } else {
          finalAssessorUserId = assessorUserId;
          finalAssessorRoleCode = assessorRoleCode;
        }
      }
    } else if (
      reportingOfficerRole === 'TI' &&
      ['PM', 'Shunting Master', 'SHUNTING MASTER', 'SHM'].includes(assessedRoleCode) &&
      (await hasStationSupervisor(assessedUserId))
    ) {
      // Station has an active SMS; do not route PM/Shunting Master to a TI set during a prior transfer
      finalAssessorUserId = assessorUserId;
      finalAssessorRoleCode = assessorRoleCode;
    } else {
      finalAssessorUserId = reportingOfficerId;
      finalAssessorRoleCode = reportingOfficerRole || 'SS';
    }
  }

  if (['SM', 'Station Master', 'STATION MASTER'].includes(finalAssessorRoleCode) && finalAssessorUserId !== '439a8db6-2546-4858-abbc-3752f4acb536') {
    throw new Error("Station Masters do not have authority to create or conduct assessments.");
  }

  if (assessedRoleCode === 'SM' && ['SS', 'Station Master Incharge', 'STATION MASTER INCHARGE', 'Cabin Master', 'CABIN MASTER'].includes(finalAssessorRoleCode)) {
    throw new Error("The Station Master assessment must not be conducted by the Station In-Charge. Assessments must be conducted by the Traffic Inspector (TI).");
  }

  if (finalAssessorUserId === '75524970-3891-4321-9e96-2c0002d601a3' && ['TM', 'Train Manager'].includes(assessedRoleCode)) {
    throw new Error("P D Raut cannot create or conduct assessments for Train Managers.");
  }

  if (['AOM', 'SUPER_ADMIN'].includes(assessorRoleCode)) {
    // AOM and Super Admin have division-wide authority to schedule assessments for all operational roles
  } else if (reportingOfficerId !== finalAssessorUserId && assessmentType !== 'Retest' && assessmentCycle !== 'Retest after Counseling') {
    validateAssessmentHierarchy(
      finalAssessorRoleCode,
      assessedRoleCode,
      finalAssessorUserId
    );
  }

  if (
    assessmentType !== 'Retest' &&
    assessmentCycle !== 'Retest after Counseling' &&
    assessorRoleCode === "TI" &&
    finalAssessorRoleCode === "TI"
  ) {
    if (assessedRoleCode === "TM" || assessedRoleCode === "Train Manager") {
      throw new Error("TI cannot conduct assessments for Train Managers. Train Managers are assessed by Station Supervisors.");
    }
    const hasSms = await hasStationSupervisor(assessedUserId);
    if (hasSms) {
      throw new Error(
        "This station has an assigned Station Master Supervisor. TI cannot assess staff of this station."
      );
    }
  }

  if (assessmentType !== 'Retest' && assessmentCycle !== 'Retest after Counseling' && ['SS', 'Cabin Master', 'CABIN MASTER'].includes(finalAssessorRoleCode)) {
    const hasSms = await hasStationSupervisor(assessedUserId);
    if (hasSms) {
      throw new Error(
        "This station has an assigned Station Master Supervisor. Station Master Supervisor conducts assessments for this station."
      );
    }
  }

  const activeExists = await hasActiveAssessment(assessedUserId);
  if (activeExists) {
    throw new Error("This employee already has an active assessment cycle.");
  }

  // Block scheduling retests for staff who already completed & got approved in the current tenure with Category A or B
  const { getActiveTenure } = require("../../utils/tenure.util");
  const activeTenure = getActiveTenure();
  const completedTenureCheck = await pool.query(
    `SELECT sc.category_code
     FROM assessments a
     LEFT JOIN LATERAL (
       SELECT ec_inner.category_id
       FROM employee_categories ec_inner
       WHERE ec_inner.profile_id = a.assessed_user_id
         AND ec_inner.tenure_year = $2
         AND ec_inner.tenure_phase = $3
       ORDER BY ec_inner.created_at DESC
       LIMIT 1
     ) ec ON true
     LEFT JOIN staff_categories sc ON sc.id = ec.category_id
     WHERE a.assessed_user_id = $1
       AND a.tenure_year = $2
       AND a.tenure_phase = $3
       AND a.status = 'completed'
       AND a.approval_status = 'approved'
     ORDER BY a.approved_at DESC NULLS LAST, a.created_at DESC
     LIMIT 1`,
    [assessedUserId, activeTenure.year, activeTenure.phase]
  );
  const currentTenureCat = (completedTenureCheck.rows[0]?.category_code || "").toUpperCase();
  if (currentTenureCat === "A" || currentTenureCat === "B") {
    throw new Error(
      `This employee has already completed an assessment in the current tenure with Category ${currentTenureCat}. Retest scheduling is disabled for Category A/B staff for the remainder of the tenure.`
    );
  }

  // Auto-assign assessment cycle strictly based on candidate's current-tenure category:
  // New tenure / uncategorized -> Half Yearly Assessment
  // Category C                 -> Quarterly Assessment
  // Category D                 -> Monthly Assessment
  let finalAssessmentCycle = "Half Yearly Assessment";
  if (currentTenureCat === "C") {
    finalAssessmentCycle = "Quarterly Assessment";
  } else if (currentTenureCat === "D") {
    finalAssessmentCycle = "Monthly Assessment";
  }

  const totalQuestions =
    await countActiveQuestions(assessedRoleCode);

  if (totalQuestions === 0) {
    throw new Error(`No questions are present for this role`);
  } else if (totalQuestions < 25) {
    throw new Error(
      `Not enough active questions available for ${assessedRoleCode} assessment`
    );
  }

  const assessment = await createAssessmentRecord({
    assessedUserId,
    assessorUserId: finalAssessorUserId,
    assessedRoleCode,
    assessorRoleCode: finalAssessorRoleCode,
    assessmentCycle: finalAssessmentCycle,
    assessmentType,
    scheduledDate,
    dueDate,
    instructionsRemarks,
  });

  const questions = await getRandomQuestions(
    assessedRoleCode,
    25
  );

  await saveAssessmentQuestions(
    assessment.id,
    questions
  );

  await logAction(
    assessorUserId,
    "ASSESSMENT_CREATED",
    "ASSESSMENT",
    assessment.id,
    null,
    assessment,
    `Assessment scheduled and activated for user ${assessedUserId}`
  );

  return assessment;
}

async function listAssessmentQuestions(assessmentId, userId, userRole) {
  await verifyAssessmentAccess(assessmentId, userId, userRole);

  return await getAssessmentQuestions(assessmentId);
}

function validateAssessmentHierarchy(
  assessorRoleCode,
  assessedRoleCode,
  assessorId
) {
  if (assessorRoleCode === "SUPER_ADMIN") {
    return;
  }

  // Station In-Charge must not assess Station Masters
  if (assessedRoleCode === 'SM' && ['SS', 'Station Master Incharge', 'STATION MASTER INCHARGE', 'Cabin Master', 'CABIN MASTER', 'SM', 'Station Master', 'STATION MASTER'].includes(assessorRoleCode)) {
    throw new Error(
      "The Station Master assessment must not be conducted by the Station In-Charge. Assessments must be conducted by the Traffic Inspector (TI)."
    );
  }

  const allowedMap = {
    SM: [],
    SS: ["PM", "Shunting Master", "SHUNTING MASTER", "SHM", "Cabin Master", "CABIN MASTER"],
    "Cabin Master": ["PM", "Shunting Master", "SHUNTING MASTER", "SHM"],
    "CABIN MASTER": ["PM", "Shunting Master", "SHUNTING MASTER", "SHM"],
    TI: ["SM", "SS", "Station Master Incharge", "STATION MASTER INCHARGE", "PM", "Pointsman", "Shunting Master", "SHUNTING MASTER", "SHM"],
    "Station Master Supervisor": ["SM", "SS", "Cabin Master", "CABIN MASTER", "PM", "Pointsman", "Shunting Master", "SHUNTING MASTER", "SHM", "TM", "Train Manager"],
    SMS: ["SM", "SS", "Cabin Master", "CABIN MASTER", "PM", "Pointsman", "Shunting Master", "SHUNTING MASTER", "SHM", "TM", "Train Manager"],
    "STATION MASTER SUPERVISOR": ["SM", "SS", "Cabin Master", "CABIN MASTER", "PM", "Pointsman", "Shunting Master", "SHUNTING MASTER", "SHM", "TM", "Train Manager"],
    AOM: ["TI", "Station Master Supervisor", "SMS", "STATION MASTER SUPERVISOR"],
  };

  // Exception for Anant Kakirwar (Lobby Supervisor) - exclusively manages Train Managers
  if (assessorId === '439a8db6-2546-4858-abbc-3752f4acb536' && ['SM', 'SS', 'Cabin Master', 'CABIN MASTER'].includes(assessorRoleCode)) {
    allowedMap[assessorRoleCode] = ["TM", "Train Manager"];
  }

  // Exception for P D Raut - strictly excluded from Train Managers
  if (assessorId === '75524970-3891-4321-9e96-2c0002d601a3') {
    allowedMap[assessorRoleCode] = (allowedMap[assessorRoleCode] || []).filter(
      r => r !== 'TM' && r !== 'Train Manager'
    );
  }

  const allowedRoles =
    allowedMap[assessorRoleCode] || [];

  if (!allowedRoles.includes(assessedRoleCode)) {
    throw new Error(
      `${assessorRoleCode} cannot create assessment for ${assessedRoleCode}`
    );
  }
}

async function submitMcqAnswers(assessmentId, userId, submittedAnswers) {
  const correctAnswers =
    await getQuestionsWithCorrectAnswers(assessmentId);

  const assessment = await getAssessmentById(assessmentId);
  if (assessment.assessed_user_id !== userId) {
    throw new Error("Only assessed employee can submit MCQ exam");
  }
  if (!assessment) {
    throw new Error("Assessment not found");
  }

  if (assessment.status !== "created") {
    throw new Error("MCQ exam already submitted or assessment is not open");
  }

  if (submittedAnswers.length !== correctAnswers.length) {
    throw new Error(
      `All ${correctAnswers.length} questions must be answered before submission`
    );
  }

  const correctAnswerMap = new Map();

  correctAnswers.forEach((q) => {
    correctAnswerMap.set(
      q.question_id,
      q.correct_answer
    );
  });

  let mcqScore = 0;

  const answersToSave = submittedAnswers.map((answer) => {
    const correctAnswer =
      correctAnswerMap.get(answer.questionId);

    const isCorrect =
      correctAnswer === answer.selectedAnswer;

    if (isCorrect) {
      mcqScore++;
    }

    return {
      questionId: answer.questionId,
      selectedAnswer: answer.selectedAnswer,
      isCorrect,
    };
  });

  await saveMcqAnswers(
    assessmentId,
    answersToSave
  );

  const updatedAssessment =
    await updateMcqScore(assessmentId, mcqScore);

  return updatedAssessment;
}

/**
 * Verifies whether a user is authorized to evaluate, save draft, or view evaluation draft
 * for an assessment—accounting for designated assessors as well as active replacement
 * supervisors when the original assessor has retired or transferred.
 */
async function assertCanEvaluateAssessment(assessment, userId, actionLabel = "submit evaluation") {
  assertRecordInActiveTenure(assessment, "assessment");
  const pool = require("../../config/database");
  const userRoleRes = await pool.query(
    `SELECT r.name, p.status FROM profiles p JOIN roles r ON r.id = p.role_id WHERE p.id = $1`,
    [userId]
  );
  const userRoleName = userRoleRes.rows[0]?.name;
  const assessedRole = assessment.assessed_role_code;
  const isAssessedSm = ['SM', 'Station Master', 'STATION MASTER'].includes(assessedRole);
  const isAssessedTm = ['TM', 'Train Manager'].includes(assessedRole);

  if (['SM', 'Station Master', 'STATION MASTER'].includes(userRoleName) && userId !== '439a8db6-2546-4858-abbc-3752f4acb536') {
    throw new Error("Station Masters do not have authority to evaluate assessments.");
  }

  if (isAssessedSm && ['SS', 'Station Master Incharge', 'STATION MASTER INCHARGE', 'Cabin Master', 'CABIN MASTER', 'SM', 'Station Master', 'STATION MASTER'].includes(userRoleName)) {
    throw new Error("The Station Master assessment must not be conducted or evaluated by the Station In-Charge. Assessments must be evaluated by the Traffic Inspector (TI).");
  }

  if (userRoleName === 'TI' && isAssessedTm) {
    throw new Error("TI does not have authority to evaluate Train Managers.");
  }

  if (userId === '75524970-3891-4321-9e96-2c0002d601a3' && isAssessedTm) {
    throw new Error(`P D Raut does not have authority to ${actionLabel} for Train Managers.`);
  }

  if (assessment.assessed_user_id === userId) {
    throw new Error(`You cannot ${actionLabel} for your own assessment.`);
  }

  // AOM and SUPER_ADMIN have division-level authority to evaluate any assessment
  if (['AOM', 'SUPER_ADMIN'].includes(userRoleName)) {
    return;
  }

  if (assessment.assessor_user_id === userId) {
    return;
  }

  const checkAuthRes = await pool.query(
    `SELECT 
       (
         p_user.status = 'active'
         AND (
           r_user.name IN ('AOM', 'SUPER_ADMIN')
           OR (
             -- Designated reporting officer of the candidate
             EXISTS (
               SELECT 1 FROM profiles sub
               WHERE sub.id = $1 AND sub.reporting_officer_id = $2
             )
           )
           OR (
             r_user.name = 'TI'
             AND NOT $4::boolean
             AND EXISTS (
               SELECT 1
               FROM staff_station_postings ssp
               JOIN station_assignments sa ON sa.station_id = ssp.station_id 
                 AND sa.assignment_type = 'TI_AREA' 
                 AND (sa.assigned_to IS NULL OR sa.assigned_to >= CURRENT_DATE)
               WHERE ssp.profile_id = $1 AND ssp.is_current = true AND sa.profile_id = $2
             )
           )
           OR (
             (
               ($3::boolean AND r_user.name IN ('SMS', 'Station Master Supervisor', 'STATION MASTER SUPERVISOR'))
               OR
               (NOT $3::boolean AND r_user.name IN ('Cabin Master', 'CABIN MASTER', 'SS', 'Station Master Incharge', 'STATION MASTER INCHARGE', 'SMS', 'Station Master Supervisor', 'STATION MASTER SUPERVISOR'))
             )
             AND (
               -- Active supervisor at candidate's current station
               EXISTS (
                 SELECT 1 
                 FROM staff_station_postings ssp1
                 JOIN staff_station_postings ssp2 ON ssp1.station_id = ssp2.station_id
                 WHERE ssp1.profile_id = $1 
                   AND ssp2.profile_id = $2 
                   AND ssp1.is_current = true 
                   AND ssp2.is_current = true
               )
               OR
               -- Succession: active replacement supervisor at the station of the original assessor (e.g. after retirement/transfer)
               EXISTS (
                 SELECT 1
                 FROM staff_station_postings ssp_orig
                 JOIN staff_station_postings ssp_new ON ssp_orig.station_id = ssp_new.station_id
                 WHERE ssp_orig.profile_id = $5
                   AND ssp_new.profile_id = $2
                   AND ssp_new.is_current = true
               )
             )
           )
           OR (
             -- Active Station Master Supervisor can evaluate Train Managers (who do not have fixed station postings)
             $4::boolean
             AND r_user.name IN ('SMS', 'Station Master Supervisor', 'STATION MASTER SUPERVISOR')
           )
           OR (
             $2 = '439a8db6-2546-4858-abbc-3752f4acb536'
             AND $4::boolean
             AND EXISTS (
               SELECT 1 FROM profiles sub
               LEFT JOIN staff_station_postings ssp ON ssp.profile_id = sub.id AND ssp.is_current = true
               LEFT JOIN stations st ON st.id = ssp.station_id
               WHERE sub.id = $1
                 AND (sub.reporting_officer_id = $2 OR st.station_code = 'NGP' OR st.id = '7a4f242d-79e6-4eb8-bef8-61eef42136dc')
             )
           )
         )
       ) as "isStationAuthority"
     FROM profiles p_user
     JOIN roles r_user ON r_user.id = p_user.role_id
     WHERE p_user.id = $2`,
    [assessment.assessed_user_id, userId, isAssessedSm, isAssessedTm, assessment.assessor_user_id]
  );

  const isStationAuthority = checkAuthRes.rows[0]?.isStationAuthority || false;
  if (!isStationAuthority) {
    throw new Error(`Only designated assessor or authorized supervisor can ${actionLabel}`);
  }
}

async function submitEvaluation(assessmentId, userId, submittedAnswers, operationalDetails) {

  const assessment = await getAssessmentById(assessmentId);

  if (!assessment) {
    throw new Error("Assessment not found");
  }

  await assertCanEvaluateAssessment(assessment, userId, "submit evaluation");

  const isMcqSubmitted = assessment.status === "mcq_submitted";
  const isUnapprovedCompleted = assessment.status === "completed" && ["pending_approval", "rejected"].includes(assessment.approval_status);

  if (!isMcqSubmitted && !isUnapprovedCompleted) {
    throw new Error(
      "Evaluation already approved and locked, or MCQ exam is not completed"
    );
  }

  if (!operationalDetails || (operationalDetails.pmeStatus || '').toLowerCase() !== 'fit') {
    throw new Error(
      "Cannot submit evaluation: PME status must be 'Fit'. If candidate is Unfit, evaluation remains in Pending draft status."
    );
  }

  if (!operationalDetails.alcoholicStatus) {
    throw new Error(
      "Cannot submit evaluation: Alcoholic status is mandatory."
    );
  }
  const roleCode = assessment.assessed_role_code;

  const questions =
    await getYesNoQuestionsWithSections(roleCode);

  if (submittedAnswers.length !== questions.length) {
    throw new Error(
      `All ${questions.length} Yes/No questions must be answered`
    );
  }

  const questionMap = new Map();

  questions.forEach((q) => {
    questionMap.set(q.question_id, q);
  });

  const sectionScores = {
    ALERTNESS: 0,
    SAFETY_RECORD: 0,
    LEADERSHIP: 0,
    DISCIPLINE: 0,
    APPEARANCE: 0,
  };

  const answersToSave = submittedAnswers.map((answer) => {
    const question = questionMap.get(answer.questionId);

    if (!question) {
      throw new Error("Invalid Yes/No question submitted");
    }

    const maxMarks = question.marks_per_question || 0;
    let marksAwarded = 0;
    if (answer.marksAwarded !== undefined && answer.marksAwarded !== null) {
      marksAwarded = Math.min(maxMarks, Math.max(0, parseInt(answer.marksAwarded, 10) || 0));
    } else {
      marksAwarded = answer.answer ? maxMarks : 0;
    }

    sectionScores[question.section_code] += marksAwarded;

    return {
      questionId: answer.questionId,
      sectionCode: question.section_code,
      answer: marksAwarded > 0,
      marksAwarded,
    };
  });

  await saveYesNoAnswers(assessmentId, answersToSave);

  if (operationalDetails) {
    await updateAssessmentOperationalDetails(assessmentId, operationalDetails);
  }

  const completedAssessment = await updateEvaluationScore(
    assessmentId,
    sectionScores
  );

  await logAction(
    userId,
    "ASSESSMENT_COMPLETED",
    "ASSESSMENT",
    assessmentId,
    null,
    completedAssessment,
    `Evaluation completed for assessment ${assessmentId}`
  );

  return completedAssessment;
}

async function fetchAssessmentResult(assessmentId, userId, userRole) {
  await verifyAssessmentAccess(assessmentId, userId, userRole);

  const result = await getAssessmentResult(assessmentId);

  if (!result) {
    throw new Error("Assessment result not found");
  }

  return result;
}

async function verifyAssessmentAccess(assessmentId, userId, userRole) {
  const assessment = await getAssessmentById(assessmentId);

  if (!assessment) {
    throw new Error("Assessment not found");
  }

  if (userId === '75524970-3891-4321-9e96-2c0002d601a3' && ['TM', 'Train Manager'].includes(assessment.assessed_role_code)) {
    throw new Error("You are not allowed to access Train Manager assessments");
  }

  if (userRole === "SUPER_ADMIN") {
    return assessment;
  }

  const pool = require("../../config/database");
  const checkReportingRes = await pool.query(
    "SELECT reporting_officer_id FROM profiles WHERE id = $1",
    [assessment.assessed_user_id]
  );
  const reportingOfficerId = checkReportingRes.rows[0]?.reporting_officer_id;

  const isAssessor =
    assessment.assessor_user_id === userId;

  const isAssessedUser =
    assessment.assessed_user_id === userId;

  const assessedRole = assessment.assessed_role_code;
  let isApprover =
    (userRole === "TI" && ["PM", "Shunting Master", "SHUNTING MASTER", "SHM", "SM", "Station Master", "SS", "Station Master Incharge", "STATION MASTER INCHARGE", "Cabin Master", "CABIN MASTER"].includes(assessedRole)) ||
    (["SMS", "Station Master Supervisor", "STATION MASTER SUPERVISOR"].includes(userRole) && ["PM", "Shunting Master", "SHUNTING MASTER", "SHM", "SM", "Station Master", "SS", "Station Master Incharge", "STATION MASTER INCHARGE", "Cabin Master", "CABIN MASTER", "TM", "Train Manager"].includes(assessedRole)) ||
    (userRole === "AOM" && ["SM", "Station Master", "TM", "Train Manager", "TI", "Traffic Inspector", "Station Master Supervisor", "STATION MASTER SUPERVISOR", "SMS", "Cabin Master", "CABIN MASTER"].includes(assessedRole));

  if (reportingOfficerId === userId) {
    isApprover = true;
  }

  let isStationAuthority = false;
  const targetRoles = [
    "SM", "Station Master", "STATION MASTER",
    "Cabin Master", "CABIN MASTER",
    "SS", "Station Master Incharge", "STATION MASTER INCHARGE",
    "SMS", "Station Master Supervisor", "STATION MASTER SUPERVISOR"
  ];
  if (targetRoles.includes(userRole)) {
    const checkStationRes = await pool.query(
      `SELECT EXISTS (
        SELECT 1 
        FROM staff_station_postings ssp1
        JOIN staff_station_postings ssp2 ON ssp1.station_id = ssp2.station_id
        WHERE ssp1.profile_id = $1 
          AND ssp2.profile_id = $2 
          AND ssp1.is_current = true 
          AND ssp2.is_current = true
       ) as shares_station`,
      [assessment.assessed_user_id, userId]
    );
    isStationAuthority = checkStationRes.rows[0]?.shares_station || false;
  } else if (userRole === "TI" && !["TM", "Train Manager"].includes(assessedRole)) {
    const checkTiRes = await pool.query(
      `SELECT EXISTS (
        SELECT 1
        FROM staff_station_postings ssp
        JOIN station_assignments sa ON sa.station_id = ssp.station_id
          AND sa.assignment_type = 'TI_AREA'
          AND sa.assigned_to IS NULL
        WHERE ssp.profile_id = $1
          AND ssp.is_current = true
          AND sa.profile_id = $2
      ) as in_ti_area`,
      [assessment.assessed_user_id, userId]
    );
    isStationAuthority = checkTiRes.rows[0]?.in_ti_area || false;
  }

  if (!isAssessor && !isAssessedUser && !isApprover && !isStationAuthority) {
    throw new Error("You are not allowed to access this assessment");
  }

  return assessment;
}

async function listCreatedAssessments(userId) {
  return await getAssessmentsCreatedByUser(userId);
}

async function listPendingAssessments(userId) {
  return await getPendingAssessmentsForUser(userId);
}

async function listPendingEvaluations(userId) {
  return await getPendingEvaluationsForAssessor(userId);
}

async function listMyResults(userId) {
  return await getAssessmentResultsForUser(userId);
}

async function saveEvaluationDraftService(
  assessmentId,
  assessorId,
  answers,
  operationalDetails
) {
  const assessment =
    await getAssessmentById(
      assessmentId
    );

  if (!assessment) {
    throw new Error(
      "Assessment not found"
    );
  }

  await assertCanEvaluateAssessment(assessment, assessorId, "save draft");

  if (operationalDetails) {
    await updateAssessmentOperationalDetails(assessmentId, operationalDetails);
  }

  return await saveEvaluationDraftAnswers(
    assessmentId,
    answers
  );
}

async function getEvaluationDraftService(
  assessmentId,
  userId
) {
  const assessment =
    await getAssessmentById(assessmentId);

  if (!assessment) {
    throw new Error("Assessment not found");
  }

  await assertCanEvaluateAssessment(assessment, userId, "view evaluation draft");

  return await getEvaluationDraftAnswers(
    assessmentId
  );
}

async function getEligibleStaffService(assessorId, assessorRole, roleCode, filters) {
  validateAssessmentHierarchy(assessorRole, roleCode, assessorId);
  return await getEligibleStaff(assessorId, assessorRole, roleCode, filters);
}

async function getAssessorRoleStatsService(assessorId, assessorRole) {
  return await getAssessorRoleStats(assessorId, assessorRole);
}

async function getAssessmentAnswersService(assessmentId, userId, userRole) {
  await verifyAssessmentAccess(assessmentId, userId, userRole);
  return await getYesNoAnswersForAssessment(assessmentId);
}

async function deactivateAssessment(assessmentId, userId, userRole) {
  const assessment = await getAssessmentById(assessmentId);
  if (!assessment) {
    throw new Error("Assessment not found");
  }

  if (assessment.assessor_user_id !== userId && userRole !== "SUPER_ADMIN") {
    throw new Error("Only the assessor who activated the MCQ can deactivate it");
  }

  if (!['created', 'mcq_access_sent', 'mcq_pending'].includes(assessment.status)) {
    throw new Error("MCQ exam has already been attempted/submitted and cannot be deactivated");
  }

  await deleteAssessmentRecord(assessmentId);

  // Log audit action
  await logAction(
    userId,
    "ASSESSMENT_DEACTIVATED",
    "ASSESSMENT",
    assessmentId,
    null,
    assessment,
    `MCQ Exam deactivated for user ${assessment.assessed_user_id}`
  );

  return { success: true };
}

async function cancelAssessment(assessmentId, reason, userId, userRole) {
  const assessment = await getAssessmentById(assessmentId);
  if (!assessment) {
    throw new Error("Assessment not found");
  }

  if (assessment.assessor_user_id !== userId && userRole !== "SUPER_ADMIN") {
    throw new Error("Only the assigned assessor or super admin can cancel this assessment");
  }

  const disallowedStatuses = ['mcq_submitted', 'evaluated', 'completed', 'pending_approval', 'approved', 'evaluation_submitted'];
  if (disallowedStatuses.includes(assessment.status)) {
    throw new Error("Cannot cancel assessment after candidate has attempted the MCQ exam");
  }

  const activeStatuses = ['scheduled', 'mcq_access_sent', 'mcq_pending', 'created'];
  if (!activeStatuses.includes(assessment.status)) {
    throw new Error(`Cannot cancel assessment with status: ${assessment.status}`);
  }

  const cancelledAssessment = await cancelAssessmentRecord(assessmentId, reason);

  await logAction(
    userId,
    "ASSESSMENT_CANCELLED",
    "ASSESSMENT",
    assessmentId,
    null,
    cancelledAssessment,
    `Assessment cancelled by user ${userId}. Reason: ${reason}`
  );

  return cancelledAssessment;
}

async function getEmployeeAssessmentHistoryService(employeeId) {
  return await getEmployeeAssessmentHistory(employeeId);
}

async function getPmeRefStatusService(userId) {
  const { records, profile } = await getPmeRefStatusRepository(userId);

  // PME filtering and computation
  const pmeHistory = [];
  let pmeLastDate = profile.pme_done || null;
  let pmeNextDueDate = profile.pme_due || null;
  let pmeCurrentStatus = null;
  let pmeTotalCompleted = 0;
  let pmePendingScheduled = 0;
  let pmeExpiredOverdue = 0;

  // REF filtering and computation
  const refHistory = [];
  let refLastDate = profile.ref_done || null;
  let refNextDueDate = profile.ref_due || null;
  let refCurrentStatus = null;
  let refTotalCompleted = 0;
  let refPendingScheduled = 0;
  let refExpiredCancelled = 0;

  const now = new Date();

  records.forEach((row) => {
    const isPmeRow = row.pme_status && row.pme_status.trim() !== '';
    const isRefRow = row.ref_status && row.ref_status.trim() !== '';

    // Process PME history
    if (isPmeRow) {
      pmeHistory.push({
        id: row.id,
        pmeDate: row.evaluated_at || row.created_at,
        pmeStatus: row.pme_status,
        conductedBy: row.assessor_name || '—',
        nextDueDate: row.due_date || '—',
        medicalFitnessStatus: row.pme_status,
        remarks: row.remarks || '—',
      });

      if (row.status === 'completed' && row.approval_status === 'approved') {
        pmeTotalCompleted++;
        if (!pmeCurrentStatus) {
          pmeCurrentStatus = row.pme_status;
        }
        if (!pmeLastDate) {
          pmeLastDate = row.evaluated_at || row.created_at;
          pmeNextDueDate = row.due_date;
        }
      }
    }

    // Process REF history
    if (isRefRow) {
      refHistory.push({
        id: row.id,
        trainingDate: row.evaluated_at || row.created_at,
        refStatus: row.ref_status,
        conductedBy: row.assessor_name || '—',
        nextDueDate: row.due_date || '—',
        remarks: row.remarks || '—',
      });

      if (row.status === 'completed' && row.approval_status === 'approved') {
        refTotalCompleted++;
        if (!refCurrentStatus) {
          refCurrentStatus = row.ref_status;
        }
        if (!refLastDate) {
          refLastDate = row.evaluated_at || row.created_at;
          refNextDueDate = row.due_date;
        }
      }
    }

    // Pending / Scheduled and Expired checks
    if (row.status !== 'completed' && row.status !== 'cancelled') {
      const isOverdue = row.due_date && new Date(row.due_date) < now;

      if (isPmeRow) {
        if (isOverdue) pmeExpiredOverdue++;
        else pmePendingScheduled++;
      }

      if (isRefRow) {
        if (isOverdue) refExpiredCancelled++;
        else refPendingScheduled++;
      }
    }

    if (row.status === 'cancelled') {
      if (isRefRow) {
        refExpiredCancelled++;
      }
    }
  });

  if (pmeNextDueDate && new Date(pmeNextDueDate) < now) {
    pmeCurrentStatus = 'Overdue';
    if (pmeExpiredOverdue === 0) {
      pmeExpiredOverdue = 1;
    }
  }

  if (refNextDueDate && new Date(refNextDueDate) < now) {
    refCurrentStatus = 'Overdue';
    if (refExpiredCancelled === 0) {
      refExpiredCancelled = 1;
    }
  }

  return {
    pme: {
      lastDate: pmeLastDate,
      nextDueDate: pmeNextDueDate,
      currentStatus: pmeCurrentStatus || '—',
      totalCompleted: pmeTotalCompleted,
      pendingScheduled: pmePendingScheduled,
      expiredOverdue: pmeExpiredOverdue,
      history: pmeHistory,
    },
    ref: {
      lastDate: refLastDate,
      nextDueDate: refNextDueDate,
      currentStatus: refCurrentStatus || '—',
      totalCompleted: refTotalCompleted,
      pendingScheduled: refPendingScheduled,
      expiredCancelled: refExpiredCancelled,
      history: refHistory,
    }
  };
}

module.exports = {
  createAssessment,
  validateAssessmentHierarchy,
  listAssessmentQuestions,
  submitMcqAnswers,
  submitEvaluation,
  fetchAssessmentResult,
  verifyAssessmentAccess,
  listCreatedAssessments,
  listPendingAssessments,
  listPendingEvaluations,
  listMyResults,
  saveEvaluationDraftService,
  getEvaluationDraftService,
  getEligibleStaffService,
  getAssessorRoleStatsService,
  getYesNoQuestionsWithSections,
  getAssessmentAnswersService,
  deactivateAssessment,
  cancelAssessment,
  getEmployeeAssessmentHistoryService,
  getPmeRefStatusService,
};