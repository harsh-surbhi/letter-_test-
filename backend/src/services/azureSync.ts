import axios from 'axios';
import { executeQuery } from '../config/database.js';

interface AzureADUser {
  id: string; // This is the OID
  userPrincipalName: string;
  displayName: string;
  mail: string;
}

// Get Azure AD access token
async function getAccessToken(): Promise<string> {
  const tenantId = process.env.AZURE_TENANT_ID || '';
  const clientId = process.env.AZURE_CLIENT_ID || '';
  const clientSecret = process.env.AZURE_CLIENT_SECRET || '';

  // Check if Azure AD is configured
  if (!tenantId || !clientId || !clientSecret || 
      tenantId.includes('your-azure') || 
      clientId.includes('your-azure') || 
      clientSecret.includes('your-azure')) {
    throw new Error('Azure AD is not configured. Please set AZURE_TENANT_ID, AZURE_CLIENT_ID, and AZURE_CLIENT_SECRET in .env file');
  }

  const tokenUrl = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`;

  const params = new URLSearchParams();
  params.append('client_id', clientId);
  params.append('scope', 'https://graph.microsoft.com/.default');
  params.append('client_secret', clientSecret);
  params.append('grant_type', 'client_credentials');

  try {
    const response = await axios.post(tokenUrl, params, {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    });
    return response.data.access_token;
  } catch (error: any) {
    console.error('Error getting Azure AD token:', error.response?.data || error.message);
    throw new Error('Failed to get access token from Azure AD. Check your credentials.');
  }
}

// Fetch all users from Azure AD
async function fetchAzureADUsers(accessToken: string): Promise<AzureADUser[]> {
  const graphUrl = 'https://graph.microsoft.com/v1.0/users';
  
  try {
    const response = await axios.get(graphUrl, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      params: {
        $select: 'id,userPrincipalName,displayName,mail',
        $top: 999,
      },
    });

    return response.data.value.map((user: any) => ({
      id: user.id,
      userPrincipalName: user.userPrincipalName,
      displayName: user.displayName,
      mail: user.mail || user.userPrincipalName,
    }));
  } catch (error: any) {
    console.error('Error fetching Azure AD users:', error.response?.data || error.message);
    throw new Error('Failed to fetch users from Azure AD');
  }
}

// Sync Azure AD users to database
export async function syncAzureADUsers(): Promise<{ imported: number; updated: number; total: number }> {
  console.log('🔄 Starting Azure AD user sync...');

  try {
    // Get access token
    const accessToken = await getAccessToken();
    console.log('✓ Got Azure AD access token');

    // Fetch all users from Azure AD
    const adUsers = await fetchAzureADUsers(accessToken);
    console.log(`✓ Found ${adUsers.length} users in Azure AD`);

    let imported = 0;
    let updated = 0;

    // Sync each user to database
    for (const adUser of adUsers) {
      try {
        // Check if user already exists
        const existingUsers: any[] = await executeQuery(
          'SELECT id FROM users WHERE azure_oid = ?',
          [adUser.id]
        );

        let userId: number;

        if (existingUsers.length === 0) {
          // Create new user
          const result: any = await executeQuery(
            'INSERT INTO users (azure_oid, email, name) VALUES (?, ?, ?)',
            [adUser.id, adUser.mail, adUser.displayName]
          );
          userId = result.insertId;
          imported++;
          console.log(`  ✓ Imported: ${adUser.displayName} (${adUser.mail})`);
        } else {
          // Update existing user info
          userId = existingUsers[0].id;
          await executeQuery(
            'UPDATE users SET email = ?, name = ? WHERE azure_oid = ?',
            [adUser.mail, adUser.displayName, adUser.id]
          );
          updated++;
        }

        // Check if user has permissions record
        const permRows: any[] = await executeQuery(
          'SELECT id, is_admin FROM user_permissions WHERE user_id = ?',
          [userId]
        );

        if (permRows.length === 0) {
          // Create permissions record
          // Automatically activate ONLY vikas@surbhi.net as admin
          // All other users are INACTIVE by default
          const isVikas = adUser.mail === 'vikas@surbhi.net';
          const isAdminUser = isVikas ? 1 : 0;
          const isActive = isVikas ? 1 : 0; // Only vikas is active, others inactive

          await executeQuery(
            `INSERT INTO user_permissions (user_id, is_admin, is_active) VALUES (?, ?, ?)`,
            [userId, isAdminUser, isActive]
          );
          
          if (isVikas) {
            console.log(`  ✓ Set ${adUser.mail} as admin with activation`);
          } else {
            console.log(`  ✓ Imported: ${adUser.displayName} (${adUser.mail}) - INACTIVE (awaiting admin activation)`);
          }
        }
      } catch (error) {
        console.error(`  ✗ Error syncing user ${adUser.displayName}:`, error);
      }
    }

    console.log(`\n✓ Sync complete!`);
    console.log(`  - Total AD users: ${adUsers.length}`);
    console.log(`  - Imported: ${imported}`);
    console.log(`  - Updated: ${updated}`);

    return { imported, updated, total: adUsers.length };
  } catch (error) {
    console.error('Error syncing Azure AD users:', error);
    throw error;
  }
}
