module.exports = {
  apps: [
    {
      name: 'letters-backend',
      cwd: '/home/harsh/Desktop/DASHBOARD/dashboardportal/letters/backend',
      script: 'npm',
      args: 'run start',
      env: {
        NODE_ENV: 'production',
        PORT: 5004
      },
      error_file: '/home/harsh/.pm2/logs/letters-backend-error.log',
      out_file: '/home/harsh/.pm2/logs/letters-backend-out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      merge_logs: true,
      autorestart: true,
      watch: false
    },
    {
      name: 'letters-frontend',
      cwd: '/home/harsh/Desktop/DASHBOARD/dashboardportal/letters/frontend',
      script: 'npm',
      args: 'run preview -- --host 0.0.0.0 --port 3003',
      env: {
        NODE_ENV: 'production'
      },
      error_file: '/home/harsh/.pm2/logs/letters-frontend-error.log',
      out_file: '/home/harsh/.pm2/logs/letters-frontend-out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      merge_logs: true,
      autorestart: true,
      watch: false
    }
  ]
};
