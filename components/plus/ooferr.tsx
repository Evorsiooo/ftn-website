"use client";
// Ooferr Sports on FTN+: the hub, and the pieces the home, watch and sports pages borrow.
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { fmtTime } from "@/components/sports/sports-ui";
import { useFTNPlus } from "@/lib/ftnplus-context";
import { watchPath } from "@/lib/plus-links";
import {
  competition, isOoferrBroadcast, matchName, ooferrLink, ooferrTarget,
  OOFERR_ART, OOFERR_CHANNEL_ID, OOFERR_SITE, type Competition,
} from "@/lib/partners/ooferr";
import { duration, toVideo, type PlusVideo } from "./cards";
import { LiveMark } from "./live";

export const OOFERR_HUB = "/plus/sports/ooferr";

type Airing = { id: string; title: string; description: string | null; youtubeId: string | null; onStream: boolean; start: string };

const HOUR = 3600_000;
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" });
const when = (iso: string) => `${dayFmt.format(new Date(iso))} · ${fmtTime(iso)}`;

export function ExternalIcon() {
  return (
    <svg className="oo-ext" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden>
      <path d="M7 17 17 7M9 7h8v8" />
    </svg>
  );
}

function Out({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) {
  return (
    <a href={href} className={className} target="_blank" rel="noopener noreferrer">
      {children}
      <ExternalIcon />
    </a>
  );
}

/** Their videos, their broadcasts still to come, and any game link staff pasted on the schedule. */
export function useOoferr() {
  const { allVideos } = useFTNPlus();
  const videos = useMemo(() => allVideos.filter((v: any) => v.channelId === OOFERR_CHANNEL_ID).map(toVideo), [allVideos]);
  const [airings, setAirings] = useState<Airing[]>([]);
  useEffect(() => {
    const from = new Date(Date.now() - 12 * HOUR);
    const to = new Date(from.getTime() + 30 * 24 * HOUR);
    fetch(`/api/schedule?from=${from.toISOString()}&to=${to.toISOString()}`)
      .then((r) => r.json() as Promise<{ schedule?: Airing[] }>)
      .then((d) => setAirings(d.schedule ?? []))
      .catch(() => {});
  }, []);
  const ids = useMemo(() => new Set(videos.map((v) => v.id)), [videos]);
  const upcoming = useMemo(
    () => airings.filter((a) => a.onStream && Date.parse(a.start) > Date.now() && isOoferrBroadcast(a, ids)).slice(0, 3),
    [airings, ids]
  );
  const linkFor = (v: PlusVideo) =>
    ooferrTarget(v.title, ooferrLink(airings.find((a) => a.youtubeId === v.id && ooferrLink(a.description))?.description));
  return { videos, upcoming, linkFor };
}

const GROUPS: { group: Competition["group"]; name: string; logo?: string; link: [string, string] }[] = [
  { group: "bfc", name: "BFC", logo: "bfc.png", link: ["League tables", "/standings"] },
  { group: "prospects", name: "Prospects", logo: "prospects.png", link: ["League tables", "/standings"] },
  { group: "rmma", name: "RMMA", logo: "rmma.png", link: ["Rankings", "/rankings"] },
  { group: "bmhl", name: "BMHL", logo: "bmhl.png", link: ["Ooferr Sports", "/"] },
  { group: "other", name: "More", link: ["Ooferr Sports", "/"] },
];

/** The hub. `children` go under it: FTN's own leagues when the hub is the main Sports page. */
export function OoferrHub({ children }: { children?: React.ReactNode }) {
  const { loadingLibrary } = useFTNPlus();
  const { videos, upcoming, linkFor } = useOoferr();
  const top = videos.find((v) => v.live) ?? videos[0];
  const target = top && linkFor(top);

  return (
    <main className="page">
      <div className="oo-band">
        <h1>
          <img src={`${OOFERR_ART}/logo.png`} alt="Ooferr Sports" />
        </h1>
        <Out href={OOFERR_SITE} className="oo-btn">
          Visit Ooferr Sports
        </Out>
      </div>

      {top && target ? (
        <div className="oo-feat">
          <Link href={watchPath(top.id)} className="pic">
            <img src={top.thumb} alt="" />
            {top.live && <LiveMark />}
          </Link>
          <div>
            <h2 className="h2">{matchName(top.title)}</h2>
            <p>{competition(top.title).name}</p>
            <div className="oo-acts">
              <Link href={watchPath(top.id)} className="btn main">
                Watch
              </Link>
              <Out href={target.href} className="btn sec">
                {target.label}
              </Out>
            </div>
          </div>
        </div>
      ) : (
        !loadingLibrary && <div className="empty">Ooferr Sports broadcasts show up here.</div>
      )}

      {upcoming.length > 0 && (
        <>
          <h2 className="h2" style={{ margin: "40px 0 16px" }}>
            Coming up
          </h2>
          {/* the same rows as "Coming up" on the Sports page */}
          <div className="upnexts">
            {upcoming.map((a) => {
              const t = ooferrTarget(a.title, ooferrLink(a.description));
              return (
                <a key={a.id} href={t.href} className="upnext" target="_blank" rel="noopener noreferrer">
                  <div className="num" style={{ font: "600 15px/1.3 var(--body)" }}>
                    {dayFmt.format(new Date(a.start))}
                    <br />
                    <span className="muted">{fmtTime(a.start)}</span>
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ font: "700 18px/1.25 var(--body)" }}>{matchName(a.title)}</div>
                    <div className="muted" style={{ fontSize: 14 }}>
                      {[competition(a.title).name, t.label].filter(Boolean).join(" · ")}
                      <ExternalIcon />
                    </div>
                  </div>
                </a>
              );
            })}
          </div>
        </>
      )}

      {GROUPS.map((g) => {
        const list = videos.filter((v) => competition(v.title).group === g.group).slice(0, 4);
        if (!list.length) return null;
        return (
          <section key={g.group}>
            <div className="oo-head">
              {g.logo && <img src={`${OOFERR_ART}/${g.logo}`} alt="" />}
              <h2 className="h2">{g.name}</h2>
              <Out href={OOFERR_SITE + g.link[1]}>{g.link[0]}</Out>
            </div>
            <div className="oo-grid">
              {list.map((v) => (
                <Link key={v.id} href={watchPath(v.id)}>
                  <span className="th">
                    <img src={v.thumb} alt="" loading="lazy" />
                    {v.live ? <LiveMark /> : v.durationSec > 0 && <span className="dur">{duration(v.durationSec)}</span>}
                  </span>
                  <span className="t">{v.title.replace(/^BFC on Ooferr Sports \| /i, "").replace(/ \| /g, " · ")}</span>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
      {children}
    </main>
  );
}

/** The blue strip: the watch page's link out, the home page's "next game", and the way in from Sports. */
export function OoferrStrip({ title, sub, action, href, className }: { title: string; sub?: string; action: string; href: string; className?: string }) {
  const external = href.startsWith("http");
  return (
    <div className={`oo-strip ${className ?? ""}`}>
      <img src={`${OOFERR_ART}/${external ? "mark" : "logo"}.png`} alt="Ooferr Sports" />
      <div className="tx">
        <div className="t">{title}</div>
        {sub && <div className="s">{sub}</div>}
      </div>
      {external ? (
        <Out href={href} className="oo-btn">
          {action}
        </Out>
      ) : (
        <Link href={href} className="oo-btn">
          {action}
        </Link>
      )}
    </div>
  );
}

/** Home page: their next broadcast, when one is on the schedule. */
export function OoferrNext() {
  const { upcoming } = useOoferr();
  const next = upcoming[0];
  if (!next) return null;
  return (
    <OoferrStrip
      className="home"
      title={`Next: ${matchName(next.title)}`}
      sub={[when(next.start), competition(next.title).name].filter(Boolean).join(" · ")}
      action="Ooferr Sports hub"
      href={OOFERR_HUB}
    />
  );
}
