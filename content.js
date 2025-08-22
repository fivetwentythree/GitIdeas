// Content script for additional features
(function () {
    // Quick capture with keyboard shortcut
    let isCapturing = false;

    document.addEventListener("keydown", (e) => {
        // Alt + Shift + I to capture selected text
        if (e.altKey && e.shiftKey && e.key === "I") {
            const selectedText = window.getSelection().toString();

            if (selectedText) {
                chrome.storage.local.set(
                    {
                        pendingIdea: selectedText,
                        sourceUrl: window.location.href,
                        sourceTitle: document.title,
                    },
                    () => {
                        showNotification("Idea captured! Click extension to save.");
                    },
                );
            }
        }
    });

    // Show temporary notification
    function showNotification(message) {
        const notification = document.createElement("div");
        notification.textContent = message;
        notification.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            background: #2ea44f;
            color: white;
            padding: 12px 20px;
            border-radius: 6px;
            font-family: -apple-system, sans-serif;
            font-size: 14px;
            z-index: 10000;
            animation: slideIn 0.3s ease;
        `;

        document.body.appendChild(notification);

        setTimeout(() => {
            notification.style.animation = "slideOut 0.3s ease";
            setTimeout(() => notification.remove(), 300);
        }, 3000);
    }

    // Add animation styles
    const style = document.createElement("style");
    style.textContent = `
        @keyframes slideIn {
            from { transform: translateX(100%); opacity: 0; }
            to { transform: translateX(0); opacity: 1; }
        }
        @keyframes slideOut {
            from { transform: translateX(0); opacity: 1; }
            to { transform: translateX(100%); opacity: 0; }
        }
    `;
    document.head.appendChild(style);
})();
