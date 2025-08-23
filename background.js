// Context menu setup
chrome.runtime.onInstalled.addListener(() => {
    chrome.contextMenus.create({
        id: "captureIdea",
        title: "Capture as idea",
        contexts: ["selection"],
    });

    chrome.contextMenus.create({
        id: "capturePageIdea",
        title: "Capture page as idea",
        contexts: ["page"],
    });
});

// This function will be injected into the page to extract metadata.
function scrapePageMetadata() {
    const getMetaContent = (property) => {
        const el = document.querySelector(`meta[property="${property}"]`);
        return el ? el.content : null;
    };
    return {
        ogTitle: getMetaContent("og:title"),
        ogDescription: getMetaContent("og:description"),
        ogImage: getMetaContent("og:image"),
        ogSiteName: getMetaContent("og:site_name"),
    };
}

// Handle context menu clicks
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId === "captureIdea") {
        const selectedText = info.selectionText;
        chrome.storage.local.set(
            {
                pendingIdea: selectedText,
                sourceUrl: tab.url,
                sourceTitle: tab.title,
            },
            () => {
                chrome.action.openPopup();
            },
        );
    } else if (info.menuItemId === "capturePageIdea") {
        // We can only inject scripts into valid web pages
        if (!tab.url.startsWith("http")) {
            // Fallback for pages where we can't inject scripts (e.g., chrome://)
            chrome.storage.local.set(
                {
                    pendingIdea: `Interesting page: ${tab.title}`,
                    sourceUrl: tab.url,
                    sourceTitle: tab.title,
                },
                () => chrome.action.openPopup(),
            );
            return;
        }

        try {
            // Execute the scraping function on the page
            const injectionResults = await chrome.scripting.executeScript({
                target: { tabId: tab.id },
                function: scrapePageMetadata,
            });

            // The result is an array, we want the result from the first (and only) frame
            const metadata = injectionResults[0].result;

            // Prepare data for the popup, using OG data as priority and tab data as fallback
            const dataToStore = {
                pendingIdea: metadata.ogDescription || `Interesting page: ${tab.title}`,
                sourceUrl: tab.url,
                sourceTitle: metadata.ogTitle || tab.title,
                ogImage: metadata.ogImage,
                ogSiteName: metadata.ogSiteName,
            };

            chrome.storage.local.set(dataToStore, () => {
                chrome.action.openPopup();
            });
        } catch (e) {
            console.error("Failed to inject script or scrape metadata:", e);
            // Fallback to the old method if scraping fails for any reason
            chrome.storage.local.set(
                {
                    pendingIdea: `Interesting page: ${tab.title}`,
                    sourceUrl: tab.url,
                    sourceTitle: tab.title,
                },
                () => chrome.action.openPopup(),
            );
        }
    }
});

// Handle messages
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "openOptionsPage") {
        chrome.runtime.openOptionsPage();
    }
    return true;
});

// Badge update when new idea is pending
chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.pendingIdea) {
        if (changes.pendingIdea.newValue) {
            chrome.action.setBadgeText({ text: "1" });
            chrome.action.setBadgeBackgroundColor({ color: "#dc3545" });
        } else {
            chrome.action.setBadgeText({ text: "" });
        }
    }
});
