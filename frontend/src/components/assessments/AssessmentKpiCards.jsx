import React from 'react';
import { Users, CheckCircle2, FileClock, BadgeCheck } from 'lucide-react';

export const AssessmentKpiCards = ({ stats }) => {
  const {
    totalStaff = 0,
    completedAssessments = 0,
    averageScore = 0,
  } = stats || {};

  const pendingCount = Math.max(0, Number(totalStaff) - Number(completedAssessments));

  return (
    <div className="assessment-kpi-grid">
      <div className="assessment-kpi-card">
        <div className="kpi-icon-container">
          <Users size={20} />
        </div>
        <div className="kpi-content">
          <span className="kpi-title">Total Staff</span>
          <span className="kpi-value">{totalStaff}</span>
        </div>
      </div>

      <div className="assessment-kpi-card">
        <div className="kpi-icon-container text-emerald-500">
          <CheckCircle2 size={20} />
        </div>
        <div className="kpi-content">
          <span className="kpi-title">Completed</span>
          <span className="kpi-value">{completedAssessments}</span>
        </div>
      </div>

      <div className="assessment-kpi-card">
        <div className="kpi-icon-container text-amber-500">
          <FileClock size={20} />
        </div>
        <div className="kpi-content">
          <span className="kpi-title">Pending</span>
          <span className="kpi-value">{pendingCount}</span>
        </div>
      </div>

      <div className="assessment-kpi-card">
        <div className="kpi-icon-container text-blue-500">
          <BadgeCheck size={20} />
        </div>
        <div className="kpi-content">
          <span className="kpi-title">Average Score</span>
          <span className="kpi-value">{completedAssessments > 0 ? `${averageScore}%` : 'N/A'}</span>
        </div>
      </div>
    </div>
  );
};
