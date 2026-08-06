/**
 * Vedinsta Instagram Extension - Content Script
 * Perfectly integrates download options into Instagram's native UI:
 * 1. Native-style Single Download & Download All icons beside Share button in Action Bar
 * 2. Clean single-item download overlay on top-right of post media
 * 3. Story Viewer download button in top header & story container
 * 4. Reliable URL extraction from feed posts (<time> permalinks)
 */

(function () {
  const NATIVE_BTN_CLASS = "vedinsta-native-action-btn";
  const OVERLAY_BTN_CLASS = "vedinsta-top-overlay-btn";
  const STORY_BTN_CLASS = "vedinsta-story-action-btn";
  const PROCESSED_ATTR = "data-vedinsta-processed";

  // Native Instagram-style SVGs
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
   * Extract actual post permalink URL even in feed view (via <time> or /p/ link).
   */
  function getPostPermalinkUrl(postElement) {
    if (!postElement) return window.location.href;

    // 1. Time tag link (most reliable permalink in Instagram feed)
    const timeLink = postElement.querySelector("time")?.closest("a");
    if (timeLink && timeLink.href && (timeLink.href.includes("/p/") || timeLink.href.includes("/reel/"))) {
      return timeLink.href;
    }

    // 2. Any link containing /p/ or /reel/
    const pLink = postElement.querySelector("a[href*='/p/'], a[href*='/reel/'], a[href*='/reels/']");
    if (pLink && pLink.href) {
      return pLink.href;
    }

    // 3. Fallback to current window location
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
   * Find matching media item for currently visible slide.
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
   * Handle single media item download.
   */
  function downloadSingleMedia(btn, postElement) {
    if (btn.classList.contains("loading")) return;
    btn.classList.add("loading");

    const postUrl = getPostPermalinkUrl(postElement);

    chrome.runtime.sendMessage(
      { action: "EXTRACT_MEDIA", url: postUrl },
      (response) => {
        btn.classList.remove("loading");
        if (response && response.success && response.data?.media?.length > 0) {
          const data = response.data;
          const activeNode = findActiveMediaNode(postElement, data.media);
          const downloadUrl = activeNode.selectedUrl || activeNode.url || activeNode.download_urls?.[0];

          if (!downloadUrl) {
            showBtnFeedback(btn, "error");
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
              showBtnFeedback(btn, "success");
            } else {
              showBtnFeedback(btn, "error");
            }
          });
        } else {
          showBtnFeedback(btn, "error");
        }
      }
    );
  }

  /**
   * Handle batch download (all items in carousel).
   */
  function downloadAllMedia(btn, postElement) {
    if (btn.classList.contains("loading")) return;
    btn.classList.add("loading");

    const postUrl = getPostPermalinkUrl(postElement);

    chrome.runtime.sendMessage(
      { action: "EXTRACT_MEDIA", url: postUrl },
      (response) => {
        btn.classList.remove("loading");
        if (response && response.success && response.data?.media?.length > 0) {
          const data = response.data;

          chrome.runtime.sendMessage({
            action: "DOWNLOAD_BATCH",
            mediaList: data.media,
            username: data.username,
            shortcode: data.shortcode,
            isStory: postUrl.includes("/stories/")
          }, (dlRes) => {
            if (dlRes && dlRes.success) {
              showBtnFeedback(btn, "success");
            } else {
              showBtnFeedback(btn, "error");
            }
          });
        } else {
          showBtnFeedback(btn, "error");
        }
      }
    );
  }

  /**
   * Visual feedback state on button.
   */
  function showBtnFeedback(btn, type) {
    btn.classList.add(type);
    setTimeout(() => {
      btn.classList.remove(type);
    }, 2000);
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
      onClick(btn);
    });
    return btn;
  }

  /**
   * Create top-right single image download overlay button.
   */
  function createTopOverlayButton(postElement) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = OVERLAY_BTN_CLASS;
    btn.title = "Download visible item (Vedinsta)";
    btn.innerHTML = SINGLE_DOWNLOAD_SVG;
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      downloadSingleMedia(btn, postElement);
    });
    return btn;
  }

  /**
   * Locate Instagram Share button inside action bar.
   */
  function findShareButton(actionBar) {
    if (!actionBar) return null;
    const shareSvg = actionBar.querySelector(
      'svg[aria-label="Share Post"], svg[aria-label="Share"], svg[aria-label="Direct"], svg[aria-label="Share Reel"], svg[aria-label="Send Post"]'
    );
    if (shareSvg) {
      return shareSvg.closest("button") || shareSvg.closest("div[role='button']") || shareSvg.parentElement;
    }
    // Fallback: 3rd button in action bar
    const buttons = actionBar.querySelectorAll("button, div[role='button']");
    if (buttons && buttons.length >= 3) {
      return buttons[2];
    }
    return null;
  }

  /**
   * Inject action bar icons and top-right overlay on posts.
   */
  function injectPostButtons() {
    const posts = document.querySelectorAll("article:not([" + PROCESSED_ATTR + "])");

    posts.forEach(post => {
      post.setAttribute(PROCESSED_ATTR, "true");

      // 1. Action Bar Injection (beside Share icon)
      const actionBar = post.querySelector("section._aamw, section._aamu, section._aamv, section");
      if (actionBar) {
        const shareBtn = findShareButton(actionBar);
        if (shareBtn && shareBtn.parentElement) {
          const singleActionBtn = createNativeIconButton(
            "Download visible item (Vedinsta)",
            SINGLE_DOWNLOAD_SVG,
            (btn) => downloadSingleMedia(btn, post)
          );

          const batchActionBtn = createNativeIconButton(
            "Download ALL items in post (Vedinsta)",
            BATCH_DOWNLOAD_SVG,
            (btn) => downloadAllMedia(btn, post)
          );

          // Insert directly after Share button without breaking Instagram layout
          const targetParent = shareBtn.parentElement;
          targetParent.insertBefore(singleActionBtn, shareBtn.nextSibling);
          targetParent.insertBefore(batchActionBtn, singleActionBtn.nextSibling);
        }
      }

      // 2. Top-Right Overlay Injection (ONLY Single Image/Video Download)
      const mediaContainer = post.querySelector("._aagv, ._ao38, ._abm0, ._aagw, video")?.parentElement || post;
      if (mediaContainer && !mediaContainer.querySelector("." + OVERLAY_BTN_CLASS)) {
        if (getComputedStyle(mediaContainer).position === "static") {
          mediaContainer.style.position = "relative";
        }
        const overlayBtn = createTopOverlayButton(post);
        mediaContainer.appendChild(overlayBtn);
      }
    });
  }

  /**
   * Inject Story download buttons.
   */
  function injectStoryButtons() {
    const isStoryPage = window.location.pathname.includes("/stories/");
    if (!isStoryPage) return;

    // Header controls container in Story viewer
    const storyHeader = document.querySelector("header._ac0b, div._ac0b, div._ac09, section header, div[role='menu']");
    const storyViewer = document.querySelector("section._ac0a, section[role='region'], main section, div._ac09");

    // 1. Inject into Story Header Controls
    if (storyHeader && !storyHeader.querySelector("." + STORY_BTN_CLASS)) {
      const storyBtn = document.createElement("button");
      storyBtn.type = "button";
      storyBtn.className = STORY_BTN_CLASS;
      storyBtn.title = "Download Story (Vedinsta)";
      storyBtn.innerHTML = `${STORY_DOWNLOAD_SVG}<span>Download</span>`;

      storyBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        downloadSingleMedia(storyBtn, null);
      });

      storyHeader.appendChild(storyBtn);
    }

    // 2. Top-Right Story Container Overlay
    if (storyViewer && !storyViewer.querySelector(".vedinsta-story-top-overlay")) {
      const storyOverlayBtn = document.createElement("button");
      storyOverlayBtn.type = "button";
      storyOverlayBtn.className = `${OVERLAY_BTN_CLASS} vedinsta-story-top-overlay`;
      storyOverlayBtn.title = "Download Active Story (Vedinsta)";
      storyOverlayBtn.innerHTML = SINGLE_DOWNLOAD_SVG;

      storyOverlayBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        downloadSingleMedia(storyOverlayBtn, null);
      });

      storyViewer.appendChild(storyOverlayBtn);
    }
  }

  // Master Runner
  function run() {
    injectPostButtons();
    injectStoryButtons();
  }

  // MutationObserver for Instagram SPA updates
  const observer = new MutationObserver(run);
  observer.observe(document.body, { childList: true, subtree: true });

  run();
  setInterval(run, 1200);
})();
