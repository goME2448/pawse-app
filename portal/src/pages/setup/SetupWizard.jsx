/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file SetupWizard.jsx
 * @description Multi-step onboarding wizard for initial school schedule
 *              configuration (periods, schedules, calendar, class assignments)
 * @module portal/pages/setup/SetupWizard
 */

import { useState, useEffect } from 'react';
import { Modal, Card, Steps, Button, Result, message, Spin, Alert, Space } from 'antd';
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  ScheduleOutlined,
  AppstoreOutlined,
  CalendarOutlined,
  LoadingOutlined,
  EnvironmentOutlined,
  AimOutlined
} from '@ant-design/icons';
import api from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import BellScheduleBuilder from '../../components/setup/BellScheduleBuilder';
import CalendarAssignment from '../../components/setup/CalendarAssignment';
import ClassPeriodAssignment from '../../components/setup/ClassPeriodAssignment';
import GeofenceMap from '../../components/admin/GeofenceMap';
import L from 'leaflet';

/**
 * Setup Wizard for Schedule Configuration
 *
 * Multi-step wizard that guides admins through:
 * 1. Welcome/Overview
 * 2. Period Setup (template selection)
 * 3. Assign Classes to Periods
 * 4. Schedule Type (same daily / A/B block)
 * 5. Confirmation
 *
 * This wizard is mandatory and cannot be skipped.
 * Progress is saved and wizard can be resumed if interrupted.
 *
 * @param {boolean} visible - Controls visibility (for modal mode)
 * @param {function} onComplete - Callback when setup is finished
 * @param {boolean} fullPage - If true, renders as full page instead of modal
 */
function SetupWizard({ visible, onComplete, fullPage = false }) {
  const user = useAuthStore((state) => state.user);

  // Load current step from localStorage or default to 0
  const getInitialStep = () => {
    const stored = localStorage.getItem('setupWizardStep');
    if (stored) {
      const step = parseInt(stored, 10);
      return isNaN(step) ? 0 : step;
    }
    return 0;
  };

  const [currentStep, setCurrentStep] = useState(getInitialStep());
  const [loading, setLoading] = useState(true);
  const [processingStep, setProcessingStep] = useState(false);
  const [sessions, setSessions] = useState([]);
  const [showBellScheduleTip, setShowBellScheduleTip] = useState(true);
  const [showGeofenceTip, setShowGeofenceTip] = useState(true);
  const [mapCenter, setMapCenter] = useState([40.7128, -74.0060]); // Default to NYC
  const [wizardData, setWizardData] = useState(null);
  const [dataSource, setDataSource] = useState(null); // 'db', 'localStorage', or 'fresh'

  const defaultPeriods = [
    { id: 'default-passing', name: 'Passing', type: 'passing' },
    { id: 'default-lunch', name: 'Lunch', type: 'lunch' }
  ];

  const getDefaultWizardData = () => ({
    periodLibrary: defaultPeriods,
    bellSchedules: [],
    calendarAssignments: {},
    classAssignments: {},
    geofenceShape: null
  });

  // Load data on mount: DB first, then localStorage, then fresh
  useEffect(() => {
    if (!visible) return;

    const loadData = async () => {
      setLoading(true);
      try {
        // 1. Try to load from database
        const dbResponse = await api.get('/admin/setup/data');
        const dbData = dbResponse.data?.data;

        if (dbData && dbData.bellSchedules && dbData.bellSchedules.length > 0) {
          console.log('Loading wizard data from database');
          setWizardData({
            periodLibrary: dbData.periodLibrary || defaultPeriods,
            bellSchedules: dbData.bellSchedules || [],
            calendarAssignments: dbData.calendarAssignments || {},
            classAssignments: dbData.classAssignments || {},
            geofenceShape: null // Geofence is stored separately
          });
          setDataSource('db');
          // Clear localStorage to avoid confusion
          localStorage.removeItem('setupWizardData');
          localStorage.removeItem('setupWizardStep');
          setCurrentStep(0);
        } else {
          // 2. Try localStorage
          const stored = localStorage.getItem('setupWizardData');
          if (stored) {
            try {
              const parsed = JSON.parse(stored);
              if (parsed.bellSchedules && parsed.bellSchedules.length > 0) {
                console.log('Loading wizard data from localStorage');
                // Ensure default periods exist
                if (!parsed.periodLibrary) {
                  parsed.periodLibrary = defaultPeriods;
                } else {
                  const existingIds = parsed.periodLibrary.map(p => p.id);
                  defaultPeriods.forEach(dp => {
                    if (!existingIds.includes(dp.id)) {
                      parsed.periodLibrary.push(dp);
                    }
                  });
                }
                setWizardData(parsed);
                setDataSource('localStorage');
              } else {
                throw new Error('No bell schedules in localStorage');
              }
            } catch (e) {
              console.log('Starting fresh setup');
              setWizardData(getDefaultWizardData());
              setDataSource('fresh');
            }
          } else {
            // 3. Fresh start
            console.log('Starting fresh setup');
            setWizardData(getDefaultWizardData());
            setDataSource('fresh');
          }
        }

        // Also fetch sessions
        const sessionsResponse = await api.get('/class-instances/sessions');
        setSessions(sessionsResponse.data || []);
      } catch (error) {
        console.error('Error loading wizard data:', error);
        // Fall back to defaults
        setWizardData(getDefaultWizardData());
        setDataSource('fresh');
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, [visible]);

  // Save wizard data to localStorage whenever it changes (but not on initial load)
  useEffect(() => {
    if (wizardData && dataSource) {
      localStorage.setItem('setupWizardData', JSON.stringify(wizardData));
    }
  }, [wizardData, dataSource]);

  // Save current step to localStorage whenever it changes
  useEffect(() => {
    if (dataSource) {
      localStorage.setItem('setupWizardStep', currentStep.toString());
    }
  }, [currentStep, dataSource]);

  const steps = [
    {
      title: 'Welcome',
      icon: <CheckCircleOutlined />,
    },
    {
      title: 'Schedules',
      icon: <ClockCircleOutlined />,
    },
    {
      title: 'Calendar',
      icon: <ScheduleOutlined />,
    },
    {
      title: 'Classes',
      icon: <AppstoreOutlined />,
    },
    {
      title: 'Geofence',
      icon: <EnvironmentOutlined />,
    },
    {
      title: 'Confirm',
      icon: <CalendarOutlined />,
    }
  ];

  const updateWizardData = (updates) => {
    setWizardData(prev => ({ ...prev, ...updates }));
  };

  const handleNext = async () => {
    const token = localStorage.getItem('token');

    try {
      setProcessingStep(true);

      // Step-specific processing
      if (currentStep === 1) {
        // Save bell schedules and period library
        if (wizardData.bellSchedules.length === 0) {
          message.error('Please create at least one bell schedule');
          return;
        }
        message.success(`${wizardData.bellSchedules.length} bell schedule(s) ready`);
      } else if (currentStep === 2) {
        // Save calendar assignments
        const assignedCount = Object.keys(wizardData.calendarAssignments || {}).length;
        if (assignedCount === 0) {
          message.warning('No calendar assignments made - you can assign dates later');
        } else {
          message.success(`${assignedCount} day(s) assigned`);
        }
      } else if (currentStep === 3) {
        // Class period assignments
        const assignedCount = Object.keys(wizardData.classAssignments || {}).length;
        if (assignedCount === 0) {
          message.warning('No class assignments made - you can assign classes later');
        } else {
          message.success(`${assignedCount} class(es) assigned to periods`);
        }
      } else if (currentStep === 4) {
        // Geofence step
        if (!wizardData.geofenceShape) {
          message.warning('No geofence drawn - you can set this up later in Settings');
        } else {
          message.success('School boundary saved');
        }
      }

      // Move to next step
      if (currentStep < steps.length - 1) {
        setCurrentStep(currentStep + 1);
      }
    } catch (error) {
      console.error('Error processing step:', error);
      message.error('Failed to save. Please try again.');
    } finally {
      setProcessingStep(false);
    }
  };

  const handleBack = () => {
    if (currentStep > 0) {
      setCurrentStep(currentStep - 1);
    }
  };

  const handleFinish = async () => {
    try {
      setProcessingStep(true);

      const schoolId = user?.schoolMongoId;
      if (!schoolId) {
        message.error('School ID not found. Please log in again.');
        return;
      }

      // Save geofence if set
      if (wizardData.geofenceShape) {
        let geoBoundary = null;
        if (wizardData.geofenceShape.type === 'FeatureCollection') {
          geoBoundary = wizardData.geofenceShape;
        } else {
          geoBoundary = wizardData.geofenceShape.geometry;
        }
        await api.put('/admin/school-settings', { geo_boundary: geoBoundary });
      }

      // Submit all wizard data to backend
      const response = await api.post('/admin/setup/complete', {
        periodLibrary: wizardData.periodLibrary,
        bellSchedules: wizardData.bellSchedules,
        calendarAssignments: wizardData.calendarAssignments,
        classAssignments: wizardData.classAssignments
      });

      // Clear wizard data from localStorage on successful completion
      localStorage.removeItem('setupWizardData');
      localStorage.removeItem('setupWizardStep');

      const results = response.data.data;
      message.success(
        `Setup complete! Created ${results.periods_created} periods, ` +
        `${results.days_created} calendar days, and updated ${results.classes_updated} classes.`
      );

      if (onComplete) {
        onComplete();
      }
    } catch (error) {
      console.error('Error completing setup:', error);
      message.error(
        error.response?.data?.message ||
        'Failed to complete setup. Please try again.'
      );
    } finally {
      setProcessingStep(false);
    }
  };

  const renderStepContent = () => {
    switch (currentStep) {
      case 0:
        return (
          <div style={{ padding: '20px', textAlign: 'center' }}>
            <Result
              icon={<CalendarOutlined style={{ fontSize: 56, color: '#1890ff' }} />}
              title="Welcome to School Setup"
              subTitle={
                <div style={{ maxWidth: 600, margin: '0 auto', textAlign: 'left' }}>
                  <p style={{ marginBottom: '16px' }}>Let's configure your school in a few simple steps:</p>

                  <div style={{ background: '#f5f5f5', padding: '12px', borderRadius: '8px', marginBottom: '10px' }}>
                    <p style={{ margin: 0, marginBottom: '6px' }}><strong>Step 1: Create Bell Schedules</strong></p>
                    <p style={{ margin: 0, fontSize: '13px', color: '#666' }}>
                      Build schedule templates for different day types (Regular Day, Early Release, A/B Days, etc.)
                    </p>
                  </div>

                  <div style={{ background: '#f5f5f5', padding: '12px', borderRadius: '8px', marginBottom: '10px' }}>
                    <p style={{ margin: 0, marginBottom: '6px' }}><strong>Step 2: Assign to Calendar</strong></p>
                    <p style={{ margin: 0, fontSize: '13px', color: '#666' }}>
                      Map your bell schedules to specific dates throughout the school year
                    </p>
                  </div>

                  <div style={{ background: '#f5f5f5', padding: '12px', borderRadius: '8px', marginBottom: '10px' }}>
                    <p style={{ margin: 0, marginBottom: '6px' }}><strong>Step 3: Assign Classes to Periods</strong></p>
                    <p style={{ margin: 0, fontSize: '13px', color: '#666' }}>
                      Tell us which period each class meets during (the system handles the rest)
                    </p>
                  </div>

                  <div style={{ background: '#f5f5f5', padding: '12px', borderRadius: '8px', marginBottom: '10px' }}>
                    <p style={{ margin: 0, marginBottom: '6px' }}><strong>Step 4: Set School Boundary</strong></p>
                    <p style={{ margin: 0, fontSize: '13px', color: '#666' }}>
                      Draw a geofence around your school campus for location-based policy enforcement
                    </p>
                  </div>

                  <p style={{ marginTop: 16, fontSize: '13px', color: '#666', marginBottom: 0 }}>
                    💡 <strong>Tip:</strong> You can always edit these later in Settings
                  </p>
                </div>
              }
            />
          </div>
        );

      case 1:
        // Bell Schedule Builder (with integrated period library)
        return (
          <div style={{ padding: '20px' }}>
            {showBellScheduleTip && (
              <Alert
                message="Build your bell schedule templates"
                description={
                  <div>
                    <p style={{ marginBottom: 12, fontWeight: 500 }}>
                      📱 <strong>Why this matters:</strong> Pawse uses your bell schedules to automatically apply
                      the right restrictions at the right times. By defining when each period starts and ends,
                      Pawse knows exactly when to shield students' devices for each class—no manual intervention needed.
                    </p>
                    <p style={{ marginBottom: 8 }}>
                      <strong>Just add your core schedules for now</strong> (Regular Day, A Day, B Day, etc.).
                      Don't worry about special variations like assembly days or testing schedules yet—those can be
                      added later in the Calendar Manager as your final schedules are determined.
                    </p>
                    <p style={{ marginBottom: 0, fontSize: 13, color: '#666' }}>
                      💡 <strong>Tip:</strong> When editing a template, you can create periods on-the-fly and assign them specific times.
                      You'll assign these templates to calendar dates in the next step.
                    </p>
                  </div>
                }
                type="info"
                showIcon
                closable
                onClose={() => setShowBellScheduleTip(false)}
                style={{ marginBottom: 20 }}
              />
            )}
            <BellScheduleBuilder
              value={wizardData.bellSchedules}
              onChange={(schedules) => updateWizardData({ bellSchedules: schedules })}
              periodLibrary={wizardData.periodLibrary}
              onPeriodLibraryChange={(library) => updateWizardData({ periodLibrary: library })}
            />
          </div>
        );

      case 2:
        // Calendar Assignment
        return (
          <div style={{ padding: '20px' }}>
            <CalendarAssignment
              bellSchedules={wizardData.bellSchedules}
              value={wizardData.calendarAssignments}
              onChange={(assignments) => updateWizardData({ calendarAssignments: assignments })}
              sessions={sessions}
            />
          </div>
        );

      case 3:
        // Class Assignment to Periods
        return (
          <div style={{ padding: '20px' }}>
            <ClassPeriodAssignment
              value={wizardData.classAssignments}
              onChange={(assignments) => updateWizardData({ classAssignments: assignments })}
              bellSchedules={wizardData.bellSchedules}
            />
          </div>
        );

      case 4:
        // Geofence Setup
        const handleCenterOnUser = () => {
          navigator.geolocation.getCurrentPosition(
            (position) => {
              setMapCenter([position.coords.latitude, position.coords.longitude]);
            },
            () => message.warning('Could not get your location')
          );
        };

        return (
          <div style={{ padding: '20px' }}>
            {showGeofenceTip && (
              <Alert
                message="Draw Your School Boundary"
                description={
                  <div>
                    <p style={{ marginBottom: 8 }}>
                      The geofence defines where Pawse's policies are active. Draw a polygon around your school campus
                      using the drawing tool on the map.
                    </p>
                    <p style={{ marginBottom: 8, fontSize: 13, color: '#666' }}>
                      💡 <strong>Tip:</strong> Include all buildings, parking lots, and outdoor areas where students should have restricted device access.
                    </p>
                    <p style={{ marginBottom: 0, fontSize: 13, fontWeight: 500 }}>
                      ⚠️ Draw your boundary about 10 meters larger than the actual school perimeter. Phone GPS can be off by several meters, and a tight boundary may cause students near the edge to flicker between on-campus and off-campus.
                    </p>
                  </div>
                }
                type="info"
                showIcon
                closable
                onClose={() => setShowGeofenceTip(false)}
                style={{ marginBottom: 16 }}
              />
            )}
            <div style={{ marginBottom: 12 }}>
              <Button icon={<AimOutlined />} onClick={handleCenterOnUser} size="small">
                Center on My Location
              </Button>
            </div>
            <div style={{ height: 400, borderRadius: 8, overflow: 'hidden', border: '1px solid #d9d9d9' }}>
              <GeofenceMap
                initialShape={wizardData.geofenceShape}
                onGeofenceChange={(shape) => updateWizardData({ geofenceShape: shape })}
                center={mapCenter}
              />
            </div>
            {wizardData.geofenceShape && (
              <Alert
                message="Boundary saved"
                type="success"
                showIcon
                style={{ marginTop: 12 }}
              />
            )}
          </div>
        );

      case 5:
        // Confirmation
        const assignedClasses = Object.keys(wizardData.classAssignments).length;
        const assignedDates = Object.keys(wizardData.calendarAssignments).length;

        return (
          <div style={{ padding: '20px', textAlign: 'center' }}>
            <Result
              status="success"
              title="Setup Complete!"
              subTitle={
                <div style={{ maxWidth: 600, margin: '0 auto', textAlign: 'left' }}>
                  <p style={{ marginBottom: '16px' }}>Your school is configured and ready to use.</p>
                  <div style={{ padding: 16, background: '#f5f5f5', borderRadius: 8 }}>
                    <h4 style={{ marginTop: 0, marginBottom: 12 }}>Summary</h4>
                    <ul style={{ textAlign: 'left', marginBottom: 0, paddingLeft: 20 }}>
                      <li style={{ marginBottom: 6 }}><strong>School Boundary:</strong> {wizardData.geofenceShape ? '✓ Configured' : 'Not set'}</li>
                      <li style={{ marginBottom: 6 }}><strong>Period Library:</strong> {wizardData.periodLibrary.length} period{wizardData.periodLibrary.length !== 1 ? 's' : ''}</li>
                      <li style={{ marginBottom: 6 }}><strong>Bell Schedules Created:</strong> {wizardData.bellSchedules.length} schedule{wizardData.bellSchedules.length !== 1 ? 's' : ''}</li>
                      <li style={{ marginBottom: 6 }}><strong>Calendar Days Assigned:</strong> {assignedDates} days</li>
                      <li style={{ marginBottom: 6 }}><strong>Classes Assigned:</strong> {assignedClasses} classes</li>
                      <li style={{ marginBottom: 0 }}><strong>Academic Sessions:</strong> {sessions.length} session{sessions.length !== 1 ? 's' : ''}</li>
                    </ul>
                  </div>
                  <p style={{ marginTop: 16, marginBottom: 0 }}>
                    Click "Complete Setup" below to finish and start using Pawse.
                  </p>
                </div>
              }
            />
          </div>
        );

      default:
        return null;
    }
  };

  const isStepValid = () => {
    if (!wizardData) return false;

    switch (currentStep) {
      case 0:
        return true; // Welcome step always valid
      case 1:
        // Must have at least one bell schedule
        return wizardData.bellSchedules?.length > 0;
      case 2:
        // Can proceed even without calendar assignments (can do later)
        return true;
      case 3:
        // Can proceed even without class assignments (can do later)
        return true;
      case 4:
        // Geofence step - can proceed without (can set up later)
        return true;
      case 5:
        return true; // Confirmation step always valid
      default:
        return false;
    }
  };

  // Common footer buttons
  const footerButtons = (
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: fullPage ? '20px 0 0' : '0' }}>
      <Button
        onClick={handleBack}
        disabled={currentStep === 0 || processingStep}
        size="large"
      >
        Back
      </Button>
      <div>
        {currentStep < steps.length - 1 ? (
          <Button
            type="primary"
            onClick={handleNext}
            disabled={!isStepValid() || processingStep}
            loading={processingStep}
            icon={processingStep ? <LoadingOutlined /> : null}
            size="large"
          >
            {processingStep ? 'Processing...' : 'Next'}
          </Button>
        ) : (
          <Button
            type="primary"
            onClick={handleFinish}
            disabled={!isStepValid() || processingStep}
            loading={processingStep}
            icon={processingStep ? <LoadingOutlined /> : <CheckCircleOutlined />}
            size="large"
          >
            {processingStep ? 'Completing...' : 'Complete Setup'}
          </Button>
        )}
      </div>
    </div>
  );

  // Common content
  const content = (
    <>
      <Steps
        current={currentStep}
        items={steps}
        onChange={(step) => setCurrentStep(step)}
        size="small"
        responsive={false}
        style={{ marginBottom: 20, cursor: 'pointer' }}
      />

      {loading || !wizardData ? (
        <div style={{ minHeight: 300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Spin size="large" tip="Loading setup wizard..." />
        </div>
      ) : (
        <div style={{ minHeight: 300 }}>
          {renderStepContent()}
        </div>
      )}

      {!loading && wizardData && footerButtons}
    </>
  );

  // Render as full page or modal
  if (fullPage) {
    return (
      <Card
        style={{
          maxWidth: 1000,
          width: '100%',
          boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
          borderRadius: '16px'
        }}
        title={
          <div style={{ fontSize: '20px', fontWeight: 600 }}>
            Schedule Setup Wizard
          </div>
        }
      >
        {content}
      </Card>
    );
  }

  return (
    <Modal
      open={visible}
      title="Schedule Setup Wizard"
      width={900}
      closable={false}
      maskClosable={false}
      keyboard={false}
      footer={null}
    >
      {content}
    </Modal>
  );
}

export default SetupWizard;
