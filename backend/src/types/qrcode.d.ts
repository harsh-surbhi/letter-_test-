declare module 'qrcode' {
  interface QRCodeOptions {
    errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
    type?: string;
    quality?: number;
    margin?: number;
    width?: number;
    color?: {
      dark: string;
      light: string;
    };
  }

  function toDataURL(text: string, options?: QRCodeOptions): Promise<string>;
}
