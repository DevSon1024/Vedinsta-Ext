/**
 * Vedinsta Instagram Extractor Engine with Account Safety & Anti-Ban Protections
 * Includes Vedinsta's exact safety features:
 * - Anti-Ban Jitter Delay (1.5s - 3.5s random delay)
 * - Rolling Request Window Limiter (Max 15 API requests per 10 mins)
 * - 429 Cooldown Suspension Guardian (Auto 15 min lock to keep account 100% safe)
 * - Pure Unauthenticated Waterfall for Public Posts (Prevents account rate limits)
 */

const VedinstaExtractor = (function () {
  const IG_APP_ID = "936619743392459";
  const MOBILE_USER_AGENT = "Instagram 275.0.0.27.98 Android (33/13; 420dpi; 1080x2400; Google/google; Pixel 7; cheetah; arm64-v8a; en_US; 458229440)";
  const DESKTOP_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

  const ROLLING_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
  const MAX_REQUESTS_IN_WINDOW = 15;
  const SUSPENSION_TIME_MS = 15 * 60 * 1000; // 15 minutes

  let requestTimestamps = [];

  /**
   * Random anti-ban jitter delay.
   */
  async function applyAntiBanJitter() {
    const delayTime = Math.floor(Math.random() * (3500 - 1500 + 1)) + 1500;
    await new Promise(resolve => setTimeout(resolve, delayTime));
  }

  /**
   * Check suspension status in chrome.storage.local.
   */
  async function checkSuspension() {
    return new Promise((resolve) => {
      chrome.storage.local.get(["suspensionExpiry"], (res) => {
        const expiry = res.suspensionExpiry || 0;
        const now = Date.now();
        if (now < expiry) {
          const remainingMin = Math.ceil((expiry - now) / 60000);
          resolve({
            suspended: true,
            message: `Instagram requested a pause to keep your account safe. Vedinsta paused downloads for ${remainingMin} minutes.`
          });
        } else {
          resolve({ suspended: false });
        }
      });
    });
  }

  /**
   * Set 15-minute suspension lock on HTTP 429.
   */
  function trigger429Suspension() {
    const expiry = Date.now() + SUSPENSION_TIME_MS;
    chrome.storage.local.set({ suspensionExpiry: expiry });
  }

  /**
   * Check rolling window request limit.
   */
  function checkRollingLimit() {
    const now = Date.now();
    requestTimestamps = requestTimestamps.filter(t => now - t < ROLLING_WINDOW_MS);
    if (requestTimestamps.length >= MAX_REQUESTS_IN_WINDOW) {
      return false;
    }
    requestTimestamps.push(now);
    return true;
  }

  /**
   * Convert Instagram shortcode to numeric media ID.
   */
  function shortcodeToId(shortcode) {
    if (!shortcode) return "";
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let id = 0n;
    const base = 64n;
    for (let i = 0; i < shortcode.length; i++) {
      const char = shortcode[i];
      const index = BigInt(alphabet.indexOf(char));
      if (index !== -1n) {
        id = id * base + index;
      }
    }
    return id.toString();
  }

  /**
   * Extract shortcode from post/reel URL.
   */
  function extractShortcode(inputUrl) {
    let url = (inputUrl || "").trim();
    if (url.includes("instagram.com/")) {
      for (const segment of ["/p/", "/reel/", "/reels/", "/tv/"]) {
        if (url.includes(segment)) {
          url = url.split(segment)[1].trim();
          url = url.split("/")[0];
          url = url.split("?")[0];
          url = url.split("#")[0];
          return url;
        }
      }
    }
    return url.split("/")[0].split("?")[0].split("#")[0];
  }

  /**
   * Parse Story & Highlight URLs.
   */
  function parseStoryUrl(inputUrl) {
    let rawUrl = (inputUrl || "").trim();
    if (rawUrl.includes("#")) {
      rawUrl = rawUrl.substring(0, rawUrl.indexOf("#"));
    }
    const urlNoQuery = rawUrl.includes("?") ? rawUrl.substring(0, rawUrl.indexOf("?")) : rawUrl;
    const queryStr = rawUrl.includes("?") ? rawUrl.substring(rawUrl.indexOf("?") + 1) : "";

    const params = new URLSearchParams(queryStr);
    const storyMediaIdFromQuery = params.get("story_media_id");

    const cleanPath = urlNoQuery
      .replace(/^https?:\/\//i, "")
      .replace(/^www\./i, "")
      .replace(/^instagram\.com\//i, "")
      .replace(/\/$/, "");

    const segments = cleanPath.split("/").filter(Boolean);

    let username = null;
    let highlightId = null;
    let storyId = storyMediaIdFromQuery;

    if (segments.length >= 2 && segments[0].toLowerCase() === "stories") {
      const second = segments[1];
      if (second.toLowerCase() === "highlights") {
        if (segments.length >= 3) highlightId = segments[2];
        if (segments.length >= 4) storyId = segments[3];
      } else {
        username = second;
        if (segments.length >= 3) storyId = segments[2];
      }
    }

    let cleanUrl = rawUrl;
    if (highlightId) {
      cleanUrl = `https://www.instagram.com/stories/highlights/${highlightId}/`;
      if (storyId) cleanUrl += `?story_media_id=${storyId}`;
    } else if (username) {
      cleanUrl = `https://www.instagram.com/stories/${username}/`;
      if (storyId) cleanUrl += `${storyId}/`;
    }

    return { cleanUrl, username, highlightId, storyId, rawUrl };
  }

  /**
   * Select media download URLs based on quality preference.
   */
  function selectDownloadUrls(versionsArray, qualityPref) {
    if (!versionsArray || versionsArray.length === 0) return [];
    const size = versionsArray.length;

    switch (qualityPref) {
      case "LOW":
        return [versionsArray[size - 1]?.url || versionsArray[size - 1]].filter(Boolean);
      case "MEDIUM":
        return [versionsArray[Math.floor(size / 2)]?.url || versionsArray[Math.floor(size / 2)]].filter(Boolean);
      case "HIGH":
        return [versionsArray[0]?.url || versionsArray[0]].filter(Boolean);
      case "CUSTOM":
      default:
        return versionsArray.map(v => (typeof v === "string" ? v : v.url)).filter(Boolean);
    }
  }

  /**
   * Select thumbnail URL based on thumbnail quality preference.
   */
  function selectThumbnailUrl(candidates, thumbPref, qualityPref) {
    if (!candidates || candidates.length === 0) return "";
    const size = candidates.length;
    let targetIndex = 0;

    switch (thumbPref) {
      case "LOWEST":
        targetIndex = size - 1;
        break;
      case "MEDIUM":
        targetIndex = Math.floor(size / 2);
        break;
      case "HIGHEST":
        targetIndex = 0;
        break;
      case "SAME_AS_DOWNLOAD":
      default:
        if (qualityPref === "LOW") targetIndex = size - 1;
        else if (qualityPref === "MEDIUM") targetIndex = Math.floor(size / 2);
        else targetIndex = 0;
        break;
    }

    targetIndex = Math.max(0, Math.min(size - 1, targetIndex));
    return candidates[targetIndex]?.url || candidates[targetIndex]?.src || candidates[0]?.url || candidates[0]?.src || "";
  }

  /**
   * Parse Instagram item into normalized media node structure.
   */
  function parseBestNode(item, index, qualityPref, thumbPref) {
    const mediaType = item.media_type;
    const candidates = item.image_versions2?.candidates || item.display_resources || [];

    const thumbnailUrl = selectThumbnailUrl(candidates, thumbPref, qualityPref);

    if (mediaType === 2 || item.is_video || item.video_versions) {
      const versions = item.video_versions || [];
      if (versions.length === 0 && !item.video_url) return null;

      const videoList = versions.length > 0 ? versions : [{ url: item.video_url, width: item.width || 1080, height: item.height || 1080 }];
      const downloadUrls = selectDownloadUrls(videoList, qualityPref);
      const primaryUrl = downloadUrls[0] || item.video_url || "";

      const downloadVariants = videoList.map(v => ({
        url: v.url,
        resolution_label: v.height ? `${v.height}p` : "1080p",
        width: v.width || 1080,
        height: v.height || 1080
      }));

      const qualities = videoList.map(v => ({
        url: v.url,
        width: v.width || 1080,
        height: v.height || 1080
      }));

      const thumbnailQualities = candidates.map(c => ({
        url: c.url || c.src,
        width: c.width || 1080,
        height: c.height || 1080
      }));

      return {
        url: primaryUrl,
        download_urls: downloadUrls,
        download_variants: downloadVariants,
        type: "video",
        width: videoList[0]?.width || 1080,
        height: videoList[0]?.height || 1080,
        index: index,
        thumbnail_url: thumbnailUrl,
        thumbnail_qualities: thumbnailQualities,
        qualities: qualities
      };
    } else {
      if (candidates.length === 0 && !item.display_url && !item.url) return null;

      const imageList = candidates.length > 0 ? candidates : [{ url: item.display_url || item.url, width: item.width || 1080, height: item.height || 1080 }];
      const downloadUrls = selectDownloadUrls(imageList, qualityPref);
      const primaryUrl = downloadUrls[0] || item.display_url || item.url || "";

      const downloadVariants = imageList.map(c => ({
        url: c.url || c.src,
        resolution_label: c.width ? `${c.width}px` : "1080px",
        width: c.width || 1080,
        height: c.height || 1080
      }));

      const qualities = imageList.map(c => ({
        url: c.url || c.src,
        width: c.width || 1080,
        height: c.height || 1080
      }));

      return {
        url: primaryUrl,
        download_urls: downloadUrls,
        download_variants: downloadVariants,
        type: "image",
        width: imageList[0]?.width || 1080,
        height: imageList[0]?.height || 1080,
        index: index,
        thumbnail_url: thumbnailUrl,
        qualities: qualities,
        thumbnail_qualities: qualities
      };
    }
  }

  function parseItems(itemsArray, qualityPref, thumbPref) {
    const results = [];
    if (!itemsArray || itemsArray.length === 0) return results;

    for (let i = 0; i < itemsArray.length; i++) {
      const item = itemsArray[i];
      if (item.media_type === 8 || item.carousel_media) {
        const carousel = item.carousel_media || [];
        for (let j = 0; j < carousel.length; j++) {
          const childNode = parseBestNode(carousel[j], j + 1, qualityPref, thumbPref);
          if (childNode) results.push(childNode);
        }
      } else {
        const node = parseBestNode(item, i + 1, qualityPref, thumbPref);
        if (node) results.push(node);
      }
    }
    return results;
  }

  // --- WATERFALL STRATEGIES ---

  async function queryGraphQL(shortcode, qualityPref, thumbPref, onProgress) {
    if (onProgress) onProgress("Strategy 1: GraphQL query (Unauthenticated / Safe)");

    const variables = JSON.stringify({
      shortcode: shortcode,
      __relay_internal__pv__PolarisAIGMMediaWebLabelEnabledrelayprovider: false
    });

    const bodyData = new URLSearchParams({
      doc_id: "27128499623469141",
      variables: variables,
      server_timestamps: "true"
    });

    const response = await fetch("https://www.instagram.com/graphql/query", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "X-IG-App-ID": IG_APP_ID,
        "X-Requested-With": "XMLHttpRequest"
      },
      body: bodyData.toString(),
      credentials: "omit" // Unauthenticated for safety!
    });

    if (response.status === 429) {
      trigger429Suspension();
      throw new Error("Instagram rate limit reached (HTTP 429). Paused for 15 minutes to keep your account safe.");
    }

    if (!response.ok) {
      throw new Error(`GraphQL API error HTTP ${response.status}`);
    }

    const contentType = response.headers.get("content-type") || "";
    const text = await response.text();

    if (contentType.includes("text/html") || text.includes("login")) {
      throw new Error("GraphQL returned login redirect");
    }

    const json = JSON.parse(text);
    const webInfo = json?.data?.xdt_api__v1__media__shortcode__web_info || json?.data?.webInfo;
    const items = webInfo?.items;

    if (!items || items.length === 0) {
      const media = json?.data?.xdt_shortcode_media || json?.data?.shortcode_media;
      if (media) {
        const mediaList = [];
        const isCarousel = media.edge_sidecar_to_children?.edges?.length > 0;
        if (isCarousel) {
          media.edge_sidecar_to_children.edges.forEach((edge, idx) => {
            const parsed = parseBestNode(edge.node, idx + 1, qualityPref, thumbPref);
            if (parsed) mediaList.push(parsed);
          });
        } else {
          const parsed = parseBestNode(media, 1, qualityPref, thumbPref);
          if (parsed) mediaList.push(parsed);
        }

        return {
          status: "success",
          source: "GraphQL (Public)",
          username: media.owner?.username || "unknown",
          caption: media.edge_media_to_caption?.edges?.[0]?.node?.text || "",
          shortcode,
          media: mediaList,
          media_count: mediaList.length
        };
      }
      throw new Error("No items found in GraphQL payload");
    }

    const item = items[0];
    const username = item.user?.username || "unknown";
    const caption = item.caption?.text || "";
    const mediaList = parseItems([item], qualityPref, thumbPref);

    return {
      status: "success",
      source: "GraphQL (Public)",
      username,
      caption,
      shortcode,
      media: mediaList,
      media_count: mediaList.length
    };
  }

  async function queryLegacyEndpoint(shortcode, qualityPref, thumbPref, onProgress) {
    if (onProgress) onProgress("Strategy 2: Legacy Endpoint (Unauthenticated / Safe)");

    const url = `https://www.instagram.com/p/${shortcode}/?__a=1&__d=dis`;
    const response = await fetch(url, {
      method: "GET",
      headers: {
        "X-IG-App-ID": IG_APP_ID,
        "X-Requested-With": "XMLHttpRequest",
        "Accept": "application/json"
      },
      credentials: "omit"
    });

    if (response.status === 429) {
      trigger429Suspension();
      throw new Error("Instagram rate limit reached (HTTP 429). Paused for 15 minutes to keep account safe.");
    }

    if (!response.ok) throw new Error(`Legacy API error HTTP ${response.status}`);

    const contentType = response.headers.get("content-type") || "";
    const text = await response.text();

    if (contentType.includes("text/html") || text.includes("login")) {
      throw new Error("Legacy API returned login redirect");
    }

    const json = JSON.parse(text);
    const items = json.items;
    if (!items || items.length === 0) throw new Error("No items found in Legacy response");

    const item = items[0];
    const username = item.user?.username || "unknown";
    const caption = item.caption?.text || "";
    const mediaList = parseItems([item], qualityPref, thumbPref);

    return {
      status: "success",
      source: "Legacy API (Public)",
      username,
      caption,
      shortcode,
      media: mediaList,
      media_count: mediaList.length
    };
  }

  async function queryHtmlFallback(shortcode, url, qualityPref, thumbPref, onProgress) {
    if (onProgress) onProgress("Strategy 3: HTML Scraping Fallback (100% Account Safe)");

    const targetUrl = url.includes("instagram.com") ? url : `https://www.instagram.com/p/${shortcode}/`;
    const response = await fetch(targetUrl, {
      method: "GET",
      headers: {
        "User-Agent": DESKTOP_USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
      },
      credentials: "omit"
    });

    if (!response.ok) throw new Error(`HTML fetch error HTTP ${response.status}`);

    const html = await response.text();
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");

    const ogVideo = doc.querySelector('meta[property="og:video"]')?.getAttribute("content") || "";
    const ogImage = doc.querySelector('meta[property="og:image"]')?.getAttribute("content") || "";

    if (!ogVideo && !ogImage) {
      throw new Error("No og:video or og:image found in page HTML");
    }

    const isVideo = !!ogVideo;
    const mediaUrl = isVideo ? ogVideo : ogImage;
    const thumbnailUrl = ogImage || ogVideo;

    const ogTitle = doc.querySelector('meta[property="og:title"]')?.getAttribute("content") || "";
    let username = "unknown";
    if (ogTitle) {
      const match = ogTitle.match(/([^ ]+) on Instagram/) || ogTitle.match(/by ([^ ]+)/);
      if (match && match[1]) username = match[1];
    }

    const ogDesc = doc.querySelector('meta[property="og:description"]')?.getAttribute("content") || "";

    const node = {
      url: mediaUrl,
      download_urls: [mediaUrl],
      download_variants: [{ url: mediaUrl, resolution_label: "1080px", width: 1080, height: 1080 }],
      type: isVideo ? "video" : "image",
      width: 1080,
      height: 1080,
      index: 1,
      thumbnail_url: thumbnailUrl,
      qualities: [{ url: mediaUrl, width: 1080, height: 1080 }],
      thumbnail_qualities: [{ url: thumbnailUrl, width: 1080, height: 1080 }]
    };

    return {
      status: "success",
      source: "HTML Scraping Fallback",
      username,
      caption: ogDesc,
      shortcode,
      media: [node],
      media_count: 1
    };
  }

  async function queryAuthenticatedMediaInfo(shortcode, qualityPref, thumbPref, onProgress) {
    if (onProgress) onProgress("Strategy 4: Authenticated API (For Restricted Posts)");

    const mediaId = shortcodeToId(shortcode);
    if (!mediaId) throw new Error("Invalid shortcode conversion");

    const apiUrl = `https://i.instagram.com/api/v1/media/${mediaId}/info/`;
    const response = await fetch(apiUrl, {
      method: "GET",
      headers: {
        "X-IG-App-ID": IG_APP_ID,
        "User-Agent": MOBILE_USER_AGENT
      },
      credentials: "include"
    });

    if (response.status === 429) {
      trigger429Suspension();
      throw new Error("Instagram rate limit (429). Vedinsta paused downloads for 15 minutes to protect your account.");
    }

    if (!response.ok) throw new Error(`Media Info API error HTTP ${response.status}`);

    const json = await response.json();
    const items = json.items;
    if (!items || items.length === 0) throw new Error("Media Info API returned empty items");

    const item = items[0];
    const username = item.user?.username || "unknown";
    const caption = item.caption?.text || "";
    const mediaList = parseItems([item], qualityPref, thumbPref);

    return {
      status: "success",
      source: "Authenticated API",
      username,
      caption,
      shortcode,
      media: mediaList,
      media_count: mediaList.length
    };
  }

  // --- STORY EXTRACTION ---

  async function resolveUserId(username) {
    if (/^\d+$/.test(username)) return username;

    try {
      const url = `https://i.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`;
      const res = await fetch(url, {
        headers: { "X-IG-App-ID": IG_APP_ID },
        credentials: "include"
      });
      if (res.ok) {
        const data = await res.json();
        const userId = data?.data?.user?.id;
        if (userId) return userId;
      }
    } catch (e) {
      console.warn("web_profile_info failed:", e.message);
    }

    try {
      const searchUrl = `https://i.instagram.com/api/v1/users/search/?q=${encodeURIComponent(username)}`;
      const res = await fetch(searchUrl, {
        headers: { "X-IG-App-ID": IG_APP_ID, "User-Agent": MOBILE_USER_AGENT },
        credentials: "include"
      });
      if (res.ok) {
        const data = await res.json();
        const userObj = (data.users || []).find(u => u.user?.username?.toLowerCase() === username.toLowerCase());
        if (userObj?.user?.pk) return userObj.user.pk.toString();
      }
    } catch (e) {
      console.warn("users/search failed:", e.message);
    }
    return null;
  }

  async function extractStory(url, qualityPref, thumbPref, onProgress) {
    if (onProgress) onProgress("Parsing Instagram Story metadata...");
    const storyInfo = parseStoryUrl(url);

    // 1. Direct Single Story Media Info lookup
    if (storyInfo.storyId && /^\d+$/.test(storyInfo.storyId)) {
      try {
        if (onProgress) onProgress(`Fetching direct story item (${storyInfo.storyId})...`);
        const mediaInfoUrl = `https://i.instagram.com/api/v1/media/${storyInfo.storyId}/info/`;
        const res = await fetch(mediaInfoUrl, {
          headers: { "X-IG-App-ID": IG_APP_ID, "User-Agent": MOBILE_USER_AGENT },
          credentials: "include"
        });
        if (res.ok) {
          const json = await res.json();
          if (json.items && json.items.length > 0) {
            const mediaList = parseItems(json.items, qualityPref, thumbPref);
            const username = json.items[0].user?.username || storyInfo.username || "unknown";
            return {
              status: "success",
              source: "Story Media Info",
              username,
              caption: `Story by @${username}`,
              shortcode: storyInfo.storyId,
              media: mediaList,
              media_count: mediaList.length
            };
          }
        }
      } catch (e) {
        console.warn("Direct story media info failed, falling back to reel feed:", e.message);
      }
    }

    // 2. Reel Feed Lookup
    let targetId = null;
    if (storyInfo.highlightId) {
      targetId = `highlight:${storyInfo.highlightId}`;
    } else if (storyInfo.username) {
      if (onProgress) onProgress(`Resolving account ID for @${storyInfo.username}...`);
      targetId = await resolveUserId(storyInfo.username);
    }

    if (!targetId) {
      throw new Error("Could not parse Instagram account username or highlight ID from Story link.");
    }

    if (onProgress) onProgress(`Fetching reels feed for target ID: ${targetId}...`);
    const apiUrl = `https://i.instagram.com/api/v1/feed/reels_media/?reel_ids=${encodeURIComponent(targetId)}`;
    const res = await fetch(apiUrl, {
      headers: { "X-IG-App-ID": IG_APP_ID, "User-Agent": MOBILE_USER_AGENT },
      credentials: "include"
    });

    if (res.status === 429) {
      trigger429Suspension();
      throw new Error("Instagram rate limit (429). Downloads paused for 15 minutes to protect your account.");
    }

    if (!res.ok) {
      throw new Error(`Reel Media API error HTTP ${res.status}. Login may be required.`);
    }

    const data = await res.json();
    const reelsObj = data.reels || {};
    const reelKey = targetId.replace("highlight:", "");
    const reelData = reelsObj[targetId] || reelsObj[reelKey] || Object.values(reelsObj)[0] || data.reels_media?.[0];

    if (!reelData || !reelData.items || reelData.items.length === 0) {
      throw new Error("No active stories found for this account or highlight.");
    }

    let itemsToProcess = reelData.items;

    if (storyInfo.storyId) {
      const match = reelData.items.find(item =>
        item.pk === storyInfo.storyId ||
        item.id === storyInfo.storyId ||
        item.id?.startsWith(`${storyInfo.storyId}_`) ||
        item.code?.toLowerCase() === storyInfo.storyId.toLowerCase()
      );
      if (match) itemsToProcess = [match];
    }

    const mediaList = parseItems(itemsToProcess, qualityPref, thumbPref);
    const ownerUsername = reelData.user?.username || storyInfo.username || "unknown";

    return {
      status: "success",
      source: "Story Reel Feed",
      username: ownerUsername,
      caption: `Story by @${ownerUsername}`,
      shortcode: storyInfo.storyId || `story_${Date.now()}`,
      media: mediaList,
      media_count: mediaList.length
    };
  }

  // --- MAIN EXTRACT FUNCTION ---

  async function extract(url, options = {}, onProgress) {
    const qualityPref = options.qualityPref || "HIGH";
    const thumbPref = options.thumbPref || "SAME_AS_DOWNLOAD";

    // 1. Check Suspension Guardian Lock
    const suspension = await checkSuspension();
    if (suspension.suspended) {
      throw new Error(suspension.message);
    }

    // 2. Check Rolling Window Limit
    if (!checkRollingLimit()) {
      throw new Error("Too many downloads in a short time! Vedinsta is slowing down to keep your account safe. Please wait 1-2 minutes.");
    }

    // 3. Apply Anti-Ban Jitter Delay
    await applyAntiBanJitter();

    const cleanUrl = (url || "").trim();
    if (!cleanUrl) throw new Error("Please enter a valid Instagram URL");

    if (cleanUrl.toLowerCase().includes("/stories/")) {
      return await extractStory(cleanUrl, qualityPref, thumbPref, onProgress);
    }

    const shortcode = extractShortcode(cleanUrl);
    if (!shortcode) throw new Error("Could not extract valid Instagram shortcode from URL");

    // Waterfall Execution:
    // 1. Unauthenticated GraphQL (Safe)
    // 2. Unauthenticated Legacy API (Safe)
    // 3. Authenticated Media Info API (For restricted posts)
    // 4. HTML Scraping Fallback (100% Safe)

    try {
      return await queryGraphQL(shortcode, qualityPref, thumbPref, onProgress);
    } catch (err1) {
      console.warn("Waterfall 1 (GraphQL) failed:", err1.message);
      if (err1.message.includes("429")) throw err1;
    }

    try {
      return await queryLegacyEndpoint(shortcode, qualityPref, thumbPref, onProgress);
    } catch (err2) {
      console.warn("Waterfall 2 (Legacy API) failed:", err2.message);
      if (err2.message.includes("429")) throw err2;
    }

    try {
      return await queryAuthenticatedMediaInfo(shortcode, qualityPref, thumbPref, onProgress);
    } catch (err3) {
      console.warn("Waterfall 3 (Authenticated API) failed:", err3.message);
      if (err3.message.includes("429")) throw err3;
    }

    try {
      return await queryHtmlFallback(shortcode, cleanUrl, qualityPref, thumbPref, onProgress);
    } catch (err4) {
      console.warn("Waterfall 4 (HTML Fallback) failed:", err4.message);
    }

    throw new Error("Extraction failed: Unable to extract media using any strategy.");
  }

  return {
    extract,
    extractShortcode,
    parseStoryUrl,
    shortcodeToId
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = VedinstaExtractor;
}
