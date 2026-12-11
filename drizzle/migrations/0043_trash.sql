ALTER TABLE `radio_songs` ADD `deleted_at` integer;--> statement-breakpoint
ALTER TABLE `radio_replays` ADD `deleted_at` integer;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `radio_songs_trash_idx` ON `radio_songs` (`deleted_at`) WHERE deleted_at IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `radio_replays_trash_idx` ON `radio_replays` (`deleted_at`) WHERE deleted_at IS NOT NULL;
