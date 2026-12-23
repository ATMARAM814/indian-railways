import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import DashboardLayout from '../../components/layout/DashboardLayout';
import TenureSelector from '../../components/dashboard/TenureSelector';
import EmployeeAssessmentOverviewCard from '../../components/dashboard/EmployeeAssessmentOverviewCard';

const EmployeeAssessmentOverviewPage = () => {
  const navigate = useNavigate();

  return (
    <DashboardLayout>
      <div
        style={{
          padding: '24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
          maxWidth: '1440px',
          margin: '0 auto',
          width: '100%',
          boxSizing: 'border-box',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
              type="button"
              onClick={() => navigate(-1)}
              title="Back"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '38px',
                height: '38px',
                borderRadius: '10px',
                border: '1px solid #CBD5E1',
                backgroundColor: '#FFFFFF',
                color: '#0B2341',
                cursor: 'pointer',
              }}
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 700, color: '#0B2341' }}>
                All Employees Assessment Overview
              </h1>
              <p style={{ margin: '2px 0 0 0', fontSize: '13px', color: '#64748B' }}>
                Full view of Completed, Approved, and Pending assessments across all active employees.
              </p>
            </div>
          </div>
          <TenureSelector />
        </div>

        <EmployeeAssessmentOverviewCard
          title="Employee-Wise Assessment Breakdown"
          subtitle="Click any summary card to filter by Completed, Approved, or Pending employees"
          pageSize={25}
          showFullPageButton={false}
        />
      </div>
    </DashboardLayout>
  );
};

export default EmployeeAssessmentOverviewPage;
