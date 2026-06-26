import { Response } from 'express';
import axios from 'axios';
import fs from 'fs';
import path from 'path';
import sanitizeHtml from 'sanitize-html';
import HTMLtoDOCX from 'html-to-docx';
import { executeQuery, getPool } from '../config/database.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { generateQRToken, generateCompactQRCode } from '../services/qrCodeService.js';

const AZURE_LETTERS_SAS_URL = String(
  process.env.AZURE_BLOB_LETTERS_SAS_URL
  || process.env.AZURE_LETTERS_SAS_URL
  || ''
).trim();
const AZURE_LETTERS_STORAGE_SAS_URL = String(
  process.env.AZURE_BLOB_LETTERS_SAS_URL
  || process.env.AZURE_LETTERS_SAS_URL
  || process.env.AZURE_BLOB_UPLOADS_SAS_URL
  || process.env.AZURE_UPLOADS_SAS_URL
  || ''
).trim();
const LETTERS_UPLOAD_DIR = path.resolve(process.cwd(), 'uploads', 'letters-mapped');
const LETTERS_JSON_DIR = path.resolve(process.cwd(), 'uploads', 'letters-json');
const AZURE_LETTERS_REF_PREFIX = 'azure:letters/';

const hasAzureLettersConfigured = () => !!AZURE_LETTERS_STORAGE_SAS_URL;

const ensureLettersUploadDir = () => {
  if (!fs.existsSync(LETTERS_UPLOAD_DIR)) {
    fs.mkdirSync(LETTERS_UPLOAD_DIR, { recursive: true });
  }
};

const ensureLettersJsonDir = () => {
  if (!fs.existsSync(LETTERS_JSON_DIR)) {
    fs.mkdirSync(LETTERS_JSON_DIR, { recursive: true });
  }
};

const sanitizeBlobSegment = (input: string) =>
  String(input || '')
    .trim()
    .replace(/[^a-zA-Z0-9._/-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-/]+|[-/]+$/g, '')
    .slice(0, 220);

const parseAzureContainerSasUrl = (containerSasUrl: string) => {
  const parsed = new URL(containerSasUrl);
  const baseUrl = `${parsed.origin}${parsed.pathname}`.replace(/\/$/, '');
  const sasQuery = parsed.search.replace(/^\?/, '');
  if (!sasQuery) {
    throw new Error('Invalid Azure letters SAS URL: query string is missing.');
  }
  return { baseUrl, sasQuery };
};

const buildAzureLettersStoredPath = (blobName: string) => `${AZURE_LETTERS_REF_PREFIX}${blobName}`;

const parseAzureLettersStoredPath = (storedPath: string) => {
  if (!storedPath || !storedPath.startsWith(AZURE_LETTERS_REF_PREFIX)) return null;
  const blobName = storedPath.slice(AZURE_LETTERS_REF_PREFIX.length).trim();
  if (!blobName) return null;
  return blobName;
};

const uploadBufferToAzureLetters = async (blobName: string, data: Buffer, contentType: string) => {
  const { baseUrl, sasQuery } = parseAzureContainerSasUrl(AZURE_LETTERS_STORAGE_SAS_URL);
  const encodedBlobName = blobName
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  const url = `${baseUrl}/${encodedBlobName}?${sasQuery}`;

  await axios.put(url, data, {
    headers: {
      'x-ms-blob-type': 'BlockBlob',
      'x-ms-version': '2023-11-03',
      'Content-Type': contentType || 'application/octet-stream',
    },
    maxBodyLength: Infinity,
    maxContentLength: Infinity,
    timeout: 120000,
  });
};

const downloadBufferFromAzureLetters = async (blobName: string) => {
  const { baseUrl, sasQuery } = parseAzureContainerSasUrl(AZURE_LETTERS_STORAGE_SAS_URL);
  const encodedBlobName = blobName
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  const url = `${baseUrl}/${encodedBlobName}?${sasQuery}`;

  const response = await axios.get<ArrayBuffer>(url, {
    responseType: 'arraybuffer',
    timeout: 120000,
  });

  return Buffer.from(response.data);
};

const deleteBufferFromAzureLetters = async (blobName: string) => {
  const { baseUrl, sasQuery } = parseAzureContainerSasUrl(AZURE_LETTERS_STORAGE_SAS_URL);
  const encodedBlobName = blobName
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  const url = `${baseUrl}/${encodedBlobName}?${sasQuery}`;

  try {
    await axios.delete(url, {
      headers: {
        'x-ms-version': '2023-11-03',
      },
      timeout: 120000,
    });
  } catch (error: any) {
    const status = Number(error?.response?.status || 0);
    if (status !== 404) throw error;
  }
};

const removeStoredMappedPdf = async (storedPath: string | null | undefined) => {
  const normalizedPath = String(storedPath || '').trim();
  if (!normalizedPath) return;

  const azureBlobName = parseAzureLettersStoredPath(normalizedPath);
  if (azureBlobName) {
    if (!hasAzureLettersConfigured()) return;
    await deleteBufferFromAzureLetters(azureBlobName);
    return;
  }

  if (fs.existsSync(normalizedPath)) {
    try { fs.unlinkSync(normalizedPath); } catch {}
  }
};

const readStoredMappedPdf = async (storedPath: string | null | undefined) => {
  const normalizedPath = String(storedPath || '').trim();
  if (!normalizedPath) return null;

  const azureBlobName = parseAzureLettersStoredPath(normalizedPath);
  if (azureBlobName) {
    if (!hasAzureLettersConfigured()) return null;
    return downloadBufferFromAzureLetters(azureBlobName);
  }

  if (!fs.existsSync(normalizedPath)) return null;
  return fs.readFileSync(normalizedPath);
};

const syncLetterRecordToStorage = async (letterId: number, letterData: any, updatedByUserId: number) => {
  if (!letterData) return;

  const payload = {
    id: letterData.id,
    serial_number: letterData.serial_number,
    letter_number: letterData.letter_number,
    subject: letterData.subject,
    file_name: letterData.file_name,
    letter_date: letterData.letter_date,
    department: letterData.department,
    status: letterData.status,
    tags: normalizeLetterTags(letterData.tags),
    assigned_signatory_user_id: letterData.assigned_signatory_user_id,
    body_html: letterData.body_html,
    letterhead_html: letterData.letterhead_html,
    footer_html: letterData.footer_html,
    approved_signature_html: letterData.approved_signature_html,
    qr_code_data: letterData.qr_code_data,
    updated_at: letterData.updated_at,
  };

  const serialized = Buffer.from(JSON.stringify(payload, null, 2), 'utf-8');
  const blobName = `letters-json/${sanitizeBlobSegment(String(letterId))}/current.json`;

  let finalPath = '';
  if (hasAzureLettersConfigured()) {
    await uploadBufferToAzureLetters(blobName, serialized, 'application/json; charset=utf-8');
    finalPath = buildAzureLettersStoredPath(blobName);
  } else {
    ensureLettersJsonDir();
    finalPath = path.join(LETTERS_JSON_DIR, `${letterId}-current.json`);
    fs.writeFileSync(finalPath, serialized);
  }

  await executeQuery(
    `UPDATE letters
     SET letter_blob_path = ?,
         letter_blob_name = ?,
         letter_blob_mime = ?,
         letter_blob_size = ?,
         letter_blob_uploaded_at = NOW(),
         letter_blob_uploaded_by = ?,
         updated_by = ?,
         updated_at = NOW()
     WHERE id = ?`,
    [
      finalPath,
      `${sanitizeBlobSegment(String(letterData.file_name || letterData.letter_number || `letter-${letterId}`)) || `letter-${letterId}`}.json`,
      'application/json',
      serialized.length,
      updatedByUserId,
      updatedByUserId,
      letterId,
    ]
  );
};

const buildLettersAssetUrl = (assetName: string) => {
  const assetVersion = String(process.env.LETTERS_ASSET_VERSION || '20260514-5').trim();
  const appendAssetVersion = (url: string) => {
    if (!assetVersion) return url;
    const separator = url.includes('?') ? '&' : '?';
    return `${url}${separator}v=${encodeURIComponent(assetVersion)}`;
  };

  if (!AZURE_LETTERS_SAS_URL) return appendAssetVersion(`/letters/${assetName}`);
  try {
    const parsed = new URL(AZURE_LETTERS_SAS_URL);
    const baseUrl = `${parsed.origin}${parsed.pathname}`.replace(/\/$/, '');
    const sasQuery = parsed.search.replace(/^\?/, '');
    if (!sasQuery) return appendAssetVersion(`/letters/${assetName}`);
    return appendAssetVersion(`${baseUrl}/${encodeURIComponent(assetName)}?${sasQuery}`);
  } catch {
    return appendAssetVersion(`/letters/${assetName}`);
  }
};

const DEFAULT_LETTERHEAD_HTML = `
  <div style="margin: 0; padding: 0; line-height: 0;">
    <img src="${buildLettersAssetUrl('letterhead.png')}" alt="Letter Head" style="display: block; width: 100%; height: auto; margin: 0; padding: 0;" />
  </div>
`;

const DEFAULT_FOOTER_HTML = `
  <div style="margin: 0; padding: 0; line-height: 0;">
    <img src="${buildLettersAssetUrl('letterfooter.png')}" alt="Letter Footer" style="display: block; width: 100%; height: auto; margin: 0; padding: 0;" />
  </div>
`;

const LETTER_DEPARTMENTS = ['General', 'Finance', 'Sales', 'Operations', 'Customer Excellence'];
const LETTER_STATUSES = ['draft', 'pending_approval', 'approved', 'rejected'] as const;
const LETTER_TEMPLATE_TABLE = 'letter_templates';
const LETTER_UPLOADS_TABLE = 'letter_pdf_uploads';

type LetterStatus = typeof LETTER_STATUSES[number];

const isLegacyLetterheadHtml = (html?: string | null) => {
  const value = String(html || '');
  return value.includes('Surbhi Enterprises Pvt. Ltd.') || value.includes('Corporate Office · New Delhi · India');
};

const isLegacyFooterHtml = (html?: string | null) => {
  const value = String(html || '');
  return value.includes('This is a system-generated business letter from Surbhi Enterprises Pvt. Ltd.');
};

const normalizeLetterAssetHtml = (html?: string | null) => {
  const value = String(html || '');
  if (!value) return value;

  return value
    .replace(/\/letters\/letterhead\.png(?:\?[^"'\s>]*)?/g, buildLettersAssetUrl('letterhead.png'))
    .replace(/\/letters\/letterhead2\.png(?:\?[^"'\s>]*)?/g, buildLettersAssetUrl('letterhead2.png'))
    .replace(/\/letters\/letterfooter\.png(?:\?[^"'\s>]*)?/g, buildLettersAssetUrl('letterfooter.png'))
    .replace(/\/letters\/letter-foot\.jpg(?:\?[^"'\s>]*)?/g, buildLettersAssetUrl('letterfooter.png'));
};

const normalizeLegacyBranding = (letter: any) => {
  if (!letter) return letter;
  if (isLegacyLetterheadHtml(letter.letterhead_html)) {
    letter.letterhead_html = DEFAULT_LETTERHEAD_HTML;
  }
  if (isLegacyFooterHtml(letter.footer_html)) {
    letter.footer_html = DEFAULT_FOOTER_HTML;
  } else if (typeof letter.footer_html === 'string' && letter.footer_html.includes('letter-foot.jpg')) {
    letter.footer_html = letter.footer_html.replace(/letter-foot\.jpg/g, 'letterfooter.png');
  }
  if (typeof letter.letterhead_html === 'string') {
    letter.letterhead_html = normalizeLetterAssetHtml(letter.letterhead_html);
  }
  if (typeof letter.footer_html === 'string') {
    letter.footer_html = normalizeLetterAssetHtml(letter.footer_html);
  }
  letter.tags = normalizeLetterTags(letter.tags);
  return letter;
};

// Spacing length values for margin/padding styles. Allow integer OR decimal
// values with common CSS units, including `in`/`pt` — the editor's Indent
// extension emits indentation as `margin-left: 0.5in` (inches, decimal), which
// must survive sanitization so indentation persists in the stored body HTML.
const SPACING_LENGTH = /^\d+(?:\.\d+)?(?:px|em|rem|%|in|pt|cm|mm)$/;

const sanitizeLetterHtml = (html: string) => sanitizeHtml(html || '', {
  allowedTags: [
    'p', 'div', 'span', 'strong', 'b', 'em', 'i', 'u', 's', 'br', 'ul', 'ol', 'li',
    'table', 'colgroup', 'col', 'thead', 'tbody', 'tr', 'th', 'td',
    'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'a', 'img'
  ],
  allowedAttributes: {
    '*': ['style', 'class', 'data-signature-model', 'data-*'],
    a: ['href', 'target', 'rel'],
    img: ['src', 'alt', 'width', 'height'],
    table: ['width', 'height', 'border', 'cellpadding', 'cellspacing', 'align', 'data-table-width', 'data-table-height', 'data-table-left'],
    colgroup: ['span', 'width'],
    col: ['span', 'width', 'style', 'data-col-width'],
    tr: ['height', 'data-row-height'],
    th: ['colspan', 'rowspan', 'colwidth', 'width', 'height', 'data-col-width', 'data-row-height'],
    td: ['colspan', 'rowspan', 'colwidth', 'width', 'height', 'data-col-width', 'data-row-height'],
  },
  allowedSchemes: ['http', 'https', 'ftp', 'mailto', 'data'],
  allowedSchemesByTag: {
    img: ['http', 'https', 'data', ''],  // Empty string allows relative paths
  },
  allowedStyles: {
    '*': {
      'text-align': [/^left$/, /^right$/, /^center$/, /^justify$/],
      'font-weight': [/^\d+$/, /^bold$/],
      'font-style': [/^italic$/],
      'text-decoration': [/^underline$/, /^line-through$/],
      'padding-left': [SPACING_LENGTH],
      'color': [/^#[0-9a-fA-F]{3,8}$/, /^rgb\(/, /^rgba\(/],
      'background-color': [/^#[0-9a-fA-F]{3,8}$/, /^rgb\(/, /^rgba\(/],
      'width': [/^\d+(?:px|%)$/],
      'min-width': [/^\d+(?:px|%)$/],
      'max-width': [/^\d+(?:px|%)$/, /^none$/],
      'height': [/^\d+(?:px|%)$/, /^auto$/],
      'min-height': [/^\d+(?:px|%)$/, /^auto$/],
      'max-height': [/^\d+(?:px|%)$/, /^none$/, /^auto$/],
      'display': [/^block$/, /^inline$/, /^inline-block$/, /^none$/],
      'margin': [SPACING_LENGTH, /^0$/],
      'margin-top': [SPACING_LENGTH, /^0$/],
      'margin-right': [SPACING_LENGTH, /^0$/],
      'margin-bottom': [SPACING_LENGTH, /^0$/],
      'margin-left': [SPACING_LENGTH, /^0$/],
      'padding': [SPACING_LENGTH, /^0$/],
      'padding-top': [SPACING_LENGTH, /^0$/],
      'padding-right': [SPACING_LENGTH, /^0$/],
      'padding-bottom': [SPACING_LENGTH, /^0$/],
      'border': [/./],
      'border-collapse': [/^collapse$/],
      'line-height': [/^\d+(?:\.\d+)?$/, /^0$/],
      'table-layout': [/^fixed$/, /^auto$/],
    },
  },
});

const normalizeLetterStatus = (value: unknown, fallback: LetterStatus = 'draft'): LetterStatus => {
  return LETTER_STATUSES.includes(value as LetterStatus) ? (value as LetterStatus) : fallback;
};

const normalizeDepartment = (value: unknown) => {
  const normalized = String(value || '').trim();
  return LETTER_DEPARTMENTS.includes(normalized) ? normalized : 'General';
};

const normalizeLetterTags = (value: unknown): string[] => {
  const rawTags = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? (() => {
          try {
            const parsed = JSON.parse(value);
            return Array.isArray(parsed) ? parsed : [];
          } catch {
            return value.split(',');
          }
        })()
      : [];

  return Array.from(
    new Set(
      rawTags
        .map((tag) => String(tag || '').trim())
        .filter(Boolean)
        .slice(0, 20)
    )
  );
};

const serializeLetterTags = (tags: string[]) => (tags.length ? JSON.stringify(tags) : null);

const wrapLetterDocument = (letter: any) => `
  <html>
    <head>
      <meta charset="utf-8" />
      <title>${letter.letter_number}</title>
    </head>
    <body style="font-family: Arial, sans-serif; color: #111827; line-height: 1.6; margin: 0; padding: 0; font-size: 14px;">
      ${letter.letterhead_html || DEFAULT_LETTERHEAD_HTML}
      <div style="padding: 24px 48px 28px 48px;">
        <div style="display: flex; justify-content: flex-end; margin-bottom: 20px; font-size: 13px; color: #374151;">
          <div style="text-align: right;">
            <div><strong><em>SEPL Reference Number:</em></strong> <em>${letter.letter_number}</em></div>
            <div style="margin-top: 4px;"><strong><em>Date:</em></strong> <em>${letter.letter_date}</em></div>
          </div>
        </div>
        <div style="font-size: 20px; font-weight: 700; margin-bottom: 16px; color: #111827;">${letter.subject}</div>
        <div>${letter.body_html || '<p></p>'}</div>
        ${letter.status === 'approved' && letter.approved_signature_html ? `
          <div style="margin-top: 36px; display: flex; justify-content: flex-end;">
            <div style="width: auto; text-align: left; overflow: visible; padding: 6px; box-sizing: border-box;">
              <div>${letter.approved_signature_html}</div>
            </div>
          </div>
        ` : ''}
      </div>
      ${letter.footer_html || DEFAULT_FOOTER_HTML}
    </body>
  </html>
`;

async function getPermissionRow(userId: number) {
  const rows: any[] = await executeQuery(
    `SELECT
      COALESCE(up.can_view_letters, FALSE) AS can_view_letters,
      COALESCE(up.can_create_letters, FALSE) AS can_create_letters,
      COALESCE(up.can_delete_letters, FALSE) AS can_delete_letters,
      COALESCE(up.is_admin, FALSE) AS is_admin,
      COALESCE(up.is_authorized_signatory, FALSE) AS is_authorized_signatory,
      u.name,
      u.email
     FROM users u
     LEFT JOIN user_permissions up ON up.user_id = u.id
     WHERE u.id = ?`,
    [userId]
  );

  return rows[0] || null;
}

async function ensurePermission(req: AuthenticatedRequest, res: Response, permission: 'view' | 'create' | 'delete') {
  if (!req.user?.id) {
    res.status(401).json({ error: 'Unauthorized' });
    return null;
  }

  const currentUserId = parseInt(req.user.id, 10);
  const permissionRow = await getPermissionRow(currentUserId);

  if (!permissionRow) {
    res.status(403).json({ error: 'Access denied' });
    return null;
  }

  // Module-level access control for Letters: module access grants all letter actions.
  const canView = permissionRow.can_view_letters === 1 || permissionRow.can_view_letters === true;
  const canCreate = canView;
  const canDelete = canView;

  if (permission === 'view' && !canView) {
    res.status(403).json({ error: 'You do not have access to the Letter Generation module.' });
    return null;
  }

  if (permission === 'create' && !canCreate) {
    res.status(403).json({ error: 'You do not have permission to create or edit letters.' });
    return null;
  }

  if (permission === 'delete' && !canDelete) {
    res.status(403).json({ error: 'You do not have permission to delete letters.' });
    return null;
  }

  return {
    currentUserId,
    currentUserName: permissionRow.name || req.user.name,
    canView,
    canCreate,
    canDelete,
    isAuthorizedSignatory: permissionRow.is_authorized_signatory === 1 || permissionRow.is_authorized_signatory === true,
    isAdmin: permissionRow.is_admin === 1 || permissionRow.is_admin === true,
  };
}

async function ensureAssignedSignatory(req: AuthenticatedRequest, res: Response, letterId: number) {
  const auth = await ensurePermission(req, res, 'view');
  if (!auth) return null;

  if (!auth.isAuthorizedSignatory) {
    res.status(403).json({ error: 'Only authorized signatories can review letters.' });
    return null;
  }

  const letter = await getLetterById(letterId);
  if (!letter) {
    res.status(404).json({ error: 'Letter not found.' });
    return null;
  }

  if (Number(letter.assigned_signatory_user_id) !== auth.currentUserId) {
    res.status(403).json({ error: 'This letter is not assigned to you.' });
    return null;
  }

  return { auth, letter };
}

async function ensureLettersAdmin(req: AuthenticatedRequest, res: Response) {
  if (!req.user?.id) {
    res.status(401).json({ error: 'Unauthorized' });
    return null;
  }

  const currentUserId = parseInt(req.user.id, 10);
  const rows: any[] = await executeQuery(
    `SELECT
      COALESCE(up.is_admin, FALSE) AS is_admin,
      COALESCE(up.can_view_letters, FALSE) AS can_view_letters,
      u.name,
      u.email
     FROM users u
     LEFT JOIN user_permissions up ON up.user_id = u.id
     WHERE u.id = ?`,
    [currentUserId]
  );

  const userRow = rows[0];
  if (!userRow) {
    res.status(403).json({ error: 'Access denied' });
    return null;
  }

  const isAdmin = userRow.is_admin === 1 || userRow.is_admin === true;
  const canViewLetters = userRow.can_view_letters === 1 || userRow.can_view_letters === true;

  if (!isAdmin || !canViewLetters) {
    res.status(403).json({ error: 'Letter admin access denied.' });
    return null;
  }

  return {
    currentUserId,
    currentUserName: userRow.name || req.user.name,
  };
}

const canUserAccessLetter = (
  auth: { isAdmin: boolean; isAuthorizedSignatory: boolean; currentUserId: number },
  letter: any,
) => {
  const status = String(letter?.status || '').toLowerCase();
  const isCreator = Number(letter?.created_by) === auth.currentUserId;
  if (status === 'draft') {
    // Drafts are private: only the creator can access.
    return isCreator;
  }

  return auth.isAdmin
    || isCreator
    || (
      auth.isAuthorizedSignatory
      && Number(letter?.assigned_signatory_user_id) === auth.currentUserId
    );
};

const sanitizeSignatureHtml = (html: string) => sanitizeHtml(html || '', {
  allowedTags: [
    'div', 'span', 'p', 'br', 'strong', 'b', 'em', 'i', 'u', 'img'
  ],
  allowedSchemes: ['http', 'https', 'data'],
  allowedSchemesByTag: {
    img: ['http', 'https', 'data'],
  },
  allowedAttributes: {
    '*': ['style', 'class', 'data-signature-model', 'contenteditable'],
    img: ['src', 'alt', 'width', 'height', 'style'],
  },
  allowedStyles: {
    '*': {
      'position': [/^absolute$/, /^relative$/],
      'left': [/^-?\d+(?:\.\d+)?px$/],
      'top': [/^-?\d+(?:\.\d+)?px$/],
      'width': [/^\d+(?:\.\d+)?(?:px|%)$/, /^auto$/],
      'height': [/^\d+(?:\.\d+)?(?:px|%)$/, /^auto$/],
      'transform': [/^rotate\(-?\d+(?:\.\d+)?deg\)$/],
      'opacity': [/^(0(\.\d+)?|1(\.0+)?)$/],
      'z-index': [/^\d+$/],
      'object-fit': [/^contain$/, /^cover$/],
      'display': [/^block$/, /^inline$/, /^inline-block$/, /^flex$/, /^none$/],
      'flex-direction': [/^column$/, /^row$/],
      'justify-content': [/^flex-end$/, /^flex-start$/, /^center$/],
      'margin': [/^-?\d+(?:\.\d+)?(?:px|em|rem|%)$/, /^0$/, /^auto$/],
      'margin-top': [/^-?\d+(?:\.\d+)?(?:px|em|rem|%)$/, /^0$/, /^auto$/],
      'margin-bottom': [/^-?\d+(?:\.\d+)?(?:px|em|rem|%)$/, /^0$/, /^auto$/],
      'padding': [/^\d+(?:\.\d+)?(?:px|em|rem|%)$/, /^0$/],
      'padding-top': [/^\d+(?:\.\d+)?(?:px|em|rem|%)$/, /^0$/],
      'padding-bottom': [/^\d+(?:\.\d+)?(?:px|em|rem|%)$/, /^0$/],
      'text-align': [/^left$/, /^right$/, /^center$/, /^justify$/],
      'line-height': [/^\d+(?:\.\d+)?$/, /^\d+(?:\.\d+)?(?:px|em|rem|%)$/],
      'font-size': [/^\d+(?:\.\d+)?(?:px|em|rem)$/],
      'font-family': [/^[a-zA-Z0-9\s,\-"']+$/],
      'color': [/^#[0-9a-fA-F]{3,8}$/, /^rgb\(/, /^rgba\(/],
      'background': [/^.+$/],
      'background-color': [/^#[0-9a-fA-F]{3,8}$/, /^rgb\(/, /^rgba\(/],
      'border': [/^.+$/],
      'box-sizing': [/^border-box$/, /^content-box$/],
      'overflow': [/^hidden$/, /^auto$/, /^visible$/],
      'pointer-events': [/^none$/, /^auto$/],
      'inset': [/^0$/],
      'min-height': [/^\d+(?:\.\d+)?(?:px|%)$/],
      'white-space': [/^pre-wrap$/, /^pre-line$/, /^normal$/],
    },
  },
});

async function recordAudit(letterId: number, userId: number, action: string, details: string) {
  await executeQuery(
    'INSERT INTO letter_audit_logs (letter_id, user_id, action, details) VALUES (?, ?, ?, ?)',
    [letterId, userId, action, details]
  );
}

async function ensureLetterTemplateTable() {
  await executeQuery(
    `CREATE TABLE IF NOT EXISTS ${LETTER_TEMPLATE_TABLE} (
      id INT AUTO_INCREMENT PRIMARY KEY,
      template_name VARCHAR(255) NOT NULL,
      body_html LONGTEXT NOT NULL,
      letterhead_html LONGTEXT NULL,
      footer_html LONGTEXT NULL,
      tags TEXT NULL,
      created_by INT NOT NULL,
      updated_by INT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_letter_template_name (template_name)
    )`
  );
}

async function ensureLetterUploadsTable() {
  await executeQuery(
    `CREATE TABLE IF NOT EXISTS ${LETTER_UPLOADS_TABLE} (
      id INT AUTO_INCREMENT PRIMARY KEY,
      letter_id INT NOT NULL,
      stored_path TEXT NOT NULL,
      file_name VARCHAR(255) NOT NULL,
      file_mime VARCHAR(120) NULL,
      file_size BIGINT NULL,
      uploaded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      uploaded_by INT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_letter_uploads_letter (letter_id),
      INDEX idx_letter_uploads_uploaded_at (uploaded_at)
    )`
  );
}

async function ensureLetterQrColumns() {
  const addStatements = [
    'ALTER TABLE letters ADD COLUMN qr_code_token VARCHAR(255) NULL',
    'ALTER TABLE letters ADD COLUMN qr_code_data LONGTEXT NULL',
  ];

  for (const sql of addStatements) {
    try {
      await executeQuery(sql);
    } catch (error: any) {
      const rawMsg = String(error?.sqlMessage || error?.message || '').toLowerCase();
      const alreadyExists = /duplicate column name|already exists/.test(rawMsg);
      if (!alreadyExists) throw error;
    }
  }

  try {
    await executeQuery('CREATE INDEX idx_letters_qr_code_token ON letters (qr_code_token)');
  } catch (error: any) {
    const rawMsg = String(error?.sqlMessage || error?.message || '').toLowerCase();
    const alreadyExists = /duplicate key name|already exists/.test(rawMsg);
    // The qr_code_token index is a non-critical performance optimization. If the
    // table has hit MySQL's 64-index limit ("too many keys"), do NOT fail the
    // whole approval over an optional index — just skip creating it.
    const tooManyKeys = /too many keys/.test(rawMsg);
    if (!alreadyExists && !tooManyKeys) throw error;
  }
}

async function listPdfUploadsForLetter(letterId: number) {
  await ensureLetterUploadsTable();
  const rows: any[] = await executeQuery(
    `SELECT
       u.id,
       u.letter_id,
       u.file_name,
       u.file_mime,
       u.file_size,
       u.uploaded_at,
       u.uploaded_by,
       uploader.name AS uploaded_by_name
     FROM ${LETTER_UPLOADS_TABLE} u
     LEFT JOIN users uploader ON uploader.id = u.uploaded_by
     WHERE u.letter_id = ?
     ORDER BY u.uploaded_at ASC, u.id ASC`,
    [letterId]
  );

  return rows;
}

async function ensureLegacyMappedPdfMigrated(letter: any, fallbackUserId?: number) {
  if (!letter?.id || !letter?.mapped_pdf_path) return;
  await ensureLetterUploadsTable();

  const existing: any[] = await executeQuery(
    `SELECT id
     FROM ${LETTER_UPLOADS_TABLE}
     WHERE letter_id = ? AND stored_path = ?
     LIMIT 1`,
    [letter.id, String(letter.mapped_pdf_path)]
  );

  if (existing.length > 0) return;

  const uploaderId = Number(letter.mapped_pdf_uploaded_by || fallbackUserId || letter.updated_by || letter.created_by || 0);
  if (!uploaderId) return;

  await executeQuery(
    `INSERT INTO ${LETTER_UPLOADS_TABLE}
      (letter_id, stored_path, file_name, file_mime, file_size, uploaded_at, uploaded_by)
     VALUES (?, ?, ?, ?, ?, COALESCE(?, NOW()), ?)`,
    [
      letter.id,
      String(letter.mapped_pdf_path),
      String(letter.mapped_pdf_name || `mapped-${letter.id}.pdf`),
      String(letter.mapped_pdf_mime || 'application/pdf'),
      Number(letter.mapped_pdf_size || 0) || null,
      letter.mapped_pdf_uploaded_at || null,
      uploaderId,
    ]
  );
}

async function attachPdfUploads(letter: any, fallbackUserId?: number) {
  if (!letter?.id) return letter;
  await ensureLegacyMappedPdfMigrated(letter, fallbackUserId);
  const uploads = await listPdfUploadsForLetter(Number(letter.id));
  return {
    ...letter,
    pdf_uploads: uploads,
    upload_count: uploads.length,
  };
}

async function getLetterById(letterId: number) {
  const rows: any[] = await executeQuery(
    `SELECT
      l.*,
      creator.name AS created_by_name,
      updater.name AS updated_by_name,
      signatory.name AS assigned_signatory_name,
      signatory.email AS assigned_signatory_email,
      approver.name AS approved_by_name
     FROM letters l
     LEFT JOIN users creator ON creator.id = l.created_by
     LEFT JOIN users updater ON updater.id = l.updated_by
     LEFT JOIN users signatory ON signatory.id = l.assigned_signatory_user_id
     LEFT JOIN users approver ON approver.id = l.approved_by
     WHERE l.id = ?`,
    [letterId]
  );

  return normalizeLegacyBranding(rows[0] || null);
}

function buildLetterNumber(letterDate: string, serialNumber: number, department?: string) {
  const normalizedDate = String(letterDate || '').trim();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(normalizedDate)
    ? new Date(`${normalizedDate}T00:00:00.000Z`)
    : new Date(normalizedDate);

  const year = date.getUTCFullYear();
  const startOfYearUtc = Date.UTC(year, 0, 1);
  const currentDateUtc = Date.UTC(year, date.getUTCMonth(), date.getUTCDate());
  const dayOfYear = Math.floor((currentDateUtc - startOfYearUtc) / 86400000) + 1;

  const year2Digit = String(year).slice(-2);
  const dayOfYear3Digit = String(dayOfYear).padStart(3, '0');
  const serial3Digit = String(serialNumber).padStart(3, '0');

  const departmentCode = String(department || 'General')
    .trim()
    .charAt(0)
    .toUpperCase() || 'G';

  return `SEPL-${year2Digit}D${dayOfYear3Digit}${serial3Digit}${departmentCode}`;
}

async function generateDailySerialNumber(_letterDate: string, excludeLetterId?: number): Promise<number> {
  // Generate a globally sequential serial number across all letters (not per-day)
  const connection = await getPool().getConnection();
  try {
    const [rows]: any = await connection.execute(
      `SELECT COALESCE(MAX(serial_number), 0) AS max_serial
       FROM letters
       WHERE serial_number IS NOT NULL
         AND id != ?`,
      [excludeLetterId ?? 0]
    );
    const nextSerial = Number(rows[0]?.max_serial || 0) + 1;
    return nextSerial;
  } finally {
    connection.release();
  }
}

export async function getLetterTemplate(req: AuthenticatedRequest, res: Response) {
  const auth = await ensurePermission(req, res, 'view');
  if (!auth) return;

  res.json({
    letterheadHtml: DEFAULT_LETTERHEAD_HTML,
    footerHtml: DEFAULT_FOOTER_HTML,
  });
}

export async function listLetterTemplates(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensurePermission(req, res, 'view');
    if (!auth) return;

    await ensureLetterTemplateTable();

    const rows: any[] = await executeQuery(
      `SELECT t.id,
              t.template_name,
              t.tags,
              t.created_at,
              t.updated_at,
              t.created_by,
              t.updated_by,
              creator.name AS created_by_name,
              updater.name AS updated_by_name
       FROM ${LETTER_TEMPLATE_TABLE} t
       LEFT JOIN users creator ON creator.id = t.created_by
       LEFT JOIN users updater ON updater.id = t.updated_by
       ORDER BY t.updated_at DESC`
    );

    const result = rows.map((row) => ({
      ...row,
      tags: normalizeLetterTags(row.tags),
    }));

    res.json(result);
  } catch (error) {
    console.error('Error listing letter templates:', error);
    res.status(500).json({ error: 'Failed to load templates.' });
  }
}

export async function getLetterTemplateById(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensurePermission(req, res, 'view');
    if (!auth) return;

    await ensureLetterTemplateTable();

    const templateId = parseInt(req.params.templateId, 10);
    if (Number.isNaN(templateId)) {
      return res.status(400).json({ error: 'Invalid template id.' });
    }

    const rows: any[] = await executeQuery(
      `SELECT id,
              template_name,
              body_html,
              letterhead_html,
              footer_html,
              tags,
              created_by,
              updated_by,
              created_at,
              updated_at
       FROM ${LETTER_TEMPLATE_TABLE}
       WHERE id = ?`,
      [templateId]
    );

    const template = rows[0];
    if (!template) {
      return res.status(404).json({ error: 'Template not found.' });
    }

    res.json({
      ...template,
      tags: normalizeLetterTags(template.tags),
    });
  } catch (error) {
    console.error('Error fetching letter template:', error);
    res.status(500).json({ error: 'Failed to load template.' });
  }
}

export async function createLetterTemplate(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensurePermission(req, res, 'create');
    if (!auth) return;

    if (!auth.isAdmin) {
      return res.status(403).json({ error: 'Only admins can create templates.' });
    }

    await ensureLetterTemplateTable();

    const templateName = String(req.body?.templateName || '').trim();
    const bodyHtml = sanitizeLetterHtml(String(req.body?.bodyHtml || '<p></p>'));
    const tags = normalizeLetterTags(req.body?.tags);
    const letterheadHtml = sanitizeLetterHtml(String(req.body?.letterheadHtml || DEFAULT_LETTERHEAD_HTML));
    const footerHtml = sanitizeLetterHtml(String(req.body?.footerHtml || DEFAULT_FOOTER_HTML));

    if (!templateName) {
      return res.status(400).json({ error: 'Template name is required.' });
    }

    // Check for duplicate template name
    const dupTemplate: any[] = await executeQuery(
      `SELECT id FROM ${LETTER_TEMPLATE_TABLE} WHERE LOWER(TRIM(template_name)) = LOWER(TRIM(?))`,
      [templateName]
    );
    if (dupTemplate.length > 0) {
      return res.status(409).json({ error: `A template named "${templateName}" already exists. Please use a different name.` });
    }

    const result: any = await executeQuery(
      `INSERT INTO ${LETTER_TEMPLATE_TABLE} (
         template_name,
         body_html,
         letterhead_html,
         footer_html,
         tags,
         created_by,
         updated_by
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [templateName, bodyHtml, letterheadHtml, footerHtml, serializeLetterTags(tags), auth.currentUserId, auth.currentUserId]
    );

    const rows: any[] = await executeQuery(
      `SELECT id,
              template_name,
              body_html,
              letterhead_html,
              footer_html,
              tags,
              created_by,
              updated_by,
              created_at,
              updated_at
       FROM ${LETTER_TEMPLATE_TABLE}
       WHERE id = ?`,
      [result.insertId]
    );

    res.status(201).json({
      ...rows[0],
      tags: normalizeLetterTags(rows[0]?.tags),
    });
  } catch (error: any) {
    if (Number(error?.errno) === 1062) {
      return res.status(409).json({ error: 'Template name already exists.' });
    }
    console.error('Error creating letter template:', error);
    res.status(500).json({ error: 'Failed to create template.' });
  }
}

export async function updateLetterTemplate(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensurePermission(req, res, 'create');
    if (!auth) return;

    if (!auth.isAdmin) {
      return res.status(403).json({ error: 'Only admins can update templates.' });
    }

    await ensureLetterTemplateTable();

    const templateId = parseInt(req.params.templateId, 10);
    if (Number.isNaN(templateId)) {
      return res.status(400).json({ error: 'Invalid template id.' });
    }

    const existingRows: any[] = await executeQuery(
      `SELECT id, template_name, body_html, letterhead_html, footer_html, tags
       FROM ${LETTER_TEMPLATE_TABLE}
       WHERE id = ?`,
      [templateId]
    );
    const existing = existingRows[0];
    if (!existing) {
      return res.status(404).json({ error: 'Template not found.' });
    }

    const templateName = String(req.body?.templateName ?? existing.template_name).trim();
    const bodyHtml = sanitizeLetterHtml(String(req.body?.bodyHtml ?? existing.body_html ?? '<p></p>'));
    const tags = normalizeLetterTags(req.body?.tags ?? existing.tags);
    const letterheadHtml = sanitizeLetterHtml(String(req.body?.letterheadHtml ?? existing.letterhead_html ?? DEFAULT_LETTERHEAD_HTML));
    const footerHtml = sanitizeLetterHtml(String(req.body?.footerHtml ?? existing.footer_html ?? DEFAULT_FOOTER_HTML));

    if (!templateName) {
      return res.status(400).json({ error: 'Template name is required.' });
    }

    await executeQuery(
      `UPDATE ${LETTER_TEMPLATE_TABLE}
       SET template_name = ?,
           body_html = ?,
           letterhead_html = ?,
           footer_html = ?,
           tags = ?,
           updated_by = ?,
           updated_at = NOW()
       WHERE id = ?`,
      [templateName, bodyHtml, letterheadHtml, footerHtml, serializeLetterTags(tags), auth.currentUserId, templateId]
    );

    const rows: any[] = await executeQuery(
      `SELECT id,
              template_name,
              body_html,
              letterhead_html,
              footer_html,
              tags,
              created_by,
              updated_by,
              created_at,
              updated_at
       FROM ${LETTER_TEMPLATE_TABLE}
       WHERE id = ?`,
      [templateId]
    );

    res.json({
      ...rows[0],
      tags: normalizeLetterTags(rows[0]?.tags),
    });
  } catch (error: any) {
    if (Number(error?.errno) === 1062) {
      return res.status(409).json({ error: 'Template name already exists.' });
    }
    console.error('Error updating letter template:', error);
    res.status(500).json({ error: 'Failed to update template.' });
  }
}

export async function checkLetterName(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensurePermission(req, res, 'view');
    if (!auth) return;

    const fileName = String(req.query.fileName || '').trim();
    const templateName = String(req.query.templateName || '').trim();
    const excludeId = req.query.excludeId ? Number(req.query.excludeId) : null;

    if (fileName) {
      const rows: any[] = await executeQuery(
        `SELECT id FROM letters WHERE LOWER(TRIM(file_name)) = LOWER(TRIM(?))${excludeId ? ' AND id != ?' : ''}`,
        excludeId ? [fileName, excludeId] : [fileName]
      );
      return res.json({ exists: rows.length > 0 });
    }

    if (templateName) {
      const rows: any[] = await executeQuery(
        `SELECT id FROM ${LETTER_TEMPLATE_TABLE} WHERE LOWER(TRIM(template_name)) = LOWER(TRIM(?))${excludeId ? ' AND id != ?' : ''}`,
        excludeId ? [templateName, excludeId] : [templateName]
      );
      return res.json({ exists: rows.length > 0 });
    }

    return res.json({ exists: false });
  } catch (error) {
    res.status(500).json({ error: 'Failed to check name.' });
  }
}

export async function getLetterStats(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensurePermission(req, res, 'view');
    if (!auth) return;

    const statsWhere = '';
    const statsParams: any[] = [auth.currentUserId, auth.currentUserId];
    const recentWhere = '';
    const recentParams: any[] = [];

    const stats = await executeQuery<any[]>(
        `SELECT
         SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS total_letters,
           SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS draft_letters,
           SUM(CASE WHEN status = 'pending_approval' THEN 1 ELSE 0 END) AS pending_approval_letters,
           SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approved_letters,
           SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS rejected_letters,
           SUM(CASE WHEN created_by = ? THEN 1 ELSE 0 END) AS my_letters,
           SUM(CASE WHEN assigned_signatory_user_id = ? AND status = 'pending_approval' THEN 1 ELSE 0 END) AS my_pending_approvals,
           MAX(updated_at) AS last_updated_at
         FROM letters ${statsWhere}`,
        statsParams
      );

    const recent = await executeQuery<any[]>(
      `SELECT id, serial_number, letter_number, subject, file_name, mapped_pdf_name, mapped_pdf_uploaded_at, status, letter_date, updated_at, created_by, assigned_signatory_user_id
       FROM letters
       ${recentWhere}
       ORDER BY updated_at DESC
       LIMIT 5`,
      recentParams
    );

    res.json({
      ...(stats[0] || {
        total_letters: 0,
        draft_letters: 0,
        pending_approval_letters: 0,
        approved_letters: 0,
        rejected_letters: 0,
        my_letters: 0,
        my_pending_approvals: 0,
        last_updated_at: null,
      }),
      recentLetters: recent,
    });
  } catch (error) {
    console.error('Error fetching letter stats:', error);
    res.status(500).json({ error: 'Failed to load letter dashboard.' });
  }
}

export async function listLetters(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensurePermission(req, res, 'view');
    if (!auth) return;

    await ensureLetterUploadsTable();

    const { search = '', fromDate = '', toDate = '', userId = '', status = '' } = req.query as Record<string, string>;
    const where: string[] = [];
    const params: any[] = [];

    if (search) {
      where.push('(l.subject LIKE ? OR l.letter_number LIKE ? OR creator.name LIKE ? OR creator.email LIKE ?)');
      const likeValue = `%${search}%`;
      params.push(likeValue, likeValue, likeValue, likeValue);
    }

    if (fromDate) {
      where.push('l.letter_date >= ?');
      params.push(fromDate);
    }

    if (toDate) {
      where.push('l.letter_date <= ?');
      params.push(toDate);
    }

    if (userId) {
      where.push('l.created_by = ?');
      params.push(userId);
    }

    if (status && LETTER_STATUSES.includes(status as LetterStatus)) {
      where.push('l.status = ?');
      params.push(status);
    }

    const rows: any[] = await executeQuery(
      `SELECT
         l.id,
         l.serial_number,
         l.letter_number,
         l.subject,
         l.file_name,
         l.mapped_pdf_name,
         l.mapped_pdf_uploaded_at,
         COALESCE(upload_counts.upload_count, CASE WHEN l.mapped_pdf_path IS NOT NULL THEN 1 ELSE 0 END) AS upload_count,
         l.letter_date,
         l.department,
         l.tags,
         l.status,
         l.assigned_signatory_user_id,
         signatory.name AS assigned_signatory_name,
         l.approved_at,
         l.created_at,
         l.updated_at,
         l.last_saved_at,
         l.created_by,
         creator.name AS created_by_name,
         creator.email AS created_by_email,
         updater.name AS updated_by_name
       FROM letters l
       LEFT JOIN users creator ON creator.id = l.created_by
       LEFT JOIN users updater ON updater.id = l.updated_by
      LEFT JOIN users signatory ON signatory.id = l.assigned_signatory_user_id
       LEFT JOIN (
         SELECT letter_id, COUNT(*) AS upload_count
         FROM ${LETTER_UPLOADS_TABLE}
         GROUP BY letter_id
       ) upload_counts ON upload_counts.letter_id = l.id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY l.updated_at DESC`,
      params
    );

    res.json(rows);
  } catch (error) {
    console.error('Error listing letters:', error);
    res.status(500).json({ error: 'Failed to load letters.' });
  }
}

export async function getLetter(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensurePermission(req, res, 'view');
    if (!auth) return;

    await ensureLetterUploadsTable();

    const letterId = parseInt(req.params.id, 10);
    if (Number.isNaN(letterId)) {
      return res.status(400).json({ error: 'Invalid letter id.' });
    }

    const letter = await getLetterById(letterId);
    if (!letter) {
      return res.status(404).json({ error: 'Letter not found.' });
    }

    const auditLogs: any[] = await executeQuery(
      `SELECT l.id, l.action, l.details, l.created_at, u.name AS user_name, u.email AS user_email
       FROM letter_audit_logs l
       LEFT JOIN users u ON u.id = l.user_id
       WHERE l.letter_id = ?
       ORDER BY l.created_at DESC`,
      [letterId]
    );

    const hydrated = await attachPdfUploads(letter, auth.currentUserId);
    res.json({ ...hydrated, auditLogs });
  } catch (error) {
    console.error('Error fetching letter:', error);
    res.status(500).json({ error: 'Failed to load the letter.' });
  }
}

export async function createLetter(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensurePermission(req, res, 'create');
    if (!auth) return;

    const subject = String(req.body?.subject || '').trim() || 'Untitled Letter';
    const fileName = String(req.body?.fileName || '').trim() || null;
    const letterDate = String(req.body?.letterDate || '').trim() || new Date().toISOString().slice(0, 10);
    const requestedStatus = normalizeLetterStatus(req.body?.status, 'draft');
    const status: LetterStatus = requestedStatus === 'pending_approval' ? 'pending_approval' : 'draft';
    const department = normalizeDepartment(req.body?.department);
    const rawAssignedSignatoryUserId = req.body?.assignedSignatoryUserId;
    const assignedSignatoryUserId = rawAssignedSignatoryUserId === '' || rawAssignedSignatoryUserId == null
      ? null
      : parseInt(String(rawAssignedSignatoryUserId), 10);
    const bodyHtml = sanitizeLetterHtml(String(req.body?.bodyHtml || '<p></p>'));
    const tags = normalizeLetterTags(req.body?.tags);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(letterDate)) {
      return res.status(400).json({ error: 'Letter date must be in YYYY-MM-DD format.' });
    }

    // Check for duplicate file name (only when fileName is provided)
    if (fileName) {
      const dupLetter: any[] = await executeQuery(
        `SELECT id FROM letters WHERE LOWER(TRIM(file_name)) = LOWER(TRIM(?))`,
        [fileName]
      );
      if (dupLetter.length > 0) {
        return res.status(409).json({ error: `A letter named "${fileName}" already exists. Please use a different file name.` });
      }
    }

    if (status === 'pending_approval' && assignedSignatoryUserId == null) {
      return res.status(400).json({ error: 'Authorized signatory is required.' });
    }

    if (assignedSignatoryUserId != null) {
      if (Number.isNaN(assignedSignatoryUserId)) {
        return res.status(400).json({ error: 'Authorized signatory is required.' });
      }

      const signatoryRows: any[] = await executeQuery(
        `SELECT u.id
         FROM users u
         INNER JOIN user_permissions up ON up.user_id = u.id
         WHERE u.id = ? AND COALESCE(up.is_authorized_signatory, FALSE) = TRUE`,
        [assignedSignatoryUserId]
      );

      if (signatoryRows.length === 0) {
        return res.status(400).json({ error: 'Selected authorized signatory is invalid.' });
      }
    }

    const insertResult: any = await executeQuery(
      `INSERT INTO letters (
         serial_number,
         letter_number,
         subject,
         file_name,
         letter_date,
         department,
         status,
         assigned_signatory_user_id,
         tags,
         body_html,
         letterhead_html,
         footer_html,
         created_by,
         updated_by
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [null, null, subject, fileName, letterDate, department, status, assignedSignatoryUserId, serializeLetterTags(tags), bodyHtml, DEFAULT_LETTERHEAD_HTML, DEFAULT_FOOTER_HTML, auth.currentUserId, auth.currentUserId]
    );

    const letterId = insertResult.insertId;

    // Reference number is generated only after signatory approval
    const letterNumber = null;

    await executeQuery(
      'UPDATE letters SET serial_number = ?, letter_number = ? WHERE id = ?',
      [null, letterNumber, letterId]
    );

    const auditAction = status === 'pending_approval' ? 'submitted_for_signature' : 'draft_created';
    const auditDetails = status === 'pending_approval'
      ? `Letter submitted for signature by ${auth.currentUserName}`
      : `Letter created by ${auth.currentUserName}`;
    await recordAudit(letterId, auth.currentUserId, auditAction, auditDetails);

    const letter = await getLetterById(letterId);
    await syncLetterRecordToStorage(letterId, letter, auth.currentUserId);
    const refreshedLetter = await getLetterById(letterId);
    res.status(201).json(refreshedLetter);
  } catch (error) {
    console.error('Error creating letter:', error);
    res.status(500).json({ error: 'Failed to create letter.' });
  }
}

export async function updateLetter(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensurePermission(req, res, 'create');
    if (!auth) return;

    const letterId = parseInt(req.params.id, 10);
    if (Number.isNaN(letterId)) {
      return res.status(400).json({ error: 'Invalid letter id.' });
    }

    const existingLetter = await getLetterById(letterId);
    if (!existingLetter) {
      return res.status(404).json({ error: 'Letter not found.' });
    }

    const canAccess = canUserAccessLetter(auth, existingLetter);
    if (!canAccess) {
      return res.status(403).json({ error: 'You do not have access to this letter.' });
    }

    const subject = String(req.body?.subject || existingLetter.subject || '').trim() || 'Untitled Letter';
    const fileName = String(req.body?.fileName || existingLetter.file_name || '').trim() || null;
    const letterDate = String(req.body?.letterDate || existingLetter.letter_date || '').trim();
    const requestedStatus = normalizeLetterStatus(req.body?.status, normalizeLetterStatus(existingLetter.status, 'draft'));
    const status: LetterStatus = existingLetter.status === 'approved'
      ? 'approved'
      : requestedStatus === 'pending_approval'
        ? 'pending_approval'
        : 'draft';
    const department = normalizeDepartment(req.body?.department ?? existingLetter.department);
    const rawAssignedSignatoryUserId = req.body?.assignedSignatoryUserId;
    const assignedSignatoryUserId = existingLetter.status === 'approved'
      ? existingLetter.assigned_signatory_user_id ?? null
      : rawAssignedSignatoryUserId === ''
        ? null
        : rawAssignedSignatoryUserId == null
          ? existingLetter.assigned_signatory_user_id ?? null
          : parseInt(String(rawAssignedSignatoryUserId), 10);
    const bodyHtml = sanitizeLetterHtml(String(req.body?.bodyHtml ?? existingLetter.body_html ?? '<p></p>'));
    const tags = normalizeLetterTags(req.body?.tags ?? existingLetter.tags);
    const nextLetterNumber = existingLetter.letter_number || null;

    if (status === 'pending_approval' && assignedSignatoryUserId == null) {
      return res.status(400).json({ error: 'Authorized signatory is required.' });
    }

    if (assignedSignatoryUserId != null) {
      if (Number.isNaN(assignedSignatoryUserId)) {
        return res.status(400).json({ error: 'Authorized signatory is required.' });
      }

      const signatoryRows: any[] = await executeQuery(
        `SELECT u.id
         FROM users u
         INNER JOIN user_permissions up ON up.user_id = u.id
         WHERE u.id = ? AND COALESCE(up.is_authorized_signatory, FALSE) = TRUE`,
        [assignedSignatoryUserId]
      );

      if (signatoryRows.length === 0) {
        return res.status(400).json({ error: 'Selected authorized signatory is invalid.' });
      }
    }

    await executeQuery(
      `UPDATE letters
       SET subject = ?,
           file_name = ?,
           letter_date = ?,
           department = ?,
           status = ?,
           assigned_signatory_user_id = ?,
           tags = ?,
           body_html = ?,
           letter_number = ?,
           approved_signature_html = CASE WHEN ? = 'approved' THEN approved_signature_html ELSE NULL END,
           approved_by = CASE WHEN ? = 'approved' THEN approved_by ELSE NULL END,
           approved_at = CASE WHEN ? = 'approved' THEN approved_at ELSE NULL END,
           rejected_at = CASE WHEN ? = 'rejected' THEN NOW() ELSE NULL END,
           updated_by = ?,
           updated_at = NOW(),
           last_saved_at = NOW()
       WHERE id = ?`,
      [subject, fileName, letterDate, department, status, assignedSignatoryUserId, serializeLetterTags(tags), bodyHtml, nextLetterNumber, status, status, status, status, auth.currentUserId, letterId]
    );

    const auditAction = req.body?.isAutoSave
      ? 'autosave'
      : status === 'pending_approval'
        ? 'submitted_for_signature'
        : 'updated';
    const auditDetails = req.body?.isAutoSave
      ? `Auto-saved by ${auth.currentUserName}`
      : status === 'pending_approval'
        ? `Submitted for signature by ${auth.currentUserName}`
        : `Updated by ${auth.currentUserName}`;

    // For auto-save: delete previous autosave logs for this letter so only the latest remains
    if (req.body?.isAutoSave) {
      await executeQuery(
        `DELETE FROM letter_audit_logs WHERE letter_id = ? AND action = 'autosave'`,
        [letterId]
      );
    }
    await recordAudit(letterId, auth.currentUserId, auditAction, auditDetails);

    const updatedLetter = await getLetterById(letterId);
    await syncLetterRecordToStorage(letterId, updatedLetter, auth.currentUserId);
    const refreshedLetter = await getLetterById(letterId);
    res.json(refreshedLetter);
  } catch (error) {
    console.error('Error updating letter:', error);
    res.status(500).json({ error: 'Failed to update letter.' });
  }
}

export async function deleteLetter(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensurePermission(req, res, 'delete');
    if (!auth) return;

    const letterId = parseInt(req.params.id, 10);
    if (Number.isNaN(letterId)) {
      return res.status(400).json({ error: 'Invalid letter id.' });
    }

    const existingLetter = await getLetterById(letterId);
    if (!existingLetter) {
      return res.status(404).json({ error: 'Letter not found.' });
    }

    const isApprovedLetter =
      existingLetter.status === 'approved' ||
      !!existingLetter.approved_at ||
      !!existingLetter.approved_by ||
      !!String(existingLetter.approved_signature_html || '').trim();

    if (isApprovedLetter) {
      return res.status(400).json({ error: 'Approved letters cannot be deleted.' });
    }

    await ensureLetterUploadsTable();

    const uploads: any[] = await executeQuery(
      `SELECT stored_path FROM ${LETTER_UPLOADS_TABLE} WHERE letter_id = ?`,
      [letterId]
    );

    for (const row of uploads) {
      await removeStoredMappedPdf(row?.stored_path);
    }

    await executeQuery(`DELETE FROM ${LETTER_UPLOADS_TABLE} WHERE letter_id = ?`, [letterId]);
    await removeStoredMappedPdf(existingLetter?.mapped_pdf_path);

    await recordAudit(letterId, auth.currentUserId, 'deleted', `Letter deleted by ${auth.currentUserName}`);
    await executeQuery('DELETE FROM letters WHERE id = ?', [letterId]);

    res.json({ message: 'Letter deleted successfully.' });
  } catch (error) {
    console.error('Error deleting letter:', error);
    res.status(500).json({ error: 'Failed to delete letter.' });
  }
}

export async function uploadLetterMappedPdf(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensurePermission(req, res, 'create');
    if (!auth) return;

    const letterId = parseInt(req.params.id, 10);
    if (Number.isNaN(letterId)) {
      console.error('[uploadLetterMappedPdf] Invalid letter id:', req.params.id);
      return res.status(400).json({ error: 'Invalid letter id.' });
    }

    const letter = await getLetterById(letterId);
    if (!letter) {
      console.error('[uploadLetterMappedPdf] Letter not found:', letterId);
      return res.status(404).json({ error: 'Letter not found.' });
    }

    const canAccess = auth.isAdmin || Number(letter.created_by) === auth.currentUserId;
    if (!canAccess) {
      console.error('[uploadLetterMappedPdf] Permission denied for user:', auth.currentUserId, 'letter created by:', letter.created_by);
      return res.status(403).json({ error: 'You do not have permission to upload files for this letter.' });
    }

    const reqAny = req as any;
    const filesFromAny = reqAny.files;
    const uploadedFile =
      (reqAny.file as Express.Multer.File | undefined) ||
      (Array.isArray(filesFromAny) ? (filesFromAny[0] as Express.Multer.File | undefined) : undefined) ||
      ((filesFromAny?.pdf?.[0] as Express.Multer.File | undefined) ||
        (filesFromAny?.file?.[0] as Express.Multer.File | undefined));
    console.log('[uploadLetterMappedPdf] Received request. File:', uploadedFile ? { name: uploadedFile.originalname, size: uploadedFile.size, mime: uploadedFile.mimetype } : 'MISSING');
    if (!uploadedFile) {
      console.error('[uploadLetterMappedPdf] No file uploaded. Request fields:', Object.keys(req.body), 'Files:', filesFromAny);
      return res.status(400).json({ error: 'Please upload a PDF file.' });
    }

    const mime = String(uploadedFile.mimetype || '').toLowerCase().trim();
    const originalName = String(uploadedFile.originalname || '').trim();
    const ext = originalName.toLowerCase().split('.').pop() || '';
    if (mime !== 'application/pdf' && ext !== 'pdf') {
      return res.status(400).json({ error: 'Only PDF files are allowed.' });
    }

    if (!uploadedFile.buffer || !uploadedFile.buffer.length) {
      return res.status(400).json({ error: 'Uploaded PDF is empty.' });
    }

    await ensureLetterUploadsTable();

    const baseName = sanitizeBlobSegment(
      (letter.file_name || letter.subject || `letter-${letterId}`).replace(/\.pdf$/i, '')
    ) || `letter-${letterId}`;
    const blobSafeName = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}-${baseName}.pdf`;

    let finalPath: string;
    if (hasAzureLettersConfigured()) {
      const blobName = `mapped-pdf/${sanitizeBlobSegment(String(letterId))}/${blobSafeName}`;
      await uploadBufferToAzureLetters(blobName, uploadedFile.buffer, 'application/pdf');
      finalPath = buildAzureLettersStoredPath(blobName);
    } else {
      ensureLettersUploadDir();
      finalPath = path.join(LETTERS_UPLOAD_DIR, blobSafeName);
      fs.writeFileSync(finalPath, uploadedFile.buffer);
    }

    await executeQuery(
      `INSERT INTO ${LETTER_UPLOADS_TABLE}
        (letter_id, stored_path, file_name, file_mime, file_size, uploaded_at, uploaded_by)
       VALUES (?, ?, ?, ?, ?, NOW(), ?)`,
      [
        letterId,
        finalPath,
        originalName || `${baseName}.pdf`,
        'application/pdf',
        uploadedFile.size || uploadedFile.buffer.length,
        auth.currentUserId,
      ]
    );

    await executeQuery(
      `UPDATE letters
       SET mapped_pdf_path = ?,
           mapped_pdf_name = ?,
           mapped_pdf_mime = ?,
           mapped_pdf_size = ?,
           mapped_pdf_uploaded_at = NOW(),
           mapped_pdf_uploaded_by = ?,
           updated_by = ?,
           updated_at = NOW()
       WHERE id = ?`,
      [finalPath, originalName || `${baseName}.pdf`, 'application/pdf', uploadedFile.size || uploadedFile.buffer.length, auth.currentUserId, auth.currentUserId, letterId]
    );

    await recordAudit(letterId, auth.currentUserId, 'mapped_pdf_uploaded', `Mapped PDF uploaded by ${auth.currentUserName}`);

    const updatedLetter = await getLetterById(letterId);
    const hydrated = await attachPdfUploads(updatedLetter, auth.currentUserId);
    console.log('[uploadLetterMappedPdf] Success! Letter updated:', { id: letterId, uploadCount: hydrated.upload_count });
    return res.json(hydrated);
  } catch (error) {
    console.error('[uploadLetterMappedPdf] ERROR:', error instanceof Error ? error.message : String(error), error instanceof Error ? error.stack : '');
    return res.status(500).json({ error: 'Failed to upload mapped PDF.' });
  }
}

export async function downloadLetterMappedPdf(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensurePermission(req, res, 'view');
    if (!auth) return;

    const letterId = parseInt(req.params.id, 10);
    if (Number.isNaN(letterId)) {
      return res.status(400).json({ error: 'Invalid letter id.' });
    }

    const letter = await getLetterById(letterId);
    if (!letter) {
      return res.status(404).json({ error: 'Letter not found.' });
    }

    const canAccess = canUserAccessLetter(auth, letter);

    if (!canAccess) {
      return res.status(403).json({ error: 'You do not have access to this letter.' });
    }

    if (!letter.mapped_pdf_path) {
      return res.status(404).json({ error: 'No mapped PDF uploaded for this letter.' });
    }

    let mappedPdfPath = String(letter.mapped_pdf_path || '').trim();
    let mappedPdfMime = String(letter.mapped_pdf_mime || 'application/pdf');
    let mappedPdfName = String(letter.mapped_pdf_name || 'mapped.pdf');
    const isCurrentlyAzurePath = !!parseAzureLettersStoredPath(mappedPdfPath);

    const buffer = await readStoredMappedPdf(mappedPdfPath);
    if (!buffer || !buffer.length) {
      return res.status(404).json({ error: 'Mapped PDF file missing from storage.' });
    }

    if (!isCurrentlyAzurePath && hasAzureLettersConfigured()) {
      try {
        const baseName = sanitizeBlobSegment(mappedPdfName.replace(/\.pdf$/i, '')) || `mapped-${letterId}`;
        const blobName = `mapped-pdf/${sanitizeBlobSegment(String(letterId))}/${Date.now()}-${baseName}.pdf`;
        await uploadBufferToAzureLetters(blobName, buffer, mappedPdfMime || 'application/pdf');
        const azurePath = buildAzureLettersStoredPath(blobName);

        await executeQuery(
          `UPDATE letters
           SET mapped_pdf_path = ?,
               mapped_pdf_uploaded_at = NOW(),
               mapped_pdf_uploaded_by = ?,
               updated_by = ?,
               updated_at = NOW()
           WHERE id = ?`,
          [azurePath, auth.currentUserId, auth.currentUserId, letterId]
        );

        mappedPdfPath = azurePath;
      } catch (migrateErr) {
        console.warn('Mapped PDF auto-migration to blob failed:', migrateErr);
      }
    }

    const fallbackName = `${(letter.file_name || letter.subject || `letter-${letterId}`).replace(/[^a-z0-9._-]+/gi, '_')}.pdf`;
    const fileName = String(mappedPdfName || fallbackName || `letter-${letterId}.pdf`);

    res.setHeader('Content-Type', String(mappedPdfMime || 'application/pdf'));
    res.setHeader('Content-Disposition', `attachment; filename="${fileName.replace(/"/g, '')}"`);
    return res.send(buffer);
  } catch (error) {
    console.error('Error downloading mapped PDF:', error);
    return res.status(500).json({ error: 'Failed to download mapped PDF.' });
  }
}

export async function listLetterPdfUploads(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensurePermission(req, res, 'view');
    if (!auth) return;

    const letterId = parseInt(req.params.id, 10);
    if (Number.isNaN(letterId)) {
      return res.status(400).json({ error: 'Invalid letter id.' });
    }

    const letter = await getLetterById(letterId);
    if (!letter) {
      return res.status(404).json({ error: 'Letter not found.' });
    }

    const canAccess = canUserAccessLetter(auth, letter);

    if (!canAccess) {
      return res.status(403).json({ error: 'You do not have access to this letter.' });
    }

    await ensureLegacyMappedPdfMigrated(letter, auth.currentUserId);
    const uploads = await listPdfUploadsForLetter(letterId);
    return res.json(uploads);
  } catch (error) {
    console.error('Error listing letter PDF uploads:', error);
    return res.status(500).json({ error: 'Failed to load letter uploads.' });
  }
}

export async function downloadLetterPdfUpload(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensurePermission(req, res, 'view');
    if (!auth) return;

    const letterId = parseInt(req.params.id, 10);
    const uploadId = parseInt(req.params.uploadId, 10);
    if (Number.isNaN(letterId) || Number.isNaN(uploadId)) {
      return res.status(400).json({ error: 'Invalid request.' });
    }

    const letter = await getLetterById(letterId);
    if (!letter) {
      return res.status(404).json({ error: 'Letter not found.' });
    }

    const canAccess = canUserAccessLetter(auth, letter);

    if (!canAccess) {
      return res.status(403).json({ error: 'You do not have access to this letter.' });
    }

    await ensureLegacyMappedPdfMigrated(letter, auth.currentUserId);
    await ensureLetterUploadsTable();

    const rows: any[] = await executeQuery(
      `SELECT id, stored_path, file_name, file_mime
       FROM ${LETTER_UPLOADS_TABLE}
       WHERE id = ? AND letter_id = ?
       LIMIT 1`,
      [uploadId, letterId]
    );

    const upload = rows[0];
    if (!upload) {
      return res.status(404).json({ error: 'Uploaded PDF not found.' });
    }

    const buffer = await readStoredMappedPdf(upload.stored_path);
    if (!buffer || !buffer.length) {
      return res.status(404).json({ error: 'Uploaded PDF file missing from storage.' });
    }

    const fileName = String(upload.file_name || `letter-${letterId}-upload-${uploadId}.pdf`);
    const fileMime = String(upload.file_mime || 'application/pdf');

    res.setHeader('Content-Type', fileMime);
    res.setHeader('Content-Disposition', `attachment; filename="${fileName.replace(/"/g, '')}"`);
    return res.send(buffer);
  } catch (error) {
    console.error('Error downloading letter uploaded PDF:', error);
    return res.status(500).json({ error: 'Failed to download uploaded PDF.' });
  }
}

export async function listSignatoryOptions(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensurePermission(req, res, 'view');
    if (!auth) return;

    const rows: any[] = await executeQuery(
      `SELECT
         u.id,
         u.name,
         u.email,
         COALESCE(ls.signer_name, u.name) AS signer_name,
         COALESCE(ls.designation, '') AS designation,
         CASE WHEN ls.id IS NULL THEN 0 ELSE 1 END AS has_signature
       FROM users u
       INNER JOIN user_permissions up ON up.user_id = u.id
       LEFT JOIN letter_signatures ls ON ls.user_id = u.id
       WHERE COALESCE(up.is_authorized_signatory, FALSE) = TRUE AND ls.id IS NOT NULL
       ORDER BY u.name ASC`
    );

    res.json(rows);
  } catch (error) {
    console.error('Error loading signatory options:', error);
    res.status(500).json({ error: 'Failed to load authorized signatories.' });
  }
}

export async function listPendingApprovalLetters(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensurePermission(req, res, 'view');
    if (!auth) return;

    const rawFilter = String(req.query?.filter || 'pending_with_you').trim().toLowerCase();
    // If user is not an authorized signatory, only allow them to see 'requested_by_you'
    const filter =
      !auth.isAuthorizedSignatory
        ? 'requested_by_you'
        : rawFilter === 'requested_by_you'
      ? 'requested_by_you'
      : 'pending_with_you';

    const signatureRows: any[] = await executeQuery(
      `SELECT
         CASE WHEN ls.id IS NOT NULL AND TRIM(COALESCE(ls.signature_html, '')) <> '' THEN 1 ELSE 0 END AS has_valid_signature
       FROM users u
       LEFT JOIN letter_signatures ls ON ls.user_id = u.id
       WHERE u.id = ?
       LIMIT 1`,
      [auth.currentUserId]
    );

    const hasValidSignature = Number(signatureRows[0]?.has_valid_signature || 0) === 1;

    const countsRows: any[] = await executeQuery(
      `SELECT
         SUM(CASE WHEN status = 'pending_approval' AND assigned_signatory_user_id = ? THEN 1 ELSE 0 END) AS pending_with_you,
         SUM(CASE WHEN status IN ('pending_approval','rejected') AND created_by = ? THEN 1 ELSE 0 END) AS requested_by_you,
         SUM(CASE WHEN status = 'rejected' AND created_by = ? THEN 1 ELSE 0 END) AS rejected_letters
       FROM letters`,
      [auth.currentUserId, auth.currentUserId, auth.currentUserId]
    );

    const counts = {
      pending_with_you: Number(countsRows[0]?.pending_with_you || 0),
      requested_by_you: Number(countsRows[0]?.requested_by_you || 0),
      rejected_letters: Number(countsRows[0]?.rejected_letters || 0),
    };

    const whereParts: string[] = [];
    const params: any[] = [];

    if (filter === 'pending_with_you') {
      whereParts.push(`l.status = 'pending_approval'`);
      whereParts.push('l.assigned_signatory_user_id = ?');
      params.push(auth.currentUserId);
    } else if (filter === 'requested_by_you') {
      whereParts.push(`l.status IN ('pending_approval', 'rejected')`);
      whereParts.push('l.created_by = ?');
      params.push(auth.currentUserId);
    }

    const rows: any[] = await executeQuery(
      `SELECT
         l.id,
         l.serial_number,
         l.letter_number,
         l.subject,
         l.file_name,
         l.mapped_pdf_name,
         l.mapped_pdf_uploaded_at,
         l.letter_date,
         l.department,
         l.status,
         l.created_at,
         l.updated_at,
         l.last_saved_at,
         l.created_by,
         creator.name AS created_by_name,
         creator.email AS created_by_email,
         l.assigned_signatory_user_id,
         signatory.name AS assigned_signatory_name,
         signatory.email AS assigned_signatory_email,
         (
           SELECT lal.details FROM letter_audit_logs lal
           WHERE lal.letter_id = l.id AND lal.action = 'rejected'
           ORDER BY lal.created_at DESC LIMIT 1
         ) AS rejection_remark
       FROM letters l
       LEFT JOIN users creator ON creator.id = l.created_by
       LEFT JOIN users signatory ON signatory.id = l.assigned_signatory_user_id
       WHERE ${whereParts.join(' AND ')}
       ORDER BY l.updated_at DESC`,
      params
    );

    res.json({
      filter,
      hasValidSignature,
      counts,
      letters: rows,
    });
  } catch (error) {
    console.error('Error listing pending approvals:', error);
    res.status(500).json({ error: 'Failed to load pending approvals.' });
  }
}

export async function approveLetter(req: AuthenticatedRequest, res: Response) {
  try {
    const letterId = parseInt(req.params.id, 10);
    console.log(`\n📝 [APPROVE_LETTER] Starting approval for letter ID: ${letterId}`);
    
    if (Number.isNaN(letterId)) {
      console.error(`❌ [APPROVE_LETTER] Invalid letter ID: ${letterId}`);
      return res.status(400).json({ error: 'Invalid letter id.' });
    }

    const review = await ensureAssignedSignatory(req, res, letterId);
    if (!review) {
      console.error(`❌ [APPROVE_LETTER] Not authorized signatory for letter ${letterId}`);
      return;
    }

    console.log(`✓ [APPROVE_LETTER] User ${review.auth.currentUserId} authorized to approve letter ${letterId}`);

    if (review.letter.status !== 'pending_approval') {
      console.error(`❌ [APPROVE_LETTER] Letter ${letterId} status is '${review.letter.status}', not 'pending_approval'`);
      return res.status(400).json({ error: 'Only pending approval letters can be approved.' });
    }

    const signatures: any[] = await executeQuery(
      `SELECT COALESCE(signature_html, '') AS signature_html
       FROM letter_signatures
       WHERE user_id = ?`,
      [review.auth.currentUserId]
    );

    const approvedSignatureHtml = String(signatures[0]?.signature_html || '').trim();
    if (!approvedSignatureHtml) {
      console.error(`❌ [APPROVE_LETTER] User ${review.auth.currentUserId} has no saved signature`);
      return res.status(400).json({ error: 'Please create your saved signature before approving letters.' });
    }

    console.log(`✓ [APPROVE_LETTER] Signature found for user ${review.auth.currentUserId}`);

    let serialNumber = Number(review.letter.serial_number) || 0;
    let letterNumber = review.letter.letter_number;
    
    console.log(`ℹ️  [APPROVE_LETTER] Current serial: ${serialNumber}, letter_number: ${letterNumber}`);

    if (!letterNumber) {
      console.log(`ℹ️  [APPROVE_LETTER] No letter_number, generating serial for date: ${review.letter.letter_date}`);
      serialNumber = await generateDailySerialNumber(review.letter.letter_date, letterId);
      letterNumber = buildLetterNumber(review.letter.letter_date, serialNumber, review.letter.department);
      console.log(`✓ [APPROVE_LETTER] Generated serial: ${serialNumber}, letter_number: ${letterNumber}`);
    }

    // Generate QR code token and image (best-effort)
    let qrToken: string | null = null;
    let qrCodeImage: string | null = null;
    try {
      qrToken = generateQRToken(letterId);
      const baseUrl = process.env.FRONTEND_URL || process.env.LETTERS_FRONTEND_URL || 'https://letterdemo.surbhi.net';
      qrCodeImage = await generateCompactQRCode(qrToken, baseUrl);
      console.log(`✓ [APPROVE_LETTER] QR Code generated - Token: ${qrToken?.substring(0, 8)}, Image length: ${qrCodeImage?.length}`);
    } catch (qrError) {
      console.warn(`⚠️  [APPROVE_LETTER] QR generation failed, continuing without QR:`, qrError);
      qrToken = null;
      qrCodeImage = null;
    }

    try {
      await ensureLetterQrColumns();
      let retryCount = 0;
      const maxRetries = 5;
      let updateSucceeded = false;

      console.log(`ℹ️  [APPROVE_LETTER] Starting update with serial=${serialNumber}, letter_number=${letterNumber}`);

      while (retryCount < maxRetries && !updateSucceeded) {
        try {
          console.log(`ℹ️  [APPROVE_LETTER] Executing UPDATE (attempt ${retryCount + 1}/${maxRetries})...`);
          
          await executeQuery(
            `UPDATE letters
             SET status = 'approved',
                 serial_number = ?,
                 letter_number = ?,
                 approved_signature_html = ?,
                 approved_by = ?,
                 approved_at = NOW(),
                 rejected_at = NULL,
                 qr_code_token = ?,
                 qr_code_data = ?,
                 updated_by = ?,
                 updated_at = NOW(),
                 last_saved_at = NOW()
             WHERE id = ?`,
            [serialNumber, letterNumber, approvedSignatureHtml, review.auth.currentUserId, qrToken, qrCodeImage, review.auth.currentUserId, letterId]
          );
          updateSucceeded = true;
          console.log(`✅ [APPROVE_LETTER] Letter ${letterId} successfully approved with serial ${serialNumber}`);
        } catch (updateError: any) {
          const rawMsg = String(updateError?.sqlMessage || updateError?.message || '');
          const isDupEntry = /duplicate entry|duplicate key/i.test(rawMsg);
          
          console.error(`❌ [APPROVE_LETTER] UPDATE failed (attempt ${retryCount + 1}):`, rawMsg);
          
          // If duplicate serial number, regenerate and retry
          if (isDupEntry && retryCount < maxRetries - 1) {
            retryCount++;
            console.warn(`⚠️  [APPROVE_LETTER] Duplicate serial number detected, regenerating... (attempt ${retryCount}/${maxRetries})`);
            serialNumber = await generateDailySerialNumber(review.letter.letter_date, letterId);
            letterNumber = buildLetterNumber(review.letter.letter_date, serialNumber, review.letter.department);
            console.log(`ℹ️  [APPROVE_LETTER] New serial generated: ${serialNumber}, letter_number: ${letterNumber}`);
            continue;
          }

          const isSchemaIssue = /unknown column|doesn't exist|unknown table/i.test(rawMsg);
          if (!isSchemaIssue && !isDupEntry) {
            console.error(`❌ [APPROVE_LETTER] Unrecoverable error:`, updateError);
            throw updateError;
          }

          // Try fallback without QR columns if schema issue
          if (isSchemaIssue) {
            console.warn(`⚠️  [APPROVE_LETTER] Schema issue detected, attempting QR schema auto-fix:`, rawMsg);
            try {
              await ensureLetterQrColumns();
              if (retryCount < maxRetries - 1) {
                retryCount++;
                continue;
              }
            } catch (schemaFixError) {
              console.warn('⚠️  [APPROVE_LETTER] QR schema auto-fix failed; using fallback without QR:', schemaFixError);
            }
          }

          console.log(`ℹ️  [APPROVE_LETTER] Attempting fallback UPDATE...`);
          
          await executeQuery(
            `UPDATE letters
             SET status = 'approved',
                 serial_number = ?,
                 letter_number = ?,
                 approved_signature_html = ?,
                 approved_by = ?,
                 approved_at = NOW(),
                 rejected_at = NULL,
                 updated_by = ?,
                 updated_at = NOW(),
                 last_saved_at = NOW()
             WHERE id = ?`,
            [serialNumber, letterNumber, approvedSignatureHtml, review.auth.currentUserId, review.auth.currentUserId, letterId]
          );
          updateSucceeded = true;
          console.log(`✅ [APPROVE_LETTER] Letter ${letterId} approved with fallback (no QR columns)`);
        }
      }

      if (!updateSucceeded) {
        throw new Error('Failed to approve letter after retries due to serial number conflicts');
      }
    } catch (updateError: any) {
      console.error(`❌ [APPROVE_LETTER] Final update failed after retries:`, updateError);
      throw updateError;
    }

    console.log(`✓ [APPROVE_LETTER] Audit and access log processing for letter ${letterId}`);

    // Log approval in audit trail
    await recordAudit(letterId, review.auth.currentUserId, 'approved', `Letter approved by ${review.auth.currentUserName}`);

    // Log initial access log for QR code 
    try {
      await executeQuery(
        `INSERT INTO letter_access_logs (letter_id, user_id, access_type, ip_address, user_agent)
         VALUES (?, ?, 'qr_scan', ?, ?)`,
        [letterId, review.auth.currentUserId, req.ip || 'unknown', req.get('user-agent') || 'unknown']
      );
      console.log(`✓ [APPROVE_LETTER] Access log recorded`);
    } catch (accessLogError) {
      console.warn(`⚠️  [APPROVE_LETTER] Failed to write access log:`, accessLogError);
    }

    const updatedLetter = await getLetterById(letterId);
    await syncLetterRecordToStorage(letterId, updatedLetter, review.auth.currentUserId);
    const refreshedLetter = await getLetterById(letterId);
    console.log(`✅ [APPROVE_LETTER] SUCCESS: Letter ${letterId} approved and returned to client\n`);
    res.json(refreshedLetter);
  } catch (error: any) {
    const errorMsg = error?.sqlMessage || error?.message || String(error);
    console.error(`\n❌ [APPROVE_LETTER] FAILED for letter ID ${req.params.id}: ${errorMsg}\n`);
    console.error(`Full error:`, error);
    res.status(500).json({ error: 'Failed to approve letter.', details: errorMsg });
  }
}

export async function rejectLetter(req: AuthenticatedRequest, res: Response) {
  try {
    const letterId = parseInt(req.params.id, 10);
    if (Number.isNaN(letterId)) {
      return res.status(400).json({ error: 'Invalid letter id.' });
    }

    const review = await ensureAssignedSignatory(req, res, letterId);
    if (!review) return;

    if (review.letter.status !== 'pending_approval') {
      return res.status(400).json({ error: 'Only pending approval letters can be rejected.' });
    }

    const remark = String(req.body?.remark || '').trim();
    if (!remark) {
      return res.status(400).json({ error: 'Rejection remark is required.' });
    }

    await executeQuery(
      `UPDATE letters
       SET status = 'rejected',
           approved_signature_html = NULL,
           approved_by = NULL,
           approved_at = NULL,
           rejected_at = NOW(),
           updated_by = ?,
           updated_at = NOW(),
           last_saved_at = NOW()
       WHERE id = ?`,
      [review.auth.currentUserId, letterId]
    );

    await recordAudit(
      letterId,
      review.auth.currentUserId,
      'rejected',
      `Letter rejected by ${review.auth.currentUserName}. Remark: ${remark}`
    );

    const updatedLetter = await getLetterById(letterId);
    res.json(updatedLetter);
  } catch (error) {
    console.error('Error rejecting letter:', error);
    res.status(500).json({ error: 'Failed to reject letter.' });
  }
}

export async function downloadLetterDocx(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensurePermission(req, res, 'view');
    if (!auth) return;

    const letterId = parseInt(req.params.id, 10);
    if (Number.isNaN(letterId)) {
      return res.status(400).json({ error: 'Invalid letter id.' });
    }

    const letter = await getLetterById(letterId);
    if (!letter) {
      return res.status(404).json({ error: 'Letter not found.' });
    }

    const canAccess = canUserAccessLetter(auth, letter);
    if (!canAccess) {
      return res.status(403).json({ error: 'You do not have access to this letter.' });
    }

    const documentHtml = wrapLetterDocument(letter);
    const docxBuffer = await HTMLtoDOCX(documentHtml, null, {
      table: { row: { cantSplit: true } },
      footer: true,
      pageNumber: false,
    });

    await recordAudit(letterId, auth.currentUserId, 'download_docx', `DOCX downloaded by ${auth.currentUserName}`);

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="${letter.letter_number.replace(/[^a-zA-Z0-9-_]/g, '_')}.docx"`);
    res.send(docxBuffer);
  } catch (error) {
    console.error('Error downloading DOCX:', error);
    res.status(500).json({ error: 'Failed to generate DOCX.' });
  }
}

export async function listRoleAssignments(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensureLettersAdmin(req, res);
    if (!auth) return;

    const rows: any[] = await executeQuery(
      `SELECT
         u.id,
         u.name,
         u.email,
         COALESCE(up.is_admin, FALSE) AS is_admin,
         COALESCE(up.is_authorized_signatory, FALSE) AS is_authorized_signatory
       FROM users u
       LEFT JOIN user_permissions up ON up.user_id = u.id
       ORDER BY u.name ASC`
    );

    res.json(rows);
  } catch (error) {
    console.error('Error loading role assignments:', error);
    res.status(500).json({ error: 'Failed to load role assignments.' });
  }
}

export async function updateRoleAssignment(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensureLettersAdmin(req, res);
    if (!auth) return;

    const userId = parseInt(req.params.userId, 10);
    if (Number.isNaN(userId)) {
      return res.status(400).json({ error: 'Invalid user id.' });
    }

    const isAuthorizedSignatory = req.body?.is_authorized_signatory === true || req.body?.is_authorized_signatory === 1;
    const isAdmin = req.body?.is_admin === true || req.body?.is_admin === 1;

    const existing: any[] = await executeQuery('SELECT id FROM user_permissions WHERE user_id = ?', [userId]);
    if (existing.length === 0) {
      await executeQuery(
        `INSERT INTO user_permissions (user_id, can_view_letters, is_admin, is_authorized_signatory)
         VALUES (?, ?, ?, ?)`,
        [userId, 1, isAdmin ? 1 : 0, isAuthorizedSignatory ? 1 : 0]
      );
    } else {
      await executeQuery(
        `UPDATE user_permissions
         SET is_admin = ?,
             is_authorized_signatory = ?,
             updated_at = NOW()
         WHERE user_id = ?`,
        [isAdmin ? 1 : 0, isAuthorizedSignatory ? 1 : 0, userId]
      );
    }

    res.json({ message: 'Role assignment updated successfully.' });
  } catch (error) {
    console.error('Error updating role assignment:', error);
    res.status(500).json({ error: 'Failed to update role assignment.' });
  }
}

export async function listAuthorizedSignatories(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensureLettersAdmin(req, res);
    if (!auth) return;

    const rows: any[] = await executeQuery(
      `SELECT
         u.id,
         u.name,
         u.email,
         ls.signer_name,
         ls.designation,
         COALESCE(ls.signature_html, '') AS signature_html,
         CASE WHEN ls.id IS NULL THEN 0 ELSE 1 END AS has_signature,
         ls.updated_at AS signature_updated_at
       FROM users u
       INNER JOIN user_permissions up ON up.user_id = u.id
       LEFT JOIN letter_signatures ls ON ls.user_id = u.id
       WHERE COALESCE(up.is_authorized_signatory, FALSE) = TRUE
       ORDER BY u.name ASC`
    );

    res.json(rows);
  } catch (error) {
    console.error('Error loading signatories:', error);
    res.status(500).json({ error: 'Failed to load signatories.' });
  }
}

export async function listSignatureManagementUsers(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensureLettersAdmin(req, res);
    if (!auth) return;

    const rows: any[] = await executeQuery(
      `SELECT
         u.id,
         u.name,
         u.email,
         COALESCE(up.is_admin, FALSE) AS is_admin,
         COALESCE(up.is_authorized_signatory, FALSE) AS is_authorized_signatory,
         CASE WHEN ls.id IS NULL THEN 0 ELSE 1 END AS has_signature
       FROM users u
       INNER JOIN user_permissions up ON up.user_id = u.id
       LEFT JOIN letter_signatures ls ON ls.user_id = u.id
       WHERE COALESCE(up.can_view_letters, FALSE) = TRUE
       ORDER BY u.name ASC`
    );

    res.json(rows);
  } catch (error) {
    console.error('Error loading signature management users:', error);
    res.status(500).json({ error: 'Failed to load signature management users.' });
  }
}

export async function getSignatorySignature(req: AuthenticatedRequest, res: Response) {
  try {
    if (!req.user?.id) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const userId = parseInt(req.params.userId, 10);
    if (Number.isNaN(userId)) {
      return res.status(400).json({ error: 'Invalid user id.' });
    }

    // Check if user is admin or accessing their own signature
    const currentUserId = parseInt(req.user.id, 10);
    const permissionRows: any[] = await executeQuery(
      `SELECT COALESCE(up.is_admin, FALSE) AS is_admin FROM user_permissions up WHERE user_id = ? LIMIT 1`,
      [currentUserId]
    );
    const isAdmin = permissionRows[0]?.is_admin === 1 || permissionRows[0]?.is_admin === true;
    
    if (userId !== currentUserId && !isAdmin) {
      res.status(403).json({ error: 'You can only view your own signature.' });
      return;
    }

    const rows: any[] = await executeQuery(
      `SELECT
         u.id,
         u.name,
         u.email,
         COALESCE(ls.signer_name, u.name) AS signer_name,
         COALESCE(ls.designation, '') AS designation,
         COALESCE(ls.details_text, '') AS details_text,
         COALESCE(ls.signature_html, '') AS signature_html,
         ls.updated_at
       FROM users u
       LEFT JOIN letter_signatures ls ON ls.user_id = u.id
       WHERE u.id = ?`,
      [userId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    res.json(rows[0]);
  } catch (error) {
    console.error('Error loading signatory signature:', error);
    res.status(500).json({ error: 'Failed to load signature.' });
  }
}

export async function saveSignatorySignature(req: AuthenticatedRequest, res: Response) {
  try {
    if (!req.user?.id) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const userId = parseInt(req.params.userId, 10);
    if (Number.isNaN(userId)) {
      return res.status(400).json({ error: 'Invalid user id.' });
    }

    // Check if user is admin or saving their own signature
    const currentUserId = parseInt(req.user.id, 10);
    const permissionRows: any[] = await executeQuery(
      `SELECT COALESCE(up.is_admin, FALSE) AS is_admin FROM user_permissions up WHERE user_id = ? LIMIT 1`,
      [currentUserId]
    );
    const isAdmin = permissionRows[0]?.is_admin === 1 || permissionRows[0]?.is_admin === true;
    
    if (userId !== currentUserId && !isAdmin) {
      res.status(403).json({ error: 'You can only save your own signature.' });
      return;
    }

    const signerName = String(req.body?.signer_name || '').trim();
    const designation = String(req.body?.designation || '').trim();
    const detailsText = String(req.body?.details_text || '').trim();
    const signatureHtml = sanitizeSignatureHtml(String(req.body?.signature_html ?? ''));

    await executeQuery(
      `INSERT INTO letter_signatures (user_id, signer_name, designation, details_text, signature_html, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         signer_name = VALUES(signer_name),
         designation = VALUES(designation),
         details_text = VALUES(details_text),
         signature_html = VALUES(signature_html),
         updated_by = VALUES(updated_by),
         updated_at = NOW()`,
      [userId, signerName, designation, detailsText, signatureHtml, currentUserId, currentUserId]
    );

    await executeQuery(
      `INSERT INTO user_permissions (user_id, can_view_letters, is_authorized_signatory)
       VALUES (?, 1, 1)
       ON DUPLICATE KEY UPDATE
         can_view_letters = 1,
         is_authorized_signatory = 1`,
      [userId]
    );

    res.json({ message: 'Signature saved successfully.' });
  } catch (error) {
    console.error('Error saving signatory signature:', error);
    res.status(500).json({ error: 'Failed to save signature.' });
  }
}

export async function deleteSignatorySignature(req: AuthenticatedRequest, res: Response) {
  try {
    if (!req.user?.id) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const userId = parseInt(req.params.userId, 10);
    if (Number.isNaN(userId)) {
      return res.status(400).json({ error: 'Invalid user id.' });
    }

    // Check if user is admin or deleting their own signature
    const currentUserId = parseInt(req.user.id, 10);
    const permissionRows: any[] = await executeQuery(
      `SELECT COALESCE(up.is_admin, FALSE) AS is_admin FROM user_permissions up WHERE user_id = ? LIMIT 1`,
      [currentUserId]
    );
    const isAdmin = permissionRows[0]?.is_admin === 1 || permissionRows[0]?.is_admin === true;
    
    if (userId !== currentUserId && !isAdmin) {
      res.status(403).json({ error: 'You can only delete your own signature.' });
      return;
    }

    await executeQuery('DELETE FROM letter_signatures WHERE user_id = ?', [userId]);

    res.json({ message: 'Signature deleted successfully.' });
  } catch (error) {
    console.error('Error deleting signatory signature:', error);
    res.status(500).json({ error: 'Failed to delete signature.' });
  }
}

export async function verifyQRToken(req: AuthenticatedRequest, res: Response) {
  try {
    await ensureLetterQrColumns();
    const { token } = req.params;
    if (!token || typeof token !== 'string') {
      return res.status(400).json({ error: 'Invalid QR token.' });
    }

    // Find letter by QR token
    const letters: any[] = await executeQuery(
      `SELECT id, serial_number, letter_number, subject, letter_date, status, 
              department, approved_signature_html, approved_by, approved_at,
              body_html, letterhead_html, footer_html, qr_code_data, qr_code_token,
              created_by, updated_by, created_at, updated_at
       FROM letters
       WHERE qr_code_token = ? AND status = 'approved'`,
      [token]
    );

    if (!letters || letters.length === 0) {
      return res.status(404).json({ error: 'Invalid or expired QR code.' });
    }

    const letter = letters[0];

    // Log QR scan access
    try {
      await executeQuery(
        `INSERT INTO letter_access_logs (letter_id, user_id, access_type, ip_address, user_agent)
         VALUES (?, ?, 'qr_scan', ?, ?)`,
        [letter.id, req.user?.id || null, req.ip || 'unknown', req.get('user-agent') || 'unknown']
      );
    } catch (logError) {
      console.warn('Warning: Could not log QR access:', logError);
    }

    // Return letter details for display
    res.json({
      success: true,
      letter: {
        ...normalizeLegacyBranding(letter),
        letterhead_html: DEFAULT_LETTERHEAD_HTML,
        footer_html: DEFAULT_FOOTER_HTML,
      },
    });
  } catch (error) {
    console.error('Error verifying QR token:', error);
    res.status(500).json({ error: 'Failed to verify QR token.' });
  }
}

export async function getLetterAuditLogs(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensurePermission(req, res, 'view');
    if (!auth) return;

    const letterId = parseInt(req.params.id, 10);
    if (Number.isNaN(letterId)) {
      return res.status(400).json({ error: 'Invalid letter id.' });
    }

    const letter = await getLetterById(letterId);
    if (!letter) {
      return res.status(404).json({ error: 'Letter not found.' });
    }

    // Check access: creator, assigned signatory, or admin can see logs
    const canAccess = canUserAccessLetter(auth, letter);

    if (!canAccess) {
      return res.status(403).json({ error: 'You do not have access to this letter.' });
    }

    // Return all logs, but only the LATEST autosave entry
    const allLogs: any[] = await executeQuery(
      `SELECT l.id, l.action, l.details, l.created_at, u.name AS user_name, u.email AS user_email
       FROM letter_audit_logs l
       LEFT JOIN users u ON u.id = l.user_id
       WHERE l.letter_id = ?
       ORDER BY l.created_at ASC`,
      [letterId]
    );

    // Deduplicate autosave: only keep the latest one
    let latestAutosaveId: number | null = null;
    for (const log of allLogs) {
      if (log.action === 'autosave') latestAutosaveId = log.id;
    }

    const filtered = allLogs.filter(
      (log) => log.action !== 'autosave' || log.id === latestAutosaveId
    );

    // Reverse to show newest first
    filtered.reverse();

    res.json({ logs: filtered });
  } catch (error) {
    console.error('Error fetching letter audit logs:', error);
    res.status(500).json({ error: 'Failed to fetch letter logs.' });
  }
}

export async function getLetterAccessLogs(req: AuthenticatedRequest, res: Response) {
  try {
    const auth = await ensureLettersAdmin(req, res);
    if (!auth) return;

    const letterId = parseInt(req.params.letterId, 10);
    if (Number.isNaN(letterId)) {
      return res.status(400).json({ error: 'Invalid letter id.' });
    }

    // Verify letter exists and user can view it
    const letters: any[] = await executeQuery(
      'SELECT id FROM letters WHERE id = ?',
      [letterId]
    );

    if (!letters || letters.length === 0) {
      return res.status(404).json({ error: 'Letter not found.' });
    }

    // Get access logs
    const logs: any[] = await executeQuery(
      `SELECT id, letter_id, user_id, access_type, ip_address, user_agent, accessed_at
       FROM letter_access_logs
       WHERE letter_id = ?
       ORDER BY accessed_at DESC
       LIMIT 100`,
      [letterId]
    );

    // Fetch user details for each log
    const enrichedLogs = await Promise.all(
      logs.map(async (log) => {
        let userName = 'Anonymous';
        if (log.user_id) {
          try {
            const users: any[] = await executeQuery(
              'SELECT name FROM users WHERE id = ?',
              [log.user_id]
            );
            userName = users[0]?.name || 'Unknown User';
          } catch (err) {
            // Keep default
          }
        }
        return { ...log, user_name: userName };
      })
    );

    res.json({
      letter_id: letterId,
      total_accesses: enrichedLogs.length,
      logs: enrichedLogs,
    });
  } catch (error) {
    console.error('Error fetching access logs:', error);
    res.status(500).json({ error: 'Failed to fetch access logs.' });
  }
}