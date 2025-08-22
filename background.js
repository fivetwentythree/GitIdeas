// Context menu setup
chrome.runtime.onInstalled.addListener(() => {
    chrome.contextMenus.create({
        id: "captureIdea",
        title: "💡 Capture as idea",
        contexts: ["selection"],
    });

    chrome.contextMenus.create({
        id: "capturePageIdea",
        title: "📄 Capture page as idea",
        contexts: ["page"],
    });
});

// Handle context menu clicks
chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === "captureIdea") {
        const selectedText = info.selectionText;

        chrome.storage.local.set(
            {
                pendingIdea: selectedText,
                sourceUrl: tab.url,
                sourceTitle: tab.title,
            },
            () => {
                // Open popup or create notification
                chrome.action.openPopup();
            },
        );
    } else if (info.menuItemId === "capturePageIdea") {
        chrome.storage.local.set(
            {
                pendingIdea: `Interesting page: ${tab.title}`,
                sourceUrl: tab.url,
                sourceTitle: tab.title,
            },
            () => {
                chrome.action.openPopup();
            },
        );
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
