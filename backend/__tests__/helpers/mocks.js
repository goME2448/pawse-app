/**
 * Mock all external services before any route modules are loaded.
 * Must be called in setup.js BEFORE requiring the app.
 */
function mockAllServices() {
  // Mock emailService
  jest.mock('../../services/emailService', () => ({
    sendPasswordSetupEmail: jest.fn().mockResolvedValue(true),
    sendPasswordResetEmail: jest.fn().mockResolvedValue(true),
    sendMfaCodeEmail: jest.fn().mockResolvedValue(true),
    sendFeedbackEmail: jest.fn().mockResolvedValue(true),
    sendContactFormEmail: jest.fn().mockResolvedValue(true),
    sendAdminInviteEmail: jest.fn().mockResolvedValue(true),
    sendEmailChangeNotification: jest.fn().mockResolvedValue(true),
  }));

  // Mock pushNotificationService
  jest.mock('../../services/pushNotificationService', () => ({
    sendSilentCompliancePing: jest.fn().mockResolvedValue(true),
    sendCompliancePing: jest.fn().mockResolvedValue({ ios: 0, android: 0 }),
    sendPolicySyncNotification: jest.fn().mockResolvedValue(true),
    sendNotification: jest.fn().mockResolvedValue(true),
    sendVisibleNotification: jest.fn().mockResolvedValue(true),
    sendSyncNotification: jest.fn().mockResolvedValue(true),
    sendExceptionNotification: jest.fn().mockResolvedValue(true),
    sendEmergencyOverrideLiveActivity: jest.fn().mockResolvedValue(0),
    sendLiveActivityUpdate: jest.fn().mockResolvedValue(true),
    endLiveActivity: jest.fn().mockResolvedValue(true),
  }));

  // Mock edLinkService
  jest.mock('../../services/edLinkService', () => ({
    fullSync: jest.fn().mockResolvedValue({}),
    listSchools: jest.fn().mockResolvedValue([]),
    syncPeople: jest.fn().mockResolvedValue({}),
    syncCourses: jest.fn().mockResolvedValue({}),
    syncClasses: jest.fn().mockResolvedValue({}),
    clearAllEdLinkData: jest.fn().mockResolvedValue({}),
  }));

  // Mock policyTemplates
  jest.mock('../../services/policyTemplates', () => ({
    seedRecommendedPolicies: jest.fn().mockResolvedValue([]),
    getTemplate: jest.fn().mockReturnValue(null),
    getTemplateList: jest.fn().mockReturnValue([]),
  }));

  // Mock onboardingCodeService
  jest.mock('../../utils/onboardingCodeService', () => ({
    generateUniqueCode: jest.fn().mockResolvedValue('ABC123'),
    regenerateStudentCode: jest.fn().mockResolvedValue('DEF456'),
    batchRegenerateStudentCodes: jest.fn().mockResolvedValue([]),
    normalizeCode: jest.fn((code) => code?.toUpperCase()?.trim()),
    isValidCodeFormat: jest.fn().mockReturnValue(true),
    logCodeRegeneration: jest.fn(),
  }));

  // Mock sessionUtils
  jest.mock('../../utils/sessionUtils', () => ({
    getActiveSessions: jest.fn().mockResolvedValue([]),
    getActiveSessionIds: jest.fn().mockResolvedValue([]),
    isSessionActive: jest.fn().mockResolvedValue(false),
  }));

  // Mock express-rate-limit to be a passthrough.
  //
  // `ipKeyGenerator` is stubbed with a marker rather than the real helper. Do NOT
  // reach for jest.requireActual('express-rate-limit') here: that package is
  // ESM-first, and pulling it in under --experimental-vm-modules makes Jest parse
  // subsequently-required CommonJS files as ESM — which blows up on
  // routes/debugRoutes.js, whose top-level `return` is legal only in CJS.
  //
  // The marker lets tests assert that key derivation DELEGATES to the library's
  // IPv6 normalizer instead of using a raw req.ip (which would let a routed IPv6
  // block mint a fresh rate-limit bucket per request). Production uses the real
  // implementation.
  jest.mock('express-rate-limit', () => {
    const passthrough = (req, res, next) => next();
    const ipKeyGenerator = (ip) => `norm(${ip})`;
    const factory = () => passthrough;
    factory.rateLimit = factory;
    factory.ipKeyGenerator = ipKeyGenerator;
    // Support both default and named imports
    return Object.assign(factory, {
      default: factory,
      rateLimit: factory,
      ipKeyGenerator,
    });
  });

  // Mock firebase-admin
  jest.mock('firebase-admin', () => ({
    initializeApp: jest.fn(),
    credential: { cert: jest.fn() },
    messaging: jest.fn(() => ({
      send: jest.fn().mockResolvedValue('mock-message-id'),
    })),
  }));

  // Mock @simplewebauthn/server
  jest.mock('@simplewebauthn/server', () => ({
    generateRegistrationOptions: jest.fn().mockResolvedValue({
      challenge: 'mock-challenge-base64',
      rp: { name: 'Pawse Portal', id: 'localhost' },
      user: { id: 'mock-user-id', name: 'test@pawseapp.com', displayName: 'Test User' },
      pubKeyCredParams: [],
      timeout: 300000,
      attestation: 'none',
    }),
    verifyRegistrationResponse: jest.fn().mockResolvedValue({
      verified: true,
      registrationInfo: {
        credential: {
          id: 'mock-credential-id',
          publicKey: new Uint8Array([1, 2, 3]),
          counter: 0,
        },
        credentialDeviceType: 'multiDevice',
        credentialBackedUp: true,
      },
    }),
    generateAuthenticationOptions: jest.fn().mockResolvedValue({
      challenge: 'mock-auth-challenge-base64',
      timeout: 300000,
      rpId: 'localhost',
      allowCredentials: [],
    }),
    verifyAuthenticationResponse: jest.fn().mockResolvedValue({
      verified: true,
      authenticationInfo: { newCounter: 1 },
    }),
  }));

  // Mock loginHelper
  jest.mock('../../utils/loginHelper', () => ({
    completeLogin: jest.fn().mockImplementation((res, user, school) => {
      return res.status(200).json({
        message: 'Login successful.',
        accessToken: 'mock-access-token',
        refreshToken: 'mock-refresh-token',
        user: {
          userId: user.user_id,
          firstName: user.first_name,
          lastName: user.last_name,
          email: user.email_address,
          schoolId: school ? school.school_id : null,
          schoolMongoId: school ? school._id?.toString() : null,
          userType: user.user_type,
          account_status: user.account_status,
          termsAccepted: false,
        },
      });
    }),
    hasAcceptedCurrentTerms: jest.fn().mockReturnValue(false),
  }));

  // Mock json2csv Parser for debug routes
  jest.mock('json2csv', () => ({
    Parser: jest.fn().mockImplementation(() => ({
      parse: jest.fn().mockReturnValue('mock,csv,data'),
    })),
  }));
}

module.exports = { mockAllServices };
