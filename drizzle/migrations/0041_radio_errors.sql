ALTER TABLE `radio_imports` ADD `failures` text;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `radio_errors` (
	`id` text PRIMARY KEY NOT NULL,
	`area` text NOT NULL,
	`message` text NOT NULL,
	`detail` text,
	`import_id` text,
	`created_at` integer NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `radio_errors_created_idx` ON `radio_errors` (`created_at`);
