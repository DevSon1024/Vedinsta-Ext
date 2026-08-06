/**
 * Vedinsta Instagram Downloader - Popup Script
 */

document.addEventListener("DOMContentLoaded", () => {
  // DOM Elements
  const urlInput = document.getElementById("urlInput");
  const clearBtn = document.getElementById("clearBtn");
  const pasteBtn = document.getElementById("pasteBtn");
  const detectTabBtn = document.getElementById("detectTabBtn");
  const fetchBtn = document.getElementById("fetchBtn");
  const loadingSpinner = document.getElementById("loadingSpinner");
  const quickQualitySelect = document.getElementById("quickQualitySelect");

  const waterfallLog = document.getElementById("waterfallLog");
  const waterfallSourceBadge = document.getElementById("waterfallSourceBadge");
  const waterfallMessages = document.getElementById("waterfallMessages");

  const resultSection = document.getElementById("resultSection");
  const userInitial = document.getElementById("userInitial");
  const postUsername = document.getElementById("postUsername");
  const postShortcode = document.getElementById("postShortcode");
  const mediaCountBadge = document.getElementById("mediaCountBadge");

  const captionContainer = document.getElementById("captionContainer");
  const captionText = document.getElementById("captionText");

  const imagePreview = document.getElementById("imagePreview");
  const videoPreview = document.getElementById("videoPreview");
  const mediaTypeBadge = document.getElementById("mediaTypeBadge");

  const carouselNav = document.getElementById("carouselNav");
  const prevMediaBtn = document.getElementById("prevMediaBtn");
  const nextMediaBtn = document.getElementById("nextMediaBtn");
  const carouselCounter = document.getElementById("carouselCounter");

  const variantPickerContainer = document.getElementById("variantPickerContainer");
  const variantSelect = document.getElementById("variantSelect");

  const downloadCurrentBtn = document.getElementById("downloadCurrentBtn");
  const downloadCurrentText = document.getElementById("downloadCurrentText");
  const downloadAllBtn = document.getElementById("downloadAllBtn");
  const batchCount = document.getElementById("batchCount");

  const statusToast = document.getElementById("statusToast");

  const settingsBtn = document.getElementById("settingsBtn");
  const settingsModal = document.getElementById("settingsModal");
  const closeSettingsBtn = document.getElementById("closeSettingsBtn");
  const saveSettingsBtn = document.getElementById("saveSettingsBtn");
  const modalQualityPref = document.getElementById("modalQualityPref");
  const modalThumbPref = document.getElementById("modalThumbPref");

  // App State
  let currentExtraction = null;
  let currentMediaIndex = 0;
  let isStory = false;

  // Load Saved Preferences
  chrome.storage.local.get(["qualityPref", "thumbPref", "autoDetectTab"], (prefs) => {
    if (prefs.qualityPref) {
      quickQualitySelect.value = prefs.qualityPref;
      modalQualityPref.value = prefs.qualityPref;
    }
    if (prefs.thumbPref) {
      modalThumbPref.value = prefs.thumbPref;
    }

    if (prefs.autoDetectTab !== false) {
      detectCurrentTabUrl();
    }
  });

  // Auto-detect Instagram Tab URL
  function detectCurrentTabUrl() {
    chrome.runtime.sendMessage({ action: "GET_ACTIVE_TAB" }, (response) => {
      if (response && response.success && response.tab && response.tab.url) {
        const tabUrl = response.tab.url;
        if (tabUrl.includes("instagram.com/")) {
          urlInput.value = tabUrl;
          toggleClearBtn();
          showToast("Instagram link detected from active tab!", "success");
        }
      }
    });
  }

  // Clear Input Button
  urlInput.addEventListener("input", toggleClearBtn);
  function toggleClearBtn() {
    clearBtn.style.display = urlInput.value ? "block" : "none";
  }

  clearBtn.addEventListener("click", () => {
    urlInput.value = "";
    toggleClearBtn();
    resultSection.style.display = "none";
    waterfallLog.style.display = "none";
    hideToast();
  });

  // Paste Button
  pasteBtn.addEventListener("click", async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        urlInput.value = text;
        toggleClearBtn();
        showToast("Pasted from clipboard", "success");
      }
    } catch (e) {
      showToast("Unable to read clipboard", "error");
    }
  });

  // Detect Tab Button
  detectTabBtn.addEventListener("click", () => {
    detectCurrentTabUrl();
  });

  // Quick Quality Selector Listener
  quickQualitySelect.addEventListener("change", () => {
    const newPref = quickQualitySelect.value;
    chrome.storage.local.set({ qualityPref: newPref });
    modalQualityPref.value = newPref;
    showToast(`Media Quality set to ${newPref}`, "success");
  });

  // Settings Modal Controls
  settingsBtn.addEventListener("click", () => {
    settingsModal.style.display = "flex";
  });

  closeSettingsBtn.addEventListener("click", () => {
    settingsModal.style.display = "none";
  });

  saveSettingsBtn.addEventListener("click", () => {
    const qPref = modalQualityPref.value;
    const tPref = modalThumbPref.value;
    chrome.storage.local.set({ qualityPref: qPref, thumbPref: tPref }, () => {
      quickQualitySelect.value = qPref;
      settingsModal.style.display = "none";
      showToast("Preferences saved!", "success");
    });
  });

  // Toast Helper
  function showToast(message, type = "info") {
    statusToast.textContent = message;
    statusToast.className = `status-toast ${type}`;
    statusToast.style.display = "block";
    if (type !== "error") {
      setTimeout(() => {
        statusToast.style.display = "none";
      }, 3500);
    }
  }

  function hideToast() {
    statusToast.style.display = "none";
  }

  // Log Waterfall Progress
  function addWaterfallLog(msg) {
    waterfallLog.style.display = "block";
    const line = document.createElement("div");
    line.textContent = `> ${msg}`;
    waterfallMessages.appendChild(line);
    waterfallMessages.scrollTop = waterfallMessages.scrollHeight;
  }

  function clearWaterfallLog() {
    waterfallMessages.innerHTML = "";
    waterfallSourceBadge.textContent = "";
  }

  // Execute Extraction
  fetchBtn.addEventListener("click", performExtraction);
  urlInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") performExtraction();
  });

  async function performExtraction() {
    const url = urlInput.value.trim();
    if (!url) {
      showToast("Please enter or paste an Instagram URL", "error");
      return;
    }

    // Reset UI
    hideToast();
    clearWaterfallLog();
    resultSection.style.display = "none";
    loadingSpinner.style.display = "block";
    fetchBtn.disabled = true;

    isStory = url.toLowerCase().includes("/stories/");

    addWaterfallLog("Initiating extraction sequence...");

    const options = {
      qualityPref: quickQualitySelect.value,
      thumbPref: modalThumbPref.value
    };

    chrome.runtime.sendMessage(
      { action: "EXTRACT_MEDIA", url: url, options: options },
      (response) => {
        loadingSpinner.style.display = "none";
        fetchBtn.disabled = false;

        if (!response || !response.success) {
          const errorMsg = response?.error || "Failed to extract Instagram media.";
          addWaterfallLog(`Error: ${errorMsg}`);
          showToast(errorMsg, "error");
          return;
        }

        currentExtraction = response.data;
        currentMediaIndex = 0;

        addWaterfallLog(`Success! Extracted via ${currentExtraction.source}`);
        waterfallSourceBadge.textContent = currentExtraction.source;

        renderResults();
      }
    );
  }

  // Render Extracted Media Results
  function renderResults() {
    if (!currentExtraction || !currentExtraction.media || currentExtraction.media.length === 0) {
      showToast("No downloadable media items found.", "error");
      return;
    }

    const { username, caption, shortcode, media } = currentExtraction;

    // Post Metadata
    postUsername.textContent = `@${username}`;
    postShortcode.textContent = `#${shortcode}`;
    userInitial.textContent = username.charAt(0).toUpperCase();
    mediaCountBadge.textContent = `${media.length} ${media.length === 1 ? "Item" : "Items"}`;

    // Caption
    if (caption && caption.trim()) {
      captionText.textContent = caption;
      captionContainer.style.display = "block";
    } else {
      captionContainer.style.display = "none";
    }

    // Carousel Navigation setup
    if (media.length > 1) {
      carouselNav.style.display = "flex";
      downloadAllBtn.style.display = "inline-flex";
      batchCount.textContent = media.length;
    } else {
      carouselNav.style.display = "none";
      downloadAllBtn.style.display = "none";
    }

    renderMediaSlide(0);
    resultSection.style.display = "flex";
  }

  // Render Specific Media Slide (Carousel support)
  function renderMediaSlide(index) {
    const media = currentExtraction.media;
    if (index < 0 || index >= media.length) return;

    currentMediaIndex = index;
    carouselCounter.textContent = `${index + 1} / ${media.length}`;

    const node = media[index];
    const isVideo = node.type === "video";

    mediaTypeBadge.textContent = isVideo ? "VIDEO / REEL" : "IMAGE";

    if (isVideo) {
      imagePreview.style.display = "none";
      videoPreview.src = node.url || node.download_urls?.[0];
      videoPreview.poster = node.thumbnail_url || "";
      videoPreview.style.display = "block";
    } else {
      videoPreview.style.display = "none";
      imagePreview.src = node.url || node.download_urls?.[0] || node.thumbnail_url;
      imagePreview.style.display = "block";
    }

    // Variant Picker dropdown (for Custom Quality or multiple resolution choices)
    if (node.download_variants && node.download_variants.length > 1) {
      variantSelect.innerHTML = "";
      node.download_variants.forEach((v, idx) => {
        const opt = document.createElement("option");
        opt.value = v.url;
        opt.textContent = `${v.resolution_label || `${v.width}px`} (${v.url.includes('.mp4') ? 'Video' : 'Image'})`;
        variantSelect.appendChild(opt);
      });
      variantPickerContainer.style.display = "flex";
    } else {
      variantPickerContainer.style.display = "none";
    }

    downloadCurrentText.textContent = `Download Item ${index + 1}`;
  }

  // Carousel Next/Prev listeners
  prevMediaBtn.addEventListener("click", () => {
    if (currentMediaIndex > 0) renderMediaSlide(currentMediaIndex - 1);
  });

  nextMediaBtn.addEventListener("click", () => {
    if (currentMediaIndex < currentExtraction.media.length - 1) {
      renderMediaSlide(currentMediaIndex + 1);
    }
  });

  // Variant change listener
  variantSelect.addEventListener("change", () => {
    const selectedUrl = variantSelect.value;
    const node = currentExtraction.media[currentMediaIndex];
    node.selectedUrl = selectedUrl;
    if (node.type === "video") {
      videoPreview.src = selectedUrl;
    } else {
      imagePreview.src = selectedUrl;
    }
  });

  // Download Current Media Item
  downloadCurrentBtn.addEventListener("click", () => {
    if (!currentExtraction || !currentExtraction.media) return;

    const node = currentExtraction.media[currentMediaIndex];
    const targetUrl = node.selectedUrl || node.url || node.download_urls?.[0];

    if (!targetUrl) {
      showToast("Download URL unavailable", "error");
      return;
    }

    showToast("Starting download...", "info");

    chrome.runtime.sendMessage({
      action: "DOWNLOAD_SINGLE",
      url: targetUrl,
      username: currentExtraction.username,
      shortcode: currentExtraction.shortcode,
      index: currentMediaIndex + 1,
      type: node.type,
      isStory: isStory
    }, (response) => {
      if (response && response.success) {
        showToast(`Saved to /Download/Vedinsta/`, "success");
      } else {
        showToast(`Download failed: ${response?.error || 'Unknown error'}`, "error");
      }
    });
  });

  // Download All Items (Batch)
  downloadAllBtn.addEventListener("click", () => {
    if (!currentExtraction || !currentExtraction.media) return;

    showToast(`Downloading all ${currentExtraction.media.length} items...`, "info");

    chrome.runtime.sendMessage({
      action: "DOWNLOAD_BATCH",
      mediaList: currentExtraction.media,
      username: currentExtraction.username,
      shortcode: currentExtraction.shortcode,
      isStory: isStory
    }, (response) => {
      if (response && response.success) {
        showToast(`All items saved to /Download/Vedinsta/!`, "success");
      } else {
        showToast(`Batch download complete with warnings`, "info");
      }
    });
  });
});
