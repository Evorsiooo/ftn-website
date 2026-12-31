import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, real, primaryKey, index, uniqueIndex } from "drizzle-orm/sqlite-core";

// 1. Users (Roblox OAuth & Password Authenticated)
export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  robloxId: text("roblox_id").unique(),
  robloxUsername: text("roblox_username").notNull(),
  displayName: text("display_name").notNull(),
  avatarUrl: text("avatar_url"),
  passwordHash: text("password_hash"),
  passwordSalt: text("password_salt"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
});

// 2. User Roles (RBAC)
export const userRoles = sqliteTable("user_roles", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: text("role", {
    enum: [
      "site_admin",
      "manager",
      "broadcast_division",
      "digital_publishing",
      "commercial_division",
      "graphic_design",
      "sports_division",
    ],
  }).notNull(),
  assignedBy: text("assigned_by").references(() => users.id),
  assignedAt: integer("assigned_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
}, (t) => [index("user_roles_user_idx").on(t.userId)]);

// 3. Articles (Digital Publishing Division)
export const articles = sqliteTable("articles", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  summary: text("summary").notNull(),
  content: text("content").notNull(),
  coverImageUrl: text("cover_image_url"),
  category: text("category", {
    enum: ["news", "politics", "business", "technology", "entertainment", "opinion"],
  }).notNull().default("news"),
  status: text("status", {
    enum: ["draft", "published", "archived"],
  }).notNull().default("draft"),
  opinionRole: text("opinion_role"),
  opinionQuote: text("opinion_quote"),
  authorId: text("author_id").notNull().references(() => users.id),
  publishedAt: integer("published_at", { mode: "timestamp" }),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
}, (t) => [index("articles_status_published_idx").on(t.status, t.publishedAt)]);

// 3b. Article Revisions / Version History
export const articleRevisions = sqliteTable("article_revisions", {
  id: text("id").primaryKey(),
  articleId: text("article_id").notNull().references(() => articles.id, { onDelete: "cascade" }),
  versionNumber: integer("version_number").notNull(),
  revertedFromVersion: integer("reverted_from_version"),
  title: text("title").notNull(),
  summary: text("summary").notNull(),
  content: text("content").notNull(),
  coverImageUrl: text("cover_image_url"),
  category: text("category", {
    enum: ["news", "politics", "business", "technology", "entertainment", "opinion"],
  }).notNull().default("news"),
  status: text("status", {
    enum: ["draft", "published", "archived"],
  }).notNull().default("draft"),
  opinionRole: text("opinion_role"),
  opinionQuote: text("opinion_quote"),
  editedBy: text("edited_by").references(() => users.id),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
});

// 4. Comments (Article discussions)
export const comments = sqliteTable("comments", {
  id: text("id").primaryKey(),
  articleId: text("article_id").notNull().references(() => articles.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  status: text("status", {
    enum: ["visible", "hidden", "flagged"],
  }).notNull().default("visible"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
}, (t) => [index("comments_article_idx").on(t.articleId, t.createdAt)]);

// 5. OTT Videos & Streams (FTN+ YouTube Data Ingestion)
export const videos = sqliteTable("videos", {
  id: text("id").primaryKey(),
  youtubeId: text("youtube_id").notNull().unique(),
  channelId: text("channel_id").notNull(),
  channelTitle: text("channel_title").notNull(),
  channelHandle: text("channel_handle"),
  channelLogoUrl: text("channel_logo_url"),
  title: text("title").notNull(),
  description: text("description"),
  thumbnailUrl: text("thumbnail_url").notNull(),
  publishedAt: integer("published_at", { mode: "timestamp" }).notNull(),
  videoType: text("video_type", {
    enum: ["video", "livestream", "podcast"],
  }).notNull().default("video"),
  isLive: integer("is_live", { mode: "boolean" }).notNull().default(false),
  durationSeconds: integer("duration_seconds").default(0),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
}, (t) => [
  index("videos_published_idx").on(t.publishedAt),
  index("videos_is_live_idx").on(t.isLive),
  index("videos_channel_idx").on(t.channelId),
]);

// 6. User Watchlists (FTN+)
export const watchlists = sqliteTable("watchlists", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  videoId: text("video_id").notNull().references(() => videos.id, { onDelete: "cascade" }),
  addedAt: integer("added_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
});

// 7. Video Views Tracking (For 7-Day FTN+ Trending Calculations)
export const videoViews = sqliteTable("video_views", {
  id: text("id").primaryKey(),
  videoId: text("video_id").notNull().references(() => videos.id, { onDelete: "cascade" }),
  viewedAt: integer("viewed_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
}, (t) => [index("video_views_viewed_idx").on(t.viewedAt, t.videoId)]);

// 7b. Watch progress (FTN+ Continue watching). Keyed by YouTube id so curated external videos work too.
export const watchProgress = sqliteTable(
  "watch_progress",
  {
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    youtubeId: text("youtube_id").notNull(),
    positionSeconds: integer("position_seconds").notNull(),
    durationSeconds: integer("duration_seconds").notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
  },
  (t) => [primaryKey({ columns: [t.userId, t.youtubeId] }), index("watch_progress_user_updated_idx").on(t.userId, t.updatedAt)]
);

// 8. Sports (FTN+ Sports)
// A league is a racing series or a team competition; one active season per league.
// `rulesJson` holds the scoring rules (see lib/sports.ts).
export const sportsLeagues = sqliteTable("sports_leagues", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  kind: text("kind", { enum: ["racing", "team"] }).notNull(),
  sport: text("sport").notNull(),
  season: text("season").notNull(),
  color: text("color"),
  logoUrl: text("logo_url"),
  bannerUrl: text("banner_url"),
  // "points": standings use the points table in rulesJson; "order": finishing order only (wins, then podiums).
  scoring: text("scoring", { enum: ["points", "order"] }).notNull().default("points"),
  // Racing only: whether to publish a constructors' championship.
  constructors: integer("constructors", { mode: "boolean" }).notNull().default(true),
  rulesJson: text("rules_json").notNull(),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
});

// Clubs for team sports, constructors for racing.
export const sportsTeams = sqliteTable("sports_teams", {
  id: text("id").primaryKey(),
  leagueId: text("league_id").notNull().references(() => sportsLeagues.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  shortName: text("short_name"),
  color: text("color"),
  logoUrl: text("logo_url"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
});

// Racing drivers (and co-drivers).
export const sportsDrivers = sqliteTable("sports_drivers", {
  id: text("id").primaryKey(),
  leagueId: text("league_id").notNull().references(() => sportsLeagues.id, { onDelete: "cascade" }),
  teamId: text("team_id").references(() => sportsTeams.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  number: integer("number"),
  // Used to fetch the driver's Roblox headshot.
  robloxUsername: text("roblox_username"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
});

// Tracks and stages. The photo is uploaded by staff and shown on the hub, calendar and round pages.
export const sportsVenues = sqliteTable("sports_venues", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  photoUrl: text("photo_url"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
});

// A match (team leagues) or a race/rally round (racing leagues).
// Matches use home/away team + scores; races use `resultsJson` (RaceResultEntry[]).
export const sportsEvents = sqliteTable("sports_events", {
  id: text("id").primaryKey(),
  leagueId: text("league_id").notNull().references(() => sportsLeagues.id, { onDelete: "cascade" }),
  name: text("name"),
  round: integer("round"),
  venue: text("venue"),
  venueId: text("venue_id").references(() => sportsVenues.id, { onDelete: "set null" }),
  // Optional round report: an existing published article.
  articleId: text("article_id").references(() => articles.id, { onDelete: "set null" }),
  startsAt: integer("starts_at", { mode: "timestamp" }).notNull(),
  status: text("status", {
    enum: ["scheduled", "final", "postponed", "cancelled"],
  }).notNull().default("scheduled"),
  homeTeamId: text("home_team_id").references(() => sportsTeams.id, { onDelete: "set null" }),
  awayTeamId: text("away_team_id").references(() => sportsTeams.id, { onDelete: "set null" }),
  homeScore: integer("home_score"),
  awayScore: integer("away_score"),
  overtime: integer("overtime", { mode: "boolean" }).notNull().default(false),
  resultsJson: text("results_json"),
  videoUrl: text("video_url"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
});

// 10. Radio Shows & Timetable (FTN Radio)
// A show carries the branding (name, presenter, album art); slots say when it airs.
export const radioShows = sqliteTable("radio_shows", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  presenter: text("presenter").notNull(),
  description: text("description"),
  artUrl: text("art_url"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
});

// A broadcast is one entry on the schedule: radio, a livestream, or both at once.
// Weekly entries repeat: dayOfWeek (0=Sunday) and startMinute are wall-clock values in `timezone`
// (an IANA zone), so they keep their local time across daylight-saving changes;
// one-off entries use startsAt/endsAt instead. Radio entries either use a show (presenter, art)
// or are a one-time broadcast with their own title, presenter and art.
// Livestreams live on YouTube; youtubeId optionally links the entry to its watch page.
// sportsEventId links a broadcast to a sports_events row (shows the Livestream / Radio badge on the event).
export const broadcasts = sqliteTable("broadcasts", {
  id: text("id").primaryKey(),
  showId: text("show_id").references(() => radioShows.id, { onDelete: "set null" }),
  title: text("title"),
  description: text("description"),
  // A one-time broadcast (no show): its own host and logo. Never listed under Shows & presenters.
  presenter: text("presenter"),
  artUrl: text("art_url"),
  onRadio: integer("on_radio", { mode: "boolean" }).notNull().default(true),
  onStream: integer("on_stream", { mode: "boolean" }).notNull().default(false),
  kind: text("kind", { enum: ["weekly", "once"] }).notNull().default("weekly"),
  tag: text("tag", { enum: ["live", "simulcast", "rebroadcast"] }).notNull().default("live"),
  status: text("status", { enum: ["scheduled", "cancelled"] }).notNull().default("scheduled"),
  timezone: text("timezone").notNull().default("UTC"),
  dayOfWeek: integer("day_of_week"),
  startMinute: integer("start_minute"),
  durationMinutes: integer("duration_minutes"),
  startsAt: integer("starts_at", { mode: "timestamp" }),
  endsAt: integer("ends_at", { mode: "timestamp" }),
  youtubeId: text("youtube_id"),
  sportsEventId: text("sports_event_id"),
  // Go-live Discord notification: custom line, Ro-State keys (JSON array) and the start of the
  // last airing already announced, so each airing is announced exactly once.
  notify: integer("notify", { mode: "boolean" }).notNull().default(false),
  notifyMessage: text("notify_message"),
  notifyRoStates: text("notify_ro_states"),
  lastNotifiedAt: integer("last_notified_at", { mode: "timestamp" }),
  // What the radio plays during the airing: a show run from the Studio or OBS ("hosted"), a library
  // playlist played by the AutoDJ ("playlist"), or another station's https stream ("stream").
  plays: text("plays", { enum: ["hosted", "playlist", "stream"] }).notNull().default("hosted"),
  playlistId: text("playlist_id"),
  streamUrl: text("stream_url"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
});

// Streams the YouTube sync put on the schedule (lib/youtube-schedule.ts). The broadcast's id is
// `yt_<youtubeId>`; title and times here are what the sync last wrote, so a staff change is recognised.
export const youtubeSchedule = sqliteTable(
  "youtube_schedule",
  {
    youtubeId: text("youtube_id").primaryKey(),
    channelId: text("channel_id").notNull(),
    // active: on the schedule. done: ended. stale: never went live. dismissed: staff removed it.
    state: text("state", { enum: ["active", "done", "stale", "dismissed"] }).notNull().default("active"),
    title: text("title").notNull(),
    startsAt: integer("starts_at", { mode: "timestamp" }).notNull(),
    endsAt: integer("ends_at", { mode: "timestamp" }).notNull(),
  },
  (t) => [index("youtube_schedule_state_idx").on(t.state, t.channelId)]
);

// 11a. Organizers (advertisers that own one or more ads)
export const organizers = sqliteTable("organizers", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  logoUrl: text("logo_url"),
  notes: text("notes"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
});

// 11. Advertising Campaigns (Commercial Division)
export const adCampaigns = sqliteTable("ad_campaigns", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  advertiserName: text("advertiser_name").notNull(),
  zone: text("zone", {
    enum: ["header_leaderboard", "sidebar_rectangle", "in_feed_banner"],
  }).notNull(),
  imageUrl: text("image_url").notNull(),
  targetUrl: text("target_url").notNull(),
  weight: integer("weight").notNull().default(1),
  startDate: integer("start_date", { mode: "timestamp" }).notNull(),
  endDate: integer("end_date", { mode: "timestamp" }).notNull(),
  status: text("status", {
    enum: ["active", "paused", "completed"],
  }).notNull().default("active"),
  impressionsCount: integer("impressions_count").notNull().default(0),
  clicksCount: integer("clicks_count").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
  // Posts feature: an ad belongs to an organizer (one organizer, many ads).
  organizerId: text("organizer_id").references(() => organizers.id, { onDelete: "set null" }),
  // Used in Discord posts; falls back to targetUrl when empty.
  messageLink: text("message_link"),
  // Per-Ro-State message links as JSON ({"harrison": "...", ...}); replaces messageLink.
  messageLinks: text("message_links"),
  // Post impressions bought for this ad (null = unlimited) and how many posts have used.
  postImpressionsPurchased: integer("post_impressions_purchased"),
  postImpressionsUsed: integer("post_impressions_used").notNull().default(0),
  adFormat: text("ad_format", { enum: ["1024x180", "512x180"] }).notNull().default("1024x180"),
});

// 12. Anonymous Tipline Submissions (100% Tracking-Free)
export const tips = sqliteTable("tips", {
  id: text("id").primaryKey(),
  subject: text("subject").notNull(),
  details: text("details").notNull(),
  contactChannel: text("contact_channel"),
  status: text("status", {
    enum: ["unread", "investigating", "dismissed", "published"],
  }).notNull().default("unread"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
}, (t) => [index("tips_created_idx").on(t.createdAt), index("tips_status_idx").on(t.status)]);

// 13. Persistent Site Settings (Cloudflare D1 Stored Configuration)
export const siteSettings = sqliteTable("site_settings", {
  key: text("key").primaryKey(), // "general", "webradio", "youtube", "moderation", "swimlanes"
  valueJson: text("value_json").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
});

// 14. User Moderation (Mutes & Infractions)
export const userModeration = sqliteTable("user_moderation", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  reason: text("reason").notNull(),
  duration: text("duration").notNull(), // "24h" | "1w" | "1m" | "indefinite"
  expiresAt: integer("expires_at", { mode: "timestamp" }),
  moderatedBy: text("moderated_by").notNull(),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
});

// 15. Posts (generated post images, approved by leadership and published to Discord)
export const posts = sqliteTable("posts", {
  id: text("id").primaryKey(),
  headline: text("headline").notNull(),
  body: text("body").notNull().default(""),
  logo: text("logo").notNull().default(""),
  // Roblox Ro-State the post is for; decides which Discord feed it goes to.
  roState: text("ro_state", {
    enum: ["harrison", "ridgeway", "madison", "clark", "firestone", "international"],
  }).notNull(),
  // The ad used (null = boilerplate "your advertisement here"). Organizer name and links
  // are copied at creation so later ad edits do not change an existing post.
  adId: text("ad_id").references(() => adCampaigns.id, { onDelete: "set null" }),
  // True when the post was made with "No ad": no strip, no notice, image cropped to the box.
  noAd: integer("no_ad", { mode: "boolean" }).notNull().default(false),
  organizationName: text("organization_name"),
  messageLink: text("message_link"),
  backgroundUrl: text("background_url"),
  // For a video post, imageUrl is a still of the video and videoUrl is the MP4 itself.
  imageUrl: text("image_url").notNull(),
  mediaType: text("media_type", { enum: ["image", "video"] }).notNull().default("image"),
  videoUrl: text("video_url"),
  // JSON of the edit (sources and clips) so a video post can be opened in the editor again.
  videoEdit: text("video_edit"),
  status: text("status", {
    // "draft" = saved by staff but not generated yet: nothing in Discord, no ad impression used.
    enum: ["draft", "pending", "approved", "denied"],
  }).notNull().default("pending"),
  denyReason: text("deny_reason"),
  // Set while the post waits to be sent to Discord; cleared once it has been sent.
  scheduledAt: integer("scheduled_at", { mode: "timestamp" }),
  decidedBy: text("decided_by").references(() => users.id),
  // Who decided, as shown in Discord ("Carol on the website" or a Discord name).
  decidedByLabel: text("decided_by_label"),
  decidedAt: integer("decided_at", { mode: "timestamp" }),
  createdBy: text("created_by").notNull().references(() => users.id),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
  // Filled in by the Discord integration.
  leadershipMessageId: text("leadership_message_id"),
  // JSON array of edit notes added after the post was made.
  amendments: text("amendments"),
  ftnPlusMessageId: text("ftn_plus_message_id"),
  feedChannelId: text("feed_channel_id"),
  feedMessageId: text("feed_message_id"),
}, (t) => [index("posts_scheduled_idx").on(t.scheduledAt), index("posts_status_idx").on(t.status)]);

// Radio song ratings: one vote per listener per song. voter_id is a random id kept in the listener's
// cookie, so no sign-in is needed. value is 1 (up) or -1 (down). A like (1) is also in the listener's Liked songs
// on FTN+ Saved; user_id is set when they were signed in, so those follow their account (migration 0038).
export const songVotes = sqliteTable("song_votes", {
  voterId: text("voter_id").notNull(),
  userId: text("user_id"),
  songKey: text("song_key").notNull(),
  artist: text("artist").notNull(),
  title: text("title").notNull(),
  value: integer("value").notNull(),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
}, (t) => [
  primaryKey({ columns: [t.voterId, t.songKey] }),
  index("song_votes_song_idx").on(t.songKey),
  index("song_votes_user_idx").on(t.userId),
]);

// Problem reports from the radio player's flag button: a song (too long, wrong lyrics...) or a bug. Anyone can
// send one (Settings > Sign-in can limit it). user_id/username are set when the sender was signed in;
// sender_hash is a keyed hash of their network address (never the address), used for limits and blocking.
// diagnostics is the JSON the listener chose to attach (browser, player state, sync, recent player log).
export const radioReports = sqliteTable("radio_reports", {
  id: text("id").primaryKey(),
  kind: text("kind", { enum: ["song", "bug"] }).notNull(),
  reason: text("reason").notNull(),
  songKey: text("song_key"),
  songTitle: text("song_title"),
  songArtist: text("song_artist"),
  details: text("details").notNull().default(""),
  diagnostics: text("diagnostics"),
  source: text("source").notNull(),
  userId: text("user_id"),
  username: text("username"),
  senderHash: text("sender_hash").notNull(),
  status: text("status", { enum: ["new", "fixed", "dismissed"] }).notNull().default("new"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
}, (t) => [
  index("radio_reports_status_idx").on(t.status, t.createdAt),
  index("radio_reports_created_idx").on(t.createdAt),
  index("radio_reports_sender_idx").on(t.senderHash, t.songKey, t.reason),
]);

// Senders blocked from reporting: "user:<id>" or "net:<sender_hash>", until expires_at (null = for good).
export const radioReportBlocks = sqliteTable("radio_report_blocks", {
  key: text("key").primaryKey(),
  expiresAt: integer("expires_at", { mode: "timestamp" }),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
});

// Radio song library (BitChord-based webradio). Each song is one audio file in the ftn-radio R2
// bucket, put there by the VPS downloader (euno-radio) or uploaded from the admin. metaKey is the
// downloader's JSON next to the file (deleted with it, or a re-import would think it is still there).
// The AutoDJ plays every song that is not archived. Spec: plans/radio/schema.md.
export const radioSongs = sqliteTable("radio_songs", {
  id: text("id").primaryKey(),
  r2Key: text("r2_key").notNull(),
  metaKey: text("meta_key"),
  source: text("source", { enum: ["youtube", "soundcloud", "upload"] }).notNull(),
  sourceId: text("source_id"),
  sourceUrl: text("source_url"),
  title: text("title").notNull(),
  artist: text("artist").notNull(),
  album: text("album"),
  releaseYear: integer("release_year"),
  durationSec: real("duration_sec").notNull(),
  loudnessDb: real("loudness_db"),
  thumbnailUrl: text("thumbnail_url"),
  spotifyId: text("spotify_id"),
  bytes: integer("bytes"),
  contentType: text("content_type"),
  // Lyrics, set in the admin for every listener: the provider to use (null = best available, or "none" for no
  // lyrics) and an offset in ms (positive = the lyrics later), as BitChord's provider picker and lyrics offset.
  lyricsSource: text("lyrics_source"),
  lyricsOffsetMs: integer("lyrics_offset_ms").notNull().default(0),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  // BitChord's flag: the file is a music video (wide picture), so Automix's loop mixes skip it.
  musicVideo: integer("music_video", { mode: "boolean" }).notNull().default(false),
  // Where title/artist came from (download-api.md metadataSource; 'ytmusic' = YouTube Music's catalogue).
  metadataSource: text("metadata_source"),
  // The album-audio check (lib/radio/album-audio.ts): null, album, swapped, unmatched, failed, duplicate.
  audioCheck: text("audio_check"),
  audioCheckedAt: integer("audio_checked_at", { mode: "timestamp" }),
  audioCheckNote: text("audio_check_note"),
  // The library names (title, newline, artist) the check last searched with; renamed unmatched songs are checked again.
  audioCheckNames: text("audio_check_names"),
  // Getting ready (migration 0036): on air once analysed for mixing and, for songs from a link, title-checked.
  analysedAt: integer("analysed_at", { mode: "timestamp" }),
  metaCheckedAt: integer("meta_checked_at", { mode: "timestamp" }),
  // Why it couldn't be prepared: "missing" (no audio file) or "failed".
  prepError: text("prep_error"),
  // Genre tags (migration 0037): a broad genre (Apple), detailed genres (MusicBrainz, JSON array), the original
  // release year (MusicBrainz), when they were last looked up, and whether they were typed in by hand.
  genre: text("genre"),
  genres: text("genres"),
  originalYear: integer("original_year"),
  genreCheckedAt: integer("genre_checked_at", { mode: "timestamp" }),
  genreByHand: integer("genre_by_hand", { mode: "boolean" }).notNull().default(false),
  // Played by the AutoDJ (migration 0039). False: only in the collections of the broadcasters who added it.
  autodj: integer("autodj", { mode: "boolean" }).notNull().default(true),
  // Trash (migration 0043): when it was moved to the Trash (it is archived too). Purged for good after the retention period.
  deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  addedBy: text("added_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
}, (t) => [
  uniqueIndex("radio_songs_r2_key_idx").on(t.r2Key),
  index("radio_songs_archived_idx").on(t.archived),
  index("radio_songs_audio_check_idx").on(t.audioCheck),
  // migration 0035: an import's duplicate check, the Library page's "changed since" load, the lyrics choices
  index("radio_songs_spotify_idx").on(t.spotifyId),
  index("radio_songs_duration_idx").on(t.durationSec),
  index("radio_songs_updated_idx").on(t.updatedAt),
  index("radio_songs_trash_idx").on(t.deletedAt).where(sql`deleted_at IS NOT NULL`),
  index("radio_songs_getting_ready_idx").on(t.createdAt).where(sql`analysed_at IS NULL OR meta_checked_at IS NULL`),
  index("radio_songs_lyrics_choice_idx").on(t.r2Key).where(sql`lyrics_source IS NOT NULL OR lyrics_offset_ms <> 0`),
]);

// Album-audio re-check batches sent to the downloader (lib/radio/album-audio.ts); id = its job id.
export const radioAudioRechecks = sqliteTable("radio_audio_rechecks", {
  id: text("id").primaryKey(),
  state: text("state").notNull(),
  songs: text("songs").notNull(),
  applied: text("applied"),
  oldKeys: text("old_keys"),
  error: text("error"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
});

// Playlists made by hand, or linked to a YouTube / SoundCloud / Spotify source (sourceUrl) that
// can be re-synced to pick up songs added there since.
export const radioPlaylists = sqliteTable("radio_playlists", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  sourceUrl: text("source_url"),
  source: text("source", { enum: ["youtube", "soundcloud", "spotify"] }),
  lastSyncedAt: integer("last_synced_at", { mode: "timestamp" }),
  // Imported into this broadcaster's collection (migration 0039): the Studio groups their songs by it.
  collectionOf: text("collection_of"),
  createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
  // How many songs the playlist has. Kept by database triggers on radio_playlist_songs (migration 0034),
  // so the Library page doesn't count every playlist's songs on each load.
  songCount: integer("song_count").notNull().default(0),
});

export const radioPlaylistSongs = sqliteTable("radio_playlist_songs", {
  playlistId: text("playlist_id").notNull().references(() => radioPlaylists.id, { onDelete: "cascade" }),
  songId: text("song_id").notNull().references(() => radioSongs.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
}, (t) => [
  primaryKey({ columns: [t.playlistId, t.songId] }),
  index("radio_playlist_songs_order_idx").on(t.playlistId, t.position),
]);

// One row per downloader job, so an import finishes even if nobody keeps the Library page open
// (the every-minute cron follows unfinished ones). position: where a single song picked in review
// goes in its playlist. review: JSON of the job's needs_review items until each is picked or skipped.
export const radioImports = sqliteTable("radio_imports", {
  id: text("id").primaryKey(),
  url: text("url").notNull(),
  playlistId: text("playlist_id").references(() => radioPlaylists.id, { onDelete: "set null" }),
  position: integer("position"),
  state: text("state").notNull(),
  title: text("title"),
  total: integer("total"),
  done: integer("done").notNull().default(0),
  failed: integer("failed").notNull().default(0),
  review: text("review"),
  error: text("error"),
  // JSON list of the downloader item numbers already recorded (migration 0035): a check only looks at new ones
  recordedItems: text("recorded_items"),
  // Migration 0041: why songs of this import failed, JSON [{ index, song, reason }], from the downloader's job.
  failures: text("failures"),
  // Migration 0039: the songs go into this broadcaster's collection, and on the AutoDJ only if autodj.
  collectionOf: text("collection_of"),
  autodj: integer("autodj", { mode: "boolean" }).notNull().default(true),
  createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull().$defaultFn(() => new Date()),
}, (t) => [
  index("radio_imports_state_idx").on(t.state),
  index("radio_imports_created_idx").on(t.createdAt),
  // only the imports with songs waiting for someone to pick a match (the admin sidebar's count)
  index("radio_imports_review_idx").on(t.id).where(sql`review LIKE '%"open":[{%'`),
]);

// Migrations 0041/0042: the site's error log (Admin > Logs). Capped at 1000 lines and 30 days; the same failure
// within 10 minutes is one line with a count (fingerprint). area: download, import, studio, library, radio, route, sync, client.
export const siteLogs = sqliteTable("site_logs", {
  id: text("id").primaryKey(),
  area: text("area").notNull(),
  level: text("level", { enum: ["error", "warning"] }).notNull().default("error"),
  message: text("message").notNull(),
  detail: text("detail"),
  importId: text("import_id"),
  userId: text("user_id"),
  count: integer("count").notNull().default(1),
  fingerprint: text("fingerprint"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  lastAt: integer("last_at", { mode: "timestamp" }),
}, (t) => [index("site_logs_last_idx").on(t.lastAt), index("site_logs_fp_idx").on(t.fingerprint, t.lastAt), index("radio_errors_created_idx").on(t.createdAt)]);

// A broadcaster's collection (migration 0039): songs they added, to queue from in the Studio. Private to them.
export const radioCollectionSongs = sqliteTable("radio_collection_songs", {
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  songId: text("song_id").notNull().references(() => radioSongs.id, { onDelete: "cascade" }),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.songId] }), index("radio_collection_songs_song_idx").on(t.songId)]);

// Radio listeners: each listener's random id, upserted about every 10 minutes from the player.
// The listener count is the rows seen in the last 11 minutes (shown only above 2).
export const radioListeners = sqliteTable("radio_listeners", {
  id: text("id").primaryKey(),
  seenAt: integer("seen_at", { mode: "timestamp" }).notNull(),
}, (t) => [index("radio_listeners_seen_idx").on(t.seenAt)]);

// ---------- Radio wave 3: Studio, voice usage, replays ----------

// A show run from the admin Studio. Live until every broadcaster has left or one ends it.
export const radioStudioSessions = sqliteTable("radio_studio_sessions", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  showId: text("show_id"),
  state: text("state", { enum: ["live", "ended"] }).notNull().default("live"),
  callIn: integer("call_in", { mode: "boolean" }).notNull().default(false),
  /** Music paused by a host: when, and the song and place it stopped at. */
  pausedAt: integer("paused_at", { mode: "timestamp_ms" }),
  pausedKey: text("paused_key"),
  pausedSec: real("paused_sec"),
  replayId: text("replay_id"),
  startedBy: text("started_by"),
  startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
  endedAt: integer("ended_at", { mode: "timestamp_ms" }),
}, (t) => [index("radio_studio_sessions_state_idx").on(t.state)]);

// Broadcasters (host, co-hosts) and callers of a Studio session. state: waiting (callers only),
// on_air, left. rtcSession/track: their voice on Cloudflare Realtime, for listeners to pull.
export const radioStudioPeople = sqliteTable("radio_studio_people", {
  id: text("id").primaryKey(),
  sessionId: text("session_id").notNull(),
  userId: text("user_id").notNull(),
  name: text("name").notNull(),
  avatar: text("avatar"),
  role: text("role", { enum: ["host", "cohost", "caller"] }).notNull(),
  state: text("state", { enum: ["waiting", "on_air", "left"] }).notNull(),
  rtcSession: text("rtc_session"),
  track: text("track"),
  /** Volume set by a host (1 = as levelled, 0 to 2), applied in this person's browser. */
  gain: real("gain").notNull().default(1),
  joinedAt: integer("joined_at", { mode: "timestamp_ms" }).notNull(),
  seenAt: integer("seen_at", { mode: "timestamp_ms" }).notNull(),
}, (t) => [index("radio_studio_people_session_idx").on(t.sessionId, t.state)]);

// The Studio's song queue. songKey is null while a pasted link is still downloading (importId).
export const radioStudioQueue = sqliteTable("radio_studio_queue", {
  id: text("id").primaryKey(),
  sessionId: text("session_id").notNull(),
  songKey: text("song_key"),
  importId: text("import_id"),
  label: text("label").notNull(),
  position: real("position").notNull(),
  state: text("state", { enum: ["queued", "played", "failed"] }).notNull().default("queued"),
  addedBy: text("added_by"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (t) => [index("radio_studio_queue_session_idx").on(t.sessionId, t.state, t.position)]);

// Estimated Cloudflare Realtime transfer per month ("2026-11"), for the hard cap.
export const radioRtcUsage = sqliteTable("radio_rtc_usage", {
  month: text("month").primaryKey(),
  bytes: integer("bytes").notNull().default(0),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

// A replay: rebuilt in the browser from its parts (the running orders that played, each voice
// recording, and pauses). kind: studio (a hosted show) or playlist (an automated show).
export const radioReplays = sqliteTable("radio_replays", {
  id: text("id").primaryKey(),
  kind: text("kind", { enum: ["studio", "playlist"] }).notNull(),
  airingKey: text("airing_key"),
  title: text("title").notNull(),
  showId: text("show_id"),
  artUrl: text("art_url"),
  startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
  endedAt: integer("ended_at", { mode: "timestamp_ms" }),
  hidden: integer("hidden", { mode: "boolean" }).notNull().default(false),
  // Trash (migration 0043): when it was moved to the Trash (it is hidden too). Purged for good after the retention period.
  deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (t) => [uniqueIndex("radio_replays_airing_idx").on(t.airingKey), index("radio_replays_started_idx").on(t.startedAt), index("radio_replays_trash_idx").on(t.deletedAt).where(sql`deleted_at IS NOT NULL`)]);

/** Radio replays saved for later (FTN+ Saved), like videos in watchlists. */
export const radioReplaySaves = sqliteTable("radio_replay_saves", {
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  replayId: text("replay_id").notNull(),
  addedAt: integer("added_at", { mode: "timestamp_ms" }).notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.replayId] })]);

export const radioReplayParts = sqliteTable("radio_replay_parts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  replayId: text("replay_id").notNull(),
  kind: text("kind", { enum: ["timeline", "voice", "pause"] }).notNull(),
  r2Key: text("r2_key"),
  startMs: integer("start_ms").notNull(),
  endMs: integer("end_ms"),
  userId: text("user_id"),
}, (t) => [index("radio_replay_parts_replay_idx").on(t.replayId, t.startMs)]);

// ── AI access (MCP server at /mcp) ─────────────────────────────────────────────────────────────
// AI apps (Claude, ChatGPT, Gemini...) that registered with the site's OAuth server. id is the
// OAuth client_id: a random id for apps that registered themselves (dynamic registration), or
// the https URL of the app's client metadata document (CIMD).
export const oauthClients = sqliteTable("oauth_clients", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  redirectUris: text("redirect_uris").notNull(), // JSON array
  secretHash: text("secret_hash"), // only for apps that asked for a client secret
  kind: text("kind", { enum: ["dcr", "cimd"] }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

// One-time sign-in codes (5 minutes), stored hashed.
export const oauthCodes = sqliteTable("oauth_codes", {
  codeHash: text("code_hash").primaryKey(),
  clientId: text("client_id").notNull(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  redirectUri: text("redirect_uri").notNull(),
  codeChallenge: text("code_challenge").notNull(),
  resource: text("resource").notNull(),
  scope: text("scope").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});

// One row per connected AI app (a "grant"): its current access and refresh tokens, stored hashed.
export const oauthGrants = sqliteTable("oauth_grants", {
  id: text("id").primaryKey(),
  clientId: text("client_id").notNull(),
  clientName: text("client_name").notNull(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  scope: text("scope").notNull(),
  resource: text("resource").notNull(),
  accessHash: text("access_hash").notNull(),
  accessExpiresAt: integer("access_expires_at", { mode: "timestamp_ms" }).notNull(),
  refreshHash: text("refresh_hash").notNull(),
  // the refresh token it replaced, accepted for a minute so a retried refresh doesn't log the app out
  previousRefreshHash: text("previous_refresh_hash"),
  rotatedAt: integer("rotated_at", { mode: "timestamp_ms" }),
  refreshExpiresAt: integer("refresh_expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
  revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
}, (t) => [
  uniqueIndex("oauth_grants_access_idx").on(t.accessHash),
  uniqueIndex("oauth_grants_refresh_idx").on(t.refreshHash),
  index("oauth_grants_user_idx").on(t.userId),
]);

// An image an AI asked the person for (ask_for_image): they pick the file on the website.
export const aiImageRequests = sqliteTable("ai_image_requests", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  grantId: text("grant_id").notNull(),
  clientName: text("client_name").notNull(),
  folder: text("folder").notNull(),
  note: text("note").notNull(),
  status: text("status", { enum: ["pending", "done", "cancelled"] }).notNull(),
  url: text("url"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  decidedAt: integer("decided_at", { mode: "timestamp_ms" }),
}, (t) => [index("ai_image_requests_user_idx").on(t.userId, t.createdAt)]);

// Who did what in the admin. actor_label is the Roblox username for a person, or
// "<username>'s <AI name>" (e.g. "adrien's Claude") for an AI acting for them.
export const auditLog = sqliteTable("audit_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  at: integer("at", { mode: "timestamp_ms" }).notNull(),
  userId: text("user_id"),
  actorLabel: text("actor_label").notNull(),
  via: text("via", { enum: ["web", "ai"] }).notNull(),
  action: text("action").notNull(),
  summary: text("summary"),
  status: text("status", { enum: ["ok", "error", "pending", "cancelled", "sent"] }).notNull(),
  detail: text("detail"), // JSON, trimmed
}, (t) => [index("audit_log_at_idx").on(t.at), index("audit_log_user_idx").on(t.userId, t.at)]);

// Change counters kept by database triggers (migration 0034). name "songs": moves on every insert, update or
// delete in radio_songs. The Library page's "anything changed?" check reads this one row instead of counting
// the whole song table.
// Songs reserved by a Prepare run (migration 0036): several PCs share the work; a reservation runs out on its own.
export const radioPrepLeases = sqliteTable("radio_prep_leases", {
  songId: text("song_id").primaryKey().references(() => radioSongs.id, { onDelete: "cascade" }),
  runId: text("run_id").notNull(),
  until: integer("until", { mode: "timestamp" }).notNull(),
});

// One row per Prepare run: its progress, seen from any device, and a stop request.
export const radioPrepRuns = sqliteTable("radio_prep_runs", {
  id: text("id").primaryKey(),
  userId: text("user_id"),
  userName: text("user_name").notNull(),
  workers: integer("workers").notNull(),
  total: integer("total").notNull(),
  done: integer("done").notNull().default(0),
  failed: integer("failed").notNull().default(0),
  perMin: real("per_min"),
  stopRequested: integer("stop_requested", { mode: "boolean" }).notNull().default(false),
  startedAt: integer("started_at", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
  endedAt: integer("ended_at", { mode: "timestamp" }),
}, (t) => [index("radio_prep_runs_ended_idx").on(t.endedAt)]);

export const radioVersions = sqliteTable("radio_versions", {
  name: text("name").primaryKey(),
  version: integer("version").notNull().default(0),
});
