-- Migration: Add file_name column to letters table
-- Date: 2026-04-22
-- Purpose: Allow users to assign custom file names to letters

ALTER TABLE letters ADD COLUMN file_name VARCHAR(255) NULL AFTER subject;

-- Create index for faster searches
CREATE INDEX idx_file_name ON letters(file_name);

-- Add comment
ALTER TABLE letters MODIFY COLUMN file_name VARCHAR(255) COMMENT 'Custom file name given by user for the letter';
