ALTER TABLE `radio_errors` RENAME TO `site_logs`;--> statement-breakpoint
ALTER TABLE `site_logs` ADD `level` text DEFAULT 'error' NOT NULL;--> statement-breakpoint
ALTER TABLE `site_logs` ADD `count` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `site_logs` ADD `last_at` integer;--> statement-breakpoint
ALTER TABLE `site_logs` ADD `fingerprint` text;--> statement-breakpoint
ALTER TABLE `site_logs` ADD `user_id` text;--> statement-breakpoint
UPDATE `site_logs` SET `last_at` = `created_at`;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `site_logs_last_idx` ON `site_logs` (`last_at`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `site_logs_fp_idx` ON `site_logs` (`fingerprint`, `last_at`);
