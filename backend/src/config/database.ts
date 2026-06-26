import mysql from 'mysql2/promise';
import { Pool, PoolConnection } from 'mysql2/promise';

let pool: Pool;

export async function initializeDatabase() {
  try {
    pool = mysql.createPool({
      host: process.env.DB_HOST || 'localhost',
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || 'password',
      database: process.env.DB_NAME || 'easyreminder',
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
    });

    // Test connection
    const connection = await pool.getConnection();
    console.log('✓ Database connected successfully');

    // Core user tables
    await connection.query(`
      CREATE TABLE IF NOT EXISTS users (
        id INT PRIMARY KEY AUTO_INCREMENT,
        azure_oid VARCHAR(255) UNIQUE NOT NULL,
        email VARCHAR(255) UNIQUE NOT NULL,
        name VARCHAR(255) NOT NULL,
        password_hash VARCHAR(255),
        last_login TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_email (email),
        INDEX idx_azure_oid (azure_oid)
      ) ENGINE=InnoDB;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS user_permissions (
        id INT PRIMARY KEY AUTO_INCREMENT,
        user_id INT UNIQUE NOT NULL,
        can_create_products BOOLEAN DEFAULT FALSE,
        can_view_products BOOLEAN DEFAULT FALSE,
        can_delete_products BOOLEAN DEFAULT FALSE,
        can_create_tasks BOOLEAN DEFAULT FALSE,
        can_view_tasks BOOLEAN DEFAULT FALSE,
        can_delete_tasks BOOLEAN DEFAULT FALSE,
        can_create_emd BOOLEAN DEFAULT FALSE,
        can_view_emd BOOLEAN DEFAULT FALSE,
        can_delete_emd BOOLEAN DEFAULT FALSE,
        can_create_insurance BOOLEAN DEFAULT FALSE,
        can_view_insurance BOOLEAN DEFAULT FALSE,
        can_delete_insurance BOOLEAN DEFAULT FALSE,
        can_view_hr_recruitment BOOLEAN DEFAULT FALSE,
        can_create_hr_recruitment BOOLEAN DEFAULT FALSE,
        can_delete_hr_recruitment BOOLEAN DEFAULT FALSE,
        can_create_letters BOOLEAN DEFAULT FALSE,
        can_view_letters BOOLEAN DEFAULT FALSE,
        can_delete_letters BOOLEAN DEFAULT FALSE,
        can_view_cost_sheet BOOLEAN DEFAULT FALSE,
        is_admin BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_user_id (user_id)
      ) ENGINE=InnoDB;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS revoked_tokens (
        id BIGINT PRIMARY KEY AUTO_INCREMENT,
        jti VARCHAR(64) NOT NULL UNIQUE,
        user_id INT NULL,
        revoked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        expires_at DATETIME NOT NULL,
        reason VARCHAR(64) DEFAULT 'logout',
        INDEX idx_revoked_tokens_expires (expires_at),
        INDEX idx_revoked_tokens_user (user_id)
      ) ENGINE=InnoDB;
    `);

    // Add password_hash column to users if not exists
    try {
      await connection.query(`
        ALTER TABLE users
        ADD COLUMN password_hash VARCHAR(255) NULL;
      `);
    } catch (err: any) {
      if (err.code !== 'ER_DUP_FIELDNAME') {
        console.warn('Warning: Could not add password_hash column to users:', err.message);
      }
    }

    // Add missing permission columns if they are not present
    try {
      await connection.query(`
        ALTER TABLE user_permissions
        ADD COLUMN can_view_emd BOOLEAN DEFAULT FALSE;
      `);
    } catch (err: any) {
      if (err.code !== 'ER_DUP_FIELDNAME') {
        console.warn('Warning: Could not add can_view_emd column to user_permissions:', err.message);
      }
    }

    try {
      await connection.query(`
        ALTER TABLE user_permissions
        ADD COLUMN can_view_insurance BOOLEAN DEFAULT FALSE;
      `);
    } catch (err: any) {
      if (err.code !== 'ER_DUP_FIELDNAME') {
        console.warn('Warning: Could not add can_view_insurance column to user_permissions:', err.message);
      }
    }

    const addColumn = async (column: string) => {
      try {
        await connection.query(`ALTER TABLE user_permissions ADD COLUMN ${column}`);
      } catch (err: any) {
        if (err.code !== 'ER_DUP_FIELDNAME') {
          console.warn(`Warning: Could not add ${column} to user_permissions:`, err.message);
        }
      }
    };

    await addColumn('can_create_products BOOLEAN DEFAULT FALSE');
    await addColumn('can_delete_products BOOLEAN DEFAULT FALSE');
    await addColumn('can_create_tasks BOOLEAN DEFAULT FALSE');
    await addColumn('can_delete_tasks BOOLEAN DEFAULT FALSE');
    await addColumn('can_create_emd BOOLEAN DEFAULT FALSE');
    await addColumn('can_delete_emd BOOLEAN DEFAULT FALSE');
    await addColumn('can_create_insurance BOOLEAN DEFAULT FALSE');
    await addColumn('can_delete_insurance BOOLEAN DEFAULT FALSE');
    await addColumn('can_view_sepl BOOLEAN DEFAULT FALSE');
    await addColumn('can_create_sepl BOOLEAN DEFAULT FALSE');
    await addColumn('can_delete_sepl BOOLEAN DEFAULT FALSE');
    await addColumn('can_view_billing_portal BOOLEAN DEFAULT FALSE');
    await addColumn('can_create_billing_portal BOOLEAN DEFAULT FALSE');
    await addColumn('can_delete_billing_portal BOOLEAN DEFAULT FALSE');
    await addColumn('can_view_hr_recruitment BOOLEAN DEFAULT FALSE');
    await addColumn('can_create_hr_recruitment BOOLEAN DEFAULT FALSE');
    await addColumn('can_delete_hr_recruitment BOOLEAN DEFAULT FALSE');
    await addColumn('can_create_letters BOOLEAN DEFAULT FALSE');
    await addColumn('can_view_letters BOOLEAN DEFAULT FALSE');
    await addColumn('can_delete_letters BOOLEAN DEFAULT FALSE');
    await addColumn('can_view_cost_sheet BOOLEAN DEFAULT FALSE');
    await addColumn('is_authorized_signatory BOOLEAN DEFAULT FALSE');

    await connection.query(`
      CREATE TABLE IF NOT EXISTS letters (
        id INT PRIMARY KEY AUTO_INCREMENT,
        serial_number INT NULL,
        letter_number VARCHAR(100) NULL UNIQUE,
        subject VARCHAR(255) NOT NULL DEFAULT 'Untitled Letter',
        letter_date DATE NOT NULL,
        status ENUM('draft', 'pending_approval', 'approved', 'rejected') DEFAULT 'draft',
        department VARCHAR(100) NULL,
        assigned_signatory_user_id INT NULL,
        approved_signature_html LONGTEXT NULL,
        approved_by INT NULL,
        approved_at TIMESTAMP NULL,
        rejected_at TIMESTAMP NULL,
        mapped_pdf_path TEXT NULL,
        mapped_pdf_name VARCHAR(255) NULL,
        mapped_pdf_mime VARCHAR(120) NULL,
        mapped_pdf_size BIGINT NULL,
        mapped_pdf_uploaded_at TIMESTAMP NULL,
        mapped_pdf_uploaded_by INT NULL,
        letter_blob_path TEXT NULL,
        letter_blob_name VARCHAR(255) NULL,
        letter_blob_mime VARCHAR(120) NULL,
        letter_blob_size BIGINT NULL,
        letter_blob_uploaded_at TIMESTAMP NULL,
        letter_blob_uploaded_by INT NULL,
        body_html LONGTEXT,
        letterhead_html LONGTEXT,
        footer_html LONGTEXT,
        created_by INT NOT NULL,
        updated_by INT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        last_saved_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (assigned_signatory_user_id) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (mapped_pdf_uploaded_by) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (letter_blob_uploaded_by) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT,
        FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE RESTRICT,
        INDEX idx_letters_date (letter_date),
        INDEX idx_letters_status (status),
        INDEX idx_letters_assigned_signatory (assigned_signatory_user_id),
        INDEX idx_letters_created_by (created_by),
        INDEX idx_letters_updated_at (updated_at)
      ) ENGINE=InnoDB;
    `);

    try {
      await connection.query(`ALTER TABLE letters MODIFY COLUMN status ENUM('draft', 'final', 'pending_approval', 'approved', 'rejected') DEFAULT 'draft'`);
      await connection.query(`UPDATE letters SET status = 'approved' WHERE status = 'final'`);
      await connection.query(`ALTER TABLE letters MODIFY COLUMN status ENUM('draft', 'pending_approval', 'approved', 'rejected') DEFAULT 'draft'`);
    } catch (err: any) {
      console.warn('Warning: Could not expand letters.status enum:', err.message);
    }

    const addLettersColumn = async (column: string) => {
      try {
        await connection.query(`ALTER TABLE letters ADD COLUMN ${column}`);
        console.log(`✓ Added column to letters: ${column.split(' ')[0]}`);
      } catch (err: any) {
        if (err.code !== 'ER_DUP_FIELDNAME') {
          console.warn(`Warning: Could not add ${column} to letters:`, err.message);
        } else {
          console.log(`ℹ Column already exists: ${column.split(' ')[0]}`);
        }
      }
    };

    await addLettersColumn('department VARCHAR(100) NULL');
    await addLettersColumn('assigned_signatory_user_id INT NULL');
    await addLettersColumn('approved_signature_html LONGTEXT NULL');
    await addLettersColumn('approved_by INT NULL');
    await addLettersColumn('approved_at TIMESTAMP NULL');
    await addLettersColumn('rejected_at TIMESTAMP NULL');
    await addLettersColumn('mapped_pdf_path TEXT NULL');
    await addLettersColumn('mapped_pdf_name VARCHAR(255) NULL');
    await addLettersColumn('mapped_pdf_mime VARCHAR(120) NULL');
    await addLettersColumn('mapped_pdf_size BIGINT NULL');
    await addLettersColumn('mapped_pdf_uploaded_at TIMESTAMP NULL');
    await addLettersColumn('mapped_pdf_uploaded_by INT NULL');
    await addLettersColumn('letter_blob_path TEXT NULL');
    await addLettersColumn('letter_blob_name VARCHAR(255) NULL');
    await addLettersColumn('letter_blob_mime VARCHAR(120) NULL');
    await addLettersColumn('letter_blob_size BIGINT NULL');
    await addLettersColumn('letter_blob_uploaded_at TIMESTAMP NULL');
    await addLettersColumn('letter_blob_uploaded_by INT NULL');
    await addLettersColumn('qr_code_data LONGTEXT NULL');
    await addLettersColumn('qr_code_token VARCHAR(255) NULL UNIQUE');
    await addLettersColumn('tags TEXT NULL');

    try {
      await connection.query('ALTER TABLE letters ADD CONSTRAINT fk_letters_assigned_signatory FOREIGN KEY (assigned_signatory_user_id) REFERENCES users(id) ON DELETE SET NULL');
    } catch (err: any) {
      if (!['ER_DUP_KEYNAME', 'ER_CANT_CREATE_TABLE', 'ER_FK_DUP_NAME'].includes(err.code)) {
        console.warn('Warning: Could not add assigned signatory foreign key:', err.message);
      }
    }

    try {
      await connection.query('ALTER TABLE letters ADD CONSTRAINT fk_letters_approved_by FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL');
    } catch (err: any) {
      if (!['ER_DUP_KEYNAME', 'ER_CANT_CREATE_TABLE', 'ER_FK_DUP_NAME'].includes(err.code)) {
        console.warn('Warning: Could not add approved_by foreign key:', err.message);
      }
    }

    try {
      await connection.query('ALTER TABLE letters ADD CONSTRAINT fk_letters_mapped_pdf_uploaded_by FOREIGN KEY (mapped_pdf_uploaded_by) REFERENCES users(id) ON DELETE SET NULL');
    } catch (err: any) {
      if (!['ER_DUP_KEYNAME', 'ER_CANT_CREATE_TABLE', 'ER_FK_DUP_NAME'].includes(err.code)) {
        console.warn('Warning: Could not add mapped_pdf_uploaded_by foreign key:', err.message);
      }
    }

    try {
      await connection.query('ALTER TABLE letters ADD CONSTRAINT fk_letters_letter_blob_uploaded_by FOREIGN KEY (letter_blob_uploaded_by) REFERENCES users(id) ON DELETE SET NULL');
    } catch (err: any) {
      if (!['ER_DUP_KEYNAME', 'ER_CANT_CREATE_TABLE', 'ER_FK_DUP_NAME'].includes(err.code)) {
        console.warn('Warning: Could not add letter_blob_uploaded_by foreign key:', err.message);
      }
    }

    try {
      await connection.query(`ALTER TABLE letters MODIFY COLUMN serial_number INT NULL`);
    } catch (err: any) {
      console.warn('Warning: Could not modify letters.serial_number:', err.message);
    }

    try {
      // NOTE: Do NOT include UNIQUE here. `MODIFY COLUMN ... UNIQUE` makes MySQL
      // create a brand-new auto-named unique index (letter_number_2, _3, ...) on
      // every startup, which eventually exhausts the 64-index-per-table limit and
      // breaks approvals ("Too many keys specified; max 64 keys allowed").
      // Uniqueness is already enforced by the original `letter_number` unique index
      // created at table creation time. This statement only relaxes nullability.
      await connection.query(`ALTER TABLE letters MODIFY COLUMN letter_number VARCHAR(100) NULL`);
    } catch (err: any) {
      console.warn('Warning: Could not relax letters.letter_number nullability:', err.message);
    }

    await connection.query(`
      CREATE TABLE IF NOT EXISTS letter_audit_logs (
        id INT PRIMARY KEY AUTO_INCREMENT,
        letter_id INT NOT NULL,
        user_id INT NULL,
        action VARCHAR(50) NOT NULL,
        details TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (letter_id) REFERENCES letters(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
        INDEX idx_letter_audit_letter (letter_id),
        INDEX idx_letter_audit_user (user_id),
        INDEX idx_letter_audit_created (created_at)
      ) ENGINE=InnoDB;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS letter_signatures (
        id INT PRIMARY KEY AUTO_INCREMENT,
        user_id INT NOT NULL UNIQUE,
        signer_name VARCHAR(255) NULL,
        designation VARCHAR(255) NULL,
        details_text TEXT NULL,
        signature_html LONGTEXT NULL,
        created_by INT NULL,
        updated_by INT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL,
        INDEX idx_letter_signatures_user (user_id)
      ) ENGINE=InnoDB;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS letter_access_logs (
        id INT PRIMARY KEY AUTO_INCREMENT,
        letter_id INT NOT NULL,
        user_id INT NULL,
        access_type ENUM('qr_scan', 'direct_view', 'admin_view') DEFAULT 'direct_view',
        ip_address VARCHAR(45) NULL,
        user_agent TEXT NULL,
        accessed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (letter_id) REFERENCES letters(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
        INDEX idx_letter_access_logs_letter (letter_id),
        INDEX idx_letter_access_logs_user (user_id),
        INDEX idx_letter_access_logs_accessed (accessed_at)
      ) ENGINE=InnoDB;
    `);

    // Ensure new tables exist (idempotent)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS tasks (
        id INT PRIMARY KEY AUTO_INCREMENT,
        user_id INT NOT NULL,
        title VARCHAR(255) NOT NULL,
        description TEXT,
        due_at DATETIME NOT NULL,
        notify BOOLEAN DEFAULT TRUE,
        frequency ENUM('once','hourly','daily','weekly','monthly') DEFAULT 'once',
        status ENUM('pending','done') DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_user_due (user_id, due_at)
      ) ENGINE=InnoDB;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS task_notification_emails (
        id INT PRIMARY KEY AUTO_INCREMENT,
        task_id INT NOT NULL,
        email VARCHAR(255) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
        UNIQUE KEY uniq_task_email (task_id, email)
      ) ENGINE=InnoDB;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS task_notifications (
        id INT PRIMARY KEY AUTO_INCREMENT,
        task_id INT NOT NULL,
        user_id INT NOT NULL,
        portal VARCHAR(50) DEFAULT 'tasks',
        status ENUM('scheduled','sent','pending','failed') DEFAULT 'scheduled',
        frequency ENUM('once','hourly','daily','weekly','monthly') DEFAULT 'once',
        scheduled_for DATETIME,
        is_read BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_user (user_id),
        INDEX idx_task (task_id),
        INDEX idx_portal (portal)
      ) ENGINE=InnoDB;
    `);

    // Add portal column if it doesn't exist (migration)
    try {
      await connection.query(`
        ALTER TABLE task_notifications 
        ADD COLUMN portal VARCHAR(50) DEFAULT 'tasks';
      `);
    } catch (err: any) {
      if (err.code !== 'ER_DUP_FIELDNAME') {
        console.warn('Warning: Could not add portal column to task_notifications:', err.message);
      }
    }

    await connection.query(`
      CREATE TABLE IF NOT EXISTS task_history (
        id INT PRIMARY KEY AUTO_INCREMENT,
        task_id INT NOT NULL,
        user_id INT,
        action VARCHAR(50) NOT NULL,
        changed_fields JSON,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
        INDEX idx_task (task_id),
        INDEX idx_created_at (created_at)
      ) ENGINE=InnoDB;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS products (
        id INT PRIMARY KEY AUTO_INCREMENT,
        user_id INT NOT NULL,
        name VARCHAR(255) NOT NULL,
        vendor VARCHAR(255),
        purchase_date DATE,
        expiry_date DATE,
        price DECIMAL(10, 2),
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_user (user_id),
        INDEX idx_expiry (expiry_date)
      ) ENGINE=InnoDB;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS notification_emails (
        id INT PRIMARY KEY AUTO_INCREMENT,
        product_id INT NOT NULL,
        email VARCHAR(255) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
        UNIQUE KEY uniq_product_email (product_id, email)
      ) ENGINE=InnoDB;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS product_notifications (
        id INT PRIMARY KEY AUTO_INCREMENT,
        product_id INT NOT NULL,
        user_id INT NOT NULL,
        portal VARCHAR(50) DEFAULT 'products',
        is_read BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_user (user_id),
        INDEX idx_product (product_id),
        INDEX idx_portal (portal)
      ) ENGINE=InnoDB;
    `);

    // Add portal column if it doesn't exist (migration)
    try {
      await connection.query(`
        ALTER TABLE product_notifications 
        ADD COLUMN portal VARCHAR(50) DEFAULT 'products';
      `);
    } catch (err: any) {
      if (err.code !== 'ER_DUP_FIELDNAME') {
        console.warn('Warning: Could not add portal column to product_notifications:', err.message);
      }
    }

    await connection.query(`
      CREATE TABLE IF NOT EXISTS product_history (
        id INT PRIMARY KEY AUTO_INCREMENT,
        product_id INT NOT NULL,
        user_id INT,
        action VARCHAR(50) NOT NULL,
        changed_fields JSON,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
        INDEX idx_product (product_id),
        INDEX idx_created_at (created_at)
      ) ENGINE=InnoDB;
    `);

    // EMD audit trail table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS emd_audit (
        id INT PRIMARY KEY AUTO_INCREMENT,
        emd_id INT NOT NULL,
        user_id INT,
        user_email VARCHAR(255),
        user_name VARCHAR(255),
        action VARCHAR(50) NOT NULL,
        field_name VARCHAR(100),
        old_value TEXT,
        new_value TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
        INDEX idx_emd (emd_id),
        INDEX idx_user (user_id),
        INDEX idx_created_at (created_at)
      ) ENGINE=InnoDB;
    `);

    // ePBG audit trail table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS epbg_audit (
        id INT PRIMARY KEY AUTO_INCREMENT,
        epbg_id INT NOT NULL,
        user_id INT,
        user_email VARCHAR(255),
        user_name VARCHAR(255),
        action VARCHAR(50) NOT NULL,
        field_name VARCHAR(100),
        old_value TEXT,
        new_value TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
        INDEX idx_epbg (epbg_id),
        INDEX idx_user (user_id),
        INDEX idx_created_at (created_at)
      ) ENGINE=InnoDB;
    `);

    // Portal-specific notification tables
    
    // EMD Portal Notifications
    await connection.query(`
      CREATE TABLE IF NOT EXISTS emd_notifications (
        id INT PRIMARY KEY AUTO_INCREMENT,
        emd_id INT NOT NULL,
        user_id INT NOT NULL,
        title VARCHAR(255) NOT NULL,
        message TEXT,
        notification_type ENUM('status_change','reminder','update') DEFAULT 'update',
        is_read BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (emd_id) REFERENCES emd(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_user (user_id),
        INDEX idx_emd (emd_id),
        INDEX idx_created_at (created_at)
      ) ENGINE=InnoDB;
    `);

    // ePBG Portal Notifications
    await connection.query(`
      CREATE TABLE IF NOT EXISTS epbg_notifications (
        id INT PRIMARY KEY AUTO_INCREMENT,
        epbg_id INT NOT NULL,
        user_id INT NOT NULL,
        title VARCHAR(255) NOT NULL,
        message TEXT,
        notification_type ENUM('status_change','reminder','update') DEFAULT 'update',
        is_read BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (epbg_id) REFERENCES epbg(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_user (user_id),
        INDEX idx_epbg (epbg_id),
        INDEX idx_created_at (created_at)
      ) ENGINE=InnoDB;
    `);

    // SEPL Funnel Notifications
    await connection.query(`
      CREATE TABLE IF NOT EXISTS sepl_notifications (
        id INT PRIMARY KEY AUTO_INCREMENT,
        opportunity_id INT NOT NULL,
        user_id INT NOT NULL,
        title VARCHAR(255) NOT NULL,
        message TEXT,
        notification_type ENUM('status_change','owner_assigned','stage_moved','archived') DEFAULT 'status_change',
        is_read BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (opportunity_id) REFERENCES sepl_opportunities(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_user (user_id),
        INDEX idx_opportunity (opportunity_id),
        INDEX idx_created_at (created_at)
      ) ENGINE=InnoDB;
    `);

    // Insurance Portal Notifications
    await connection.query(`
      CREATE TABLE IF NOT EXISTS insurance_notifications (
        id INT PRIMARY KEY AUTO_INCREMENT,
        claim_id INT,
        policy_id INT,
        user_id INT NOT NULL,
        title VARCHAR(255) NOT NULL,
        message TEXT,
        notification_type ENUM('claim_update','policy_update','reminder') DEFAULT 'claim_update',
        is_read BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_user (user_id),
        INDEX idx_created_at (created_at)
      ) ENGINE=InnoDB;
    `);

    // HR Applicants
    await connection.query(`
      CREATE TABLE IF NOT EXISTS hr_applicants (
        id INT PRIMARY KEY AUTO_INCREMENT,
        user_id INT NOT NULL,
        name VARCHAR(255) NOT NULL,
        phone VARCHAR(20) NOT NULL,
        email VARCHAR(255) NOT NULL,
        position_applied VARCHAR(255) NOT NULL,
        stage ENUM('new_applicant','shortlisted_interview','telephonic','interview','shortlisted','hold','rejected') DEFAULT 'new_applicant',
        remark TEXT,
        interview_date DATE,
        interview_time VARCHAR(20),
        interview_status ENUM('scheduled','not_appeared','postponed') NULL,
        revised_interview_date DATE,
        cv_original_name VARCHAR(255) NOT NULL,
        cv_mime_type VARCHAR(150) NOT NULL,
        cv_stored_path VARCHAR(500) NOT NULL,
        cv_original_size INT NOT NULL,
        cv_compressed_size INT NOT NULL,
        source ENUM('internal','external') NULL,
        source_detail VARCHAR(500) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_hr_app_stage (stage),
        INDEX idx_hr_app_created (created_at),
        INDEX idx_hr_app_email (email),
        INDEX idx_hr_app_phone (phone)
      ) ENGINE=InnoDB;
    `);

    // HR Organisation Positions
    await connection.query(`
      CREATE TABLE IF NOT EXISTS hr_positions (
        id INT PRIMARY KEY AUTO_INCREMENT,
        title VARCHAR(255) NOT NULL,
        department VARCHAR(255) NOT NULL,
        location VARCHAR(255) NOT NULL,
        openings INT NOT NULL DEFAULT 1,
        jd_original_name VARCHAR(255) NULL,
        jd_mime_type VARCHAR(150) NULL,
        jd_stored_path VARCHAR(500) NULL,
        jd_original_size INT NULL,
        jd_compressed_size INT NULL,
        created_by INT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_hr_pos_created (created_at)
      ) ENGINE=InnoDB;
    `);

    // HR Applicant Activity (logs + remarks)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS hr_applicant_activity (
        id INT PRIMARY KEY AUTO_INCREMENT,
        applicant_id INT NOT NULL,
        user_id INT NOT NULL,
        activity_type ENUM('log','remark') NOT NULL DEFAULT 'log',
        message TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (applicant_id) REFERENCES hr_applicants(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_hr_app_activity_applicant (applicant_id),
        INDEX idx_hr_app_activity_type (activity_type),
        INDEX idx_hr_app_activity_created (created_at)
      ) ENGINE=InnoDB;
    `);

    const addHrApplicantColumn = async (column: string) => {
      try {
        await connection.query(`ALTER TABLE hr_applicants ADD COLUMN ${column}`);
      } catch (err: any) {
        if (err.code !== 'ER_DUP_FIELDNAME') {
          console.warn(`Warning: Could not add ${column} to hr_applicants:`, err.message);
        }
      }
    };

    await addHrApplicantColumn("interview_status ENUM('scheduled','not_appeared','postponed') NULL");
    await addHrApplicantColumn('revised_interview_date DATE NULL');
    await addHrApplicantColumn('cv_original_size INT NOT NULL DEFAULT 0');
    await addHrApplicantColumn('cv_compressed_size INT NOT NULL DEFAULT 0');
    await addHrApplicantColumn("source ENUM('internal','external') NULL");
    await addHrApplicantColumn('source_detail VARCHAR(500) NULL');
    await addHrApplicantColumn('is_deleted TINYINT(1) NOT NULL DEFAULT 0');
    await addHrApplicantColumn('deleted_at DATETIME NULL');
    await addHrApplicantColumn('deleted_by INT NULL');

    const addHrPositionColumn = async (column: string) => {
      try {
        await connection.query(`ALTER TABLE hr_positions ADD COLUMN ${column}`);
      } catch (err: any) {
        if (err.code !== 'ER_DUP_FIELDNAME') {
          console.warn(`Warning: Could not add ${column} to hr_positions:`, err.message);
        }
      }
    };

    await addHrPositionColumn('jd_original_name VARCHAR(255) NULL');
    await addHrPositionColumn('jd_mime_type VARCHAR(150) NULL');
    await addHrPositionColumn('jd_stored_path VARCHAR(500) NULL');
    await addHrPositionColumn('jd_original_size INT NULL');
    await addHrPositionColumn('jd_compressed_size INT NULL');

    try {
      await connection.query(`
        ALTER TABLE hr_applicants
        MODIFY COLUMN stage ENUM(
          'new_applicant',
          'total',
          'shortlisted_interview',
          'telephonic',
          'interview',
          'shortlisted',
          'hold',
          'rejected'
        ) DEFAULT 'new_applicant';
      `);
    } catch (err: any) {
      console.warn('Warning: Could not expand hr_applicants.stage enum for migration:', err.message);
    }

    try {
      await connection.query(`
        UPDATE hr_applicants
        SET stage = 'new_applicant'
        WHERE stage = 'total';
      `);
    } catch (err: any) {
      console.warn('Warning: Could not migrate legacy hr_applicants.stage values:', err.message);
    }

    try {
      await connection.query(`
        ALTER TABLE hr_applicants
        MODIFY COLUMN stage ENUM(
          'new_applicant',
          'shortlisted_interview',
          'telephonic',
          'interview',
          'shortlisted',
          'hold',
          'rejected'
        ) DEFAULT 'new_applicant';
      `);
    } catch (err: any) {
      console.warn('Warning: Could not finalize hr_applicants.stage enum migration:', err.message);
    }

    connection.release();

    return pool;
  } catch (error) {
    console.error('✗ Database connection failed:', error);
    process.exit(1);
  }
}

export function getPool(): Pool {
  return pool;
}

export async function executeQuery<T>(query: string, values?: any[]): Promise<T> {
  const connection = await pool.getConnection();
  try {
    const [results] = await connection.execute(query, values);
    return results as T;
  } finally {
    connection.release();
  }
}
