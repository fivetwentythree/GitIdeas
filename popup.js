// ===================================================================
//  CONFIGURATION & CONSTANTS
// ===================================================================
const CONFIG = {
    REPO_NAME_DEFAULT: "my-ideas",
    DEBOUNCE_DELAY: 300,
    MAX_TITLE_LENGTH: 256,
    MAX_CONTENT_LENGTH: 65536,
    MIN_TITLE_LENGTH: 1,
    MIN_CONTENT_LENGTH: 1,
    SHORTCUTS: {
        SUBMIT: "Ctrl+Enter",
        NEW_THREAD: "Ctrl+Shift+N",
        SEARCH: "Ctrl+/",
        CLOSE_MODAL: "Escape",
    },
    API: {
        BASE_URL: "https://api.github.com",
        TIMEOUT: 10000,
        RETRY_ATTEMPTS: 3,
        RETRY_DELAY: 1000,
    },
    STORAGE: {
        // FIX: Changed to false to read from sync storage where options are saved.
        USE_LOCAL: false,
        KEYS: {
            TOKEN: "githubToken",
            OWNER: "repoOwner",
            REPO: "repoName",
            THREAD: "currentThread",
        },
    },
};

// ===================================================================
//  ERROR CLASSES
// ===================================================================
class AppError extends Error {
    constructor(message, code, recoverable = true, details = {}) {
        super(message);
        this.name = "AppError";
        this.code = code;
        this.recoverable = recoverable;
        this.details = details;
        this.timestamp = new Date();
    }
}

// ===================================================================
//  STATE MANAGEMENT
// ===================================================================
const AppState = {
    _state: {
        currentThreadNumber: null,
        githubToken: null,
        repoOwner: null,
        repoName: null,
        threads: [],
        isLoading: false,
        error: null,
        stats: {
            totalThreads: 0,
            openThreads: 0,
            totalIdeas: 0,
            recentIdeas: 0,
        },
    },

    _listeners: new Map(),

    get(key) {
        return this._state[key];
    },

    set(key, value) {
        const oldValue = this._state[key];
        this._state[key] = value;
        this._notifyChange(key, value, oldValue);
    },

    update(updates) {
        Object.entries(updates).forEach(([key, value]) => {
            this.set(key, value);
        });
    },

    subscribe(key, callback) {
        if (!this._listeners.has(key)) {
            this._listeners.set(key, new Set());
        }
        this._listeners.get(key).add(callback);

        // Return unsubscribe function
        return () => {
            this._listeners.get(key)?.delete(callback);
        };
    },

    _notifyChange(key, newValue, oldValue) {
        this._listeners.get(key)?.forEach((callback) => {
            try {
                callback(newValue, oldValue);
            } catch (error) {
                console.error(`State listener error for ${key}:`, error);
            }
        });
    },
};

// ===================================================================
//  RATE LIMITER
// ===================================================================
const RateLimiter = {
    limits: {
        core: { remaining: 60, reset: null },
        search: { remaining: 30, reset: null },
    },

    async checkLimit(type = "core") {
        const limit = this.limits[type];
        if (limit.remaining <= 1 && limit.reset) {
            const waitTime = limit.reset - Date.now();
            if (waitTime > 0) {
                throw new AppError(
                    `Rate limited. Try again in ${Math.ceil(waitTime / 1000)} seconds`,
                    "RATE_LIMIT",
                    true,
                    { waitTime, type },
                );
            }
        }
    },

    updateFromHeaders(headers, type = "core") {
        const limit = this.limits[type];
        const remaining = headers.get("x-ratelimit-remaining");
        const reset = headers.get("x-ratelimit-reset");

        if (remaining !== null) {
            limit.remaining = parseInt(remaining) || 0;
        }
        if (reset !== null) {
            limit.reset = parseInt(reset) * 1000;
        }
    },
};

// ===================================================================
//  LOADING MANAGER
// ===================================================================
const LoadingManager = {
    activeRequests: new Set(),

    start(requestId) {
        this.activeRequests.add(requestId);
        this.updateUI();
    },

    end(requestId) {
        this.activeRequests.delete(requestId);
        this.updateUI();
    },

    updateUI() {
        const isLoading = this.activeRequests.size > 0;
        AppState.set("isLoading", isLoading);

        // Update loading spinner
        const spinner = document.getElementById("loadingSpinner");
        if (spinner) {
            spinner.style.display = isLoading ? "block" : "none";
            spinner.setAttribute("aria-hidden", !isLoading);
        }

        // Update refresh button
        const refreshBtn = document.getElementById("refreshBtn");
        if (refreshBtn) {
            refreshBtn.disabled = isLoading;
            refreshBtn.setAttribute("aria-busy", isLoading);
        }

        // Don't disable all buttons, just the ones that shouldn't work during loading
        const loadingSensitiveButtons = [
            "newThreadBtn",
            "addToThreadBtn",
            "closeThreadBtn",
        ];

        loadingSensitiveButtons.forEach((id) => {
            const btn = document.getElementById(id);
            if (btn) {
                btn.disabled = isLoading;
            }
        });
    },
};

// ===================================================================
//  EVENT LISTENER MANAGER
// ===================================================================
const EventManager = {
    listeners: [],

    add(element, event, handler, options = {}) {
        if (!element) return;

        element.addEventListener(event, handler, options);
        this.listeners.push({ element, event, handler, options });
    },

    removeAll() {
        this.listeners.forEach(({ element, event, handler, options }) => {
            element?.removeEventListener(event, handler, options);
        });
        this.listeners = [];
    },
};

// ===================================================================
//  VALIDATION UTILITIES
// ===================================================================
const Validator = {
    /**
     * Validates thread title
     * @param {string} title - The title to validate
     * @returns {{valid: boolean, error?: string}}
     */
    validateTitle(title) {
        if (!title || title.trim().length < CONFIG.MIN_TITLE_LENGTH) {
            return { valid: false, error: "Title is required" };
        }
        if (title.length > CONFIG.MAX_TITLE_LENGTH) {
            return {
                valid: false,
                error: `Title too long (max ${CONFIG.MAX_TITLE_LENGTH} characters)`,
            };
        }
        return { valid: true };
    },

    /**
     * Validates idea content
     * @param {string} content - The content to validate
     * @returns {{valid: boolean, error?: string}}
     */
    validateContent(content) {
        if (!content || content.trim().length < CONFIG.MIN_CONTENT_LENGTH) {
            return { valid: false, error: "Content is required" };
        }
        if (content.length > CONFIG.MAX_CONTENT_LENGTH) {
            return {
                valid: false,
                error: `Content too long (max ${CONFIG.MAX_CONTENT_LENGTH} characters)`,
            };
        }
        return { valid: true };
    },

    /**
     * Sanitizes HTML to prevent XSS
     * @param {string} text - Text to sanitize
     * @returns {string} Sanitized text
     */
    sanitizeHTML(text) {
        const div = document.createElement("div");
        div.textContent = text;
        return div.innerHTML;
    },
};

// ===================================================================
//  IMAGE HANDLING
// ===================================================================

/**
 * Handles drag enter event to show drop zone UI.
 * @param {DragEvent} e
 */
function handleDragEnter(e) {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer.types.includes("Files")) {
        e.currentTarget.classList.add("drag-over");
        const ideaContent = document.getElementById("ideaContent");
        if (ideaContent) {
            ideaContent.dataset.originalPlaceholder = ideaContent.placeholder;
            ideaContent.placeholder = "Drop image to upload...";
        }
    }
}

/**
 * Handles drag over event.
 * @param {DragEvent} e
 */
function handleDragOver(e) {
    e.preventDefault();
    e.stopPropagation();
}

/**
 * Resets the drop zone UI.
 * @param {HTMLElement} element The drop zone element.
 */
function resetDragUI(element) {
    element.classList.remove("drag-over");
    const ideaContent = document.getElementById("ideaContent");
    if (ideaContent && ideaContent.dataset.originalPlaceholder) {
        ideaContent.placeholder = ideaContent.dataset.originalPlaceholder;
    }
}

/**
 * Handles drag leave event to hide drop zone UI.
 * @param {DragEvent} e
 */
function handleDragLeave(e) {
    e.preventDefault();
    e.stopPropagation();
    resetDragUI(e.currentTarget);
}

/**
 * Handles file drop event to process and upload images.
 * @param {DragEvent} e
 */
async function handleFileDrop(e) {
    e.preventDefault();
    e.stopPropagation();
    resetDragUI(e.currentTarget);

    const files = e.dataTransfer.files;
    const imageFiles = Array.from(files).filter((file) =>
        file.type.startsWith("image/"),
    );
    if (imageFiles.length > 0) {
        for (const file of imageFiles) {
            await uploadImage(file);
        }
    }
}

/**
 * Handles paste event to process and upload images from clipboard.
 * @param {ClipboardEvent} e
 */
async function handlePaste(e) {
    const files = e.clipboardData.files;
    const imageFiles = Array.from(files).filter((file) =>
        file.type.startsWith("image/"),
    );
    if (imageFiles.length > 0) {
        e.preventDefault(); // Prevent default paste of file path
        for (const file of imageFiles) {
            await uploadImage(file);
        }
    }
}

/**
 * Uploads an image file to the GitHub repository.
 * @param {File} file - The image file to upload.
 */
async function uploadImage(file) {
    const ideaContent = document.getElementById("ideaContent");
    const placeholder = `\n![Uploading ${Validator.sanitizeHTML(file.name)}...]`;
    const originalValue = ideaContent.value;

    ideaContent.value += placeholder;
    ideaContent.disabled = true; // Disable textarea during upload

    try {
        const base64String = await toBase64(file);
        const content = base64String.split(",")[1];

        const extension = file.name.split(".").pop() || "png";
        const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
        const path = `assets/image-${timestamp}.${extension}`;
        const commitMessage = `Upload image: ${file.name}`;

        const response = await githubUploadFile(path, content, commitMessage);
        const imageUrl = response.content.download_url;
        const markdown = `![${Validator.sanitizeHTML(file.name)}](${imageUrl})`;

        ideaContent.value = ideaContent.value.replace(placeholder, `\n${markdown}\n`);
    } catch (error) {
        console.error("Image upload failed:", error);
        showError(`Failed to upload ${file.name}: ${error.message}`);
        ideaContent.value = originalValue; // Revert on failure
    } finally {
        ideaContent.disabled = false;
        ideaContent.focus();
    }
}

/**
 * Converts a file to a Base64 encoded string.
 * @param {File} file
 * @returns {Promise<string>}
 */
function toBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = () => resolve(reader.result);
        reader.onerror = (error) => reject(error);
    });
}

// ===================================================================
//  INITIALIZATION
// ===================================================================

/**
 * Initialize popup when DOM is ready
 */
document.addEventListener("DOMContentLoaded", async () => {
    try {
        await initializeApp();
    } catch (error) {
        console.error("Fatal initialization error:", error);
        showFatalError(error);
    }
});

/**
 * Main initialization sequence
 */
async function initializeApp() {
    // Setup state subscribers before loading
    setupStateSubscribers();

    // Load settings with proper error handling
    await loadSettings();

    // Setup event listeners
    setupEventListeners();

    // Setup keyboard shortcuts
    setupKeyboardShortcuts();

    // Check for pending ideas from context menu
    await checkPendingIdea();

    // Initialize UI based on settings
    const token = AppState.get("githubToken");
    const owner = AppState.get("repoOwner");
    const repo = AppState.get("repoName");

    if (token && owner && repo) {
        showMainContent();
        await loadAllData();
    } else {
        showSetupAlert();
    }
}

/**
 * Setup state change subscribers
 */
function setupStateSubscribers() {
    // Update UI when current thread changes
    AppState.subscribe("currentThreadNumber", (threadNumber) => {
        updateCurrentThreadDisplay(threadNumber);
    });

    // Update stats display when stats change
    AppState.subscribe("stats", (stats) => {
        updateStatsDisplay(stats);
    });

    // Handle error state changes
    AppState.subscribe("error", (error) => {
        if (error) {
            showError(error);
        } else {
            hideError();
        }
    });
}

/**
 * Load settings from storage
 */
async function loadSettings() {
    return new Promise((resolve, reject) => {
        const storage = CONFIG.STORAGE.USE_LOCAL
            ? chrome.storage.local
            : chrome.storage.sync;
        const keys = Object.values(CONFIG.STORAGE.KEYS);

        storage.get(keys, (result) => {
            if (chrome.runtime.lastError) {
                return reject(
                    new AppError(
                        chrome.runtime.lastError.message,
                        "STORAGE_ERROR",
                        true,
                    ),
                );
            }

            try {
                AppState.update({
                    githubToken: result[CONFIG.STORAGE.KEYS.TOKEN],
                    repoOwner: result[CONFIG.STORAGE.KEYS.OWNER],
                    repoName:
                        result[CONFIG.STORAGE.KEYS.REPO] || CONFIG.REPO_NAME_DEFAULT,
                    currentThreadNumber: result[CONFIG.STORAGE.KEYS.THREAD],
                });

                resolve();
            } catch (error) {
                reject(
                    new AppError("Failed to parse settings", "PARSE_ERROR", true, {
                        originalError: error,
                    }),
                );
            }
        });
    });
}

/**
 * Setup all event listeners
 */
function setupEventListeners() {
    // Header buttons
    EventManager.add(document.getElementById("settingsBtn"), "click", openSettings);
    EventManager.add(document.getElementById("setupBtn"), "click", openSettings);
    EventManager.add(document.getElementById("refreshBtn"), "click", handleRefresh);

    // Thread actions
    EventManager.add(document.getElementById("newThreadBtn"), "click", handleNewThread);
    EventManager.add(
        document.getElementById("addToThreadBtn"),
        "click",
        handleAddToThread,
    );
    EventManager.add(
        document.getElementById("closeThreadBtn"),
        "click",
        handleCloseThread,
    );
    EventManager.add(
        document.getElementById("viewThreadBtn"),
        "click",
        handleViewThread,
    );

    // Tabs
    document.querySelectorAll(".tab").forEach((tab) => {
        EventManager.add(tab, "click", () => switchTab(tab.dataset.tab));
    });

    // Search with debouncing
    const searchInput = document.getElementById("searchInput");
    if (searchInput) {
        EventManager.add(
            searchInput,
            "input",
            debounce(handleSearch, CONFIG.DEBOUNCE_DELAY),
        );
    }

    // Character counter
    const ideaContent = document.getElementById("ideaContent");
    if (ideaContent) {
        EventManager.add(ideaContent, "input", updateCharCount);
        EventManager.add(ideaContent, "paste", handlePaste);
    }

    // Image Drag & Drop
    const captureSection = document.querySelector(".capture-section");
    if (captureSection) {
        EventManager.add(captureSection, "dragenter", handleDragEnter);
        EventManager.add(captureSection, "dragover", handleDragOver);
        EventManager.add(captureSection, "dragleave", handleDragLeave);
        EventManager.add(captureSection, "drop", handleFileDrop);
    }
}

/**
 * Setup keyboard shortcuts
 */
function setupKeyboardShortcuts() {
    EventManager.add(document, "keydown", (e) => {
        // Submit shortcut (Ctrl+Enter)
        if (e.ctrlKey && e.key === "Enter") {
            const ideaContent = document.getElementById("ideaContent");
            if (ideaContent && ideaContent === document.activeElement) {
                e.preventDefault();
                const currentThread = AppState.get("currentThreadNumber");
                if (currentThread) {
                    handleAddToThread();
                } else {
                    handleNewThread();
                }
            }
        }

        // Search shortcut (Ctrl+/)
        if (e.ctrlKey && e.key === "/") {
            e.preventDefault();
            const searchInput = document.getElementById("searchInput");
            searchInput?.focus();
        }

        // Close modals (Escape)
        if (e.key === "Escape") {
            closeAllModals();
        }
    });
}

// ===================================================================
//  UI FUNCTIONS
// ===================================================================

/**
 * Show main content area
 */
function showMainContent() {
    const setupAlert = document.getElementById("setupAlert");
    const mainContent = document.getElementById("mainContent");

    if (setupAlert) setupAlert.style.display = "none";
    if (mainContent) mainContent.style.display = "block";

    // Update current thread display if we have one
    const currentThread = AppState.get("currentThreadNumber");
    if (currentThread) {
        updateCurrentThreadDisplay(currentThread);
    }
}

/**
 * Show setup alert for new users
 */
function showSetupAlert() {
    const setupAlert = document.getElementById("setupAlert");
    const mainContent = document.getElementById("mainContent");

    if (mainContent) mainContent.style.display = "none";
    if (setupAlert) {
        setupAlert.style.display = "flex";
        setupAlert.setAttribute("role", "alert");
        setupAlert.setAttribute("aria-live", "polite");
    }
}

/**
 * Show fatal error message
 * @param {Error|AppError} error - The error to display
 */
function showFatalError(error) {
    const setupAlert = document.getElementById("setupAlert");
    const mainContent = document.getElementById("mainContent");

    if (mainContent) mainContent.style.display = "none";

    if (setupAlert) {
        const icon = setupAlert.querySelector(".alert-icon");
        const title = setupAlert.querySelector(".alert-title");
        const message = setupAlert.querySelector(".alert-message");
        const button = setupAlert.querySelector("#setupBtn");

        if (icon) icon.textContent = "❌";
        if (title) title.textContent = "Critical Error";
        if (message) {
            message.textContent = error.message || "An unexpected error occurred";

            // Add details if available
            if (error.details && Object.keys(error.details).length > 0) {
                const details = document.createElement("div");
                details.className = "error-details";
                details.textContent = JSON.stringify(error.details, null, 2);
                message.appendChild(details);
            }
        }

        if (button) {
            button.textContent = error.recoverable
                ? "Open Settings to Fix"
                : "Reload Extension";
            button.onclick = error.recoverable ? openSettings : () => location.reload();
        }

        setupAlert.style.display = "flex";
        setupAlert.setAttribute("role", "alert");
        setupAlert.setAttribute("aria-live", "assertive");
    }
}

/**
 * Show error message
 * @param {string|Error|AppError} error - Error to display
 */
function showError(error) {
    const errorMessage = typeof error === "string" ? error : error.message;
    const errorAlert = document.getElementById("errorAlert");
    if (!errorAlert) return;

    // FIX: Update the content of the existing span, preserving the icon
    const messageSpan = errorAlert.querySelector(".error-message");
    if (messageSpan) {
        messageSpan.textContent = errorMessage;
    }

    // Re-attach close handler
    const closeBtn = errorAlert.querySelector(".error-close");
    if (closeBtn) {
        closeBtn.onclick = hideError;
    }

    // Auto-hide after 5 seconds for non-critical errors
    if (error.recoverable !== false) {
        setTimeout(hideError, 5000);
    }

    errorAlert.style.display = "flex";
}

/**
 * Hide error message
 */
function hideError() {
    const errorAlert = document.getElementById("errorAlert");
    if (errorAlert) {
        errorAlert.style.display = "none";
    }
}

/**
 * Update current thread display
 * @param {number|null} threadNumber - Current thread number
 */
function updateCurrentThreadDisplay(threadNumber) {
    const currentThreadEl = document.getElementById("currentThread");
    const closeBtn = document.getElementById("closeThreadBtn");
    const viewBtn = document.getElementById("viewThreadBtn");
    const addBtn = document.getElementById("addToThreadBtn");

    if (threadNumber) {
        if (currentThreadEl) {
            currentThreadEl.innerHTML = `Thread <span class="current-thread-number">#${threadNumber}</span>`;
            currentThreadEl.style.display = "inline";
        }
        if (closeBtn) closeBtn.style.display = "inline-block";
        if (viewBtn) viewBtn.style.display = "inline-block";
        if (addBtn) addBtn.disabled = false;
    } else {
        if (currentThreadEl) {
            currentThreadEl.textContent = "No active thread";
            currentThreadEl.style.display = "inline";
        }
        if (closeBtn) closeBtn.style.display = "none";
        if (viewBtn) viewBtn.style.display = "none";
        if (addBtn) addBtn.disabled = true;
    }
}

/**
 * Update character count display
 */
function updateCharCount() {
    const content = document.getElementById("ideaContent");
    const counter = document.getElementById("charCount");

    if (content && counter) {
        const count = content.value.length;
        const max = CONFIG.MAX_CONTENT_LENGTH;
        counter.textContent = `${count}/${max}`;

        // Add warning class if near limit
        if (count > max * 0.9) {
            counter.classList.add("warning");
        } else {
            counter.classList.remove("warning");
        }
    }
}

/**
 * Update stats display
 * @param {Object} stats - Statistics object
 */
function updateStatsDisplay(stats) {
    const elements = {
        totalThreads: document.getElementById("statTotalThreads"),
        openThreads: document.getElementById("statOpenThreads"),
        totalIdeas: document.getElementById("statTotalIdeas"),
        recentIdeas: document.getElementById("statRecentIdeas"),
    };

    Object.entries(elements).forEach(([key, element]) => {
        if (element && stats[key] !== undefined) {
            element.textContent = stats[key];
        }
    });
}

/**
 * Switch between tabs
 * @param {string} tabName - Name of tab to switch to
 */
function switchTab(tabName) {
    const tabs = document.querySelectorAll(".tab");
    const tabContents = document.querySelectorAll(".tab-content");

    tabs.forEach((tab) => {
        const isSelected = tab.dataset.tab === tabName;
        tab.classList.toggle("active", isSelected);
        tab.setAttribute("aria-selected", isSelected);
        if (isSelected) {
            // Move focus to the activated tab button. This prevents the error.
            tab.focus();
        }
    });

    tabContents.forEach((panel) => {
        const isActive = panel.id === `${tabName}Tab`;
        panel.style.display = isActive ? "block" : "none";
        // Set aria-hidden based on visibility. display:none also removes it
        // from the accessibility tree, but this is good practice.
        panel.setAttribute("aria-hidden", !isActive);
    });

    // Load tab-specific data if needed
    if (tabName === "stats") {
        loadStats();
    } else if (tabName === "closed") {
        loadClosedThreads();
    }
}

/**
 * Close all modal dialogs
 */
function closeAllModals() {
    // Add implementation based on your modal structure
    document.querySelectorAll(".modal").forEach((modal) => {
        modal.style.display = "none";
    });
}

// ===================================================================
//  GITHUB API FUNCTIONS
// ===================================================================

/**
 * Make GitHub API request with rate limiting and retry logic
 * @param {string} endpoint - API endpoint
 * @param {Object} options - Fetch options
 * @param {string} rateLimitType - Type of rate limit to check
 * @returns {Promise<any>} API response
 */
async function githubAPI(endpoint, options = {}, rateLimitType = "core") {
    await RateLimiter.checkLimit(rateLimitType);

    const token = AppState.get("githubToken");
    if (!token) {
        throw new AppError("GitHub token not configured", "NO_TOKEN", true);
    }

    // FIX: Handle both new (github_pat) and old (ghp) token formats
    const authHeader = token.startsWith("ghp_") ? `token ${token}` : `Bearer ${token}`;

    const url = `${CONFIG.API.BASE_URL}${endpoint}`;
    const fetchOptions = {
        ...options,
        headers: {
            Authorization: authHeader,
            Accept: "application/vnd.github.v3+json",
            ...options.headers,
        },
    };

    // Add timeout
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), CONFIG.API.TIMEOUT);
    fetchOptions.signal = controller.signal;

    try {
        const response = await fetch(url, fetchOptions);
        clearTimeout(timeout);

        // Update rate limits from response headers
        RateLimiter.updateFromHeaders(response.headers, rateLimitType);

        // Handle different response statuses
        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));

            if (response.status === 401) {
                throw new AppError("Invalid GitHub token", "INVALID_TOKEN", true);
            } else if (response.status === 403) {
                throw new AppError(
                    "Rate limited or forbidden",
                    "FORBIDDEN",
                    true,
                    errorData,
                );
            } else if (response.status === 404) {
                throw new AppError("Repository not found", "REPO_NOT_FOUND", true);
            } else {
                throw new AppError(
                    `GitHub API error: ${response.statusText}`,
                    "API_ERROR",
                    true,
                    { status: response.status, ...errorData },
                );
            }
        }

        return await response.json();
    } catch (error) {
        clearTimeout(timeout);

        if (error.name === "AbortError") {
            throw new AppError("Request timeout", "TIMEOUT", true);
        }

        if (error instanceof AppError) {
            throw error;
        }

        throw new AppError("Network error", "NETWORK_ERROR", true, {
            originalError: error.message,
        });
    }
}

/**
 * Upload a file to the GitHub repository.
 * @param {string} path - The path of the file in the repo (e.g., 'assets/image.png').
 * @param {string} content - Base64 encoded content of the file.
 * @param {string} message - Commit message.
 * @returns {Promise<any>} API response.
 */
async function githubUploadFile(path, content, message) {
    const owner = AppState.get("repoOwner");
    const repo = AppState.get("repoName");

    return await githubAPI(`/repos/${owner}/${repo}/contents/${path}`, {
        method: "PUT",
        body: JSON.stringify({
            message,
            content,
        }),
    });
}

/**
 * Load all data (threads and stats)
 */
async function loadAllData() {
    LoadingManager.start("loadAll");

    try {
        await Promise.all([loadThreads(), loadStats()]);
    } catch (error) {
        console.error("Error loading data:", error);
        AppState.set("error", error);
    } finally {
        LoadingManager.end("loadAll");
    }
}

/**
 * Load threads from GitHub
 */
async function loadThreads() {
    LoadingManager.start("loadThreads");

    try {
        const owner = AppState.get("repoOwner");
        const repo = AppState.get("repoName");

        const issues = await githubAPI(
            `/repos/${owner}/${repo}/issues?state=open&sort=updated&per_page=30`,
        );

        AppState.set("threads", issues);
        displayThreads(issues);
    } catch (error) {
        console.error("Error loading threads:", error);
        displayThreadsError(error);
    } finally {
        LoadingManager.end("loadThreads");
    }
}

/**
 * Load closed threads
 */
async function loadClosedThreads() {
    LoadingManager.start("loadClosed");

    try {
        const owner = AppState.get("repoOwner");
        const repo = AppState.get("repoName");

        const issues = await githubAPI(
            `/repos/${owner}/${repo}/issues?state=closed&sort=updated&per_page=30`,
        );

        displayClosedThreads(issues);
    } catch (error) {
        console.error("Error loading closed threads:", error);
        displayClosedThreadsError(error);
    } finally {
        LoadingManager.end("loadClosed");
    }
}

/**
 * Load statistics
 */
async function loadStats() {
    LoadingManager.start("loadStats");

    try {
        const owner = AppState.get("repoOwner");
        const repo = AppState.get("repoName");

        // Get repository statistics
        const [repoData, openIssues, closedIssues] = await Promise.all([
            githubAPI(`/repos/${owner}/${repo}`),
            githubAPI(`/repos/${owner}/${repo}/issues?state=open&per_page=1`),
            githubAPI(`/repos/${owner}/${repo}/issues?state=closed&per_page=1`),
        ]);

        // Calculate stats
        const stats = {
            totalThreads: repoData.open_issues_count + (closedIssues.length || 0),
            openThreads: repoData.open_issues_count,
            totalIdeas: 0, // Would need to count all comments
            recentIdeas: 0, // Would need to filter by date
        };

        AppState.set("stats", stats);
    } catch (error) {
        console.error("Error loading stats:", error);
        // Show default stats on error
        AppState.set("stats", {
            totalThreads: 0,
            openThreads: 0,
            totalIdeas: 0,
            recentIdeas: 0,
        });
    } finally {
        LoadingManager.end("loadStats");
    }
}

// ===================================================================
//  THREAD OPERATIONS
// ===================================================================

/**
 * Handle new thread creation
 */
async function handleNewThread() {
    try {
        const title = document.getElementById("ideaTitle").value;
        const content = document.getElementById("ideaContent").value;

        // Validate input
        const titleValidation = Validator.validateTitle(title);
        if (!titleValidation.valid) {
            throw new AppError(titleValidation.error, "VALIDATION_ERROR", true);
        }

        const contentValidation = Validator.validateContent(content);
        if (!contentValidation.valid) {
            throw new AppError(contentValidation.error, "VALIDATION_ERROR", true);
        }

        LoadingManager.start("createThread");

        const owner = AppState.get("repoOwner");
        const repo = AppState.get("repoName");

        const response = await githubAPI(`/repos/${owner}/${repo}/issues`, {
            method: "POST",
            body: JSON.stringify({
                title: title.trim(),
                body: content.trim(),
            }),
        });

        // Update state
        AppState.set("currentThreadNumber", response.number);

        // Save to storage
        const storage = CONFIG.STORAGE.USE_LOCAL
            ? chrome.storage.local
            : chrome.storage.sync;
        storage.set({ [CONFIG.STORAGE.KEYS.THREAD]: response.number });

        // Clear form
        document.getElementById("ideaTitle").value = "";
        document.getElementById("ideaContent").value = "";
        updateCharCount();

        // Reload threads
        await loadThreads();

        // Show success message
        showSuccess(`Thread #${response.number} created successfully!`);
    } catch (error) {
        console.error("Error creating thread:", error);
        showError(error);
    } finally {
        LoadingManager.end("createThread");
    }
}

/**
 * Handle adding to current thread
 */
async function handleAddToThread() {
    try {
        const currentThread = AppState.get("currentThreadNumber");
        if (!currentThread) {
            throw new AppError("No active thread selected", "NO_THREAD", true);
        }

        const content = document.getElementById("ideaContent").value;

        // Validate input
        const contentValidation = Validator.validateContent(content);
        if (!contentValidation.valid) {
            throw new AppError(contentValidation.error, "VALIDATION_ERROR", true);
        }

        LoadingManager.start("addComment");

        const owner = AppState.get("repoOwner");
        const repo = AppState.get("repoName");

        await githubAPI(`/repos/${owner}/${repo}/issues/${currentThread}/comments`, {
            method: "POST",
            body: JSON.stringify({
                body: content.trim(),
            }),
        });

        // Clear form
        document.getElementById("ideaContent").value = "";
        updateCharCount();

        // Show success message
        showSuccess(`Added to thread #${currentThread}`);
    } catch (error) {
        console.error("Error adding to thread:", error);
        showError(error);
    } finally {
        LoadingManager.end("addComment");
    }
}

/**
 * Handle closing current thread
 */
async function handleCloseThread() {
    try {
        const currentThread = AppState.get("currentThreadNumber");
        if (!currentThread) return;

        if (!confirm(`Close thread #${currentThread}?`)) return;

        LoadingManager.start("closeThread");

        const owner = AppState.get("repoOwner");
        const repo = AppState.get("repoName");

        await githubAPI(`/repos/${owner}/${repo}/issues/${currentThread}`, {
            method: "PATCH",
            body: JSON.stringify({
                state: "closed",
            }),
        });

        // Clear current thread
        AppState.set("currentThreadNumber", null);

        // Save to storage
        const storage = CONFIG.STORAGE.USE_LOCAL
            ? chrome.storage.local
            : chrome.storage.sync;
        storage.remove(CONFIG.STORAGE.KEYS.THREAD);

        // Reload threads
        await loadThreads();

        showSuccess(`Thread #${currentThread} closed`);
    } catch (error) {
        console.error("Error closing thread:", error);
        showError(error);
    } finally {
        LoadingManager.end("closeThread");
    }
}

/**
 * Handle viewing current thread
 */
function handleViewThread() {
    const currentThread = AppState.get("currentThreadNumber");
    const owner = AppState.get("repoOwner");
    const repo = AppState.get("repoName");

    if (currentThread && owner && repo) {
        chrome.tabs.create({
            url: `https://github.com/${owner}/${repo}/issues/${currentThread}`,
        });
    }
}

/**
 * Handle refresh button click
 */
async function handleRefresh() {
    try {
        await loadAllData();
        showSuccess("Data refreshed");
    } catch (error) {
        showError("Failed to refresh data");
    }
}

/**
 * Handle search
 */
async function handleSearch(event) {
    const query = event.target.value.trim();

    const searchResultsContainer = document.getElementById("searchResults");

    // Clear previous results or show empty state based on query
    if (!query) {
        searchResultsContainer.innerHTML =
            '<div class="empty-state"><p>Enter a search term to find ideas</p></div>';
        return;
    } else {
        searchResultsContainer.innerHTML = `<div class="loading" role="status"><div class="spinner"></div><span>Searching...</span></div>`;
    }

    LoadingManager.start("search");

    try {
        const owner = AppState.get("repoOwner");
        const repo = AppState.get("repoName");

        const results = await githubAPI(
            `/search/issues?q=${encodeURIComponent(query)}+repo:${owner}/${repo}`,
            {},
            "search",
        );

        displayThreads(results.items || [], "searchResults");
    } catch (error) {
        console.error("Search error:", error);
        showError("Search failed");
        searchResultsContainer.innerHTML = `<div class="empty-state"><p>Search failed: ${error.message}</p></div>`;
    } finally {
        LoadingManager.end("search");
    }
}

// ===================================================================
//  DISPLAY FUNCTIONS
// ===================================================================

/**
 * Display threads in the UI
 * @param {Array} threads - Array of thread objects
 * @param {string} containerId - The ID of the container element
 */
function displayThreads(threads, containerId = "threadsList") {
    const container = document.getElementById(containerId);
    if (!container) return;

    if (!threads || threads.length === 0) {
        container.innerHTML = `<div class="empty-state">No threads found</div>`;
        return;
    }

    container.innerHTML = threads
        .map(
            (thread) => `
        <div class="thread-item" data-thread="${thread.number}" tabindex="0" role="button" aria-label="Select thread ${thread.number}: ${Validator.sanitizeHTML(thread.title)}">
            <div class="thread-header">
                 <span class="thread-title"><span class="thread-number">#${thread.number}</span> ${Validator.sanitizeHTML(thread.title)}</span>
                 <span class="status-badge status-${thread.state}">${thread.state}</span>
            </div>
            <div class="thread-meta">
                <span class="thread-meta-item">${thread.comments} comments</span>
                <span class="thread-meta-item">Updated ${formatDate(thread.updated_at)}</span>
            </div>
            <p class="thread-preview">${Validator.sanitizeHTML(thread.body || "")}</p>
        </div>
    `,
        )
        .join("");

    // Add click and keydown handlers
    container.querySelectorAll(".thread-item").forEach((item) => {
        const threadNumber = parseInt(item.dataset.thread);
        const selectAction = () => {
            selectThread(threadNumber);
            switchTab("recent"); // Switch back to recent tab on selection
        };

        item.addEventListener("click", selectAction);
        item.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                selectAction();
            }
        });
    });
}

/**
 * Display error for threads loading
 * @param {Error} error - The error that occurred
 */
function displayThreadsError(error) {
    const container = document.getElementById("threadsList");
    if (!container) return;

    // FIX: Create retry button programmatically to avoid CSP issues
    container.innerHTML = `
        <div class="empty-state">
            <p>Failed to load threads</p>
            <small>${Validator.sanitizeHTML(error.message)}</small>
        </div>
    `;
    const errorStateDiv = container.querySelector(".empty-state");
    if (errorStateDiv) {
        const retryButton = document.createElement("button");
        retryButton.className = "btn btn-secondary";
        retryButton.textContent = "Retry";
        retryButton.onclick = loadThreads; // Direct event handler is safe here
        errorStateDiv.appendChild(retryButton);
    }
}

/**
 * Display closed threads
 * @param {Array} threads - Array of closed thread objects
 */
function displayClosedThreads(threads) {
    const container = document.getElementById("closedThreadsList");
    if (!container) return;

    if (!threads || threads.length === 0) {
        container.innerHTML = '<div class="empty-state">No closed threads</div>';
        return;
    }

    container.innerHTML = threads
        .map(
            (thread) => `
        <div class="thread-item" data-thread-url="${thread.html_url}">
            <div class="thread-header">
                <span class="thread-title"><span class="thread-number">#${thread.number}</span> ${Validator.sanitizeHTML(thread.title)}</span>
                <span class="status-badge status-closed">closed</span>
            </div>
            <div class="thread-meta">
                <span class="thread-meta-item">Closed ${formatDate(thread.closed_at)}</span>
            </div>
        </div>
    `,
        )
        .join("");

    container.querySelectorAll(".thread-item").forEach((item) => {
        item.addEventListener("click", () => {
            chrome.tabs.create({ url: item.dataset.threadUrl });
        });
    });
}

/**
 * Display error for closed threads loading
 * @param {Error} error - The error that occurred
 */
function displayClosedThreadsError(error) {
    const container = document.getElementById("closedThreadsList");
    if (!container) return;

    // FIX: Create retry button programmatically to avoid CSP issues
    container.innerHTML = `
        <div class="empty-state">
            <p>Failed to load closed threads</p>
            <small>${Validator.sanitizeHTML(error.message)}</small>
        </div>
    `;
    const errorStateDiv = container.querySelector(".empty-state");
    if (errorStateDiv) {
        const retryButton = document.createElement("button");
        retryButton.className = "btn btn-secondary";
        retryButton.textContent = "Retry";
        retryButton.onclick = loadClosedThreads;
        errorStateDiv.appendChild(retryButton);
    }
}

/**
 * Show success message
 * @param {string} message - Success message to display
 */
function showSuccess(message) {
    const successAlert = document.getElementById("successAlert");
    if (!successAlert) return;

    // FIX: Update the content of the existing span, preserving the icon
    const messageSpan = successAlert.querySelector(".success-message");
    if (messageSpan) {
        messageSpan.textContent = message;
    }

    successAlert.style.display = "flex";

    // Auto-hide after 3 seconds
    setTimeout(() => {
        successAlert.style.display = "none";
    }, 3000);
}

// ===================================================================
//  UTILITY FUNCTIONS
// ===================================================================

/**
 * Open settings page
 */
function openSettings() {
    chrome.runtime.openOptionsPage();
}

/**
 * Select a thread as current
 * @param {number} threadNumber - Thread number to select
 */
async function selectThread(threadNumber) {
    AppState.set("currentThreadNumber", threadNumber);

    // Save to storage
    const storage = CONFIG.STORAGE.USE_LOCAL
        ? chrome.storage.local
        : chrome.storage.sync;
    storage.set({ [CONFIG.STORAGE.KEYS.THREAD]: threadNumber });

    showSuccess(`Selected thread #${threadNumber}`);
}

/**
 * Check for pending ideas from context menu
 */
// FILE: popup.js

async function checkPendingIdea() {
    return new Promise((resolve) => {
        const keysToGet = [
            "pendingIdea",
            "sourceUrl",
            "sourceTitle",
            "ogImage",
            "ogSiteName",
        ];

        chrome.storage.local.get(keysToGet, (result) => {
            if (result.pendingIdea) {
                let content = "";
                const title = result.sourceTitle || result.sourceUrl;
                const siteName = result.ogSiteName ? ` via ${result.ogSiteName}` : "";

                // Add the image first if it exists, formatted as Markdown
                if (result.ogImage) {
                    content += `![${title}](${result.ogImage})\n\n`;
                }

                // Add the main content (OG description or the default text)
                content += `${result.pendingIdea}\n\n`;

                // Add the source link at the bottom
                if (result.sourceUrl) {
                    content += `[Source: ${title}${siteName}](${result.sourceUrl})`;
                }

                document.getElementById("ideaContent").value = content;

                // CRUCIAL: Clean up all the keys from storage
                chrome.storage.local.remove(keysToGet);
                updateCharCount();
            }
            resolve();
        });
    });
}

/**
 * Format date for display
 * @param {string} dateString - ISO date string
 * @returns {string} Formatted date
 */
function formatDate(dateString) {
    const date = new Date(dateString);
    const now = new Date();
    const diff = now - date;

    const seconds = Math.floor(diff / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (days > 7) {
        return date.toLocaleDateString();
    } else if (days > 0) {
        return `${days} day${days > 1 ? "s" : ""} ago`;
    } else if (hours > 0) {
        return `${hours} hour${hours > 1 ? "s" : ""} ago`;
    } else if (minutes > 0) {
        return `${minutes} minute${minutes > 1 ? "s" : ""} ago`;
    } else {
        return "Just now";
    }
}

/**
 * Debounce function for search
 * @param {Function} func - Function to debounce
 * @param {number} wait - Wait time in milliseconds
 * @returns {Function} Debounced function
 */
function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

// ===================================================================
//  CLEANUP
// ===================================================================

/**
 * Cleanup when popup closes
 */
window.addEventListener("unload", () => {
    EventManager.removeAll();
    // Clear any remaining timeouts
    LoadingManager.activeRequests.clear();
});
