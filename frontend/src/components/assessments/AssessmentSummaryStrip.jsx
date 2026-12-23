import React from 'react';
import { Users, CheckCircle2, Hourglass, TrendingUp } from 'lucide-react';

export const AssessmentSummaryStrip = ({ stats = [] }) => {
  const totalStaff = stats.reduce((acc, curr) => acc + (curr.totalStaff || 0), 0);
  const activeExams = stats.reduce((acc, curr) => acc + (curr.activeExams || 0), 0);
  const pendingEvaluations = stats.reduce((acc, curr) => acc + (curr.pendingEvaluations || 0), 0);
  const completedAssessments = stats.reduce((acc, curr) => acc + (curr.completedAssessments || 0), 0);
  const pendingCount = Math.max(0, totalStaff - completedAssessments);

  const totalScorePct = stats.reduce((acc, curr) => {
    if (curr.completedAssessments > 0) {
      return acc + (curr.averageScore || 0) * curr.completedAssessments;
    }
    return acc;
  }, 0);

  const avgPerformance = completedAssessments > 0 
    ? parseFloat(totalScorePct / completedAssessments).toFixed(1)
    : '0.0';

  return (
    <div className="assessments-kpi-grid">
      {/* KPI 1: Total Staff */}
      <div className="assessment-kpi-card kpi-blue">
        <div className="kpi-icon-container">
          <Users size={20} className="kpi-icon" />
        </div>
        <div className="kpi-content">
          <span className="kpi-label">Total Staff</span>
          <span className="kpi-value">{totalStaff}</span>
          <span className="kpi-subtext">Total staff in scope</span>
        </div>
      </div>

      {/* KPI 2: Completed */}
      <div className="assessment-kpi-card kpi-green">
        <div className="kpi-icon-container">
          <CheckCircle2 size={20} className="kpi-icon" />
        </div>
        <div className="kpi-content">
          <span className="kpi-label">Completed</span>
          <span className="kpi-value">{completedAssessments}</span>
          <span className="kpi-subtext">Completed assessments</span>
        </div>
      </div>

      {/* KPI 3: Pending */}
      <div className="assessment-kpi-card kpi-orange">
        <div className="kpi-icon-container">
          <Hourglass size={20} className="kpi-icon" />
        </div>
        <div className="kpi-content">
          <span className="kpi-label">Pending</span>
          <span className="kpi-value">{pendingCount}</span>
          <span className="kpi-subtext">{activeExams} MCQ active • {pendingEvaluations} eval pending</span>
        </div>
      </div>

      {/* KPI 4: Average Performance */}
      <div className="assessment-kpi-card kpi-purple">
        <div className="kpi-icon-container">
          <TrendingUp size={20} className="kpi-icon" />
        </div>
        <div className="kpi-content">
          <span className="kpi-label">Average Score</span>
          <span className="kpi-value">{avgPerformance}%</span>
          <span className="kpi-subtext">Across completed staff</span>
        </div>
      </div>
    </div>
  );
};
