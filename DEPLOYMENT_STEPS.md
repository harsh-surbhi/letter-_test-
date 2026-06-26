# Letter Portal Deployment Steps

## Current Status

✓ Folder structure created at `/home/harsh/Desktop/APPS/letters`
✓ Symlink created at `/home/harsh/Desktop/APPS/DASHBOARD/letters`
✓ Nginx config created at `/home/harsh/Desktop/APPS/DASHBOARD/letter.surbhi.net.conf`
✓ SSO authentication configured for letter.surbhi.net
✓ Frontend rebuilt and restarted

## Next Steps to Deploy letter.surbhi.net

### 1. Obtain SSL Certificate

```bash
sudo certbot certonly --nginx -d letter.surbhi.net
```

### 2. Deploy Nginx Configuration

```bash
sudo cp /home/harsh/Desktop/APPS/DASHBOARD/letter.surbhi.net.conf /etc/nginx/sites-available/letter.surbhi.net.conf
sudo ln -sf /etc/nginx/sites-available/letter.surbhi.net.conf /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

### 3. Add Azure AD Redirect URI

In Azure Portal → App registrations → Your app → Authentication:
- Add redirect URI: `https://letter.surbhi.net/auth-callback`
- Save changes

### 4. Verify Deployment

```bash
# Test HTTP to HTTPS redirect
curl -I http://letter.surbhi.net

# Test HTTPS response
curl -Ik https://letter.surbhi.net
```

## Current Configuration

- **Subdomain**: letter.surbhi.net
- **Frontend**: Proxies to localhost:3000 (main portal)
- **Backend API**: Proxies to localhost:5001/api/ (main backend)
- **SSL Protocols**: TLSv1.2, TLSv1.3
- **Security Headers**: X-Frame-Options, X-Content-Type-Options, X-XSS-Protection, HSTS
- **Max Upload Size**: 50m

## Notes

The letters module is currently integrated into the main portal codebase. The letter.surbhi.net subdomain will serve the same application as demo.surbhi.net and emd.surbhi.net, but provides a dedicated entry point for the letter generation features.

Future migration can move the letters module into a standalone Vite app in this folder.

## Zero-Downtime Frontend Deploy (letterdemo.surbhi.net)

Use this when applying frontend changes without showing intermittent 502 during restart windows.

```bash
cd /home/harsh/Desktop/DASHBOARD/dashboardportal/letters
chmod +x deploy-zero-downtime-frontend.sh
./deploy-zero-downtime-frontend.sh
```

What this script does:
- Builds frontend production bundle.
- Starts standby frontend on alternate port (3003/3004) via PM2.
- Runs local health check before traffic switch.
- Updates Nginx upstream `letters_frontend` to standby port.
- Validates and reloads Nginx.
- Removes old frontend process and saves PM2 state.
