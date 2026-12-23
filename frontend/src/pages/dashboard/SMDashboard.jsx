// SMDashboard.jsx
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useTenure } from '../../context/TenureContext';
import TenureSelector from '../../components/dashboard/TenureSelector';
import { getSmDashboardData } from '../../api/dashboardApi';
import { 
  mapRoleDistribution, 
  mapCategoryDistribution, 
  mapStationCategoryDistribution, 
  mapMonthlyCompletionTrend,
  mapScoreSafetyTrend,
  cleanDesignationText
} from '../../utils/dashboardMappers';
import DashboardLayout from '../../components/layout/DashboardLayout';
import StatCard from '../../components/dashboard/StatCard';
import LoadingState from '../../components/dashboard/LoadingState';
import ErrorState from '../../components/dashboard/ErrorState';
import LineChartCard from '../../components/charts/LineChartCard';
import BarChartCard from '../../components/charts/BarChartCard';
import DonutChartCard from '../../components/charts/DonutChartCard';
import StaffProfileModal from '../../components/dashboard/StaffProfileModal';
import ActiveAssessmentBanner from '../../components/my-assessment/ActiveAssessmentBanner';
import { getActiveAssessment } from '../../services/myAssessment.service';
import { 
  Building2, 
  ShieldCheck, 
  ShieldAlert, 
  Shield, 
  AlertTriangle, 
  Users, 
  ChevronLeft, 
  ChevronRight,
  CheckCircle2,
  Clock
} from 'lucide-react';

const SMDashboard = () => {
  const { user, logout } = useAuth();
  const { tenureVersion } = useTenure();
  const navigate = useNavigate();
  const isKakirwar = user?.hrmsId === 'BKFOEQ' || user?.hrms_id === 'BKFOEQ' || user?.id === '439a8db6-2546-4858-abbc-3752f4acb536';
  const [data, setData] = useState(null);
  const [activeAssessment, setActiveAssessment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  
  // Modal state
  const [selectedStaff, setSelectedStaff] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Pagination state
  const [officialsPage, setOfficialsPage] = useState(1);
  const [pointsmenPage, setPointsmenPage] = useState(1);
  const [shuntingPage, setShuntingPage] = useState(1);
  const [trainManagersPage, setTrainManagersPage] = useState(1);
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState(null);
  const pageSize = 10;

  const scrollToSection = (id) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return 'N/A';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    const day = String(d.getDate());
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const month = months[d.getMonth()];
    const year = d.getFullYear();
    return `${day} ${month} ${year}`;
  };

  const fetchDashboardData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getSmDashboardData();
      if (res.success) {
        setData(res.data);
      } else {
        throw new Error(res.message || 'Failed to fetch dashboard data');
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
    const fetchActive = async () => {
      try {
        const res = await getActiveAssessment();
        if (res && res.data) {
          setActiveAssessment(res.data);
        }
      } catch (err) {
        console.warn('Failed to load active assessment for SM:', err);
      }
    };
    fetchActive();
  }, [tenureVersion]);

  if (loading) {
    return (
      <DashboardLayout>
        <LoadingState cardsCount={4} />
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
  const station = data?.station;
  const stationMasters = data?.stationMasters || [];
  const stationMasterIncharges = data?.stationMasterIncharges || [];
  const cabinMasters = data?.cabinMasters || [];
  const shuntingMasters = data?.shuntingMasters || [];
  const pointsmen = data?.pointsmen || [];
  const trainManagers = data?.trainManagers || [];

  const allStationOfficials = [
    ...stationMasters,
    ...stationMasterIncharges,
    ...cabinMasters
  ];

  const allFieldStaff = [
    ...pointsmen,
    ...shuntingMasters
  ];

  const combinedPointsmenAndShunting = [
    ...pointsmen,
    ...shuntingMasters
  ];

  const isSS = user?.role === 'SS';
  const isCabinMaster = ['CABIN MASTER', 'CM'].includes((user?.role || '').toUpperCase());

  const actualPointsmen = combinedPointsmenAndShunting.filter(
    (s) => !['Shunting Master', 'SHUNTING MASTER', 'SHM'].includes(s.role)
  );

  const actualShuntingMasters = combinedPointsmenAndShunting.filter(
    (s) => ['Shunting Master', 'SHUNTING MASTER', 'SHM'].includes(s.role)
  );

  const totalOfficialsPages = Math.ceil(allStationOfficials.length / pageSize);
  const currentOfficials = allStationOfficials.slice((officialsPage - 1) * pageSize, officialsPage * pageSize);

  const basePointsmenStaff = isSS ? actualPointsmen : allFieldStaff;
  const filteredPointsmen = selectedCategoryFilter
    ? basePointsmenStaff.filter((s) => (s.category || '').toUpperCase() === selectedCategoryFilter)
    : basePointsmenStaff;

  const totalPointsmenPages = Math.ceil(filteredPointsmen.length / pageSize);
  const currentPointsmen = filteredPointsmen.slice((pointsmenPage - 1) * pageSize, pointsmenPage * pageSize);

  const totalShuntingPages = Math.ceil(actualShuntingMasters.length / pageSize);
  const currentShunting = actualShuntingMasters.slice((shuntingPage - 1) * pageSize, shuntingPage * pageSize);

  const totalTrainManagersPages = Math.ceil(trainManagers.length / pageSize);
  const currentTrainManagers = trainManagers.slice((trainManagersPage - 1) * pageSize, trainManagersPage * pageSize);

  // Formatted data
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
  const categoryDist = mapCategoryDistribution(graphs.categoryDistribution);
  const stationCategoryDist = mapStationCategoryDistribution(graphs.stationCategoryDistribution);
  const completionTrend = mapMonthlyCompletionTrend(graphs.monthlyAssessmentCompletionTrend);
  const scoreSafetyTrend = mapScoreSafetyTrend(graphs.scoreSafetyTrend);

  // Category Distribution Bar Chart Data
  const categoryBarData = [
    { name: 'Cat A', Score: Number(summary.categoryA || 0), fill: '#1B365D' },
    { name: 'Cat B', Score: Number(summary.categoryB || 0), fill: '#2B6CB0' },
    { name: 'Cat C', Score: Number(summary.categoryC || 0), fill: '#D69E2E' },
    { name: 'Cat D', Score: Number(summary.categoryD || 0), fill: '#C53030' }
  ];

  // A/B/C/D Category Distribution Donut Chart Data
  const abcdCategoryDonutData = [
    { name: 'Cat A', value: Number(summary.categoryA || 0) },
    { name: 'Cat B', value: Number(summary.categoryB || 0) },
    { name: 'Cat C', value: Number(summary.categoryC || 0) },
    { name: 'Cat D', value: Number(summary.categoryD || 0) }
  ];

  const handleViewProfile = (staffMember, e) => {
    e.preventDefault();
    setSelectedStaff(staffMember);
    setIsModalOpen(true);
  };

  const renderPaginationControls = (currentPage, totalPages, totalCount, onPageChange) => {
    if (totalPages <= 1) return null;
    return (
      <div className="pagination-responsive-bar" style={{
        marginTop: '16px',
        borderRadius: '8px',
        border: '1px solid #D7E3EF'
      }}>
        <span className="pagination-info-text">
          Showing <strong style={{ color: '#0F172A' }}>{((currentPage - 1) * pageSize) + 1}</strong> to <strong style={{ color: '#0F172A' }}>{Math.min(currentPage * pageSize, totalCount)}</strong> of <strong style={{ color: '#0F172A' }}>{totalCount}</strong> records
        </span>
        <div className="pagination-controls-group">
          <button
            onClick={() => onPageChange(currentPage - 1)}
            disabled={currentPage === 1}
            style={{
              padding: '6px 12px',
              fontSize: '13px',
              fontWeight: 600,
              color: currentPage === 1 ? '#94A3B8' : '#475569',
              backgroundColor: currentPage === 1 ? '#F8FAFC' : '#F1F5F9',
              border: '1px solid #E2E8F0',
              borderRadius: '6px',
              cursor: currentPage === 1 ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px'
            }}
          >
            <ChevronLeft size={16} /> Prev
          </button>
          <button
            onClick={() => onPageChange(currentPage + 1)}
            disabled={currentPage === totalPages}
            style={{
              padding: '6px 12px',
              fontSize: '13px',
              fontWeight: 600,
              color: currentPage === totalPages ? '#94A3B8' : '#475569',
              backgroundColor: currentPage === totalPages ? '#F8FAFC' : '#F1F5F9',
              border: '1px solid #E2E8F0',
              borderRadius: '6px',
              cursor: currentPage === totalPages ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px'
            }}
          >
            Next <ChevronRight size={16} />
          </button>
        </div>
      </div>
    );
  };

  return (
    <DashboardLayout>
      <div className="dashboard-content">
        {activeAssessment && (
          <div style={{ marginBottom: '16px' }}>
            <ActiveAssessmentBanner assessment={activeAssessment} />
          </div>
        )}
        {station && (
          <div className="station-banner-card" style={{ marginBottom: '8px' }}>
            <div className="station-banner-info">
              <span className="station-banner-subtitle">{isKakirwar ? 'Assigned Lobby' : 'Assigned Station Posting'}</span>
              <h2 className="station-banner-title">{station.name}</h2>
              <div style={{ display: 'flex', gap: '16px', marginTop: '8px', fontSize: '13px', color: '#93C5FD', flexWrap: 'wrap' }}>
                {isKakirwar ? (
                  <span>• {trainManagers.length} Train Managers</span>
                ) : (
                  <>
                    <span>• {stationMasters.length} Station Masters</span>
                    {stationMasterIncharges.length > 0 && (
                      <span>• {stationMasterIncharges.length} {stationMasterIncharges.length === 1 ? 'SM Incharge' : 'SM Incharges'}</span>
                    )}
                    {cabinMasters.length > 0 && (
                      <span>• {cabinMasters.length} Cabin Masters</span>
                    )}
                    {shuntingMasters.length > 0 && (
                      <span>• {shuntingMasters.length} Shunting Masters</span>
                    )}
                    <span>• {pointsmen.length} Pointsmen</span>
                    {trainManagers.length > 0 && (
                      <span>• {trainManagers.length} Train Managers</span>
                    )}
                  </>
                )}
              </div>
            </div>
            <div className="station-banner-code-block">
              <span className="station-banner-code-label">Station Code</span>
              <span className="station-banner-code">{station.code}</span>
            </div>
          </div>
        )}

        <div className="page-header-container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap' }}>
          <div>
            <h1 className="page-title">{isKakirwar ? 'Lobby Supervisor Dashboard' : 'Station Dashboard'}</h1>
            <p className="page-subtitle">
              {isKakirwar ? (
                <>Lobby Supervisor console for <strong>{user?.fullName || user?.full_name || 'ANANT KAKIRWAR'}</strong>. Managing train managers safety evaluations and staff readiness.</>
              ) : (
                <>Station Master console for <strong>{user?.fullName || user?.full_name || 'SM User'}</strong>. Monitoring station safety evaluations and staff readiness.</>
              )}
            </p>
          </div>
          <TenureSelector />
        </div>

        {/* KPI Cards Grid */}
        <div className="kpi-grid">
          <StatCard 
            title="Total Employees"
            value={isKakirwar ? trainManagers.length : summary.totalEmployees}
            icon={<Users size={20} />}
            type="normal"
            trend={isKakirwar ? "Total managed train managers" : "Total active station staff"}
            onClick={() => {
              if (isKakirwar) {
                navigate('/workforce/train-managers');
              } else {
                setSelectedCategoryFilter(null);
                setPointsmenPage(1);
                scrollToSection('staff-tables-container');
              }
            }}
          />
          <StatCard 
            title="Completed Assessments"
            value={summary.completedAssessments || 0}
            icon={<CheckCircle2 size={20} />}
            type="success"
            trend="Completed station evaluations"
            onClick={() => navigate('/reports?assessmentStatus=completed')}
          />
          <StatCard 
            title="Pending Assessments"
            value={summary.pendingAssessments || 0}
            icon={<Clock size={20} />}
            type="warning"
            trend="Assessments in progress"
            onClick={() => navigate('/assessments')}
          />
          {!isKakirwar && (
            <StatCard 
              title="Total Pointsmen"
              value={summary.totalPM}
              icon={<Users size={20} />}
              type="normal"
              trend="Active PM postings"
              onClick={() => {
                setSelectedCategoryFilter(null);
                setPointsmenPage(1);
                scrollToSection('pointsmen-table-card');
              }}
            />
          )}
          {trainManagers.length > 0 && (
            <StatCard 
              title="Total Train Managers"
              value={trainManagers.length}
              icon={<Users size={20} />}
              type="normal"
              trend="Reporting Train Managers"
              onClick={() => {
                navigate('/workforce/train-managers');
              }}
            />
          )}
          <StatCard 
            title="High Risk Staff (Cat D)"
            value={summary.highRiskStaff}
            icon={<ShieldAlert size={20} />}
            type={summary.highRiskStaff > 0 ? 'danger' : 'normal'}
            trend="Requires category audits"
            onClick={() => {
              setSelectedCategoryFilter((prev) => (prev === 'D' ? null : 'D'));
              setPointsmenPage(1);
              scrollToSection('pointsmen-table-card');
            }}
          />
        </div>

        {/* Responsive Secondary metric card overview for categories */}
        <div className="category-summary-grid">
          {/* Card A */}
          <div 
            className={`category-premium-card cat-a ${selectedCategoryFilter === 'A' ? 'active-filter' : ''}`}
            onClick={() => {
              setSelectedCategoryFilter((prev) => (prev === 'A' ? null : 'A'));
              setPointsmenPage(1);
              scrollToSection('pointsmen-table-card');
            }}
            style={{ 
              cursor: 'pointer', 
              transition: 'all 0.2s', 
              outline: selectedCategoryFilter === 'A' ? '2.5px solid #0284C7' : 'none', 
              outlineOffset: '2px',
              transform: selectedCategoryFilter === 'A' ? 'translateY(-2px)' : 'none'
            }}
            title="Click to filter station staff by Category A"
          >
            <div className="category-card-info">
              <span className="category-card-label">Category A</span>
              <span className="category-card-value">{summary.categoryA || 0}</span>
              <span className="category-card-desc">Low Risk (Excellent)</span>
            </div>
            <div className="category-premium-icon-container cat-a">
              <ShieldCheck size={22} />
            </div>
          </div>

          {/* Card B */}
          <div 
            className={`category-premium-card cat-b ${selectedCategoryFilter === 'B' ? 'active-filter' : ''}`}
            onClick={() => {
              setSelectedCategoryFilter((prev) => (prev === 'B' ? null : 'B'));
              setPointsmenPage(1);
              scrollToSection('pointsmen-table-card');
            }}
            style={{ 
              cursor: 'pointer', 
              transition: 'all 0.2s', 
              outline: selectedCategoryFilter === 'B' ? '2.5px solid #2563EB' : 'none', 
              outlineOffset: '2px',
              transform: selectedCategoryFilter === 'B' ? 'translateY(-2px)' : 'none'
            }}
            title="Click to filter station staff by Category B"
          >
            <div className="category-card-info">
              <span className="category-card-label">Category B</span>
              <span className="category-card-value">{summary.categoryB || 0}</span>
              <span className="category-card-desc">Medium Risk (Satisfactory)</span>
            </div>
            <div className="category-premium-icon-container cat-b">
              <Shield size={22} />
            </div>
          </div>

          {/* Card C */}
          <div 
            className={`category-premium-card cat-c ${selectedCategoryFilter === 'C' ? 'active-filter' : ''}`}
            onClick={() => {
              setSelectedCategoryFilter((prev) => (prev === 'C' ? null : 'C'));
              setPointsmenPage(1);
              scrollToSection('pointsmen-table-card');
            }}
            style={{ 
              cursor: 'pointer', 
              transition: 'all 0.2s', 
              outline: selectedCategoryFilter === 'C' ? '2.5px solid #D97706' : 'none', 
              outlineOffset: '2px',
              transform: selectedCategoryFilter === 'C' ? 'translateY(-2px)' : 'none'
            }}
            title="Click to filter station staff by Category C"
          >
            <div className="category-card-info">
              <span className="category-card-label">Category C</span>
              <span className="category-card-value">{summary.categoryC || 0}</span>
              <span className="category-card-desc">Medium Risk (Needs Training)</span>
            </div>
            <div className="category-premium-icon-container cat-c">
              <AlertTriangle size={22} />
            </div>
          </div>

          {/* Card D */}
          <div 
            className={`category-premium-card cat-d ${selectedCategoryFilter === 'D' ? 'active-filter' : ''}`}
            onClick={() => {
              setSelectedCategoryFilter((prev) => (prev === 'D' ? null : 'D'));
              setPointsmenPage(1);
              scrollToSection('pointsmen-table-card');
            }}
            style={{ 
              cursor: 'pointer', 
              transition: 'all 0.2s', 
              outline: selectedCategoryFilter === 'D' ? '2.5px solid #DC2626' : 'none', 
              outlineOffset: '2px',
              transform: selectedCategoryFilter === 'D' ? 'translateY(-2px)' : 'none'
            }}
            title="Click to filter station staff by Category D"
          >
            <div className="category-card-info">
              <span className="category-card-label">Category D</span>
              <span className="category-card-value">{summary.categoryD || 0}</span>
              <span className="category-card-desc">High Risk (Critical Alert)</span>
            </div>
            <div className="category-premium-icon-container cat-d">
              <ShieldAlert size={22} />
            </div>
          </div>
        </div>

        {/* Charts Grid */}
        <div className="charts-grid">
          <BarChartCard 
            title="Category Distribution"
            subtitle={`A/B/C/D breakdown of pointsmen at ${station?.name || 'Nagpur Junction'}`}
            data={categoryBarData}
            xKey="name"
            yKey="Score"
          />

          <DonutChartCard 
            title="A/B/C/D Category Distribution"
            subtitle={`A/B/C/D category breakdown at ${station?.name || 'Nagpur Junction'}`}
            data={abcdCategoryDonutData}
            colors={['#1B365D', '#2B6CB0', '#D69E2E', '#C53030']}
          />
        </div>

        {!isCabinMaster && (
          <>
            <div className="charts-grid charts-grid-full">
              <LineChartCard 
                title="Monthly Completion Trend"
                subtitle="Assessment creations, evaluations, and approvals progress"
                data={completionTrend}
                xKey="month"
                lines={[
                  { key: 'Created', color: '#64748B', name: 'Created' },
                  { key: 'Completed', color: '#3B82F6', name: 'Evaluated' },
                  { key: 'Approved', color: '#16A34A', name: 'Approved' }
                ]}
              />
            </div>

            <div className="charts-grid charts-grid-full">
              <LineChartCard 
                title="Score & Safety Trend (Last 6 Months)"
                subtitle="Average evaluation scores mapped with overall station safety classification percentage"
                data={scoreSafetyTrend}
                xKey="month"
                lines={[
                  { key: 'Avg Score', color: '#0B2341', name: 'Avg Score' },
                  { key: 'Safety %', color: '#16A34A', name: 'Safety %', strokeDasharray: '5 5', dot: { r: 4, stroke: '#16A34A', fill: '#16A34A' } }
                ]}
              />
            </div>
          </>
        )}

        {/* Staff Lists & Registers */}
        {isKakirwar ? null : (
        <div className="staff-tables-container" id="staff-tables-container">
          {/* Station Masters Table */}
          <div className="staff-table-card">
            <div className="staff-table-header">
              <h3 className="staff-table-title">Assigned Station Masters & Supervisors</h3>
              <span className="staff-table-badge">{allStationOfficials.length} Active</span>
            </div>
            <div className="staff-table-wrapper">
              {allStationOfficials.length === 0 ? (
                <div style={{ padding: '24px', textAlign: 'center', color: '#64748B', fontSize: '14px' }}>
                  No Station Masters or Supervisors assigned to this station.
                </div>
              ) : (
                <>
                  <table className="staff-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>HRMS ID</th>
                        <th>Designation</th>
                        <th>Category</th>
                        <th>Phone Number</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {currentOfficials.map((sm) => (
                        <tr key={sm.id}>
                          <td>
                            <div className="staff-name-col">
                              <div className="staff-initials-avatar">
                                {sm.fullName
                                  ? sm.fullName.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase()
                                  : 'SM'}
                              </div>
                              <span className="staff-name-text">{sm.fullName || 'N/A'}</span>
                            </div>
                          </td>
                          <td>{sm.hrmsId || 'N/A'}</td>
                          <td>{cleanDesignationText(sm.designation || 'N/A')}</td>
                          <td>
                            <span className={`category-tag cat-${(sm.category || 'none').toLowerCase()}`}>
                              {sm.category ? `Category ${sm.category}` : 'Uncategorized'}
                            </span>
                          </td>
                          <td>{sm.phone || 'N/A'}</td>
                          <td>
                            <a 
                              href={`/staff/profile/${sm.id}`} 
                              className="staff-link-btn" 
                              onClick={(e) => handleViewProfile(sm, e)}
                            >
                              View Profile
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {renderPaginationControls(officialsPage, totalOfficialsPages, allStationOfficials.length, setOfficialsPage)}
                </>
              )}
            </div>
          </div>

          {/* Shunting Masters Table (Only visible if user role is SS) */}
          {isSS && (
            <div className="staff-table-card">
              <div className="staff-table-header">
                <h3 className="staff-table-title">Assigned Shunting Masters</h3>
                <span className="staff-table-badge">{actualShuntingMasters.length} Active</span>
              </div>
              <div className="staff-table-wrapper">
                {actualShuntingMasters.length === 0 ? (
                  <div style={{ padding: '24px', textAlign: 'center', color: '#64748B', fontSize: '14px' }}>
                    No Shunting Masters assigned to this station.
                  </div>
                ) : (
                  <>
                    <table className="staff-table">
                      <thead>
                        <tr>
                          <th>Name</th>
                          <th>HRMS ID</th>
                          <th>Designation</th>
                          <th>Category</th>
                          <th>Phone Number</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {currentShunting.map((shm) => (
                          <tr key={shm.id}>
                            <td>
                              <div className="staff-name-col">
                                <div className="staff-initials-avatar">
                                  {shm.fullName
                                    ? shm.fullName.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase()
                                    : 'SHM'}
                                </div>
                                <span className="staff-name-text">{shm.fullName || 'N/A'}</span>
                              </div>
                            </td>
                            <td>{shm.hrmsId || 'N/A'}</td>
                            <td>{cleanDesignationText(shm.designation || 'N/A')}</td>
                            <td>
                              <span className={`category-tag cat-${(shm.category || 'none').toLowerCase()}`}>
                                {shm.category ? `Category ${shm.category}` : 'Uncategorized'}
                              </span>
                            </td>
                            <td>{shm.phone || 'N/A'}</td>
                            <td>
                              <a 
                                href={`/staff/profile/${shm.id}`} 
                                className="staff-link-btn" 
                                onClick={(e) => handleViewProfile(shm, e)}
                              >
                                View Profile
                              </a>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {renderPaginationControls(shuntingPage, totalShuntingPages, actualShuntingMasters.length, setShuntingPage)}
                  </>
                )}
              </div>
            </div>
          )}

          {/* Pointsmen Table */}
          {/* Pointsmen Table */}
          <div className="staff-table-card" id="pointsmen-table-card">
            <div className="staff-table-header" style={{ flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <h3 className="staff-table-title">
                  {isSS ? "Assigned Pointsmen" : (shuntingMasters.length > 0 ? "Assigned Pointsmen & Shunting Masters" : "Assigned Pointsmen")}
                </h3>
                {selectedCategoryFilter && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px' }}>
                    <span style={{ fontSize: '12px', padding: '2px 8px', borderRadius: '4px', backgroundColor: '#EFF6FF', color: '#1D4ED8', fontWeight: 600, border: '1px solid #BFDBFE' }}>
                      Filtered: Category {selectedCategoryFilter} ({filteredPointsmen.length} staff)
                    </span>
                    <button 
                      onClick={() => { setSelectedCategoryFilter(null); setPointsmenPage(1); }}
                      style={{ fontSize: '12px', color: '#DC2626', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline', padding: 0 }}
                    >
                      Clear Filter
                    </button>
                  </div>
                )}
              </div>
              <span className="staff-table-badge">
                {filteredPointsmen.length} {selectedCategoryFilter ? `Category ${selectedCategoryFilter}` : 'Active'}
              </span>
            </div>
            <div className="staff-table-wrapper">
              {filteredPointsmen.length === 0 ? (
                <div style={{ padding: '28px', textAlign: 'center', color: '#64748B', fontSize: '14px' }}>
                  {selectedCategoryFilter ? (
                    <div>
                      <p style={{ margin: '0 0 10px 0' }}>No Category {selectedCategoryFilter} Pointsmen assigned to this station.</p>
                      <button
                        onClick={() => { setSelectedCategoryFilter(null); setPointsmenPage(1); }}
                        style={{ fontSize: '12px', color: '#2563EB', padding: '6px 12px', borderRadius: '6px', border: '1px solid #93C5FD', backgroundColor: '#EFF6FF', cursor: 'pointer', fontWeight: 600 }}
                      >
                        Reset Filter
                      </button>
                    </div>
                  ) : (
                    "No Pointsmen assigned to this station."
                  )}
                </div>
              ) : (
                <>
                  <table className="staff-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>HRMS ID</th>
                        <th>Designation</th>
                        <th>Category</th>
                        <th>Phone Number</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {currentPointsmen.map((pm) => (
                        <tr key={pm.id}>
                          <td>
                            <div className="staff-name-col">
                              <div className="staff-initials-avatar">
                                {pm.fullName
                                  ? pm.fullName.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase()
                                  : 'PM'}
                              </div>
                              <span className="staff-name-text">{pm.fullName || 'N/A'}</span>
                            </div>
                          </td>
                          <td>{pm.hrmsId || 'N/A'}</td>
                          <td>{cleanDesignationText(pm.designation || 'N/A')}</td>
                          <td>
                            <span className={`category-tag cat-${(pm.category || 'none').toLowerCase()}`}>
                              {pm.category ? `Category ${pm.category}` : 'Uncategorized'}
                            </span>
                          </td>
                          <td>{pm.phone || 'N/A'}</td>
                          <td>
                            <a 
                              href={`/staff/profile/${pm.id}`} 
                              className="staff-link-btn" 
                              onClick={(e) => handleViewProfile(pm, e)}
                            >
                              View Profile
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {renderPaginationControls(pointsmenPage, totalPointsmenPages, filteredPointsmen.length, setPointsmenPage)}
                </>
              )}
            </div>
          </div>

          {/* Train Managers Table (shown for Reporting Officers like Kakirwar) */}
          {trainManagers.length > 0 && (
            <div className="staff-table-card" id="train-managers-table-card" style={{ marginTop: '24px' }}>
              <div className="staff-table-header" style={{ flexWrap: 'wrap', gap: '8px' }}>
                <div>
                  <h3 className="staff-table-title">Assigned Train Managers</h3>
                </div>
                <span className="staff-table-badge">
                  {trainManagers.length} Active
                </span>
              </div>
              <div className="staff-table-wrapper">
                <table className="staff-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>HRMS ID</th>
                      <th>Designation</th>
                      <th>Category</th>
                      <th>Phone Number</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {currentTrainManagers.map((tm) => (
                      <tr key={tm.id}>
                        <td>
                          <div className="staff-name-col">
                            <div className="staff-initials-avatar">
                              {tm.fullName
                                ? tm.fullName.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase()
                                : 'TM'}
                            </div>
                            <span className="staff-name-text">{tm.fullName || 'N/A'}</span>
                          </div>
                        </td>
                        <td>{tm.hrmsId || 'N/A'}</td>
                        <td>{cleanDesignationText(tm.designation || 'Train Manager')}</td>
                        <td>
                          <span className={`category-tag cat-${(tm.category || 'none').toLowerCase()}`}>
                            {tm.category ? `Category ${tm.category}` : 'Uncategorized'}
                          </span>
                        </td>
                        <td>{tm.phone || 'N/A'}</td>
                        <td>
                          <a 
                            href={`/staff/profile/${tm.id}`} 
                            className="staff-link-btn" 
                            onClick={(e) => handleViewProfile(tm, e)}
                          >
                            View Profile
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {renderPaginationControls(trainManagersPage, totalTrainManagersPages, trainManagers.length, setTrainManagersPage)}
              </div>
            </div>
          )}
        </div>
        )}
      </div>

      {/* Reusable Detailed Staff Card Modal Popup */}
      <StaffProfileModal 
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setSelectedStaff(null);
        }}
        staff={selectedStaff}
      />
    </DashboardLayout>
  );
};

export default SMDashboard;
