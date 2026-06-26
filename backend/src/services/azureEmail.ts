import { EmailClient } from '@azure/communication-email';
import { executeQuery } from '../config/database.js';

const connectionString = process.env.AZURE_COMMUNICATION_CONNECTION_STRING || '';

// IMPORTANT: Use the resource ID format for sender email - custom domains require verification
// Format: DoNotReply@<resource-id>.azurecomm.net
// This is the only format that works without domain verification setup
const senderEmail = process.env.AZURE_SENDER_EMAIL || 'DoNotReply@8440f168-0975-4783-9ad9-30e90e82f119.azurecomm.net';

let emailClient: EmailClient;

// Email logging utilities
const logEmail = (level: 'INFO' | 'WARN' | 'ERROR', message: string, details?: any) => {
  const timestamp = new Date().toISOString();
  const levelEmoji = level === 'INFO' ? '📧' : level === 'WARN' ? '⚠️' : '❌';
  console.log(`${levelEmoji} [${timestamp}] [EMAIL-${level}] ${message}`, details ? JSON.stringify(details, null, 2) : '');
};

export { logEmail };

export function initializeAzureEmailService() {
  try {
    emailClient = new EmailClient(connectionString);
    logEmail('INFO', 'Azure Communication Services email service initialized successfully');
  } catch (err) {
    logEmail('ERROR', 'Failed to initialize Azure email service', {
      error: err instanceof Error ? err.message : String(err),
      timestamp: new Date().toISOString()
    });
  }
}

export interface TaskNotification {
  title: string;
  description?: string;
  dueDate: string;
  severity: string;
  assignedBy?: string;
  taskId: number;
  createdAt?: string;
}

export interface EmailDeliveryResult {
  success: boolean;
  recipient: string;
  messageId?: string;
  error?: string;
  timestamp: string;
}

// Log email delivery to database
async function logEmailDelivery(
  taskId: number,
  recipientEmail: string,
  emailType: 'task_created' | 'task_assigned' | 'task_updated',
  status: 'sent' | 'failed' | 'pending',
  messageId?: string,
  errorMessage?: string,
  sentByUserId?: number
): Promise<void> {
  try {
    await executeQuery(
      `INSERT INTO email_delivery_log 
       (task_id, recipient_email, email_type, status, message_id, error_message, sent_by_user_id, sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        taskId,
        recipientEmail,
        emailType,
        status,
        messageId || null,
        errorMessage || null,
        sentByUserId || null,
        status === 'sent' ? new Date() : null
      ]
    );
  } catch (dbErr) {
    logEmail('WARN', 'Failed to log email delivery to database', {
      taskId,
      recipientEmail,
      error: dbErr instanceof Error ? dbErr.message : String(dbErr)
    });
  }
}

export async function sendTaskCreatedEmail(
  recipientEmail: string,
  taskDetails: TaskNotification,
  createdByName: string,
  taskCreatorId?: number
): Promise<EmailDeliveryResult> {
  const timestamp = new Date().toISOString();

  try {
    if (!emailClient) {
      const error = 'Email client not initialized';
      logEmail('ERROR', error, { recipientEmail, taskId: taskDetails.taskId });
      
      await logEmailDelivery(
        taskDetails.taskId,
        recipientEmail,
        'task_created',
        'failed',
        undefined,
        error,
        taskCreatorId
      );

      return { success: false, recipient: recipientEmail, error, timestamp };
    }

    // Validate recipient email
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(recipientEmail)) {
      const error = `Invalid email format: ${recipientEmail}`;
      logEmail('WARN', error, { taskId: taskDetails.taskId });
      
      await logEmailDelivery(
        taskDetails.taskId,
        recipientEmail,
        'task_created',
        'failed',
        undefined,
        error,
        taskCreatorId
      );

      return { success: false, recipient: recipientEmail, error, timestamp };
    }

    const subject = `New Task Created: ${taskDetails.title}`;
    
    const htmlContent = `
      <html>
        <head>
          <style>
            body { font-family: Arial, sans-serif; color: #333; }
            .container { max-width: 600px; margin: 0 auto; padding: 20px; }
            .header { background-color: #4CAF50; color: white; padding: 20px; border-radius: 5px; }
            .content { margin: 20px 0; }
            .field { margin: 10px 0; }
            .label { font-weight: bold; color: #4CAF50; }
            .severity { padding: 5px 10px; border-radius: 3px; display: inline-block; }
            .severity-high { background-color: #f44336; color: white; }
            .severity-medium { background-color: #ff9800; color: white; }
            .severity-low { background-color: #8bc34a; color: white; }
            .footer { color: #999; font-size: 12px; margin-top: 20px; border-top: 1px solid #ddd; padding-top: 10px; }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h2>New Task Notification</h2>
            </div>
            
            <div class="content">
              <p>Hi,</p>
              <p><strong>${createdByName}</strong> has created a new task for you:</p>
              
              <div class="field">
                <span class="label">Task Title:</span>
                <p>${escapeHtml(taskDetails.title)}</p>
              </div>
              
              ${taskDetails.description ? `
              <div class="field">
                <span class="label">Description:</span>
                <p>${escapeHtml(taskDetails.description)}</p>
              </div>
              ` : ''}
              
              <div class="field">
                <span class="label">Due Date:</span>
                <p>${new Date(taskDetails.dueDate).toLocaleString()}</p>
              </div>
              
              <div class="field">
                <span class="label">Severity:</span>
                <p>
                  <span class="severity severity-${taskDetails.severity.toLowerCase()}">
                    ${taskDetails.severity}
                  </span>
                </p>
              </div>
              
              ${taskDetails.createdAt ? `
              <div class="field">
                <span class="label">Created:</span>
                <p>${new Date(taskDetails.createdAt).toLocaleString()}</p>
              </div>
              ` : ''}
              
              <p style="margin-top: 30px; color: #666;">
                Please review this task and plan accordingly.
              </p>
            </div>
            
            <div class="footer">
              <p>This is an automated notification from Task Tracker. Please do not reply to this email.</p>
              <p>&copy; 2024 Task Tracker. All rights reserved.</p>
            </div>
          </div>
        </body>
      </html>
    `;

    const emailMessage = {
      senderAddress: senderEmail,
      recipients: {
        to: [{ address: recipientEmail }],
      },
      content: {
        subject: subject,
        html: htmlContent,
        plainText: generatePlainText(taskDetails, createdByName),
      },
    };

    const poller = await emailClient.beginSend(emailMessage as any);
    const result = await poller.pollUntilDone();

    const messageId = result.id || 'unknown-id';
    
    logEmail('INFO', `✓ Task creation email sent successfully`, {
      recipient: recipientEmail,
      taskId: taskDetails.taskId,
      messageId,
      taskTitle: taskDetails.title
    });

    await logEmailDelivery(
      taskDetails.taskId,
      recipientEmail,
      'task_created',
      'sent',
      messageId,
      undefined,
      taskCreatorId
    );

    return { success: true, recipient: recipientEmail, messageId, timestamp };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    const errorStack = err instanceof Error ? err.stack : undefined;

    logEmail('ERROR', `Failed to send task creation email`, {
      recipient: recipientEmail,
      taskId: taskDetails.taskId,
      error: errorMessage,
      stack: errorStack
    });

    await logEmailDelivery(
      taskDetails.taskId,
      recipientEmail,
      'task_created',
      'failed',
      undefined,
      `Error: ${errorMessage}`,
      taskCreatorId
    );

    return { success: false, recipient: recipientEmail, error: errorMessage, timestamp };
  }
}

export async function sendTaskAssignedEmail(
  recipientEmail: string,
  taskDetails: TaskNotification,
  assignedByName: string,
  assignedByUserId?: number
): Promise<EmailDeliveryResult> {
  const timestamp = new Date().toISOString();

  try {
    if (!emailClient) {
      const error = 'Email client not initialized';
      logEmail('ERROR', error, { recipientEmail, taskId: taskDetails.taskId });
      
      await logEmailDelivery(
        taskDetails.taskId,
        recipientEmail,
        'task_assigned',
        'failed',
        undefined,
        error,
        assignedByUserId
      );

      return { success: false, recipient: recipientEmail, error, timestamp };
    }

    // Validate recipient email
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(recipientEmail)) {
      const error = `Invalid email format: ${recipientEmail}`;
      logEmail('WARN', error, { taskId: taskDetails.taskId });
      
      await logEmailDelivery(
        taskDetails.taskId,
        recipientEmail,
        'task_assigned',
        'failed',
        undefined,
        error,
        assignedByUserId
      );

      return { success: false, recipient: recipientEmail, error, timestamp };
    }

    const subject = `Task Assigned to You: ${taskDetails.title}`;
    
    const htmlContent = `
      <html>
        <head>
          <style>
            body { font-family: Arial, sans-serif; color: #333; }
            .container { max-width: 600px; margin: 0 auto; padding: 20px; }
            .header { background-color: #2196F3; color: white; padding: 20px; border-radius: 5px; }
            .content { margin: 20px 0; }
            .field { margin: 10px 0; }
            .label { font-weight: bold; color: #2196F3; }
            .severity { padding: 5px 10px; border-radius: 3px; display: inline-block; }
            .severity-high { background-color: #f44336; color: white; }
            .severity-medium { background-color: #ff9800; color: white; }
            .severity-low { background-color: #8bc34a; color: white; }
            .footer { color: #999; font-size: 12px; margin-top: 20px; border-top: 1px solid #ddd; padding-top: 10px; }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h2>Task Assignment Notification</h2>
            </div>
            
            <div class="content">
              <p>Hi,</p>
              <p><strong>${assignedByName}</strong> has assigned a task to you:</p>
              
              <div class="field">
                <span class="label">Task Title:</span>
                <p>${escapeHtml(taskDetails.title)}</p>
              </div>
              
              ${taskDetails.description ? `
              <div class="field">
                <span class="label">Description:</span>
                <p>${escapeHtml(taskDetails.description)}</p>
              </div>
              ` : ''}
              
              <div class="field">
                <span class="label">Due Date:</span>
                <p>${new Date(taskDetails.dueDate).toLocaleString()}</p>
              </div>
              
              <div class="field">
                <span class="label">Severity:</span>
                <p>
                  <span class="severity severity-${taskDetails.severity.toLowerCase()}">
                    ${taskDetails.severity}
                  </span>
                </p>
              </div>
              
              <p style="margin-top: 30px; color: #666;">
                Action Required: Please review and update the task status as needed.
              </p>
            </div>
            
            <div class="footer">
              <p>This is an automated notification from Task Tracker. Please do not reply to this email.</p>
              <p>&copy; 2024 Task Tracker. All rights reserved.</p>
            </div>
          </div>
        </body>
      </html>
    `;

    const emailMessage = {
      senderAddress: senderEmail,
      recipients: {
        to: [{ address: recipientEmail }],
      },
      content: {
        subject: subject,
        html: htmlContent,
        plainText: generatePlainText(taskDetails, assignedByName),
      },
    };

    const poller = await emailClient.beginSend(emailMessage as any);
    const result = await poller.pollUntilDone();

    const messageId = result.id || 'unknown-id';

    logEmail('INFO', `✓ Task assignment email sent successfully`, {
      recipient: recipientEmail,
      taskId: taskDetails.taskId,
      messageId,
      assignedBy: assignedByName,
      taskTitle: taskDetails.title
    });

    await logEmailDelivery(
      taskDetails.taskId,
      recipientEmail,
      'task_assigned',
      'sent',
      messageId,
      undefined,
      assignedByUserId
    );

    return { success: true, recipient: recipientEmail, messageId, timestamp };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    const errorStack = err instanceof Error ? err.stack : undefined;

    logEmail('ERROR', `Failed to send task assignment email`, {
      recipient: recipientEmail,
      taskId: taskDetails.taskId,
      assignedBy: assignedByName,
      error: errorMessage,
      stack: errorStack
    });

    await logEmailDelivery(
      taskDetails.taskId,
      recipientEmail,
      'task_assigned',
      'failed',
      undefined,
      `Error: ${errorMessage}`,
      assignedByUserId
    );

    return { success: false, recipient: recipientEmail, error: errorMessage, timestamp };
  }
}

export async function sendBulkTaskEmails(
  recipientEmails: string[],
  taskDetails: TaskNotification,
  createdByName: string,
  emailType: 'created' | 'assigned' = 'created',
  creatorId?: number
): Promise<{ successCount: number; failedCount: number; results: EmailDeliveryResult[] }> {
  const results: EmailDeliveryResult[] = [];
  let successCount = 0;
  let failedCount = 0;

  logEmail('INFO', `Starting bulk email send`, {
    recipientCount: recipientEmails.length,
    taskId: taskDetails.taskId,
    emailType,
    taskTitle: taskDetails.title
  });

  for (const email of recipientEmails) {
    try {
      const sent = emailType === 'assigned' 
        ? await sendTaskAssignedEmail(email, taskDetails, createdByName, creatorId)
        : await sendTaskCreatedEmail(email, taskDetails, createdByName, creatorId);
      
      results.push(sent);
      
      if (sent.success) {
        successCount++;
      } else {
        failedCount++;
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      logEmail('ERROR', `Unexpected error in bulk send loop`, {
        recipient: email,
        taskId: taskDetails.taskId,
        error: errorMessage
      });
      
      failedCount++;
      results.push({
        success: false,
        recipient: email,
        error: errorMessage,
        timestamp: new Date().toISOString()
      });
    }
  }

  logEmail('INFO', `✓ Bulk email send completed`, {
    taskId: taskDetails.taskId,
    successCount,
    failedCount,
    totalAttempts: recipientEmails.length,
    emailType,
    successRate: `${Math.round((successCount / recipientEmails.length) * 100)}%`
  });

  return { successCount, failedCount, results };
}

// Get email delivery status for a task
export async function getEmailDeliveryStatus(taskId: number): Promise<any> {
  try {
    const rows: any[] = await executeQuery(
      `SELECT 
        email_type,
        status,
        COUNT(*) as count,
        GROUP_CONCAT(recipient_email) as recipients,
        MAX(created_at) as last_attempt
       FROM email_delivery_log
       WHERE task_id = ?
       GROUP BY email_type, status`,
      [taskId]
    );

    return rows;
  } catch (err) {
    logEmail('ERROR', 'Failed to retrieve email delivery status', {
      taskId,
      error: err instanceof Error ? err.message : String(err)
    });
    return [];
  }
}

// Retry failed emails
export async function retryFailedEmails(taskId: number, maxRetries: number = 3): Promise<number> {
  try {
    const failedEmails: any[] = await executeQuery(
      `SELECT * FROM email_delivery_log
       WHERE task_id = ? AND status = 'failed' AND retry_count < ?
       ORDER BY created_at DESC`,
      [taskId, maxRetries]
    );

    logEmail('INFO', `Attempting to retry failed emails`, {
      taskId,
      failedEmailCount: failedEmails.length
    });

    let retriedCount = 0;

    for (const emailLog of failedEmails) {
      try {
        // Update retry count
        await executeQuery(
          `UPDATE email_delivery_log SET retry_count = retry_count + 1 WHERE id = ?`,
          [emailLog.id]
        );

        retriedCount++;
      } catch (err) {
        logEmail('WARN', `Failed to update retry count`, {
          emailLogId: emailLog.id,
          error: err instanceof Error ? err.message : String(err)
        });
      }
    }

    return retriedCount;
  } catch (err) {
    logEmail('ERROR', 'Failed to retry emails', {
      taskId,
      error: err instanceof Error ? err.message : String(err)
    });
    return 0;
  }
}

function generatePlainText(taskDetails: TaskNotification, createdByName: string): string {
  return `
Task Notification

Created by: ${createdByName}

Task Title: ${taskDetails.title}
${taskDetails.description ? `Description: ${taskDetails.description}` : ''}
Due Date: ${new Date(taskDetails.dueDate).toLocaleString()}
Severity: ${taskDetails.severity}
${taskDetails.createdAt ? `Created: ${new Date(taskDetails.createdAt).toLocaleString()}` : ''}

Please review this task and plan accordingly.

---
This is an automated notification from Task Tracker. Please do not reply to this email.
© 2024 Task Tracker. All rights reserved.
  `;
}

function escapeHtml(text: string): string {
  if (!text) return '';
  const map: { [key: string]: string } = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;',
  };
  return text.replace(/[&<>"']/g, (m) => map[m]);
}

export interface ProductEmailNotification {
  productId: number;
  productName: string;
  vendor?: string | null;
  purchaseDate?: string | null;
  expiryDate: string;
  price?: number | null;
  notes?: string | null;
}

const getFrontendProductsUrl = () => `${process.env.FRONTEND_URL || 'http://localhost:3000'}/products`;

const getProductCreatedHtml = (product: ProductEmailNotification) => `
  <html>
    <body style="font-family: Arial, sans-serif; color: #1f2937;">
      <h2 style="color:#0f766e;">Product Added Successfully</h2>
      <p>A new product reminder has been created with the following details:</p>
      <table cellpadding="6" cellspacing="0" style="border-collapse: collapse;">
        <tr><td><strong>Product</strong></td><td>${escapeHtml(product.productName)}</td></tr>
        <tr><td><strong>Vendor</strong></td><td>${escapeHtml(product.vendor || '-')}</td></tr>
        <tr><td><strong>Purchase Date</strong></td><td>${escapeHtml(product.purchaseDate || '-')}</td></tr>
        <tr><td><strong>Expiry Date</strong></td><td>${escapeHtml(product.expiryDate)}</td></tr>
        <tr><td><strong>Price</strong></td><td>${product.price != null ? `₹${Number(product.price).toLocaleString(undefined, { maximumFractionDigits: 2 })}` : '-'}</td></tr>
        <tr><td><strong>Notes</strong></td><td>${escapeHtml(product.notes || '-')}</td></tr>
      </table>
      <p style="margin-top:16px;">You will receive a renewal reminder 7 days before expiry.</p>
      <p><a href="${getFrontendProductsUrl()}" style="background:#0ea5e9;color:#fff;padding:10px 14px;border-radius:6px;text-decoration:none;">Open Product Reminders</a></p>
      <hr/>
      <p style="font-size:12px;color:#6b7280;">This is an automated email. Please do not reply.</p>
    </body>
  </html>
`;

const getProductExpiryReminderHtml = (product: ProductEmailNotification, daysRemaining: number) => `
  <html>
    <body style="font-family: Arial, sans-serif; color: #1f2937;">
      <h2 style="color:#b45309;">Renewal Reminder: Product Expiry in ${daysRemaining} Days</h2>
      <p>Your product is nearing expiry. Please initiate renewal.</p>
      <table cellpadding="6" cellspacing="0" style="border-collapse: collapse;">
        <tr><td><strong>Product</strong></td><td>${escapeHtml(product.productName)}</td></tr>
        <tr><td><strong>Vendor</strong></td><td>${escapeHtml(product.vendor || '-')}</td></tr>
        <tr><td><strong>Expiry Date</strong></td><td>${escapeHtml(product.expiryDate)}</td></tr>
        <tr><td><strong>Days Remaining</strong></td><td>${daysRemaining}</td></tr>
        <tr><td><strong>Price</strong></td><td>${product.price != null ? `₹${Number(product.price).toLocaleString(undefined, { maximumFractionDigits: 2 })}` : '-'}</td></tr>
        <tr><td><strong>Notes</strong></td><td>${escapeHtml(product.notes || '-')}</td></tr>
      </table>
      <p style="margin-top:16px;">Please renew before expiry to avoid service interruption.</p>
      <p><a href="${getFrontendProductsUrl()}" style="background:#f59e0b;color:#fff;padding:10px 14px;border-radius:6px;text-decoration:none;">Review Product</a></p>
      <hr/>
      <p style="font-size:12px;color:#6b7280;">This is an automated email. Please do not reply.</p>
    </body>
  </html>
`;

async function sendProductEmail(
  toEmails: string[],
  subject: string,
  html: string,
  plainText: string,
  context: Record<string, any>
): Promise<void> {
  const recipients = (toEmails || [])
    .map((e) => String(e || '').trim())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));

  if (recipients.length === 0) {
    logEmail('WARN', 'No valid recipients for product email', context);
    return;
  }

  if (!emailClient) {
    logEmail('ERROR', 'Azure email client not initialized for product email', context);
    return;
  }

  const emailMessage = {
    senderAddress: senderEmail,
    recipients: { to: recipients.map((address) => ({ address })) },
    content: {
      subject,
      plainText,
      html,
    },
  };

  const poller = await emailClient.beginSend(emailMessage as any);
  const result = await poller.pollUntilDone();
  logEmail('INFO', 'Product email sent', {
    ...context,
    recipients,
    messageId: result?.id || 'unknown-id',
  });
}

export async function sendProductCreatedEmail(
  toEmails: string[],
  product: ProductEmailNotification
): Promise<void> {
  const subject = `Product Added: ${product.productName}`;
  const plainText = `Product Added\n\nProduct: ${product.productName}\nVendor: ${product.vendor || '-'}\nPurchase Date: ${product.purchaseDate || '-'}\nExpiry Date: ${product.expiryDate}\nPrice: ${product.price ?? '-'}\n\nRenewal reminder will be sent 7 days before expiry.`;
  const html = getProductCreatedHtml(product);
  await sendProductEmail(toEmails, subject, html, plainText, {
    type: 'product_created',
    productId: product.productId,
  });
}

export async function sendProductExpiryReminderEmail(
  toEmails: string[],
  product: ProductEmailNotification,
  daysRemaining: number
): Promise<void> {
  const subject = `Renewal Reminder: ${product.productName} expires in ${daysRemaining} days`;
  const plainText = `Renewal Reminder\n\nProduct: ${product.productName}\nVendor: ${product.vendor || '-'}\nExpiry Date: ${product.expiryDate}\nDays Remaining: ${daysRemaining}\n\nPlease renew before expiry.`;
  const html = getProductExpiryReminderHtml(product, daysRemaining);
  await sendProductEmail(toEmails, subject, html, plainText, {
    type: 'product_expiry_7_day',
    productId: product.productId,
    daysRemaining,
  });
}
