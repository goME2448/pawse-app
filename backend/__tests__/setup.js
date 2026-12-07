const { mockAllServices } = require('./helpers/mocks');

// Set test environment variables BEFORE anything loads
process.env.NODE_ENV = 'test';
// config/secrets.js skips the env file only while NODE_ENV is 'test'. Point its
// lookup at nowhere as well, so a test that changes NODE_ENV (to check
// production behaviour) still cannot pull the real credentials into the run.
delete process.env.PAWSE_ENV_FILE;
process.env.PAWSE_SECRETS_DIR = '/nonexistent/pawse-test-secrets';
process.env.JWT_SECRET = 'test-jwt-secret-for-jest';
process.env.FRONTEND_URL = 'http://localhost:5173';
process.env.AWS_REGION = 'us-east-2';
process.env.AWS_ACCESS_KEY_ID = 'test-key';
process.env.AWS_SECRET_ACCESS_KEY = 'test-secret';
process.env.SENDER_EMAIL_ADDRESS = 'test@pawseapp.com';
process.env.APN_KEY_ID = 'test-apn-key';
process.env.APN_TEAM_ID = 'test-team';
// Names are stored encrypted (utils/fieldEncryption.js); a fixed test-only key.
process.env.ENCRYPTION_KEY = Buffer.alloc(32, 0x5a).toString('base64');

// Mock external services before any route modules are loaded
mockAllServices();
