const db = require("./dashboard.repository");

// ==========================================
// SERVICE LEVEL HELPERS
// ==========================================

function getRiskLevel(categoryCode) {
  if (categoryCode === "A") return "LOW";
  if (categoryCode === "B" || categoryCode === "C") return "MEDIUM";
  if (categoryCode === "D") return "HIGH";
  return "NOT_CATEGORIZED";
}

function formatYyyyMm(dateVal) {
  if (!dateVal) return null;
  const d = new Date(dateVal);
  if (isNaN(d.getTime())) return null;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function yyyyMmToMonthName(yyyyMm) {
  if (!yyyyMm) return "";
  const parts = yyyyMm.split("-");
  if (parts.length !== 2) return yyyyMm;
  const [year, month] = parts;
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const mIndex = parseInt(month, 10) - 1;
  if (mIndex < 0 || mIndex > 11) return yyyyMm;
  return `${months[mIndex]} ${year}`;
}

function fillRoleDistribution(dbRoles) {
  const result = {
    PM: 0,
    SM: 0,
    TM: 0,
    "STATION MASTER SUPERVISOR": 0,
    "CABIN MASTER": 0,
    "SHUNTING MASTER": 0,
    SS: 0,
    TI: 0
  };
  if (Array.isArray(dbRoles)) {
    dbRoles.forEach((r) => {
      let name = (r.role || "").toUpperCase().trim();

      // Normalize aliases/casing/typos to canonical keys in result
      if (name === "POINTSMAN" || name === "POINTSMEN") {
        name = "PM";
      } else if (name === "STATION MASTER" || name === "STATION MASTERS") {
        name = "SM";
      } else if (name === "TRAIN MANAGER" || name === "TRAIN MANAGERS") {
        name = "TM";
      } else if (name === "TRAFFIC INSPECTOR" || name === "TRAFFIC INSPECTORS") {
        name = "TI";
      } else if (name === "SMS" || name === "STATION MASTER SUPERVISOR" || name === "STATION MASTER SUPERVISIOR" || name === "STATION MASTER SUPERVISIO") {
        name = "STATION MASTER SUPERVISOR";
      } else if (name === "SHM" || name === "SHUNTING MASTER" || name === "SHUNTING_MASTER") {
        name = "SHUNTING MASTER";
      } else if (name === "CM" || name === "CABIN MASTER" || name === "CABIN_MASTER") {
        name = "CABIN MASTER";
      } else if (name === "SS" || name === "STATION MASTER INCHARGE" || name === "STATION_MASTER_INCHARGE" || name === "SM INCHARGE") {
        name = "SS";
      }

      if (name in result) {
        result[name] += r.count || 0;
      }
    });
  }
  return Object.keys(result).map((role) => ({
    role,
    count: result[role],
  }));
}

function fillCategoryDistribution(dbCats) {
  const result = { A: 0, B: 0, C: 0, D: 0 };
  if (Array.isArray(dbCats)) {
    dbCats.forEach((c) => {
      const code = (c.category || "").toUpperCase();
      if (code in result) {
        result[code] = c.count || 0;
      }
    });
  }
  return Object.keys(result).map((category) => ({
    category,
    count: result[category],
  }));
}

function makeSafetyCompliance(completedCount, pendingCount) {
  const total = completedCount + pendingCount;
  const completionRate =
    total > 0 ? Math.round((completedCount / total) * 100) : 0; // fallback to 0 if no assessments yet
  return [
    {
      label: "Overall Safety Compliance",
      percentage: completionRate,
    },
    {
      label: "PME Completion Rate",
      percentage: 0,
    },
    {
      label: "REF Completion Rate",
      percentage: 0,
    },
    {
      label: "Incident Reporting Compliance",
      percentage: 0,
    },
    {
      label: "Disciplinary Clean Record",
      percentage: 0,
    }
  ];
}

function makeMonthlyCompletionTrend(assessments) {
  const monthsMap = {}; // { 'YYYY-MM': { createdCount: 0, completedCount: 0, approvedCount: 0 } }
  assessments.forEach((a) => {
    if (a.created_at) {
      const m = formatYyyyMm(a.created_at);
      if (m) {
        if (!monthsMap[m]) {
          monthsMap[m] = {
            createdCount: 0,
            completedCount: 0,
            approvedCount: 0,
          };
        }
        monthsMap[m].createdCount++;
      }
    }
    if (a.status === "completed" && a.evaluated_at) {
      const m = formatYyyyMm(a.evaluated_at);
      if (m) {
        if (!monthsMap[m]) {
          monthsMap[m] = {
            createdCount: 0,
            completedCount: 0,
            approvedCount: 0,
          };
        }
        monthsMap[m].completedCount++;
      }
    }
    if (a.approval_status === "approved" && a.approved_at) {
      const m = formatYyyyMm(a.approved_at);
      if (m) {
        if (!monthsMap[m]) {
          monthsMap[m] = {
            createdCount: 0,
            completedCount: 0,
            approvedCount: 0,
          };
        }
        monthsMap[m].approvedCount++;
      }
    }
  });

  return Object.keys(monthsMap)
    .sort()
    .map((key) => ({
      month: yyyyMmToMonthName(key),
      createdCount: monthsMap[key].createdCount,
      completedCount: monthsMap[key].completedCount,
      approvedCount: monthsMap[key].approvedCount,
    }));
}

function makeAssessmentPipeline(assessments) {
  let approved = 0;
  let pending = 0;
  let rejected = 0;

  const monthlyMap = {}; // { 'YYYY-MM': { approved: 0, pending: 0, rejected: 0, overdue: 0 } }

  assessments.forEach((a) => {
    if (a.approval_status === "approved") {
      approved++;
      if (a.approved_at) {
        const m = formatYyyyMm(a.approved_at);
        if (m) {
          if (!monthlyMap[m]) {
            monthlyMap[m] = { approved: 0, pending: 0, rejected: 0, overdue: 0 };
          }
          monthlyMap[m].approved++;
        }
      }
    } else if (a.approval_status === "pending_approval") {
      pending++;
      if (a.evaluated_at) {
        const m = formatYyyyMm(a.evaluated_at);
        if (m) {
          if (!monthlyMap[m]) {
            monthlyMap[m] = { approved: 0, pending: 0, rejected: 0, overdue: 0 };
          }
          monthlyMap[m].pending++;
        }
      }
    } else if (a.approval_status === "rejected") {
      rejected++;
      if (a.rejected_at) {
        const m = formatYyyyMm(a.rejected_at);
        if (m) {
          if (!monthlyMap[m]) {
            monthlyMap[m] = { approved: 0, pending: 0, rejected: 0, overdue: 0 };
          }
          monthlyMap[m].rejected++;
        }
      }
    }
  });

  const monthlyList = Object.keys(monthlyMap)
    .sort()
    .map((key) => ({
      month: yyyyMmToMonthName(key),
      approved: monthlyMap[key].approved,
      pending: monthlyMap[key].pending,
      rejected: monthlyMap[key].rejected,
      overdue: 0,
    }));

  return {
    summary: {
      approved,
      pending,
      rejected,
      overdue: 0,
    },
    monthly: monthlyList,
  };
}

function makeApprovalTrend(assessments) {
  const monthsMap = {}; // { 'YYYY-MM': { approvedCount: 0, rejectedCount: 0, modifiedCount: 0 } }
  assessments.forEach((a) => {
    if (a.approval_status === "approved" && a.approved_at) {
      const m = formatYyyyMm(a.approved_at);
      if (m) {
        if (!monthsMap[m]) {
          monthsMap[m] = { approvedCount: 0, rejectedCount: 0, modifiedCount: 0 };
        }
        monthsMap[m].approvedCount++;
      }
    }
    if (a.approval_status === "rejected" && a.rejected_at) {
      const m = formatYyyyMm(a.rejected_at);
      if (m) {
        if (!monthsMap[m]) {
          monthsMap[m] = { approvedCount: 0, rejectedCount: 0, modifiedCount: 0 };
        }
        monthsMap[m].rejectedCount++;
      }
    }
    if (a.modified_at) {
      const m = formatYyyyMm(a.modified_at);
      if (m) {
        if (!monthsMap[m]) {
          monthsMap[m] = { approvedCount: 0, rejectedCount: 0, modifiedCount: 0 };
        }
        monthsMap[m].modifiedCount++;
      }
    }
  });

  return Object.keys(monthsMap)
    .sort()
    .map((key) => ({
      month: yyyyMmToMonthName(key),
      approvedCount: monthsMap[key].approvedCount,
      rejectedCount: monthsMap[key].rejectedCount,
      modifiedCount: monthsMap[key].modifiedCount,
    }));
}

function makePerformanceTrend(assessments) {
  const monthlyMap = {}; // { 'YYYY-MM': { sum: 0, count: 0 } }
  assessments.forEach((a) => {
    if (a.status === "completed" && a.evaluated_at && a.percentage !== null) {
      const m = formatYyyyMm(a.evaluated_at);
      if (m) {
        if (!monthlyMap[m]) {
          monthlyMap[m] = { sum: 0, count: 0 };
        }
        monthlyMap[m].sum += Number(a.percentage);
        monthlyMap[m].count++;
      }
    }
  });

  return Object.keys(monthlyMap)
    .sort()
    .map((key) => ({
      month: yyyyMmToMonthName(key),
      averageScore: Number(
        (monthlyMap[key].sum / monthlyMap[key].count).toFixed(2)
      ),
    }));
}

// ==========================================
// ROLE DASHBOARD SERVICES
// ==========================================

async function getPmDashboardService(profileId) {
  const [summaryData, trendData, sectionsData, historyData] = await Promise.all([
    db.getPmSummary(profileId),
    db.getPmPerformanceTrend(profileId),
    db.getPmSectionWisePerformance(profileId),
    db.getPmCategoryHistory(profileId)
  ]);

  const now = new Date();
  const currentQuarter = Math.floor(now.getMonth() / 3) + 1;
  const currentYear = now.getFullYear();

  const summary = {
    latestScore: summaryData.latest_score !== null ? Number(summaryData.latest_score) : null,
    currentCategory: summaryData.current_category || null,
    riskLevel: getRiskLevel(summaryData.current_category),
    totalAssessments: summaryData.total_assessments || 0,
    lastAssessmentDate: summaryData.last_assessment_date
      ? new Date(summaryData.last_assessment_date).toISOString().split("T")[0]
      : null,
    periodicPhase: `Phase ${currentQuarter} - ${currentYear}`,
    periodicQuarter: `Q${currentQuarter}`,
    latestAssessmentCycle: summaryData.latest_assessment_cycle || null,
  };

  const assessmentPerformanceTrend = trendData.map((row) => ({
    assessmentDate: formatYyyyMm(row.assessmentDate),
    percentage: Number(row.percentage || 0),
  }));

  const sectionWisePerformance = [
    {
      section: "MCQ Score",
      averageScore: Number(sectionsData.mcq_score || 0),
    },
    {
      section: "Alertness",
      averageScore: Number(sectionsData.alertness || 0),
    },
    {
      section: "Safety Record",
      averageScore: Number(sectionsData.safety_record || 0),
    },
    {
      section: "Leadership",
      averageScore: Number(sectionsData.leadership || 0),
    },
    {
      section: "Discipline",
      averageScore: Number(sectionsData.discipline || 0),
    },
    {
      section: "Appearance",
      averageScore: Number(sectionsData.appearance || 0),
    },
  ];

  const categoryHistory = historyData.map((row) => ({
    date: row.date ? new Date(row.date).toISOString().split("T")[0] : formatYyyyMm(row.date),
    category: row.category || null,
    riskLevel: getRiskLevel(row.category),
    status: row.status || 'Done',
    percentage: row.percentage !== null && row.percentage !== undefined ? Number(row.percentage) : null,
    assessmentCycle: row.assessment_cycle || null,
  }));

  return {
    summary,
    graphs: {
      assessmentPerformanceTrend,
      sectionWisePerformance,
      categoryHistory,
    },
  };
}

async function getTmDashboardService(profileId) {
  const [summaryData, trendData, sectionsData, historyData] = await Promise.all([
    db.getTmSummary(profileId),
    db.getTmPerformanceTrend(profileId),
    db.getTmSectionWisePerformance(profileId),
    db.getTmCategoryHistory(profileId)
  ]);

  const now = new Date();
  const currentQuarter = Math.floor(now.getMonth() / 3) + 1;
  const currentYear = now.getFullYear();

  const summary = {
    latestScore: summaryData.latest_score !== null ? Number(summaryData.latest_score) : null,
    currentCategory: summaryData.current_category || null,
    riskLevel: getRiskLevel(summaryData.current_category),
    totalAssessments: summaryData.total_assessments || 0,
    lastAssessmentDate: summaryData.last_assessment_date
      ? new Date(summaryData.last_assessment_date).toISOString().split("T")[0]
      : null,
    periodicPhase: `Phase ${currentQuarter} - ${currentYear}`,
    periodicQuarter: `Q${currentQuarter}`,
    latestAssessmentCycle: summaryData.latest_assessment_cycle || null,
  };

  const assessmentPerformanceTrend = trendData.map((row) => ({
    assessmentDate: formatYyyyMm(row.assessmentDate),
    percentage: Number(row.percentage || 0),
  }));

  const sectionWisePerformance = [
    {
      section: "MCQ Score",
      averageScore: Number(sectionsData.mcq_score || 0),
    },
    {
      section: "Alertness",
      averageScore: Number(sectionsData.alertness || 0),
    },
    {
      section: "Safety Record",
      averageScore: Number(sectionsData.safety_record || 0),
    },
    {
      section: "Leadership",
      averageScore: Number(sectionsData.leadership || 0),
    },
    {
      section: "Discipline",
      averageScore: Number(sectionsData.discipline || 0),
    },
    {
      section: "Appearance",
      averageScore: Number(sectionsData.appearance || 0),
    },
  ];

  const categoryHistory = historyData.map((row) => ({
    date: row.date ? new Date(row.date).toISOString().split("T")[0] : formatYyyyMm(row.date),
    category: row.category || null,
    riskLevel: getRiskLevel(row.category),
    status: row.status || 'Done',
    percentage: row.percentage !== null && row.percentage !== undefined ? Number(row.percentage) : null,
    assessmentCycle: row.assessment_cycle || null,
  }));

  return {
    summary,
    graphs: {
      assessmentPerformanceTrend,
      sectionWisePerformance,
      categoryHistory,
    },
  };
}


function makeScoreSafetyTrend(assessments, currentSafetyPercent) {
  const months = [];
  const d = new Date();
  for (let i = 5; i >= 0; i--) {
    const temp = new Date(d.getFullYear(), d.getMonth() - i, 1);
    const year = temp.getFullYear();
    const month = String(temp.getMonth() + 1).padStart(2, "0");
    months.push(`${year}-${month}`);
  }

  const monthlyMap = {}; // { 'YYYY-MM': { sum: 0, count: 0 } }
  months.forEach((m) => {
    monthlyMap[m] = { sum: 0, count: 0 };
  });

  assessments.forEach((a) => {
    if (a.status === "completed" && a.evaluated_at && a.percentage !== null) {
      const m = formatYyyyMm(a.evaluated_at);
      if (m && monthlyMap[m] !== undefined) {
        monthlyMap[m].sum += Number(a.percentage);
        monthlyMap[m].count++;
      }
    }
  });

  return months.map((m) => {
    const avg = monthlyMap[m].count > 0
      ? Number((monthlyMap[m].sum / monthlyMap[m].count).toFixed(2))
      : 0;
    return {
      month: yyyyMmToMonthName(m),
      averageScore: avg,
      safetyPercent: currentSafetyPercent,
    };
  });
}

function makeScoreSafetyTrendFromPerformance(performanceTrend, currentSafetyPercent) {
  const months = [];
  const d = new Date();
  for (let i = 5; i >= 0; i--) {
    const temp = new Date(d.getFullYear(), d.getMonth() - i, 1);
    const year = temp.getFullYear();
    const month = String(temp.getMonth() + 1).padStart(2, "0");
    months.push({ key: `${year}-${month}`, label: yyyyMmToMonthName(`${year}-${month}`) });
  }

  return months.map((m) => {
    const ptRow = performanceTrend.find(r => r.month === m.key);
    const avg = ptRow ? Number(ptRow.averageScore) : 0;
    return {
      month: m.label,
      averageScore: avg,
      safetyPercent: currentSafetyPercent,
    };
  });
}

async function getSmDashboardService(profileId) {
  const station = await db.getSmStation(profileId);
  if (!station) {
    return {
      station: null,
      stationMasters: [],
      pointsmen: [],
      summary: {
        totalPM: 0,
        categoryA: 0,
        categoryB: 0,
        categoryC: 0,
        categoryD: 0,
        completedAssessments: 0,
        pendingAssessments: 0,
        highRiskStaff: 0,
      },
      graphs: {
        roleWiseStaffDistribution: [],
        categoryDistribution: [],
        safetyComplianceAnalytics: makeSafetyCompliance(0, 0),
        stationCategoryDistribution: [],
        monthlyAssessmentCompletionTrend: [],
        scoreSafetyTrend: [],
      },
    };
  }

  const stationId = station.station_id;

  const [
    summaryData,
    roleWiseData,
    categoryData,
    stationCategoryDist,
    assessments,
    rawStaff
  ] = await Promise.all([
    db.getSmSummary(stationId),
    db.getSmRoleWiseStaff(stationId),
    db.getSmCategoryDistribution(stationId),
    db.getSmStationCategoryDistribution(stationId),
    db.getSmAssessments(stationId),
    db.getStationStaff(stationId, profileId)
  ]);

  const isKakirwar = (profileId === '439a8db6-2546-4858-abbc-3752f4acb536');

  // Filter active staff members:
  // For Kakirwar (Lobby Supervisor), he ONLY manages Train Managers (revoke PM, Shunting Master, SM, etc.)
  const staff = isKakirwar
    ? rawStaff.filter((s) => s.role === "TM")
    : rawStaff.filter((s) => !(s.role === "TM" && (station.station_code === "NGP" || s.station_code === "NGP" || s.reporting_officer_id === "439a8db6-2546-4858-abbc-3752f4acb536")));

  const activeStaff = staff.filter((s) => !s.status || s.status.toLowerCase() === "active");
  const stationMasters = isKakirwar ? [] : activeStaff.filter(
    (s) => s.role === "SM"
  );
  const stationMasterIncharges = isKakirwar ? [] : activeStaff.filter(
    (s) => s.role === "SS"
  );
  const cabinMasters = isKakirwar ? [] : activeStaff.filter(
    (s) => (s.role === "Cabin Master" || s.role === "CABIN MASTER" || s.role === "CM")
  );
  const shuntingMasters = isKakirwar ? [] : activeStaff.filter(
    (s) => (s.role === "Shunting Master" || s.role === "SHUNTING MASTER" || s.role === "SHM")
  );
  const pointsmen = isKakirwar ? [] : activeStaff.filter((s) => s.role === "PM");
  const trainManagers = activeStaff.filter((s) => s.role === "TM");

  const categoryACount = (isKakirwar ? trainManagers : pointsmen).filter(p => (p.category || '').toUpperCase() === 'A').length;
  const categoryBCount = (isKakirwar ? trainManagers : pointsmen).filter(p => (p.category || '').toUpperCase() === 'B').length;
  const categoryCCount = (isKakirwar ? trainManagers : pointsmen).filter(p => (p.category || '').toUpperCase() === 'C').length;
  const categoryDCount = (isKakirwar ? trainManagers : pointsmen).filter(p => (p.category || '').toUpperCase() === 'D').length;

  const summary = {
    totalPM: isKakirwar ? 0 : pointsmen.length,
    totalTM: trainManagers.length,
    categoryA: isKakirwar ? categoryACount : (summaryData.category_a !== undefined && summaryData.category_a !== null ? summaryData.category_a : categoryACount),
    categoryB: isKakirwar ? categoryBCount : (summaryData.category_b !== undefined && summaryData.category_b !== null ? summaryData.category_b : categoryBCount),
    categoryC: isKakirwar ? categoryCCount : (summaryData.category_c !== undefined && summaryData.category_c !== null ? summaryData.category_c : categoryCCount),
    categoryD: isKakirwar ? categoryDCount : (summaryData.category_d !== undefined && summaryData.category_d !== null ? summaryData.category_d : categoryDCount),
    completedAssessments: summaryData.completed_assessments || 0,
    pendingAssessments: summaryData.pending_assessments || 0,
    highRiskStaff: isKakirwar ? categoryDCount : (summaryData.high_risk_staff !== undefined && summaryData.high_risk_staff !== null ? summaryData.high_risk_staff : categoryDCount),
    totalEmployees: isKakirwar ? trainManagers.length : activeStaff.length,
  };

  const roleWiseStaffDistribution = fillRoleDistribution(roleWiseData);
  const categoryDistribution = (categoryData && categoryData.length > 0)
    ? fillCategoryDistribution(categoryData)
    : [
        { category: "A", count: summary.categoryA },
        { category: "B", count: summary.categoryB },
        { category: "C", count: summary.categoryC },
        { category: "D", count: summary.categoryD },
      ];
  const safetyComplianceAnalytics = makeSafetyCompliance(
    summary.completedAssessments,
    summary.pendingAssessments
  );

  const stationCategoryDistribution = stationCategoryDist.map((row) => ({
    stationName: row.stationName,
    categoryA: row.categoryA || 0,
    categoryB: row.categoryB || 0,
    categoryC: row.categoryC || 0,
    categoryD: row.categoryD || 0,
  }));

  const monthlyAssessmentCompletionTrend = makeMonthlyCompletionTrend(assessments);

  // Calculate current safety percent (Cat A + B vs total categorized target staff)
  const targetStaffForSafety = isKakirwar ? trainManagers : pointsmen;
  const categorizedStaff = targetStaffForSafety.filter((s) =>
    ["A", "B", "C", "D"].includes(s.category)
  );
  const catAAndBCount = categorizedStaff.filter((s) =>
    ["A", "B"].includes(s.category)
  );
  const currentSafetyPercent =
    categorizedStaff.length > 0
      ? Math.round((catAAndBCount.length / categorizedStaff.length) * 100)
      : 100;

  const scoreSafetyTrend = makeScoreSafetyTrend(assessments, currentSafetyPercent);

  return {
    station: {
      id: station.station_id,
      name: station.station_name,
      code: station.station_code,
    },
    stationMasters,
    stationMasterIncharges,
    cabinMasters,
    shuntingMasters,
    pointsmen,
    trainManagers,
    summary,
    graphs: {
      roleWiseStaffDistribution,
      categoryDistribution,
      safetyComplianceAnalytics,
      stationCategoryDistribution,
      monthlyAssessmentCompletionTrend,
      scoreSafetyTrend,
    },
  };
}

async function getTiDashboardService(profileId) {
  const stationIds = await db.getTiStations(profileId);
  console.log(`[BACKEND SERVICE getTiDashboardService] Profile ID: ${profileId}`);
  console.log(`[BACKEND SERVICE getTiDashboardService] Resolved Station IDs:`, stationIds);
  if (!stationIds || stationIds.length === 0) {
    return {
      summary: {
        totalStations: 0,
        totalPM: 0,
        totalSM: 0,
        totalTM: 0,
        totalSS: 0,
        pendingApprovals: 0,
        completedApprovals: 0,
        highRiskStaff: 0,
        overdueStaff: 0,
        pendingScheduleCount: 0,
      },
      graphs: {
        stationWiseEvaluationProgress: [],
        stationWiseAverageScore: [],
        roleWiseStaffDistribution: [],
        categoryDistribution: [],
        assessmentPipeline: {
          summary: { approved: 0, pending: 0, rejected: 0, overdue: 0 },
          monthly: [],
        },
        approvalTrend: [],
        safetyComplianceAnalytics: makeSafetyCompliance(0, 0),
        stationCategoryDistribution: [],
        monthlyAssessmentCompletionTrend: [],
        scoreSafetyTrend: [],
      },
    };
  }

  const [
    summaryData,
    stationStats,
    roleWiseData,
    categoryData,
    averageSectionScore,
    monthlyTrend,
    pipelineData,
    approvalTrendData,
    performanceTrendData,
    safetyCompliance,
    overdueList
  ] = await Promise.all([
    db.getTiSummary(stationIds, profileId),
    db.getTiStationStats(stationIds),
    db.getTiRoleDistribution(stationIds),
    db.getTiCategoryDistribution(stationIds),
    db.getTiAverageSectionScoreDb(stationIds),
    db.getMonthlyCompletionTrendDb({ type: 'stations', value: stationIds }),
    db.getAssessmentPipelineDb({ type: 'stations', value: stationIds }),
    db.getApprovalTrendDb({ type: 'stations', value: stationIds }),
    db.getPerformanceTrendDb({ type: 'stations', value: stationIds }),
    db.getSafetyComplianceDb({ type: 'stations', value: stationIds }),
    db.getOverdueStaffDb({ userId: profileId, role: 'TI' })
  ]);

  const totalEmployees = roleWiseData.reduce((sum, row) => sum + (row.count || 0), 0);

  const summary = {
    totalStations: summaryData.total_stations || 0,
    totalPM: summaryData.total_pm || 0,
    totalSM: summaryData.total_sm || 0,
    totalTM: 0,
    totalSS: summaryData.total_ss || 0,
    pendingApprovals: summaryData.pending_approvals || 0,
    completedApprovals: summaryData.completed_approvals || 0,
    completedAssessments: summaryData.completed_assessments || 0,
    pendingAssessments: summaryData.pending_assessments || 0,
    highRiskStaff: summaryData.high_risk_staff || 0,
    overdueStaff: overdueList ? overdueList.length : 0,
    averageSectionScore,
    totalEmployees,
  };

  const stationWiseEvaluationProgress = stationStats.map((row) => ({
    stationName: row.stationName,
    stationCode: row.stationCode,
    completed: row.completed || 0,
    pending: row.pending || 0,
  }));

  const stationWiseAverageScore = stationStats.map((row) => ({
    stationName: row.stationName,
    stationCode: row.stationCode,
    averageScore: row.averageScore !== null ? Number(row.averageScore) : 0,
  }));

  const roleWiseStaffDistribution = fillRoleDistribution(roleWiseData).filter(
    (item) => ["PM", "SM", "STATION MASTER SUPERVISOR", "CABIN MASTER", "SHUNTING MASTER"].includes(item.role)
  );
  const categoryDistribution = fillCategoryDistribution(categoryData);

  const assessmentPipeline = {
    summary: pipelineData.summary,
    monthly: pipelineData.monthly.map(row => ({
      month: yyyyMmToMonthName(row.month),
      approved: Number(row.approved),
      pending: Number(row.pending),
      rejected: Number(row.rejected),
      overdue: 0,
    }))
  };

  const approvalTrend = approvalTrendData.map(row => ({
    month: yyyyMmToMonthName(row.month),
    approvedCount: Number(row.approvedCount),
    rejectedCount: Number(row.rejectedCount),
    modifiedCount: Number(row.modifiedCount),
  }));

  const safetyComplianceAnalytics = makeSafetyCompliance(safetyCompliance.completed_count, safetyCompliance.pending_count);

  const stationCategoryDistribution = stationStats.map((row) => ({
    stationName: row.stationName,
    categoryA: row.categoryA || 0,
    categoryB: row.categoryB || 0,
    categoryC: row.categoryC || 0,
    categoryD: row.categoryD || 0,
  }));

  const monthlyAssessmentCompletionTrend = monthlyTrend.map(row => ({
    month: yyyyMmToMonthName(row.month),
    createdCount: Number(row.createdCount),
    completedCount: Number(row.completedCount),
    approvedCount: Number(row.approvedCount),
  }));

  // Calculate current safety percent for the entire section (Cat A + B vs total categorized pointsmen)
  let totalA = 0;
  let totalB = 0;
  let totalC = 0;
  let totalD = 0;
  stationStats.forEach((row) => {
    totalA += row.categoryA || 0;
    totalB += row.categoryB || 0;
    totalC += row.categoryC || 0;
    totalD += row.categoryD || 0;
  });
  const totalCategorized = totalA + totalB + totalC + totalD;
  const totalSafe = totalA + totalB;
  const currentSafetyPercent = totalCategorized > 0
    ? Math.round((totalSafe / totalCategorized) * 100)
    : 100;

  const scoreSafetyTrend = makeScoreSafetyTrendFromPerformance(performanceTrendData, currentSafetyPercent);

  return {
    summary,
    graphs: {
      stationWiseEvaluationProgress,
      stationWiseAverageScore,
      roleWiseStaffDistribution,
      categoryDistribution,
      assessmentPipeline,
      approvalTrend,
      safetyComplianceAnalytics,
      stationCategoryDistribution,
      monthlyAssessmentCompletionTrend,
      scoreSafetyTrend,
    },
  };
}

async function getAomDashboardService(profileId) {
  const divisionId = await db.getAomDivision(profileId);
  if (!divisionId) {
    return {
      summary: {
        totalStations: 0,
        totalPM: 0,
        totalSM: 0,
        totalTM: 0,
        totalSS: 0,
        totalTI: 0,
        pendingApprovals: 0,
        completedApprovals: 0,
        averageDivisionScore: 0,
        highRiskStaff: 0,
        overdueStaff: 0,
        pendingScheduleCount: 0,
      },
      graphs: {
        stationWiseEvaluationProgress: [],
        stationWiseAverageScore: [],
        roleWiseStaffDistribution: [],
        categoryDistribution: [],
        assessmentPipeline: {
          summary: { approved: 0, pending: 0, rejected: 0, overdue: 0 },
          monthly: [],
        },
        approvalTrend: [],
        divisionPerformanceTrend: [],
        safetyComplianceAnalytics: makeSafetyCompliance(0, 0),
        tiPerformanceComparison: [],
        stationCategoryDistribution: [],
        monthlyAssessmentCompletionTrend: [],
      },
    };
  }

  const [
    summaryData,
    stationStats,
    roleWiseData,
    categoryData,
    tiPerformance,
    monthlyTrend,
    pipelineData,
    approvalTrendData,
    performanceTrendData,
    safetyCompliance,
    overdueList,
    pendingScheduleList
  ] = await Promise.all([
    db.getAomSummary(divisionId),
    db.getAomStationStats(divisionId),
    db.getAomRoleDistribution(divisionId),
    db.getAomCategoryDistribution(divisionId),
    db.getAomTiPerformance(divisionId),
    db.getMonthlyCompletionTrendDb({ type: 'division', value: divisionId }),
    db.getAssessmentPipelineDb({ type: 'division', value: divisionId }),
    db.getApprovalTrendDb({ type: 'division', value: divisionId }),
    db.getPerformanceTrendDb({ type: 'division', value: divisionId }),
    db.getSafetyComplianceDb({ type: 'division', value: divisionId }),
    db.getOverdueStaffDb({ userId: profileId, role: 'AOM' }),
    db.getPendingScheduleStaffDb({ userId: profileId, role: 'AOM' })
  ]);

  // Extract AOM & TI role counts from roleWiseData
  const roleCounts = {};
  if (Array.isArray(roleWiseData)) {
    roleWiseData.forEach(r => {
      let name = (r.role || "").toUpperCase().trim();
      if (name === "POINTSMAN" || name === "POINTSMEN") name = "PM";
      else if (name === "STATION MASTER" || name === "STATION MASTERS") name = "SM";
      else if (name === "TRAIN MANAGER" || name === "TRAIN MANAGERS") name = "TM";
      else if (name === "TRAFFIC INSPECTOR" || name === "TRAFFIC INSPECTORS") name = "TI";
      else if (name === "SMS" || name === "STATION MASTER SUPERVISOR" || name === "STATION MASTER SUPERVISIOR" || name === "STATION MASTER SUPERVISIO") name = "SMS";
      else if (name === "SHM" || name === "SHUNTING MASTER" || name === "SHUNTING_MASTER") name = "SHM";
      else if (name === "CM" || name === "CABIN MASTER" || name === "CABIN_MASTER") name = "CM";
      else if (name === "SS" || name === "STATION MASTER INCHARGE" || name === "STATION_MASTER_INCHARGE" || name === "SM INCHARGE") name = "SS";
      else if (name === "AOM" || name === "ASSISTANT OPERATIONS MANAGER" || name === "ASSITANT OPERATIONS MANAGER") name = "AOM";
      else if (name === "SUPER_ADMIN" || name === "SUPER ADMIN" || name === "SA") name = "SUPER_ADMIN";
      roleCounts[name] = (roleCounts[name] || 0) + (r.count || 0);
    });
  }

  const summary = {
    totalStations: summaryData.total_stations || 0,
    totalPM: roleCounts['PM'] || 0,
    totalSM: roleCounts['SM'] || 0,
    totalTM: roleCounts['TM'] || 0,
    totalSMSupervisors: roleCounts['SMS'] || 0,
    totalTNC: roleCounts['CM'] || 0,
    totalShuntingMasters: roleCounts['SHM'] || 0,
    totalSS: roleCounts['SS'] || 0,
    totalTI: roleCounts['TI'] || 0,
    pendingApprovals: summaryData.pending_approvals || 0,
    completedApprovals: pipelineData.summary.approved || 0,
    completedAssessments: summaryData.completed_assessments || 0,
    pendingAssessments: summaryData.pending_assessments || 0,
    averageDivisionScore: summaryData.average_division_score
      ? Number(summaryData.average_division_score)
      : 0,
    highRiskStaff: summaryData.high_risk_staff || 0,
    overdueStaff: overdueList ? overdueList.length : 0,
    pendingScheduleCount: pendingScheduleList ? pendingScheduleList.length : 0,
    totalEmployees: Object.entries(roleCounts)
      .filter(([roleName]) => roleName !== 'AOM' && roleName !== 'SUPER_ADMIN')
      .reduce((sum, [, cnt]) => sum + cnt, 0),
  };

  const stationWiseEvaluationProgress = stationStats.map((row) => ({
    stationName: row.stationName,
    stationCode: row.stationCode,
    completed: row.completed || 0,
    pending: row.pending || 0,
  }));

  const stationWiseAverageScore = stationStats.map((row) => ({
    stationName: row.stationName,
    stationCode: row.stationCode,
    averageScore: row.averageScore !== null ? Number(row.averageScore) : 0,
  }));

  const roleWiseStaffDistribution = fillRoleDistribution(roleWiseData);
  const tiItem = roleWiseStaffDistribution.find(r => r.role === 'TI');
  if (tiItem) {
    tiItem.count = summary.totalTI;
  }
  const categoryDistribution = fillCategoryDistribution(categoryData);

  const assessmentPipeline = {
    summary: pipelineData.summary,
    monthly: pipelineData.monthly.map(row => ({
      month: yyyyMmToMonthName(row.month),
      approved: Number(row.approved),
      pending: Number(row.pending),
      rejected: Number(row.rejected),
      overdue: 0,
    }))
  };

  const approvalTrend = approvalTrendData.map(row => ({
    month: yyyyMmToMonthName(row.month),
    approvedCount: Number(row.approvedCount),
    rejectedCount: Number(row.rejectedCount),
    modifiedCount: Number(row.modifiedCount),
  }));

  const divisionPerformanceTrend = performanceTrendData.map(row => ({
    month: yyyyMmToMonthName(row.month),
    averageScore: Number(row.averageScore),
  }));

  const safetyComplianceAnalytics = makeSafetyCompliance(safetyCompliance.completed_count, safetyCompliance.pending_count);

  const tiPerformanceComparison = tiPerformance.map((row) => ({
    tiName: row.tiName,
    averageScore: row.averageScore !== null ? Number(row.averageScore) : 0,
  }));

  const stationCategoryDistribution = stationStats.map((row) => ({
    stationName: row.stationName,
    stationCode: row.stationCode,
    categoryA: row.categoryA || 0,
    categoryB: row.categoryB || 0,
    categoryC: row.categoryC || 0,
    categoryD: row.categoryD || 0,
  }));

  const monthlyAssessmentCompletionTrend = monthlyTrend.map(row => ({
    month: yyyyMmToMonthName(row.month),
    createdCount: Number(row.createdCount),
    completedCount: Number(row.completedCount),
    approvedCount: Number(row.approvedCount),
  }));

  return {
    summary,
    graphs: {
      stationWiseEvaluationProgress,
      stationWiseAverageScore,
      roleWiseStaffDistribution,
      categoryDistribution,
      assessmentPipeline,
      approvalTrend,
      divisionPerformanceTrend,
      safetyComplianceAnalytics,
      tiPerformanceComparison,
      stationCategoryDistribution,
      monthlyAssessmentCompletionTrend,
    },
  };
}

async function getSuperAdminDashboardService() {
  const [
    summaryData,
    stationStats,
    roleWiseData,
    categoryData,
    tiPerformance,
    monthlyTrend,
    pipelineData,
    approvalTrendData,
    performanceTrendData,
    safetyCompliance,
    overdueList,
    pendingScheduleList
  ] = await Promise.all([
    db.getSuperAdminSummary(),
    db.getSuperAdminStationStats(),
    db.getSuperAdminRoleDistribution(),
    db.getSuperAdminCategoryDistribution(),
    db.getSuperAdminTiPerformance(),
    db.getMonthlyCompletionTrendDb({ type: 'all' }),
    db.getAssessmentPipelineDb({ type: 'all' }),
    db.getApprovalTrendDb({ type: 'all' }),
    db.getPerformanceTrendDb({ type: 'all' }),
    db.getSafetyComplianceDb({ type: 'all' }),
    db.getOverdueStaffDb({ role: 'SUPER_ADMIN' }),
    db.getPendingScheduleStaffDb({ role: 'SUPER_ADMIN' })
  ]);

  // Extract role counts from roleWiseData
  const roleCounts = {};
  if (Array.isArray(roleWiseData)) {
    roleWiseData.forEach(r => {
      let name = (r.role || "").toUpperCase().trim();
      if (name === "POINTSMAN" || name === "POINTSMEN") name = "PM";
      else if (name === "STATION MASTER" || name === "STATION MASTERS") name = "SM";
      else if (name === "TRAIN MANAGER" || name === "TRAIN MANAGERS") name = "TM";
      else if (name === "TRAFFIC INSPECTOR" || name === "TRAFFIC INSPECTORS") name = "TI";
      else if (name === "SMS" || name === "STATION MASTER SUPERVISOR" || name === "STATION MASTER SUPERVISIOR" || name === "STATION MASTER SUPERVISIO") name = "SMS";
      else if (name === "SHM" || name === "SHUNTING MASTER" || name === "SHUNTING_MASTER") name = "SHM";
      else if (name === "CM" || name === "CABIN MASTER" || name === "CABIN_MASTER") name = "CM";
      else if (name === "SS" || name === "STATION MASTER INCHARGE" || name === "STATION_MASTER_INCHARGE" || name === "SM INCHARGE") name = "SS";
      else if (name === "AOM" || name === "ASSISTANT OPERATIONS MANAGER" || name === "ASSITANT OPERATIONS MANAGER") name = "AOM";
      else if (name === "SUPER_ADMIN" || name === "SUPER ADMIN" || name === "SA") name = "SUPER_ADMIN";
      roleCounts[name] = (roleCounts[name] || 0) + (r.count || 0);
    });
  }

  const totalEmployees = Object.entries(roleCounts)
    .filter(([roleName]) => roleName !== 'AOM' && roleName !== 'SUPER_ADMIN')
    .reduce((sum, [, cnt]) => sum + cnt, 0);

  const summary = {
    totalDivisions: summaryData.total_divisions || 0,
    totalStations: summaryData.total_stations || 0,
    totalAOM: roleCounts['AOM'] || 0,
    totalTI: roleCounts['TI'] || 0,
    totalSM: roleCounts['SM'] || 0,
    totalTM: roleCounts['TM'] || 0,
    totalSMSupervisors: roleCounts['SMS'] || 0,
    totalTNC: roleCounts['CM'] || 0,
    totalShuntingMasters: roleCounts['SHM'] || 0,
    totalSS: roleCounts['SS'] || 0,
    totalPM: roleCounts['PM'] || 0,
    totalAssessments: summaryData.total_assessments || 0,
    completedAssessments: summaryData.total_assessments || 0,
    pendingAssessments: summaryData.pending_assessments || 0,
    pendingApprovals: summaryData.pending_approvals || 0,
    highRiskStaff: summaryData.high_risk_staff || 0,
    overdueStaff: overdueList ? overdueList.length : 0,
    pendingScheduleCount: pendingScheduleList ? pendingScheduleList.length : 0,
    totalEmployees,
  };

  const stationWiseEvaluationProgress = stationStats.map((row) => ({
    stationName: row.stationName,
    stationCode: row.stationCode,
    completed: row.completed || 0,
    pending: row.pending || 0,
  }));

  const stationWiseAverageScore = stationStats.map((row) => ({
    stationName: row.stationName,
    stationCode: row.stationCode,
    averageScore: row.averageScore !== null ? Number(row.averageScore) : 0,
  }));

  const roleWiseStaffDistribution = fillRoleDistribution(roleWiseData).filter(
    (item) => ["PM", "SM", "TM", "STATION MASTER SUPERVISOR", "CABIN MASTER", "SHUNTING MASTER", "SS", "TI"].includes(item.role)
  );
  roleWiseStaffDistribution.push({
    role: "AOM",
    count: summary.totalAOM || 0,
  });
  const categoryDistribution = fillCategoryDistribution(categoryData);

  const assessmentPipeline = {
    summary: pipelineData.summary,
    monthly: pipelineData.monthly.map(row => ({
      month: yyyyMmToMonthName(row.month),
      approved: Number(row.approved),
      pending: Number(row.pending),
      rejected: Number(row.rejected),
      overdue: 0,
    }))
  };

  const approvalTrend = approvalTrendData.map(row => ({
    month: yyyyMmToMonthName(row.month),
    approvedCount: Number(row.approvedCount),
    rejectedCount: Number(row.rejectedCount),
    modifiedCount: Number(row.modifiedCount),
  }));

  const divisionPerformanceTrend = performanceTrendData.map(row => ({
    month: yyyyMmToMonthName(row.month),
    averageScore: Number(row.averageScore),
  }));

  const safetyComplianceAnalytics = makeSafetyCompliance(safetyCompliance.completed_count, safetyCompliance.pending_count);

  const tiPerformanceComparison = tiPerformance.map((row) => ({
    tiName: row.tiName,
    averageScore: row.averageScore !== null ? Number(row.averageScore) : 0,
  }));

  const stationCategoryDistribution = stationStats.map((row) => ({
    stationName: row.stationName,
    stationCode: row.stationCode,
    categoryA: row.categoryA || 0,
    categoryB: row.categoryB || 0,
    categoryC: row.categoryC || 0,
    categoryD: row.categoryD || 0,
  }));

  const monthlyAssessmentCompletionTrend = monthlyTrend.map(row => ({
    month: yyyyMmToMonthName(row.month),
    createdCount: Number(row.createdCount),
    completedCount: Number(row.completedCount),
    approvedCount: Number(row.approvedCount),
  }));

  return {
    summary,
    graphs: {
      stationWiseEvaluationProgress,
      stationWiseAverageScore,
      roleWiseStaffDistribution,
      categoryDistribution,
      assessmentPipeline,
      approvalTrend,
      divisionPerformanceTrend,
      safetyComplianceAnalytics,
      tiPerformanceComparison,
      stationCategoryDistribution,
      monthlyAssessmentCompletionTrend,
    },
  };
}

async function getSuperAdminTiAssessmentStatsService() {
  return await db.getSuperAdminTiAssessmentStats();
}

async function getSuperAdminWorkforceActivityService(filters) {
  return await db.getSuperAdminWorkforceActivity(filters);
}

async function getSuperAdminHighRiskStaffService(filters) {
  return await db.getSuperAdminHighRiskStaff(filters);
}

async function getSmSupervisorDashboardService(profileId) {
  const station = await db.getSmStation(profileId);
  if (!station) {
    return {
      station: null,
      stationMasters: [],
      trainManagers: [],
      pointsmen: [],
      summary: {
        totalPM: 0,
        totalSM: 0,
        totalTM: 0,
        totalSS: 0,
        totalSHM: 0,
        categoryA: 0,
        categoryB: 0,
        categoryC: 0,
        categoryD: 0,
        completedAssessments: 0,
        pendingAssessments: 0,
        pendingApprovals: 0,
        completedApprovals: 0,
        highRiskStaff: 0,
      },
      graphs: {
        roleWiseStaffDistribution: [],
        categoryDistribution: [],
        safetyComplianceAnalytics: makeSafetyCompliance(0, 0),
        stationCategoryDistribution: [],
        monthlyAssessmentCompletionTrend: [],
        scoreSafetyTrend: [],
      },
    };
  }

  const stationId = station.station_id;

  const [
    summaryData,
    roleWiseData,
    categoryData,
    stationCategoryDist,
    assessments,
    staff
  ] = await Promise.all([
    db.getSmSupervisorSummary(stationId, profileId),
    db.getSmRoleWiseStaff(stationId),
    db.getSmCategoryDistribution(stationId),
    db.getSmStationCategoryDistribution(stationId),
    db.getSmAssessments(stationId),
    db.getStationStaff(stationId, profileId)
  ]);

  const isPdRaut = (profileId === '75524970-3891-4321-9e96-2c0002d601a3');

  // Filter active staff members - for SHRI P D RAUT, completely exclude Train Managers
  const filteredStaff = isPdRaut ? staff.filter(s => s.role !== 'TM') : staff;
  const activeStaff = filteredStaff.filter((s) => !s.status || s.status.toLowerCase() === "active");
  const stationMasters = activeStaff.filter(
    (s) => s.role === "SM"
  );
  const stationMasterIncharges = activeStaff.filter(
    (s) => s.role === "SS"
  );
  const cabinMasters = activeStaff.filter(
    (s) => (s.role === "Cabin Master" || s.role === "CABIN MASTER" || s.role === "CM")
  );
  const trainManagers = isPdRaut ? [] : activeStaff.filter((s) => s.role === "TM");
  const pointsmen = activeStaff.filter((s) => s.role === "PM" || s.role === "Shunting Master" || s.role === "SHUNTING MASTER" || s.role === "SHM");

  const categoryACount = pointsmen.filter(p => (p.category || '').toUpperCase() === 'A').length;
  const categoryBCount = pointsmen.filter(p => (p.category || '').toUpperCase() === 'B').length;
  const categoryCCount = pointsmen.filter(p => (p.category || '').toUpperCase() === 'C').length;
  const categoryDCount = pointsmen.filter(p => (p.category || '').toUpperCase() === 'D').length;

  const summary = {
    totalPM: pointsmen.length,
    totalSM: stationMasters.length,
    totalTM: isPdRaut ? 0 : trainManagers.length,
    totalSS: stationMasterIncharges.length,
    totalCM: cabinMasters.length,
    totalSHM: summaryData.total_shm || 0,
    categoryA: summaryData.category_a !== undefined && summaryData.category_a !== null ? summaryData.category_a : categoryACount,
    categoryB: summaryData.category_b !== undefined && summaryData.category_b !== null ? summaryData.category_b : categoryBCount,
    categoryC: summaryData.category_c !== undefined && summaryData.category_c !== null ? summaryData.category_c : categoryCCount,
    categoryD: summaryData.category_d !== undefined && summaryData.category_d !== null ? summaryData.category_d : categoryDCount,
    completedAssessments: summaryData.completed_assessments || 0,
    pendingAssessments: summaryData.pending_assessments || 0,
    pendingApprovals: summaryData.pending_approvals || 0,
    completedApprovals: summaryData.completed_approvals || 0,
    highRiskStaff: summaryData.high_risk_staff !== undefined && summaryData.high_risk_staff !== null ? summaryData.high_risk_staff : categoryDCount,
    pmeRefOverdue: summaryData.pme_ref_overdue || 0,
    totalEmployees: activeStaff.length,
  };

  const roleWiseStaffDistribution = fillRoleDistribution(roleWiseData).filter(
    (item) => ["PM", "SM", "TM", "STATION MASTER SUPERVISOR", "CABIN MASTER", "SHUNTING MASTER", "SS"].includes(item.role) && (!isPdRaut || item.role !== "TM")
  );
  const categoryDistribution = (categoryData && categoryData.length > 0)
    ? fillCategoryDistribution(categoryData)
    : [
        { category: "A", count: summary.categoryA },
        { category: "B", count: summary.categoryB },
        { category: "C", count: summary.categoryC },
        { category: "D", count: summary.categoryD },
      ];
  const safetyComplianceAnalytics = makeSafetyCompliance(
    summary.completedAssessments,
    summary.pendingAssessments
  );

  const stationCategoryDistribution = stationCategoryDist.map((row) => ({
    stationName: row.stationName,
    categoryA: row.categoryA || 0,
    categoryB: row.categoryB || 0,
    categoryC: row.categoryC || 0,
    categoryD: row.categoryD || 0,
  }));

  const monthlyAssessmentCompletionTrend = makeMonthlyCompletionTrend(assessments);

  // Calculate current safety percent (Cat A + B vs total categorized pointsmen)
  const categorizedPointsmen = pointsmen.filter((s) =>
    ["A", "B", "C", "D"].includes(s.category)
  );
  const catAAndBCount = categorizedPointsmen.filter((s) =>
    ["A", "B"].includes(s.category)
  );
  const currentSafetyPercent =
    categorizedPointsmen.length > 0
      ? Math.round((catAAndBCount.length / categorizedPointsmen.length) * 100)
      : 100;

  const scoreSafetyTrend = makeScoreSafetyTrend(assessments, currentSafetyPercent);

  return {
    station: {
      id: station.station_id,
      name: station.station_name,
      code: station.station_code,
    },
    stationMasters,
    stationMasterIncharges,
    cabinMasters,
    trainManagers,
    pointsmen,
    summary,
    graphs: {
      roleWiseStaffDistribution,
      categoryDistribution,
      safetyComplianceAnalytics,
      stationCategoryDistribution,
      monthlyAssessmentCompletionTrend,
      scoreSafetyTrend,
    },
  };
}

async function getDashboardCategoryCandidatesService({
  role,
  userId,
  category,
  search,
  stationSearch,
  targetRole,
  limit
}) {
  return await db.getDashboardCategoryCandidatesDb({
    role,
    userId,
    category,
    search,
    stationSearch,
    targetRole,
    limit
  });
}

async function getOverdueStaffService({ userId, role }) {
  return await db.getOverdueStaffDb({ userId, role });
}

async function getPendingScheduleStaffService({ userId, role }) {
  return await db.getPendingScheduleStaffDb({ userId, role });
}

async function getEmployeeAssessmentOverviewService({ userId, role }) {
  return await db.getEmployeeAssessmentOverviewDb({ userId, role });
}

module.exports = {
  getPmDashboardService,
  getTmDashboardService,
  getSmDashboardService,
  getTiDashboardService,
  getAomDashboardService,
  getSuperAdminDashboardService,
  getSuperAdminWorkforceActivityService,
  getSuperAdminHighRiskStaffService,
  getSmSupervisorDashboardService,
  getDashboardCategoryCandidatesService,
  getSuperAdminTiAssessmentStatsService,
  getOverdueStaffService,
  getPendingScheduleStaffService,
  getEmployeeAssessmentOverviewService,
};
