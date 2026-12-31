"use client";
import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { usePlusNowPoll } from "@/components/plus-promo/use-plus-now";
import { SwimlaneVideo } from "@/components/ott/ott-swimlane";

export interface CustomSwimlaneData {
  id: string;
  title: string;
  videos: any[];
}

export interface FTNPlusContextType {
  featuredVideo: any | null;
  trendingVideos: SwimlaneVideo[];
  /** Trending as the API's rows (live streams first, then most viewed this week). */
  trendingRaw: any[];
  customSwimlanes: CustomSwimlaneData[];
  allVideos: any[];
  loadingLibrary: boolean;
  /** The streams live right now (up to 3), re-checked while the page is open; null until first known. */
  liveIds: string[] | null;
  error: string | null;
  refreshLibrary: () => Promise<void>;
}

const FTNPlusContext = createContext<FTNPlusContextType | undefined>(undefined);

export function FTNPlusProvider({ children }: { children: React.ReactNode }) {
  const [featuredVideo, setFeaturedVideo] = useState<any | null>(null);
  const [trendingVideos, setTrendingVideos] = useState<SwimlaneVideo[]>([]);
  const [trendingRaw, setTrendingRaw] = useState<any[]>([]);
  const [customSwimlanes, setCustomSwimlanes] = useState<CustomSwimlaneData[]>([]);
  const [allVideos, setAllVideos] = useState<any[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchVideos = useCallback(async (retryCount = 0, live?: string) => {
    try {
      setError(null);
      // `live` names the streams now on, so the edge cache can't answer with the list from before they changed.
      const res =
        live === undefined
          ? await fetch("/api/plus/videos")
          : await fetch(`/api/plus/videos?live=${encodeURIComponent(live)}`, { cache: "no-store" });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as any;
      if (data) {
        if (data.featuredVideo) {
          setFeaturedVideo(data.featuredVideo);
        } else if (Array.isArray(data.videos) && data.videos.length > 0) {
          setFeaturedVideo(data.videos[0]);
        } else {
          setFeaturedVideo(null);
        }

        if (Array.isArray(data.videos)) {
          setAllVideos(data.videos);
        }

        if (Array.isArray(data.trendingVideos)) {
          const mappedTrending: SwimlaneVideo[] = data.trendingVideos.map((v: any) => ({
            id: v.youtubeId || v.id,
            title: v.title,
            category: v.channelTitle || "FTN+",
            thumbnailUrl: v.thumbnailUrl,
            channelId: v.channelId,
            channelTitle: v.channelTitle,
            channelLogoUrl: v.channelLogoUrl,
            duration: v.isLive ? "LIVE" : "HD",
            isLive: v.isLive,
          }));
          setTrendingVideos(mappedTrending);
          setTrendingRaw(data.trendingVideos);
        }

        if (Array.isArray(data.customSwimlanes)) {
          setCustomSwimlanes(data.customSwimlanes);
        }
      }
      setLoadingLibrary(false);
    } catch (err: any) {
      console.warn(`FTNPlus fetch attempt ${retryCount + 1} failed:`, err);
      // Automatic retry with exponential backoff if initial attempt fails
      if (retryCount < 2) {
        setTimeout(() => {
          fetchVideos(retryCount + 1, live);
        }, (retryCount + 1) * 800);
      } else {
        setError(err?.message || "Failed to load library");
        setLoadingLibrary(false);
      }
    }
  }, []);

  useEffect(() => {
    fetchVideos();
  }, [fetchVideos]);

  // A stream started or ended since the library was loaded: load it again.
  const { data: now, loaded: nowLoaded } = usePlusNowPoll();
  const nowKey = nowLoaded ? now.live.map((v) => v.id).sort().join(",") : null;
  const liveIds = React.useMemo(() => (nowKey === null ? null : nowKey.split(",").filter(Boolean)), [nowKey]);
  const reloadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!liveIds || loadingLibrary) return;
    const shown = new Set<string>(allVideos.filter((v: any) => v.isLive).map((v: any) => v.youtubeId || v.id));
    // /api/plus/now names at most 3, so with 3 a longer list in the library is not a difference.
    const same = liveIds.every((id) => shown.has(id)) && (liveIds.length >= 3 || shown.size === liveIds.length);
    if (same) {
      reloadedFor.current = null;
    } else if (reloadedFor.current !== nowKey) {
      reloadedFor.current = nowKey;
      fetchVideos(0, nowKey!);
    }
  }, [liveIds, nowKey, allVideos, loadingLibrary, fetchVideos]);

  return (
    <FTNPlusContext.Provider
      value={{
        featuredVideo,
        trendingVideos,
        trendingRaw,
        customSwimlanes,
        allVideos,
        loadingLibrary,
        liveIds,
        error,
        refreshLibrary: async () => fetchVideos(0),
      }}
    >
      {children}
    </FTNPlusContext.Provider>
  );
}

export function useFTNPlus() {
  const context = useContext(FTNPlusContext);
  if (!context) {
    throw new Error("useFTNPlus must be used within an FTNPlusProvider");
  }
  return context;
}
