import nodemailer from 'nodemailer';
import { emailConfig } from '../config/auth.js';

let transporter: nodemailer.Transporter;

export function initializeEmailService() {
  // Support both service-based (Gmail) and SMTP configurations
  const transportConfig: any = {
    auth: {
      user: emailConfig.user,
      pass: emailConfig.password,
    },
  };

  if (emailConfig.service) {
    // Use service like 'gmail'
    transportConfig.service = emailConfig.service;
  } else if (emailConfig.host) {
    // Use custom SMTP
    transportConfig.host = emailConfig.host;
    transportConfig.port = emailConfig.port;
    transportConfig.secure = emailConfig.secure;
  } else {
    console.log('⚠️  Email service not configured - emails will not be sent');
    // Create a test transporter that doesn't actually send
    transporter = nodemailer.createTransport({
      streamTransport: true,
      newline: 'unix',
    });
    return;
  }

  transporter = nodemailer.createTransport(transportConfig);

  console.log('✓ Email service initialized');
}

export async function sendExpiryNotification(
  toEmails: string[],
  productName: string,
  expiryDate: string,
  daysRemaining: number
): Promise<void> {
  // Email service disabled - no notifications will be sent
  console.log(`ℹ️  Email notifications disabled: Notification for "${productName}" expiring in ${daysRemaining} days would have been sent to ${toEmails.join(', ')}`);
  return;

  const subject = `⚠️ Product "${productName}" expiring in ${daysRemaining} days`;

  const htmlContent = `
    <h2>Product Expiry Reminder</h2>
    <p>Hello,</p>
    <p>The following product will expire soon:</p>
    <ul>
      <li><strong>Product Name:</strong> ${productName}</li>
      <li><strong>Expiry Date:</strong> ${expiryDate}</li>
      <li><strong>Days Remaining:</strong> ${daysRemaining}</li>
    </ul>
    <p>Please take necessary action to renew or replace this product.</p>
    <p>
      <a href="${process.env.FRONTEND_URL || 'http://localhost:3000'}/products" 
         style="background-color: #0078d4; color: white; padding: 10px 20px; text-decoration: none; border-radius: 4px;">
        View Products
      </a>
    </p>
    <hr>
    <p><em>This is an automated message from Easy Reminder</em></p>
  `;

  try {
    await transporter.sendMail({
      from: emailConfig.from,
      to: toEmails.join(','),
      subject,
      html: htmlContent,
    });

    console.log(`✓ Email sent to ${toEmails.join(', ')} for product: ${productName}`);
  } catch (error) {
    console.error('✗ Error sending email:', error);
    throw error;
  }
}

export async function sendWelcomeEmail(email: string, name: string): Promise<void> {
  // Email service disabled - welcome emails will not be sent
  console.log(`ℹ️  Email service disabled: Welcome email would have been sent to ${email}`);
  return;

  const htmlContent = `
    <h2>Welcome to Easy Reminder!</h2>
    <p>Hello ${name},</p>
    <p>Thank you for registering with Easy Reminder. You can now manage your product expiry notifications easily.</p>
    <p>
      <a href="${process.env.FRONTEND_URL || 'http://localhost:3000'}/dashboard" 
         style="background-color: #0078d4; color: white; padding: 10px 20px; text-decoration: none; border-radius: 4px;">
        Go to Dashboard
      </a>
    </p>
    <hr>
    <p><em>Easy Reminder - Never miss an expiry date</em></p>
  `;

  try {
    await transporter.sendMail({
      from: emailConfig.from,
      to: email,
      subject: 'Welcome to Easy Reminder!',
      html: htmlContent,
    });

    console.log(`✓ Welcome email sent to ${email}`);
  } catch (error) {
    console.error('✗ Error sending welcome email:', error);
    throw error;
  }
}
