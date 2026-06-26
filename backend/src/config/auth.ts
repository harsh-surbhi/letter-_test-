export const authConfig = {
  clientId: process.env.AZURE_CLIENT_ID || '',
  tenantId: process.env.AZURE_TENANT_ID || '',
  clientSecret: process.env.AZURE_CLIENT_SECRET || '',
};

export const msalConfig = {
  auth: {
    clientId: authConfig.clientId,
    authority: `https://login.microsoftonline.com/${authConfig.tenantId}`,
    clientSecret: authConfig.clientSecret,
  },
  system: {
    loggerOptions: {
      loggerCallback: (level: any, message: string) => {
        console.log(`[MSAL] ${message}`);
      },
      piiLoggingEnabled: false,
      logLevel: 'Info',
    },
  },
};

export const jwtSecret = process.env.JWT_SECRET || 'your-super-secret-key-change-in-production';

export const emailConfig = {
  service: process.env.EMAIL_SERVICE || 'gmail',
  host: process.env.SMTP_HOST,
  port: parseInt(process.env.SMTP_PORT || '587', 10),
  secure: process.env.SMTP_SECURE === 'true',
  user: process.env.EMAIL_USER || process.env.SMTP_USER || '',
  password: process.env.EMAIL_PASSWORD || process.env.SMTP_PASSWORD || '',
  from: process.env.EMAIL_FROM || 'noreply@easyreminder.com',
};

export const appConfig = {
  backendUrl: process.env.BACKEND_URL || 'http://localhost:5000',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:3000',
  expiryWarningDays: parseInt(process.env.EXPIRY_WARNING_DAYS || '30', 10),
};
