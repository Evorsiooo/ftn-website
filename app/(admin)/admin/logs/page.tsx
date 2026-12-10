"use client";
import React, { useCallback, useEffect, useState } from "react";
import { AdminAuthGuard } from "@/components/admin/admin-auth-guard";
import { Body, Loading, PageBar, Pill, Screen, Seg, ago, formatWhen } from "@/components/admin/ui";

const canSee = (roles: string[] = []) => roles.includes("site_admin");

type ErrorLine = { id: string; area: string; level: "error" | "warning"; message: string; detail: string | null; importId: string | null; count: number; createdAt: string; lastAt: string };
type Activity = { id: number; at: string; who: string; via: "web" | "ai"; action: string; summary: string | null; status: string };

const AREAS: Record<string, string> = {
  download: "Downloads",
  import: "Imports",
  studio: "Studio",
  library: "Library page",
  radio: "Radio",
  route: "Server",
  sync: "Background jobs",
  client: "Browser",
};
const STATUS: Record<string, { tone: "green" | "red" | "amber" | "grey"; label: string }> = {
  ok: { tone: "green", label: "Done" },
  error: { tone: "red", label: "Failed" },
  pending: { tone: "amber", label: "Waiting" },
  cancelled: { tone: "grey", label: "Cancelled" },
  sent: { tone: "grey", label: "Sent" },
};

export default function LogsPage() {
  const [tab, setTab] = useState<"errors" | "activity">("errors");
  const [area, setArea] = useState("");
  const [via, setVia] = useState<"all" | "ai" | "web">("all");
  const [errors, setErrors] = useState<ErrorLine[] | null>(null);
  const [activity, setActivity] = useState<Activity[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [failed, setFailed] = useState("");

  // One read when the tab or a filter changes, and when "Refresh" is pressed: nothing polls.
  const load = useCallback(
    async (more = false) => {
      setFailed("");
      try {
        if (tab === "errors") {
          const r = await fetch(`/api/admin/logs?tab=errors${area ? `&area=${area}` : ""}`, { cache: "no-store" });
          const d: any = await r.json();
          if (!r.ok) throw new Error(d?.error || "Could not load");
          setErrors(d.errors);
        } else {
          const r = await fetch(`/api/admin/logs?tab=activity${via !== "all" ? `&via=${via}` : ""}${more && next ? `&before=${next}` : ""}`, { cache: "no-store" });
          const d: any = await r.json();
          if (!r.ok) throw new Error(d?.error || "Could not load");
          setActivity((cur) => (more && cur ? [...cur, ...d.activity] : d.activity));
          setNext(d.next);
        }
      } catch (e: any) {
        setFailed(e.message || "Could not load");
      }
    },
    [tab, area, via, next]
  );
  useEffect(() => {
    void load();
  }, [tab, area, via]);

  const filters = (
    <>
      <Seg
        value={tab}
        onChange={setTab}
        options={[
          { value: "errors", label: "Errors" },
          { value: "activity", label: "Activity" },
        ]}
        label="Show"
      />
      {tab === "errors" ? (
        <select className="select sm" value={area} onChange={(e) => setArea(e.target.value)} aria-label="Area">
          <option value="">All areas</option>
          {Object.entries(AREAS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      ) : (
        <Seg
          value={via}
          onChange={setVia}
          options={[
            { value: "all", label: "All" },
            { value: "ai", label: "AI" },
            { value: "web", label: "People" },
          ]}
        />
      )}
      <button type="button" className="btn sm" onClick={() => load()}>
        Refresh
      </button>
    </>
  );

  return (
    <AdminAuthGuard requiredPermission={canSee} featureTitle="Logs">
      <Screen>
        <PageBar title="Logs" tools={<span className="hide-m" style={{ display: "contents" }}>{filters}</span>} mrow={filters} />
        <Body scroll>
          <div className="formcol">
            <p className="help">
              {tab === "errors"
                ? "What failed, newest first: songs that didn't download (with the downloader's reason), server errors, errors the Studio and Library pages caught, and background jobs. The same failure within 10 minutes is one line with a count. The last 1,000 lines or 30 days are kept."
                : "Admin actions by people and AIs, newest first. Website actions show what was sent, not whether it worked."}
            </p>
            {failed && <div className="empty">{failed}</div>}
            {tab === "errors" &&
              (errors === null ? (
                <Loading />
              ) : errors.length === 0 ? (
                <div className="rows">
                  <div className="r muted">Nothing has failed.</div>
                </div>
              ) : (
                <div className="rows">
                  {errors.map((e) => (
                    <button key={e.id} type="button" className="r" style={{ textAlign: "left", width: "100%" }} onClick={() => setOpen(open === e.id ? null : e.id)}>
                      <div className="grow" style={{ minWidth: 0 }}>
                        <div className={open === e.id ? undefined : "trunc"} style={{ overflowWrap: "anywhere" }}>
                          {e.message}
                        </div>
                        <div className="t12 muted trunc">
                          {AREAS[e.area] || e.area} · {formatWhen(e.lastAt)} ({ago(e.lastAt)}){e.count > 1 ? ` · ${e.count} times` : ""}
                        </div>
                        {open === e.id && e.detail && (
                          <div className="t12 muted" style={{ overflowWrap: "anywhere", marginTop: 4 }}>
                            {e.detail}
                          </div>
                        )}
                      </div>
                      {e.level === "warning" ? <Pill tone="amber">Warning</Pill> : <Pill tone="red">Error</Pill>}
                    </button>
                  ))}
                </div>
              ))}
            {tab === "activity" &&
              (activity === null ? (
                <Loading />
              ) : activity.length === 0 ? (
                <div className="rows">
                  <div className="r muted">Nothing yet.</div>
                </div>
              ) : (
                <>
                  <div className="rows">
                    {activity.map((a) => {
                      const s = STATUS[a.status] || STATUS.sent;
                      return (
                        <div key={a.id} className="r">
                          <div className="grow" style={{ minWidth: 0 }}>
                            <div className="trunc">{a.summary || a.action}</div>
                            <div className="t12 muted trunc">
                              {a.who} · {formatWhen(a.at)}
                            </div>
                          </div>
                          <Pill tone={s.tone}>{s.label}</Pill>
                        </div>
                      );
                    })}
                  </div>
                  {next && (
                    <button type="button" className="btn sm ghost" onClick={() => load(true)} style={{ marginTop: 8 }}>
                      Show older
                    </button>
                  )}
                </>
              ))}
          </div>
        </Body>
      </Screen>
    </AdminAuthGuard>
  );
}
