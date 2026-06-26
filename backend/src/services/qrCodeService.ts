import QRCode from 'qrcode';
import crypto from 'crypto';

/**
 * Generates a unique secure token for QR code access
 */
export function generateQRToken(letterId: number): string {
  const data = `${letterId}-${Date.now()}-${Math.random().toString(36).substring(2, 15)}`;
  return crypto.createHash('sha256').update(data).digest('hex').substring(0, 32);
}

/**
 * Generates a QR code image (data URL) that redirects to letter access page
 */
export async function generateQRCodeImage(
  token: string,
  baseUrl: string
): Promise<string> {
  const redirectUrl = `${baseUrl}/qr-letter/${token}`;
  
  try {
    const qrCodeDataUrl = await QRCode.toDataURL(redirectUrl, {
      errorCorrectionLevel: 'M',
      type: 'image/png',
      quality: 0.95,
      margin: 1,
      width: 300,
      color: {
        dark: '#000000',
        light: '#FFFFFF',
      },
    });
    
    return qrCodeDataUrl;
  } catch (error) {
    console.error('Error generating QR code:', error);
    throw new Error('Failed to generate QR code');
  }
}

/**
 * Generates compact QR code for embedding in PDF
 */
export async function generateCompactQRCode(
  token: string,
  baseUrl: string
): Promise<string> {
  const redirectUrl = `${baseUrl}/qr-letter/${token}`;
  
  try {
    const qrCodeDataUrl = await QRCode.toDataURL(redirectUrl, {
      errorCorrectionLevel: 'L',
      type: 'image/png',
      quality: 0.92,
      margin: 0,
      width: 150, // Smaller for embedding in PDF
      color: {
        dark: '#000000',
        light: '#FFFFFF',
      },
    });
    
    return qrCodeDataUrl;
  } catch (error) {
    console.error('Error generating compact QR code:', error);
    throw new Error('Failed to generate compact QR code');
  }
}
