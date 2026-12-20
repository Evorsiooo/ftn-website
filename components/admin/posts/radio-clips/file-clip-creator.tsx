"use client";
// Posts › Radio clip › From a file: the same clip as a show-replay clip (lib/radio-clips/frame.ts),
// but the sound is an uploaded video or audio file and there is one commentator (a picture and a
// name, or a Roblox username whose avatar is fetched). The green ring, waveform and ad work as on
// every radio clip. Everything is rendered in this browser; the file itself is never uploaded.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Download, FileAudio, Loader2, Pause, Play, Shuffle } from "lucide-react";
import { ALL_FORMATS, AudioBufferSink, BlobSource, Input } from "mediabunny";
import { toast } from "@/components/gs/dialogs";
import { Select } from "@/components/ui/select";
import { DateTimeInput } from "@/components/ui/date-time-input";
import { Body, DT_CLASS, Field, PageBar, Screen, Seg } from "@/components/admin/ui";
import { RO_STATES } from "@/lib/ro-states";
import { loadImage } from "@/lib/post-template";
import { uploadMedia } from "@/lib/post-video/upload";
import { SAMPLE_RATE, peaksOf, talkSpansOf } from "@/lib/radio-clips/audio";
import { buildClipFrame, paintClipFrame, type ClipFrame } from "@/lib/radio-clips/frame";
import { exportClip } from "@/lib/radio-clips/export";
import { MAX_CLIP_MS, MIN_CLIP_MS, clockOf, type RadioFileEdit } from "@/lib/radio-clips/model";
import { cn } from "@/lib/utils";

const NO_AD = "none";
const DEFAULT_SHOW = "FTN Radio";
const PERSON_ID = "commentator";

interface Props {
  seg: React.ReactNode;
  leave: () => void;
  ads: any[];
  suggestedAdId: string | null;
  uploadPoster: (poster: Blob) => Promise<string>;
  /** Switch back to picking a show replay. */
  back: () => void;
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const toLocalInput = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const toDayInput = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const slug = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50) || "radio-clip";

/** "1:05" or "65" (seconds) to seconds; NaN when it is neither. */
function parseTime(v: string): number {
  const t = v.trim();
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  const m = t.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})(?:\.\d+)?$/);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : NaN;
}

/** The sound of a stretch of an uploaded video or audio file, as 48 kHz stereo (video pictures are never decoded). */
async function decodeRange(file: File, from: number, to: number, signal: AbortSignal): Promise<AudioBuffer> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const track = await input.getPrimaryAudioTrack();
  if (!track) throw new Error("This file has no sound.");
  const sink = new AudioBufferSink(track);
  const chunks: AudioBuffer[] = [];
  let first: number | null = null;
  for await (const { buffer, timestamp } of sink.buffers(from, to)) {
    if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
    if (first === null) first = timestamp;
    chunks.push(buffer);
  }
  if (!chunks.length || first === null) throw new Error("There is no sound in that part of the file.");
  const rate = chunks[0]!.sampleRate;
  const channels = Math.min(2, chunks[0]!.numberOfChannels);
  const joined = new AudioBuffer({ length: chunks.reduce((n, c) => n + c.length, 0), sampleRate: rate, numberOfChannels: channels });
  for (let ch = 0; ch < channels; ch++) {
    let o = 0;
    for (const c of chunks) {
      joined.copyToChannel(c.getChannelData(Math.min(ch, c.numberOfChannels - 1)), ch, o);
      o += c.length;
    }
  }
  // the exact range, at the rate the clip is encoded at
  const seconds = to - from;
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * SAMPLE_RATE), SAMPLE_RATE);
  const src = ctx.createBufferSource();
  src.buffer = joined;
  src.connect(ctx.destination);
  const skip = Math.max(0, from - first);
  src.start(Math.max(0, first - from), skip, Math.max(0, joined.duration - skip));
  return ctx.startRendering();
}

async function fileDuration(file: File): Promise<number> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const track = await input.getPrimaryAudioTrack();
  if (!track) throw new Error("This file has no sound.");
  return track.computeDuration();
}

export function FileClipCreator({ seg, leave, ads, suggestedAdId, uploadPoster, back }: Props) {
  const router = useRouter();

  // ---------------------------------------------------------------- the file and its sound
  const [file, setFile] = useState<File | null>(null);
  const [duration, setDuration] = useState(0);
  const [fromText, setFromText] = useState("0:00");
  const [toText, setToText] = useState("0:30");
  const [reading, setReading] = useState(false);
  const [audio, setAudio] = useState<{ buffer: AudioBuffer; peaks: number[]; talk: [number, number][] } | null>(null);
  const [fileError, setFileError] = useState("");

  const from = parseTime(fromText);
  const to = parseTime(toText);
  const rangeProblem = !file
    ? ""
    : !(from >= 0) || !(to > from)
      ? "Type the start and the end as m:ss, for example 0:30 and 1:15."
      : to > duration + 0.01
        ? `The file is only ${clockOf(duration * 1000)} long.`
        : (to - from) * 1000 > MAX_CLIP_MS + 1
          ? `A clip can be at most ${MAX_CLIP_MS / 60_000} minutes.`
          : (to - from) * 1000 < MIN_CLIP_MS
            ? `A clip must be at least ${MIN_CLIP_MS / 1000} seconds.`
            : "";

  const chooseFile = async (f: File | undefined) => {
    if (!f) return;
    setReading(true);
    setFileError("");
    setAudio(null);
    try {
      const d = await fileDuration(f);
      if (!(d > 0)) throw new Error("Could not read the length of this file.");
      setFile(f);
      setDuration(d);
      setFromText("0:00");
      setToText(clockOf(Math.min(d, 30) * 1000));
    } catch (err: any) {
      setFile(null);
      setFileError(err?.message || "This file could not be opened. Use an MP4, MOV, WebM, MP3, M4A, WAV or OGG file.");
    } finally {
      setReading(false);
    }
  };

  // decode the chosen part (only when the start or the end changes, never on page open)
  useEffect(() => {
    if (!file || rangeProblem) return setAudio(null);
    const ac = new AbortController();
    setAudio(null);
    const t = setTimeout(async () => {
      try {
        const buffer = await decodeRange(file, from, to, ac.signal);
        if (ac.signal.aborted) return;
        setAudio({ buffer, ...{ peaks: peaksOf(buffer, 132).peaks }, talk: talkSpansOf(buffer, 0) });
        setFileError("");
      } catch (err: any) {
        if (!ac.signal.aborted) setFileError(err?.message || "Could not read the sound of this file.");
      }
    }, 400);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [file, from, to, rangeProblem]);

  // ---------------------------------------------------------------- the commentator
  const [name, setName] = useState("");
  const [pictureMode, setPictureMode] = useState<"upload" | "roblox">("upload");
  const [picture, setPicture] = useState<string | null>(null);
  const [robloxName, setRobloxName] = useState("");
  const [lookingUp, setLookingUp] = useState(false);
  const pictureUrl = useRef<string | null>(null);

  const choosePicture = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) return toast("Choose an image (PNG or JPG).");
    if (pictureUrl.current) URL.revokeObjectURL(pictureUrl.current);
    pictureUrl.current = URL.createObjectURL(f);
    setPicture(pictureUrl.current);
  };
  useEffect(
    () => () => {
      if (pictureUrl.current) URL.revokeObjectURL(pictureUrl.current);
    },
    []
  );

  const lookUp = async () => {
    const user = robloxName.trim();
    if (!/^[A-Za-z0-9_]{3,20}$/.test(user)) return toast("That is not a Roblox username (3 to 20 letters, numbers or underscores).");
    setLookingUp(true);
    try {
      const res = await fetch(`/api/sports/headshots?names=${encodeURIComponent(user)}`);
      const data = (await res.json()) as { headshots?: Record<string, string> };
      const url = data.headshots?.[user.toLowerCase()];
      if (!url) return toast(`No Roblox avatar found for "${user}".`);
      setPicture(url);
      if (!name.trim()) setName(user);
    } catch {
      toast("Could not reach Roblox. Try again, or upload the picture instead.");
    } finally {
      setLookingUp(false);
    }
  };

  // ---------------------------------------------------------------- the clip's details
  const [headline, setHeadline] = useState("");
  const [showName, setShowName] = useState(DEFAULT_SHOW);
  const [logo, setLogo] = useState<string | null>(null);
  const logoUrl = useRef<string | null>(null);
  const [day, setDay] = useState(toDayInput(new Date()));
  const [roState, setRoState] = useState("");
  const [adId, setAdId] = useState(suggestedAdId ?? "");
  const [sendAt, setSendAt] = useState("");
  const [existing, setExisting] = useState<{ id: string; name: string; art: string | null }[] | null>(null);
  useEffect(() => {
    fetch("/api/admin/posts/radio-shows/existing")
      .then((r) => r.json())
      .then((d: any) => setExisting(Array.isArray(d?.shows) ? d.shows : []))
      .catch(() => setExisting([]));
  }, []);
  const pickExisting = (id: string) => {
    const s = existing?.find((x) => x.id === id);
    if (!s) return;
    setShowName(s.name);
    setLogo(s.art);
  };
  const chooseLogo = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) return toast("Choose an image (PNG or JPG).");
    if (logoUrl.current) URL.revokeObjectURL(logoUrl.current);
    logoUrl.current = URL.createObjectURL(f);
    setLogo(logoUrl.current);
  };
  useEffect(
    () => () => {
      if (logoUrl.current) URL.revokeObjectURL(logoUrl.current);
    },
    []
  );

  // ---------------------------------------------------------------- the frame and the preview
  const [frame, setFrame] = useState<ClipFrame | null>(null);
  const [frameError, setFrameError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const [playhead, setPlayhead] = useState(0);
  const talk = React.useMemo(() => new Map([[PERSON_ID, audio?.talk ?? []]]), [audio]);
  const dateMs = React.useMemo(() => new Date(`${day || toDayInput(new Date())}T12:00:00`).getTime(), [day]);

  const buildFrame = useCallback(async () => {
    const ad = adId && adId !== NO_AD ? ads.find((a) => a.id === adId) : null;
    const adImg = ad ? await loadImage(ad.imageUrl) : null;
    return buildClipFrame({
      showName: showName.trim() || DEFAULT_SHOW,
      art: logo,
      date: dateMs,
      headline,
      people: [{ userId: PERSON_ID, name: name.trim() || "Commentator", avatar: picture }],
      ad: adImg,
      noAd: adId === NO_AD,
    });
  }, [ads, adId, showName, logo, dateMs, headline, name, picture]);

  useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      try {
        const f = await buildFrame();
        if (!alive) return;
        setFrame(f);
        setFrameError("");
      } catch (err: any) {
        if (alive) setFrameError(err?.message || "Could not draw the clip");
      }
    }, 150);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [buildFrame]);

  const length = audio?.buffer.duration ?? 0;
  useEffect(() => {
    const el = canvas.current;
    if (!el || !frame) return;
    el.width = frame.layout.width;
    el.height = frame.layout.height;
    paintClipFrame(el.getContext("2d")!, frame, audio?.peaks ?? null, length ? playhead / 1000 / length : 0, talk, playhead);
  }, [frame, audio, talk, playhead, length]);

  // ---------------------------------------------------------------- listening
  const [playing, setPlaying] = useState(false);
  const player = useRef<{ ctx: AudioContext; src: AudioBufferSourceNode; raf: number } | null>(null);
  const stop = useCallback(() => {
    const p = player.current;
    player.current = null;
    if (p) {
      cancelAnimationFrame(p.raf);
      try {
        p.src.stop();
      } catch {
        /* already stopped */
      }
      void p.ctx.close();
    }
    setPlaying(false);
  }, []);
  useEffect(() => stop, [stop]);
  const play = () => {
    if (playing) return stop();
    if (!audio) return;
    const ctx = new AudioContext();
    const src = ctx.createBufferSource();
    src.buffer = audio.buffer;
    src.connect(ctx.destination);
    const offset = playhead / 1000 >= length - 0.2 ? 0 : playhead / 1000;
    const t0 = ctx.currentTime + 0.05;
    src.start(t0, offset);
    src.onended = () => player.current?.src === src && (setPlayhead(0), stop());
    const tick = () => {
      setPlayhead((offset + Math.max(0, ctx.currentTime - t0)) * 1000);
      if (player.current) player.current.raf = requestAnimationFrame(tick);
    };
    player.current = { ctx, src, raf: requestAnimationFrame(tick) };
    setPlaying(true);
  };

  // ---------------------------------------------------------------- saving
  const [busy, setBusy] = useState<string | null>(null);

  const check = async (): Promise<string | null> => {
    if (!file) return "choose a video or audio file.";
    if (rangeProblem) return rangeProblem[0]!.toLowerCase() + rangeProblem.slice(1);
    if (!audio) return "wait until the sound is ready.";
    if (!name.trim()) return "type the commentator's name.";
    if (!picture) return "add the commentator's picture.";
    if (!headline.trim()) return "write a headline.";
    if (!roState) return "choose a Ro-State.";
    if (sendAt && !(new Date(sendAt).getTime() > Date.now() + 60_000)) return "pick a time in the future, or choose Right away.";
    if (adId && adId !== NO_AD && !ads.find((a) => a.id === adId)) return "its ad is no longer available. Pick another.";
    const f = await buildFrame();
    if (f.layout.headlineOverflow) return "the headline is longer than 3 lines. Please shorten it.";
    return null;
  };

  const render = async () => {
    const f = await buildFrame();
    return exportClip({
      frame: f,
      audio: audio!.buffer,
      peaks: audio!.peaks,
      talk,
      startMs: 0,
      onProgress: (p) => setBusy(`Rendering ${Math.round(p * 100)}%`),
    });
  };

  const save = async (asDraft: boolean) => {
    stop();
    const problem = await check();
    if (problem) return toast(problem[0]!.toUpperCase() + problem.slice(1));
    try {
      setBusy("Rendering 0%");
      const out = await render();
      setBusy("Uploading");
      const [videoUrl, imageUrl] = await Promise.all([uploadMedia(out.video, { kind: "final", name: "clip.mp4" }), uploadPoster(out.poster)]);
      const edit: RadioFileEdit = { v: "radio-file" };
      const noAd = adId === NO_AD;
      const payload: Record<string, unknown> = {
        headline: headline.trim(),
        body: "",
        logo: "",
        roState,
        adId: noAd ? null : adId || null,
        noAd,
        backgroundUrl: null,
        mediaType: "video",
        imageUrl,
        videoUrl,
        videoEdit: JSON.stringify(edit),
      };
      if (asDraft) payload.draft = true;
      else if (sendAt) payload.scheduledAt = new Date(sendAt).getTime();
      const res = await fetch("/api/admin/posts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const data = (await res.json()) as any;
      if (!res.ok) throw new Error(data.error || "Failed to save the clip");
      if (data.discordWarning) toast(`The clip was saved, but sending it to Discord failed:\n${data.discordWarning}\nUse Resend on the post to try again.`);
      toast(asDraft ? "Draft saved." : "Clip sent.");
      router.push("/admin/posts");
    } catch (err: any) {
      toast(err?.message || "Could not save the clip");
    } finally {
      setBusy(null);
    }
  };

  const download = async () => {
    stop();
    const problem = await check();
    if (problem) return toast(problem[0]!.toUpperCase() + problem.slice(1));
    try {
      setBusy("Rendering 0%");
      const out = await render();
      const url = URL.createObjectURL(out.video);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${slug(headline)}.mp4`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (err: any) {
      toast(err?.message || "Could not create the video");
    } finally {
      setBusy(null);
    }
  };

  const adLabel = (a: any) => `${a.organizerName} · ${a.title} (${a.impressionsLeft === null ? "unlimited" : `${a.impressionsLeft} left`})`;
  const headlineLines = frame?.layout.headlineLines.length ?? 0;

  return (
    <Screen>
      <PageBar
        crumb={{
          href: "/admin/posts",
          label: "Posts",
          onClick: (e) => {
            e.preventDefault();
            leave();
          },
        }}
        title="New radio clips"
        tools={seg}
        end={
          <>
            <button type="button" className="btn ghost hide-m" disabled={!!busy} onClick={() => save(true)}>
              Save drafts
            </button>
            <button type="button" className="btn hide-m" disabled={!!busy} onClick={download} title="Download without saving">
              <Download className="ic" />
              Download clip 1
            </button>
            <button type="button" className="btn primary lg hide-m" disabled={!!busy} onClick={() => save(false)}>
              {busy ? "Working…" : "Send 1 clip for approval"}
            </button>
          </>
        }
        mrow={seg}
      />
      <Body>
        <div className="creator video rclip">
          <div className="stage">
            <canvas ref={canvas} width={1024} height={1024} />
            {frameError && <div className="err">{frameError}</div>}
          </div>

          <div className="creator-form">
            <div className="rc-head">
              <span className="cnum">1</span>
              <div className="grow">
                <div className="b">Clip 1</div>
                {file && !rangeProblem && (
                  <div className="t12 muted">
                    {clockOf(from * 1000)} to {clockOf(to * 1000)} · {Math.round(to - from)} s
                  </div>
                )}
              </div>
            </div>
            <Field label="Video or audio file">
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <label className="btn">
                  {reading ? <Loader2 className="ic spin" /> : <FileAudio className="ic" />}
                  {file ? "Change file" : "Choose file"}
                  <input type="file" accept="video/*,audio/*,.mkv,.m4a,.flac,.opus" hidden onChange={(e) => void chooseFile(e.target.files?.[0])} />
                </label>
                {file && (
                  <span className="t12 muted trunc" style={{ minWidth: 0 }}>
                    {file.name} · {clockOf(duration * 1000)}
                  </span>
                )}
              </div>
              {fileError && <div className="err">{fileError}</div>}
            </Field>
            {file && (
              <Field label="Part to use" help={rangeProblem || undefined}>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input className="input" style={{ width: 90 }} value={fromText} onChange={(e) => setFromText(e.target.value)} aria-label="From" placeholder="0:00" />
                  <span className="muted">to</span>
                  <input className="input" style={{ width: 90 }} value={toText} onChange={(e) => setToText(e.target.value)} aria-label="To" placeholder="0:30" />
                  <button type="button" className="vplay" aria-label={playing ? "Pause" : "Play"} onClick={play} disabled={!audio}>
                    {!audio && !rangeProblem ? <Loader2 className="ic spin" /> : playing ? <Pause className="ic" /> : <Play className="ic" />}
                  </button>
                </div>
              </Field>
            )}
            <Field label="Commentator">
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" aria-label="Commentator name" />
              <div style={{ marginTop: 8, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <Seg
                  value={pictureMode}
                  onChange={setPictureMode}
                  options={[
                    { value: "upload", label: "Upload a picture" },
                    { value: "roblox", label: "Roblox username" },
                  ]}
                  label="Picture from"
                />
                {picture && <img src={picture} alt="" style={{ width: 36, height: 36, borderRadius: "50%", objectFit: "cover" }} />}
              </div>
              <div style={{ marginTop: 8, display: "flex", gap: 8 }}>
                {pictureMode === "upload" ? (
                  <label className="btn">
                    {picture ? "Change picture" : "Choose picture"}
                    <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => choosePicture(e.target.files?.[0])} />
                  </label>
                ) : (
                  <>
                    <input
                      className="input"
                      style={{ minWidth: 0, flex: 1 }}
                      value={robloxName}
                      onChange={(e) => setRobloxName(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), void lookUp())}
                      placeholder="Roblox username"
                      aria-label="Roblox username"
                    />
                    <button type="button" className="btn" disabled={lookingUp || !robloxName.trim()} onClick={() => void lookUp()}>
                      {lookingUp ? <Loader2 className="ic spin" /> : null} Get avatar
                    </button>
                  </>
                )}
              </div>
            </Field>
            <Field
              label={
                <span style={{ display: "flex", justifyContent: "space-between" }}>
                  Headline
                  <span className={frame?.layout.headlineOverflow ? "err" : "help"} style={{ fontWeight: 400 }}>
                    {frame?.layout.headlineOverflow ? "Too long: only 3 lines fit" : `${headline.trim() ? headlineLines : 0} of 3 lines`}
                  </span>
                </span>
              }
            >
              <textarea
                value={headline}
                onChange={(e) => setHeadline(e.target.value.replace(/\s*\n+\s*/g, " "))}
                onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
                rows={2}
                className="textarea"
                style={{ resize: "vertical" }}
                placeholder="What was said"
              />
            </Field>
            <Field label="Ro-State">
              <div className="states" role="radiogroup" aria-label="Ro-State">
                {RO_STATES.map((s) => (
                  <button key={s.key} type="button" role="radio" aria-checked={roState === s.key} className={roState === s.key ? "on" : ""} onClick={() => setRoState(s.key)}>
                    {s.label}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Ad" help="The clip uses one of the ad's impressions. Auto picks the next ad in rotation.">
              <div style={{ display: "flex", gap: 8 }}>
                <Select value={adId} onChange={(e) => setAdId(e.target.value)} className="select h-9 min-w-0 flex-1" aria-label="Ad">
                  <option value="">Placeholder (&quot;your advertisement here&quot;)</option>
                  <option value={NO_AD}>No ad</option>
                  {ads.map((a) => (
                    <option key={a.id} value={a.id} disabled={!a.imageUrl.startsWith("/")}>
                      {adLabel(a)}
                    </option>
                  ))}
                </Select>
                <button type="button" className="btn" disabled={!suggestedAdId} onClick={() => suggestedAdId && setAdId(suggestedAdId)} title="Pick the next ad in rotation">
                  <Shuffle className="ic" /> Auto
                </button>
              </div>
            </Field>
            <Field label="When" help={sendAt ? "Goes to #ftn-plus and #leadership at this time, then waits for approval like any post." : "Sent to Discord for approval as soon as you press Send."}>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <Seg
                  value={sendAt ? "later" : "now"}
                  onChange={(v) => setSendAt(v === "now" ? "" : toLocalInput(new Date(Date.now() + 3_600_000)))}
                  options={[
                    { value: "now", label: "Right away" },
                    { value: "later", label: "Later" },
                  ]}
                  label="When"
                />
                {sendAt && <DateTimeInput type="datetime-local" value={sendAt} min={toLocalInput(new Date())} onChange={(e) => setSendAt(e.target.value)} className={cn(DT_CLASS, "rc-when")} placeholder="Pick a date and time" />}
              </div>
            </Field>
            <Field label="From">
              {existing && existing.length > 0 && (
                <Select value="" onChange={(e) => pickExisting(e.target.value)} className="select h-9 min-w-0 w-full" aria-label="Use an existing show" style={{ marginBottom: 8 }}>
                  <option value="">Use an existing show&apos;s name and logo…</option>
                  {existing.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </Select>
              )}
              <input className="input" value={showName} onChange={(e) => setShowName(e.target.value)} placeholder={DEFAULT_SHOW} aria-label="Name at the top" />
              <div style={{ marginTop: 8, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <input type="date" className="input" style={{ width: "auto" }} value={day} onChange={(e) => setDay(e.target.value)} aria-label="Date" />
                <label className="btn sm">
                  {logo ? "Change logo" : "Add a logo"}
                  <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => chooseLogo(e.target.files?.[0])} />
                </label>
                {logo && (
                  <button type="button" className="btn sm ghost" onClick={() => setLogo(null)}>
                    Remove logo
                  </button>
                )}
              </div>
            </Field>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="btn sm" onClick={back}>
                <ArrowLeft className="ic" /> Change source
              </button>
            </div>
            {busy && (
              <div className="vrender">
                <Loader2 className="ic spin" /> {busy}
              </div>
            )}
          </div>
        </div>
        <div className="creator-send">
          <button type="button" className="btn" disabled={!!busy} onClick={() => save(true)}>
            Save drafts
          </button>
          <button type="button" className="btn primary" disabled={!!busy} onClick={() => save(false)}>
            {busy ? "Working…" : "Send 1 clip"}
          </button>
        </div>
      </Body>
    </Screen>
  );
}
