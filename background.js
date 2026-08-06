/**
 * Vedinsta Instagram Downloader - Background Service Worker
 */

importScripts('extractor.js');

// Default quality preferences
const DEFAULT_PREFERENCES = {
  qualityPref: "HIGH", // HIGH, MEDIUM, LOW, CUSTOM
  thumbPref: "SAME_AS_DOWNLOAD", // HIGHEST, MEDIUM, LOWEST, SAME_AS_DOWNLOAD
  autoDetectTab: true,
  downloadSubfolder: "Vedinsta"
};

// Initialize settings on install
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(Object.keys(DEFAULT_PREFERENCES), (result) => {
    const toSet = {};
    for (const [key, value] of Object.entries(DEFAULT_PREFERENCES)) {
      if (result[key] === undefined) {
        toSet[key] = value;
      }
    }
    if (Object.keys(toSet).length > 0) {
      chrome.storage.local.set(toSet);
    }
  });
});

/**
 * Generate safe filename for downloaded media.
 */
function generateFilename(username, shortcode, index, mediaType, isStory = false, extensionOverride = null) {
  const cleanUser = (username || "unknown").replace(/[^a-zA-Z0-9_-]/g, "_");
  const cleanCode = (shortcode || `post_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, "_");
  
  let ext = mediaType === "video" ? "mp4" : "jpg";
  if (extensionOverride) ext = extensionOverride;

  const prefix = isStory ? "Vedinsta/Stories/story" : "Vedinsta/instagram";
  return `${prefix}_${cleanUser}_${cleanCode}_${index}.${ext}`;
}

/**
 * Handle download execution using chrome.downloads API.
 */
function downloadFile(downloadUrl, filename) {
  return new Promise((resolve, reject) => {
    chrome.downloads.download({
      url: downloadUrl,
      filename: filename,
      conflictAction: 'uniquify',
      saveAs: false
    }, (downloadId) => {
      if (chrome.runtime.lastError) {
        console.error("Chrome download error:", chrome.runtime.lastError.message);
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(downloadId);
      }
    });
  });
}

// Message Listener
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "EXTRACT_MEDIA") {
    chrome.storage.local.get(["qualityPref", "thumbPref"], async (prefs) => {
      const options = {
        qualityPref: request.options?.qualityPref || prefs.qualityPref || "HIGH",
        thumbPref: request.options?.thumbPref || prefs.thumbPref || "SAME_AS_DOWNLOAD"
      };

      try {
        const result = await VedinstaExtractor.extract(request.url, options, (statusMessage) => {
          // Send progress updates back if port or runtime message
        });
        sendResponse({ success: true, data: result });
      } catch (err) {
        console.error("Extraction error:", err);
        sendResponse({ success: false, error: err.message });
      }
    });
    return true; // Keep channel open for async response
  }

  if (request.action === "DOWNLOAD_SINGLE") {
    const { url, username, shortcode, index, type, isStory } = request;
    const filename = generateFilename(username, shortcode, index, type, isStory);
    
    downloadFile(url, filename)
      .then(downloadId => sendResponse({ success: true, downloadId, filename }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (request.action === "DOWNLOAD_BATCH") {
    const { mediaList, username, shortcode, isStory } = request;
    
    (async () => {
      const results = [];
      for (let i = 0; i < mediaList.length; i++) {
        const item = mediaList[i];
        const targetUrl = item.selectedUrl || item.url || item.download_urls?.[0];
        if (targetUrl) {
          const filename = generateFilename(username, shortcode, item.index || (i + 1), item.type, isStory);
          try {
            const downloadId = await downloadFile(targetUrl, filename);
            results.push({ success: true, downloadId, filename });
          } catch (err) {
            results.push({ success: false, error: err.message });
          }
        }
      }
      sendResponse({ success: true, results });
    })();
    return true;
  }

  if (request.action === "GET_ACTIVE_TAB") {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs && tabs[0]) {
        sendResponse({ success: true, tab: tabs[0] });
      } else {
        sendResponse({ success: false, error: "No active tab found" });
      }
    });
    return true;
  }
});
