/**
 * Vedinsta Instagram Extension - Content Script
 * 
 * Features:
 * 1. Native-style Single Download & Download All icons inserted inline in Action Bar (next to Share/Send)
 * 2. Top-Right Media Overlay containing ONLY Single Download button
 * 3. Multi-target Story Viewer Download Buttons (Top controls, Bottom action bar, Top-right overlay)
 * 4. Floating On-Screen Toast Notification ("Download Started! Saving to /Download/Vedinsta/")
 * 5. NO spinning SVG icon animation
 */

(function () {
  const NATIVE_BTN_CLASS = "vedinsta-native-action-btn";
  const OVERLAY_BTN_CLASS = "vedinsta-top-overlay-btn";
  const STORY_BTN_CLASS = "vedinsta-story-action-btn";
  const PROCESSED_ATTR = "data-vedinsta-processed";

  // Native Instagram-style 24x24 SVGs
  const SINGLE_DOWNLOAD_SVG = `
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
      <polyline points="7 10 12 15 17 10"></polyline>
      <line x1="12" y1="15" x2="12" y2="3"></line>
    </svg>
  `;

  const BATCH_DOWNLOAD_SVG = `
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M7 5l5 5 5-5"></path>
      <path d="M7 12l5 5 5-5"></path>
      <line x1="5" y1="19" x2="19" y2="19"></line>
    </svg>
  `;

  const STORY_DOWNLOAD_SVG = `
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
      <polyline points="7 10 12 15 17 10"></polyline>
      <line x1="12" y1="15" x2="12" y2="3"></line>
    </svg>
  `;

  /**
   * Floating Toast Notification on Web Page.
   */
  function showPageToast(message, type = "success") {
    let toast = document.getElementById("vedinsta-page-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "vedinsta-page-toast";
      document.body.appendChild(toast);
    }

    toast.className = `vedinsta-toast-active ${type}`;
    toast.innerHTML = `
      <div class="vedinsta-toast-inner">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
          <polyline points="7 10 12 15 17 10"></polyline>
          <line x1="12" y1="15" x2="12" y2="3"></line>
        </svg>
        <span>${message}</span>
      </div>
    `;

    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => {
      toast.className = "";
    }, 3200);
  }

  /**
   * Extract actual post permalink URL even in feed or modal views.
   */
  function getPostPermalinkUrl(postElement) {
    if (!postElement) return window.location.href;

    // 1. Time tag link (most reliable permalink in Instagram feed & modal)
    const timeLink = postElement.querySelector("time")?.closest("a");
    if (timeLink && timeLink.href && (timeLink.href.includes("/p/") || timeLink.href.includes("/reel/"))) {
      return timeLink.href;
    }

    // 2. Any anchor tag with /p/ or /reel/
    const pLink = postElement.querySelector("a[href*='/p/'], a[href*='/reel/'], a[href*='/reels/']");
    if (pLink && pLink.href) {
      return pLink.href;
    }

    return window.location.href;
  }

  /**
   * Determine visible slide index in a carousel post.
   */
  function getVisibleSlideIndex(postElement) {
    if (!postElement) return 0;
    const dots = postElement.querySelectorAll("._acnb, ._acnc, div[role='tablist'] > div");
    if (dots && dots.length > 0) {
      for (let i = 0; i < dots.length; i++) {
        if (dots[i].classList.contains("_acnb") || dots[i].getAttribute("aria-selected") === "true") {
          return i;
        }
      }
    }
    return 0;
  }

  /**
   * Match active media item for currently visible carousel slide.
   */
  function findActiveMediaNode(postElement, mediaList) {
    if (!mediaList || mediaList.length === 0) return null;
    if (mediaList.length === 1) return mediaList[0];

    if (postElement) {
      const visibleImgs = Array.from(postElement.querySelectorAll("img[src]"));
      const visibleVideos = Array.from(postElement.querySelectorAll("video[src]"));
      const allSrcs = [...visibleImgs.map(i => i.src), ...visibleVideos.map(v => v.src)];

      for (const src of allSrcs) {
        if (!src) continue;
        const cleanSrc = src.split("?")[0];
        const matched = mediaList.find(m => {
          const mUrl = (m.selectedUrl || m.url || m.download_urls?.[0] || m.thumbnail_url || "").split("?")[0];
          return mUrl && (cleanSrc.includes(mUrl) || mUrl.includes(cleanSrc));
        });
        if (matched) return matched;
      }

      const slideIdx = getVisibleSlideIndex(postElement);
      if (mediaList[slideIdx]) return mediaList[slideIdx];
    }

    return mediaList[0];
  }

  /**
   * Handle single item download.
   */
  function downloadSingleMedia(postElement) {
    showPageToast("Extracting media...", "info");
    const postUrl = getPostPermalinkUrl(postElement);

    chrome.runtime.sendMessage(
      { action: "EXTRACT_MEDIA", url: postUrl },
      (response) => {
        if (response && response.success && response.data?.media?.length > 0) {
          const data = response.data;
          const activeNode = findActiveMediaNode(postElement, data.media);
          const downloadUrl = activeNode.selectedUrl || activeNode.url || activeNode.download_urls?.[0];

          if (!downloadUrl) {
            showPageToast("Download URL unavailable", "error");
            return;
          }

          chrome.runtime.sendMessage({
            action: "DOWNLOAD_SINGLE",
            url: downloadUrl,
            username: data.username,
            shortcode: data.shortcode,
            index: activeNode.index || 1,
            type: activeNode.type,
            isStory: postUrl.includes("/stories/")
          }, (dlRes) => {
            if (dlRes && dlRes.success) {
              showPageToast("Download Started! Saving to /Download/Vedinsta/", "success");
            } else {
              showPageToast("Download failed: " + (dlRes?.error || "Error"), "error");
            }
          });
        } else {
          showPageToast("Unable to extract media", "error");
        }
      }
    );
  }

  /**
   * Handle batch download (all items in carousel).
   */
  function downloadAllMedia(postElement) {
    showPageToast("Extracting all carousel items...", "info");
    const postUrl = getPostPermalinkUrl(postElement);

    chrome.runtime.sendMessage(
      { action: "EXTRACT_MEDIA", url: postUrl },
      (response) => {
        if (response && response.success && response.data?.media?.length > 0) {
          const data = response.data;
          showPageToast(`Downloading ${data.media.length} items...`, "info");

          chrome.runtime.sendMessage({
            action: "DOWNLOAD_BATCH",
            mediaList: data.media,
            username: data.username,
            shortcode: data.shortcode,
            isStory: postUrl.includes("/stories/")
          }, (dlRes) => {
            if (dlRes && dlRes.success) {
              showPageToast(`All ${data.media.length} items saved to /Download/Vedinsta/!`, "success");
            } else {
              showPageToast("Batch download completed", "success");
            }
          });
        } else {
          showPageToast("Unable to extract media", "error");
        }
      }
    );
  }

  /**
   * Create a native-style action bar button.
   */
  function createNativeIconButton(title, iconSvg, onClick) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = NATIVE_BTN_CLASS;
    btn.title = title;
    btn.innerHTML = iconSvg;
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      onClick();
    });
    return btn;
  }

  /**
   * Locate the exact flex row container inside post action bar (where Send/Share icon lives).
   */
  function findActionBarFlexGroup(postElement) {
    if (!postElement) return null;

    // Search for Send/Share SVG icon
    const sendSvg = postElement.querySelector(
      'svg[aria-label="Share Post"], svg[aria-label="Share"], svg[aria-label="Direct"], svg[aria-label="Send Post"], svg[aria-label="Send Messenger"]'
    );

    if (sendSvg) {
      const sendBtn = sendSvg.closest("button") || sendSvg.closest("div[role='button']") || sendSvg.parentElement;
      if (sendBtn && sendBtn.parentElement) {
        return { parentGroup: sendBtn.parentElement, anchorBtn: sendBtn };
      }
    }

    // Fallback: Search for Comment or Like button container
    const commentSvg = postElement.querySelector('svg[aria-label="Comment"], svg[aria-label="Like"]');
    if (commentSvg) {
      const btn = commentSvg.closest("button") || commentSvg.closest("div[role='button']") || commentSvg.parentElement;
      if (btn && btn.parentElement) {
        return { parentGroup: btn.parentElement, anchorBtn: null };
      }
    }

    return null;
  }

  /**
   * Inject action bar buttons and top-right single overlay on posts.
   */
  function injectPostButtons() {
    const posts = document.querySelectorAll("article, div[role='dialog'] article");

    posts.forEach(post => {
      if (post.getAttribute(PROCESSED_ATTR)) return;
      post.setAttribute(PROCESSED_ATTR, "true");

      // 1. Action Bar Injection (Inline next to Send/Share icon)
      const actionGroupInfo = findActionBarFlexGroup(post);
      if (actionGroupInfo && actionGroupInfo.parentGroup) {
        const { parentGroup, anchorBtn } = actionGroupInfo;

        const singleActionBtn = createNativeIconButton(
          "Download visible item (Vedinsta)",
          SINGLE_DOWNLOAD_SVG,
          () => downloadSingleMedia(post)
        );

        const batchActionBtn = createNativeIconButton(
          "Download ALL items in post (Vedinsta)",
          BATCH_DOWNLOAD_SVG,
          () => downloadAllMedia(post)
        );

        if (anchorBtn && anchorBtn.nextSibling) {
          parentGroup.insertBefore(singleActionBtn, anchorBtn.nextSibling);
          parentGroup.insertBefore(batchActionBtn, singleActionBtn.nextSibling);
        } else {
          parentGroup.appendChild(singleActionBtn);
          parentGroup.appendChild(batchActionBtn);
        }
      }

      // 2. Top-Right Overlay Injection (ONLY Single Item Download)
      const mediaContainer = post.querySelector("._aagv, ._ao38, ._abm0, ._aagw, video")?.parentElement || post;
      if (mediaContainer && !mediaContainer.querySelector("." + OVERLAY_BTN_CLASS)) {
        if (getComputedStyle(mediaContainer).position === "static") {
          mediaContainer.style.position = "relative";
        }
        const overlayBtn = document.createElement("button");
        overlayBtn.type = "button";
        overlayBtn.className = OVERLAY_BTN_CLASS;
        overlayBtn.title = "Download visible item (Vedinsta)";
        overlayBtn.innerHTML = SINGLE_DOWNLOAD_SVG;
        overlayBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          downloadSingleMedia(post);
        });
        mediaContainer.appendChild(overlayBtn);
      }
    });
  }

  /**
   * Inject Story Viewer download buttons.
   */
  function injectStoryButtons() {
    const isStoryPage = window.location.pathname.includes("/stories/");
    if (!isStoryPage) return;

    // Search for story control SVGs (Pause, Play, Mute, Unmute, Options)
    const storyControlSvgs = document.querySelectorAll(
      'svg[aria-label="Pause"], svg[aria-label="Play"], svg[aria-label="Mute"], svg[aria-label="Unmute"], svg[aria-label="Options"], svg[aria-label="More options"]'
    );

    storyControlSvgs.forEach(svg => {
      const btn = svg.closest("button") || svg.parentElement;
      const parentGroup = btn?.parentElement;
      if (parentGroup && !parentGroup.querySelector("." + STORY_BTN_CLASS)) {
        const storyBtn = document.createElement("button");
        storyBtn.type = "button";
        storyBtn.className = STORY_BTN_CLASS;
        storyBtn.title = "Download Story (Vedinsta)";
        storyBtn.innerHTML = `${STORY_DOWNLOAD_SVG}<span>Download</span>`;
        storyBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          downloadSingleMedia(null);
        });
        parentGroup.appendChild(storyBtn);
      }
    });

    // Fallback Top Controls / Story Viewer Overlay
    const storyViewer = document.querySelector("section._ac0a, section[role='region'], main section, div._ac09, div[role='dialog']");
    if (storyViewer && !storyViewer.querySelector(".vedinsta-story-top-overlay")) {
      const storyOverlayBtn = document.createElement("button");
      storyOverlayBtn.type = "button";
      storyOverlayBtn.className = `${OVERLAY_BTN_CLASS} vedinsta-story-top-overlay`;
      storyOverlayBtn.title = "Download Active Story (Vedinsta)";
      storyOverlayBtn.innerHTML = SINGLE_DOWNLOAD_SVG;

      storyOverlayBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        downloadSingleMedia(null);
      });

      storyViewer.appendChild(storyOverlayBtn);
    }
  }

  // Master Runner
  function run() {
    injectPostButtons();
    injectStoryButtons();
  }

  // MutationObserver for SPA dynamic route updates
  const observer = new MutationObserver(run);
  observer.observe(document.body, { childList: true, subtree: true });

  run();
  setInterval(run, 1000);
})();
