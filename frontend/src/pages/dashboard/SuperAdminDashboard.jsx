// SuperAdminDashboard.jsx
import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useTenure } from '../../context/TenureContext';
import TenureSelector from '../../components/dashboard/TenureSelector';
import { useNavigate } from 'react-router-dom';
import { getSuperAdminDashboardData, getSuperAdminHighRiskStaff, getDashboardCategoryCandidates } from '../../api/dashboardApi';
import HighRiskWatchlist from '../../components/stations/HighRiskWatchlist';
import {
  mapRoleDistribution,
  mapCategoryDistribution,
  mapStationCategoryDistribution,
  mapSafetyCompliance,
  mapStationProgress,
  mapStationAvgScore,
  mapAssessmentPipeline,
  mapApprovalTrend,
  mapTiPerformanceComparison
} from '../../utils/dashboardMappers';
import DashboardLayout from '../../components/layout/DashboardLayout';
import StatCard from '../../components/dashboard/StatCard';
import ChartCard from '../../components/dashboard/ChartCard';
import LoadingState from '../../components/dashboard/LoadingState';
import ErrorState from '../../components/dashboard/ErrorState';
import BarChartCard from '../../components/charts/BarChartCard';
import DonutChartCard from '../../components/charts/DonutChartCard';
import DrillDownChartModal from '../../components/dashboard/DrillDownChartModal';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend
} from 'recharts';
import {
  Globe,
  Building2,
  Users,
  ShieldAlert,
  AlertTriangle,
  Percent,
  Compass,
  UserCheck,
  UserCog,
  ThumbsUp,
  Inbox,
  ClipboardCheck,
  Clock,
  FileText,
  CalendarClock,
  CheckCircle2
} from 'lucide-react';

const SuperAdminDashboard = () => {
  const { user, logout } = useAuth();
  const { tenureVersion } = useTenure();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isDrillDownOpen, setIsDrillDownOpen] = useState(false);
  const [drillDownType, setDrillDownType] = useState(null);
  const [highRiskStaffData, setHighRiskStaffData] = useState([]);
  const [categoryCWatchlist, setCategoryCWatchlist] = useState([]);
  const [categoryDWatchlist, setCategoryDWatchlist] = useState([]);

  const fetchDashboardData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [dbData, highRiskRes, catCRes, catDRes] = await Promise.all([
        getSuperAdminDashboardData(),
        getSuperAdminHighRiskStaff({ limit: 1 }),
        getDashboardCategoryCandidates({ category: 'C', limit: 5 }),
        getDashboardCategoryCandidates({ category: 'D', limit: 5 })
      ]);

      if (dbData.success) {
        setData(dbData.data);
      } else {
        throw new Error(dbData.message || 'Failed to fetch dashboard data');
      }

      if (highRiskRes.success) {
        setHighRiskStaffData(highRiskRes.data.stationCounts || []);
      }
      if (catCRes.success) {
        setCategoryCWatchlist(catCRes.data || []);
      }
      if (catDRes.success) {
        setCategoryDWatchlist(catDRes.data || []);
      }
    } catch (err) {
      console.error(err);
      if (err.response?.status === 401) {
        logout();
      } else {
        setError(err.message || 'Error occurred while connecting to the server.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, [tenureVersion]);

  const safeArray = (arr) => (Array.isArray(arr) ? arr : []);

  if (loading) {
    return (
      <DashboardLayout>
        <LoadingState cardsCount={5} />
      </DashboardLayout>
    );
  }

  if (error) {
    return (
      <DashboardLayout>
        <div className="dashboard-content">
          <ErrorState message={error} onRetry={fetchDashboardData} />
        </div>
      </DashboardLayout>
    );
  }

  const summary = data?.summary || {};
  const graphs = data?.graphs || {};

  // Formatted data
  const stationProgress = mapStationProgress(graphs.stationWiseEvaluationProgress).slice(0, 8);
  const stationAvgScore = mapStationAvgScore(graphs.stationWiseAverageScore).slice(0, 8);
  const userGraphRoleMap = {
    'PM': 'PM', 'POINTSMAN': 'PM',
    'SM': 'SM', 'STATION MASTER': 'SM',
    'SS': 'SM Incharge', 'STATION MASTER INCHARGE': 'SM Incharge',
    'TM': 'TM', 'TRAIN MANAGER': 'TM',
    'TI': 'TI', 'TRAFFIC INSPECTOR': 'TI',
    'AOM': 'AOM', 'ASSISTANT OPERATIONS MANAGER': 'AOM',
    'SUPER_ADMIN': 'SA', 'SA': 'SA',
    'SMS': 'SMS', 'STATION MASTER SUPERVISOR': 'SMS', 'STATION MASTER SUPERVISIOR': 'SMS', 'STATION MASTER SUPERVISIO': 'SMS',
    'CM': 'CM', 'CABIN MASTER': 'CM',
    'SHM': 'SHM', 'SHUNTING MASTER': 'SHM'
  };
  const mappedUserRole = userGraphRoleMap[(user?.role || '').toUpperCase()];
  const roleStaffDist = mapRoleDistribution(graphs.roleWiseStaffDistribution)
    .filter(item => item.role !== mappedUserRole);
  const roleOrder = ['PM', 'SHM', 'CM', 'SM', 'SM Incharge', 'TM', 'SMS', 'TI', 'AOM'];
  roleStaffDist.sort((a, b) => {
    const idxA = roleOrder.indexOf(a.role);
    const idxB = roleOrder.indexOf(b.role);
    const valA = idxA === -1 ? 999 : idxA;
    const valB = idxB === -1 ? 999 : idxB;
    return valA - valB;
  });
  const categoryDist = mapCategoryDistribution(graphs.categoryDistribution);
  const pipeline = mapAssessmentPipeline(graphs.assessmentPipeline);
  const approvalTrend = mapApprovalTrend(graphs.approvalTrend);
  const safetyCompliance = mapSafetyCompliance(graphs.safetyComplianceAnalytics);
  const tiPerformance = mapTiPerformanceComparison(graphs.tiPerformanceComparison);
  const stationCategoryDist = mapStationCategoryDistribution(graphs.stationCategoryDistribution);

  const mappedHighRisk = safeArray(highRiskStaffData).map(item => ({
    stationName: item.stationName || 'Unknown',
    stationCode: item.stationCode || item.stationName || 'N/A',
    Count: Number(item.count || 0),
    fill: '#EF5350'
  })).slice(0, 8);

  const getComplianceColorClass = (percentage) => {
    if (percentage >= 80) return 'success';
    if (percentage >= 50) return 'warning';
    return 'danger';
  };

  const processedStations = mapStationAvgScore(graphs.stationWiseAverageScore).map(s => {
    const catDist = graphs.stationCategoryDistribution?.find(c => c.stationName === s.stationName) || {};
    const catA = catDist.categoryA || catDist.category_a || 0;
    const catB = catDist.categoryB || catDist.category_b || 0;
    const catC = catDist.categoryC || catDist.category_c || 0;
    const catD = catDist.categoryD || catDist.category_d || 0;
    const totalCategorized = catA + catB + catC + catD;
    const catAAndB = catA + catB;
    const safetyPercent = totalCategorized > 0 ? Math.round((catAAndB / totalCategorized) * 100) : 100;

    return {
      stationName: s.stationName,
      stationCode: s.stationCode || s.stationName,
      avgScore: Math.round(s.averageScore || s.Score || 0),
      safetyPercent: safetyPercent,
      highRiskCount: catD
    };
  });

  const needingAttention = [...processedStations]
    .filter(s => s.safetyPercent < 90 || s.highRiskCount > 0)
    .sort((a, b) => {
      if (b.highRiskCount !== a.highRiskCount) {
        return b.highRiskCount - a.highRiskCount;
      }
      if (a.safetyPercent !== b.safetyPercent) {
        return a.safetyPercent - b.safetyPercent;
      }
      return a.avgScore - b.avgScore;
    })
    .slice(0, 5);

  const renderStationTable = (stationsList, type) => {
    return (
      <div className="staff-table-wrapper" style={{ width: '100%', marginTop: '8px' }}>
        <table className="staff-table" style={{ width: '100%' }}>
          <thead>
            <tr>
              <th style={{ padding: '10px 16px', fontSize: '11px', textTransform: 'uppercase' }}>#</th>
              <th style={{ padding: '10px 16px', fontSize: '11px', textTransform: 'uppercase' }}>Station</th>
              <th style={{ padding: '10px 16px', fontSize: '11px', textTransform: 'uppercase' }}>Avg Score</th>
              <th style={{ padding: '10px 16px', fontSize: '11px', textTransform: 'uppercase' }}>Safety %</th>
              <th style={{ padding: '10px 16px', fontSize: '11px', textTransform: 'uppercase' }}>High Risk</th>
            </tr>
          </thead>
          <tbody>
            {stationsList.map((station, index) => (
              <tr key={station.stationCode}>
                <td style={{ padding: '10px 16px', fontSize: '13px', fontWeight: 600, color: '#64748B' }}>{index + 1}</td>
                <td style={{ padding: '10px 16px', fontSize: '13.5px', fontWeight: 500 }}>
                  <div style={{ fontWeight: 600, color: '#0F172A' }}>{station.stationName}</div>
                  <div style={{ fontSize: '11px', color: '#64748B' }}>Code: {station.stationCode}</div>
                </td>
                <td style={{ padding: '10px 16px', fontSize: '13.5px', fontWeight: 600, color: station.avgScore >= 80 ? '#16A34A' : station.avgScore >= 50 ? '#D97706' : '#DC2626' }}>
                  {station.avgScore}%
                </td>
                <td style={{ padding: '10px 16px', fontSize: '13.5px', fontWeight: 500 }}>
                  {station.safetyPercent}%
                </td>
                <td style={{
                  padding: '10px 16px',
                  fontSize: '13.5px',
                  fontWeight: 600,
                  color: station.highRiskCount > 0 ? '#DC2626' : '#64748B'
                }}>
                  {station.highRiskCount}
                </td>
              </tr>
            ))}
            {stationsList.length === 0 && (
              <tr>
                <td colSpan="5" style={{ textAlign: 'center', color: '#64748B', padding: '24px 0' }}>
                  No station data available
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <DashboardLayout>
      <div className="dashboard-content">
        <div className="page-header-container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap' }}>
          <div>
            <h1 className="page-title">Super Admin System-wide Dashboard</h1>
            <p className="page-subtitle">
              System administration console for <strong>{user?.fullName || user?.full_name || 'Admin User'}</strong>. Global safety metrics, staff audits, and active configurations.
            </p>
          </div>
          <TenureSelector />
        </div>

        <div className="kpi-grid-4">
          <StatCard
            title="Total Employees"
            value={summary.totalEmployees}
            icon={<Users size={20} />}
            type="normal"
            trend="Total active safety staff"
          />
          <StatCard
            title="Assessment Completed"
            value={summary.completedAssessments || 0}
            icon={<ClipboardCheck size={20} />}
            type="success"
            trend="Completed safety assessments"
            onClick={() => navigate('/reports?assessmentStatus=completed')}
          />
          <StatCard
            title="Assessment Pending"
            value={summary.pendingAssessments || 0}
            icon={<Clock size={20} />}
            type="warning"
            trend="Ongoing & pending assessments"
            onClick={() => navigate('/reports?assessmentStatus=evaluation_pending')}
          />
          <StatCard
            title="Pending Schedule"
            value={summary.pendingScheduleCount || 0}
            icon={<CalendarClock size={20} />}
            type="warning"
            trend="Staff not scheduled yet"
            onClick={() => navigate('/workforce/pending-schedule')}
          />
          <StatCard
            title="Overdue Staff C and D"
            value={summary.overdueStaff || 0}
            icon={<AlertTriangle size={20} color="#DC2626" />}
            type="danger"
            trend="Overdue Category C & D assessments"
            onClick={() => navigate('/workforce/overdue')}
          />
          <StatCard
            title="TI Wise Status"
            value="View"
            icon={<Inbox size={20} />}
            type="warning"
            link="/reports/ti-approvals"
            trend="Evaluation & approval status by TI"
          />
          <StatCard
            title="Division Average Score"
            value={stationAvgScore && stationAvgScore.length > 0 ? `${Math.round(stationAvgScore.reduce((acc, curr) => acc + curr.Score, 0) / stationAvgScore.length)}%` : '0%'}
            icon={<Percent size={20} />}
            type="normal"
            trend="System-wide performance"
            clickable={false}
          />
        </div>

        {/* Staff Role Headcount Cards */}
        <div className="role-stat-grid-5">
          {/* Pointsmen Card */}
          <div className="role-stat-card pm" onClick={() => navigate('/workforce/pointsmen')}>
            <div className="role-stat-info">
              <div className="role-stat-title-container">
                <span className="role-stat-title">Pointsmen</span>
              </div>
              <span className="role-stat-value">{summary.totalPM}</span>
              <span className="role-stat-desc">Active field safety staff</span>
            </div>
            <div className="role-stat-icon-container">
              <Users size={18} />
            </div>
          </div>

          {/* Shunting Masters Card */}
          <div className="role-stat-card shm" onClick={() => navigate('/workforce/shunting-masters')}>
            <div className="role-stat-info">
              <div className="role-stat-title-container">
                <span className="role-stat-title">Shunting Masters</span>
              </div>
              <span className="role-stat-value">{summary.totalShuntingMasters || 0}</span>
              <span className="role-stat-desc">Shunt and yard staff</span>
            </div>
            <div className="role-stat-icon-container">
              <UserCog size={18} />
            </div>
          </div>

          {/* Cabin Masters Card */}
          <div className="role-stat-card tnc" onClick={() => navigate('/workforce/cabin-master')}>
            <div className="role-stat-info">
              <div className="role-stat-title-container">
                <span className="role-stat-title">CABIN MASTERS</span>
              </div>
              <span className="role-stat-value">{summary.totalTNC || 0}</span>
              <span className="role-stat-desc">Cabin staff</span>
            </div>
            <div className="role-stat-icon-container">
              <Users size={18} />
            </div>
          </div>

          {/* Station Masters Card */}
          <div className="role-stat-card sm" onClick={() => navigate('/workforce/station-masters')}>
            <div className="role-stat-info">
              <div className="role-stat-title-container">
                <span className="role-stat-title">Station Masters</span>
              </div>
              <span className="role-stat-value">{summary.totalSM}</span>
              <span className="role-stat-desc">Station operations team</span>
            </div>
            <div className="role-stat-icon-container">
              <UserCheck size={18} />
            </div>
          </div>

          {/* Station Masters Incharge Card */}
          <div className="role-stat-card ss" onClick={() => navigate('/workforce/station-masters-incharge')}>
            <div className="role-stat-info">
              <div className="role-stat-title-container">
                <span className="role-stat-title">SM Incharges</span>
              </div>
              <span className="role-stat-value">{summary.totalSS}</span>
              <span className="role-stat-desc">Station admin heads</span>
            </div>
            <div className="role-stat-icon-container">
              <Building2 size={18} />
            </div>
          </div>

          {/* Train Managers Card */}
          <div className="role-stat-card tm" onClick={() => navigate('/workforce/train-managers')}>
            <div className="role-stat-info">
              <div className="role-stat-title-container">
                <span className="role-stat-title">Train Managers</span>
              </div>
              <span style={{ fontSize: '20px', fontWeight: 700, color: '#0F172A' }}>{summary.totalTM}</span>
              <span className="role-stat-desc">Guard and line controllers</span>
            </div>
            <div className="role-stat-icon-container">
              <UserCog size={18} />
            </div>
          </div>

          {/* Station Master Supervisors Card */}
          <div className="role-stat-card sms" onClick={() => navigate('/workforce/station-master-supervisors')}>
            <div className="role-stat-info">
              <div className="role-stat-title-container">
                <span className="role-stat-title">SM Supervisors</span>
              </div>
              <span className="role-stat-value">{summary.totalSMSupervisors || 0}</span>
              <span className="role-stat-desc">Senior station officials</span>
            </div>
            <div className="role-stat-icon-container">
              <Users size={18} />
            </div>
          </div>

          {/* Traffic Inspectors Card */}
          <div className="role-stat-card ti" onClick={() => navigate('/workforce/traffic-inspectors')}>
            <div className="role-stat-info">
              <div className="role-stat-title-container">
                <span className="role-stat-title">Traffic Inspectors</span>
              </div>
              <span className="role-stat-value">{summary.totalTI}</span>
              <span className="role-stat-desc">Safety & compliance team</span>
            </div>
            <div className="role-stat-icon-container">
              <Compass size={18} />
            </div>
          </div>

          {/* Operations Managers Card (AOM) */}
          <div className="role-stat-card aom" onClick={() => navigate('/workforce/aom-users')}>
            <div className="role-stat-info">
              <div className="role-stat-title-container">
                <span className="role-stat-title">AOM</span>
              </div>
              <span className="role-stat-value">{summary.totalAOM}</span>
              <span className="role-stat-desc">Division supervisors</span>
            </div>
            <div className="role-stat-icon-container">
              <UserCog size={18} />
            </div>
          </div>
        </div>



        {/* Row 1: Grade/Category Distribution & High-Risk Staff by Station */}
        <div className="charts-grid">
          <DonutChartCard
            title="Grade/Category Distribution"
            subtitle="Staff grades in your section"
            data={categoryDist}
            colors={['#1B365D', '#2B6CB0', '#D69E2E', '#C53030']}
            headerAction={
              <button
                onClick={() => {
                  setDrillDownType('categoryDistribution');
                  setIsDrillDownOpen(true);
                }}
                style={{
                  backgroundColor: '#0F172A',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '6px 12px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                View Full Screen
              </button>
            }
          />

          <BarChartCard
            title="High-Risk Staff by Station"
            subtitle="Stations requiring operational attention and monitoring"
            data={mappedHighRisk}
            xKey="stationCode"
            yKey="Count"
            yKeyName="High-Risk Staff Count"
            barColor="#EF5350"
            barSize={32}
            hideLegend={true}
            headerAction={
              <button
                onClick={() => {
                  setDrillDownType('highRiskStaff');
                  setIsDrillDownOpen(true);
                }}
                style={{
                  backgroundColor: '#EF5350',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '6px 12px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                View Full Screen
              </button>
            }
          />
        </div>

        {/* Row 2: Traffic Inspector Performance (vertical, full-width) */}
        <div className="charts-grid charts-grid-full">
          <BarChartCard
            title="Traffic Inspector Performance"
            subtitle="Average assessment scores achieved across TIs"
            data={tiPerformance}
            xKey="tiName"
            yKey="Score"
            yKeyName="Average Score"
            barColor="#0F172A"
            barSize={32}
            hideLegend={true}
          />
        </div>

        {/* Row 3: Stations Needing Attention (full-width) */}
        <div className="charts-grid charts-grid-full">
          <ChartCard
            title="Stations Needing Attention"
            subtitle="Stations requiring immediate safety audit system-wide"
            style={{ minHeight: 'auto' }}
            bodyStyle={{ display: 'block', minHeight: 'auto' }}
          >
            {renderStationTable(needingAttention, 'attention')}
          </ChartCard>
        </div>
      </div>
      <DrillDownChartModal
        isOpen={isDrillDownOpen}
        onClose={() => setIsDrillDownOpen(false)}
        graphType={drillDownType}
      />
    </DashboardLayout >
  );
};

export default SuperAdminDashboard;
