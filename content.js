/**
 * Vedinsta Instagram Extension - Content Script
 * Injects on-page download buttons directly onto Instagram posts, reels, and stories.
 * 
 * Features:
 * 1. Single Download Icon (downloads currently visible item)
 * 2. Download All Icon (downloads all carousel items)
 * 3. Injected beside Share Icon in action bar OR on top-right of post media container
 * 4. Story Viewer download button injected in top controls header & overlay
 */

(function () {
  const SINGLE_BTN_CLASS = "vedinsta-btn-single";
  const BATCH_BTN_CLASS = "vedinsta-btn-batch";
  const STORY_BTN_CLASS = "vedinsta-btn-story";
  const CONTAINER_CLASS = "vedinsta-actions-wrapper";
  const OVERLAY_CLASS = "vedinsta-overlay-wrapper";

  // SVG Icons
  const SINGLE_ICON_SVG = `
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
      <polyline points="7 10 12 15 17 10"></polyline>
      <line x1="12" y1="15" x2="12" y2="3"></line>
    </svg>
  `;

  const BATCH_ICON_SVG = `
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M7 5l5 5 5-5"></path>
      <path d="M7 12l5 5 5-5"></path>
      <line x1="5" y1="19" x2="19" y2="19"></line>
    </svg>
  `;

  const STORY_ICON_SVG = `
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
      <polyline points="7 10 12 15 17 10"></polyline>
      <line x1="12" y1="15" x2="12" y2="3"></line>
    </svg>
  `;

  /**
   * Determine visible slide index in a carousel post.
   */
  function getVisibleSlideIndex(postElement) {
    if (!postElement) return 0;
    // Check carousel dots/indicators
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
   * Handle single item download action.
   */
  async function handleSingleDownload(btn, postUrl, postElement) {
    if (btn.classList.contains("loading")) return;
    btn.classList.add("loading");

    const targetUrl = postUrl || window.location.href;

    chrome.runtime.sendMessage(
      { action: "EXTRACT_MEDIA", url: targetUrl },
      (response) => {
        btn.classList.remove("loading");
        if (response && response.success && response.data?.media?.length > 0) {
          const data = response.data;
          const visibleIndex = getVisibleSlideIndex(postElement);
          const item = data.media[visibleIndex] || data.media[0];
          const downloadUrl = item.selectedUrl || item.url || item.download_urls?.[0];

          if (!downloadUrl) {
            showBtnFeedback(btn, "error");
            return;
          }

          chrome.runtime.sendMessage({
            action: "DOWNLOAD_SINGLE",
            url: downloadUrl,
            username: data.username,
            shortcode: data.shortcode,
            index: (visibleIndex || 0) + 1,
            type: item.type,
            isStory: targetUrl.includes("/stories/")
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
   * Handle batch download action (all media items in carousel).
   */
  async function handleBatchDownload(btn, postUrl) {
    if (btn.classList.contains("loading")) return;
    btn.classList.add("loading");

    const targetUrl = postUrl || window.location.href;

    chrome.runtime.sendMessage(
      { action: "EXTRACT_MEDIA", url: targetUrl },
      (response) => {
        btn.classList.remove("loading");
        if (response && response.success && response.data?.media?.length > 0) {
          const data = response.data;

          chrome.runtime.sendMessage({
            action: "DOWNLOAD_BATCH",
            mediaList: data.media,
            username: data.username,
            shortcode: data.shortcode,
            isStory: targetUrl.includes("/stories/")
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
   * Temporary feedback animation on button.
   */
  function showBtnFeedback(btn, type) {
    btn.classList.add(type);
    setTimeout(() => {
      btn.classList.remove(type);
    }, 2500);
  }

  /**
   * Create action buttons wrapper containing Single Download & Download All.
   */
  function createActionButtons(postUrl, postElement, isOverlay = false) {
    const wrapper = document.createElement("div");
    wrapper.className = isOverlay ? OVERLAY_CLASS : CONTAINER_CLASS;

    // Single Download Button
    const singleBtn = document.createElement("button");
    singleBtn.className = `vedinsta-action-btn ${SINGLE_BTN_CLASS}`;
    singleBtn.title = "Download this image/video (Vedinsta)";
    singleBtn.innerHTML = SINGLE_ICON_SVG;
    singleBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      handleSingleDownload(singleBtn, postUrl, postElement);
    });

    // Download All Button
    const batchBtn = document.createElement("button");
    batchBtn.className = `vedinsta-action-btn ${BATCH_BTN_CLASS}`;
    batchBtn.title = "Download ALL images/videos in post (Vedinsta)";
    batchBtn.innerHTML = BATCH_ICON_SVG;
    batchBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      handleBatchDownload(batchBtn, postUrl);
    });

    wrapper.appendChild(singleBtn);
    wrapper.appendChild(batchBtn);
    return wrapper;
  }

  /**
   * Find Share icon inside post action bar.
   */
  function findShareIcon(actionBar) {
    if (!actionBar) return null;
    // Look for share SVG by aria-label or path
    const shareSvg = actionBar.querySelector('svg[aria-label="Share Post"], svg[aria-label="Share"], svg[aria-label="Direct"], svg[aria-label="Share Reel"]');
    if (shareSvg) {
      return shareSvg.closest("button") || shareSvg.closest("div[role='button']") || shareSvg.parentElement;
    }
    // Alternative: 3rd button in action bar (Like = 1, Comment = 2, Share = 3)
    const buttons = actionBar.querySelectorAll("button, div[role='button']");
    if (buttons && buttons.length >= 3) {
      return buttons[2];
    }
    return null;
  }

  /**
   * Inject buttons on Post / Reel elements.
   */
  function injectPostButtons() {
    // 1. Articles & Dialog Modals
    const posts = document.querySelectorAll("article, div[role='dialog'] article, div._aa-8, div._aagv");

    posts.forEach(post => {
      // Check if already processed
      if (post.getAttribute("data-vedinsta-injected")) return;

      // Extract post permalink URL if available
      const linkEl = post.querySelector("a[href*='/p/'], a[href*='/reel/']");
      const postUrl = linkEl ? linkEl.href : window.location.href;

      // Find Action Bar (Like, Comment, Share row)
      const actionBar = post.querySelector("section._aamw, section._aamu, section._aamv, section");
      let injectedInActionBar = false;

      if (actionBar) {
        const shareBtn = findShareIcon(actionBar);
        if (shareBtn && shareBtn.parentElement) {
          const wrapper = createActionButtons(postUrl, post, false);
          shareBtn.parentElement.insertBefore(wrapper, shareBtn.nextSibling);
          injectedInActionBar = true;
          post.setAttribute("data-vedinsta-injected", "true");
        }
      }

      // If action bar injection was not possible (or on dedicated permalink page / space constrained),
      // inject floating overlay on top-right of media container!
      if (!injectedInActionBar) {
        const mediaContainer = post.querySelector("._aagv, ._ao38, ._abm0, ._aagw, video")?.parentElement || post;
        if (mediaContainer && !mediaContainer.querySelector(`.${OVERLAY_CLASS}`)) {
          if (getComputedStyle(mediaContainer).position === "static") {
            mediaContainer.style.position = "relative";
          }
          const overlayWrapper = createActionButtons(postUrl, post, true);
          mediaContainer.appendChild(overlayWrapper);
          post.setAttribute("data-vedinsta-injected", "true");
        }
      }
    });
  }

  /**
   * Inject buttons on Instagram Stories.
   */
  function injectStoryButtons() {
    const isStoryPage = window.location.pathname.includes("/stories/");
    if (!isStoryPage) return;

    // Story top controls bar or header selectors
    const storyHeaderControls = document.querySelector("header._ac0b, div._ac0b, div._ac09, section header, div[role='menu']");
    const storyViewerContainer = document.querySelector("section._ac0a, section[role='region'], main section, div._ac09");

    // Check header controls bar first
    if (storyHeaderControls && !storyHeaderControls.querySelector(`.${STORY_BTN_CLASS}`)) {
      const storyBtn = document.createElement("button");
      storyBtn.className = `vedinsta-story-btn ${STORY_BTN_CLASS}`;
      storyBtn.title = "Download Story (Vedinsta)";
      storyBtn.innerHTML = `${STORY_ICON_SVG}<span>Download</span>`;

      storyBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        handleSingleDownload(storyBtn, window.location.href, null);
      });

      // Insert next to play/mute/options buttons in header
      storyHeaderControls.appendChild(storyBtn);
    }

    // Secondary / Fallback overlay on top right of story container
    if (storyViewerContainer && !storyViewerContainer.querySelector(`.vedinsta-story-overlay`)) {
      const overlayBtn = document.createElement("button");
      overlayBtn.className = `vedinsta-story-btn vedinsta-story-overlay`;
      overlayBtn.title = "Download Active Story (Vedinsta)";
      overlayBtn.innerHTML = `${STORY_ICON_SVG}<span>Download Story</span>`;

      overlayBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        handleSingleDownload(overlayBtn, window.location.href, null);
      });

      storyViewerContainer.appendChild(overlayBtn);
    }
  }

  // Master Injection Runner
  function runInjection() {
    injectPostButtons();
    injectStoryButtons();
  }

  // MutationObserver for SPA dynamic route & DOM changes
  const observer = new MutationObserver(() => {
    runInjection();
  });

  observer.observe(document.body, { childList: true, subtree: true });

  // Initial Run & periodic check for fast SPA navigation
  runInjection();
  setInterval(runInjection, 1500);
})();
