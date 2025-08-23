// Load saved settings on page load
document.addEventListener("DOMContentLoaded", () => {
    loadSettings();
    setupEventListeners();
});

// Setup event listeners
function setupEventListeners() {
    document.getElementById("saveBtn").addEventListener("click", saveSettings);
    document.getElementById("testBtn").addEventListener("click", testConnection);
    document
        .getElementById("toggleToken")
        .addEventListener("click", toggleTokenVisibility);

    // ===================================================================
    //  START: ADDED CODE FOR DEBUG BUTTONS
    // ===================================================================
    document
        .getElementById("debugTestToken")
        .addEventListener("click", testTokenDirectly);
    document
        .getElementById("debugCheckRateLimit")
        .addEventListener("click", checkRateLimit);
    document.getElementById("debugExportData").addEventListener("click", exportData);
    document
        .getElementById("debugClearSettings")
        .addEventListener("click", clearAllSettings);
    // ===================================================================
    //  END: ADDED CODE FOR DEBUG BUTTONS
    // ===================================================================
}

// Load settings from storage
function loadSettings() {
    chrome.storage.sync.get(
        [
            "githubToken",
            "repoOwner",
            "repoName",
            "autoClose",
            "privateRepo",
            "defaultLabels",
        ],
        (result) => {
            if (result.githubToken) {
                document.getElementById("githubToken").value = result.githubToken;
            }
            if (result.repoOwner) {
                document.getElementById("repoOwner").value = result.repoOwner;
            }
            if (result.repoName) {
                document.getElementById("repoName").value = result.repoName;
            }

            document.getElementById("autoClose").checked = result.autoClose || false;
            document.getElementById("privateRepo").checked =
                result.privateRepo !== false;
            document.getElementById("defaultLabels").value = result.defaultLabels || "";
        },
    );
}

// Save settings
function saveSettings() {
    const githubToken = document.getElementById("githubToken").value.trim();
    const repoOwner = document.getElementById("repoOwner").value.trim();
    const repoName = document.getElementById("repoName").value.trim() || "my-ideas";

    if (!githubToken || !repoOwner) {
        showStatus("❌ Please fill in all required fields", "error");
        return;
    }

    // Validate token format
    if (!githubToken.startsWith("ghp_") && !githubToken.startsWith("github_pat_")) {
        if (!confirm("Token format looks unusual. Continue anyway?")) {
            return;
        }
    }

    const settings = {
        githubToken,
        repoOwner,
        repoName,
        autoClose: document.getElementById("autoClose").checked,
        privateRepo: document.getElementById("privateRepo").checked,
        defaultLabels: document.getElementById("defaultLabels").value.trim(),
    };

    chrome.storage.sync.set(settings, () => {
        showStatus(
            "✅ Settings saved successfully! Test connection to verify.",
            "success",
        );
    });
}

// Test connection
async function testConnection() {
    const githubToken = document.getElementById("githubToken").value.trim();
    const repoOwner = document.getElementById("repoOwner").value.trim();
    const repoName = document.getElementById("repoName").value.trim() || "my-ideas";

    if (!githubToken || !repoOwner) {
        showStatus("❌ Please fill in all required fields first", "error");
        return;
    }

    const authHeader = githubToken.startsWith("ghp_")
        ? `token ${githubToken}`
        : `Bearer ${githubToken}`;

    showStatus("🔄 Testing connection...", "info");

    try {
        // Test 1: Validate token
        const userResponse = await fetch("https://api.github.com/user", {
            headers: {
                Authorization: authHeader,
                Accept: "application/vnd.github.v3+json",
            },
        });

        if (!userResponse.ok) {
            if (userResponse.status === 401) {
                showStatus(
                    "❌ Invalid token. Please check your Personal Access Token.",
                    "error",
                );
                return;
            }
            throw new Error(`Authentication failed: ${userResponse.status}`);
        }

        const userData = await userResponse.json();
        console.log("Authenticated as:", userData.login);

        // Test 2: Check repository
        const repoResponse = await fetch(
            `https://api.github.com/repos/${repoOwner}/${repoName}`,
            {
                headers: {
                    Authorization: authHeader,
                    Accept: "application/vnd.github.v3+json",
                },
            },
        );

        if (repoResponse.ok) {
            const repoData = await repoResponse.json();
            showStatus(
                `✅ Connected successfully to ${repoData.full_name}!`,
                "success",
            );

            // Auto-save on successful test
            saveSettings();
        } else if (repoResponse.status === 404) {
            // Offer to create repository
            if (userData.login.toLowerCase() === repoOwner.toLowerCase()) {
                if (confirm(`Repository "${repoName}" not found. Create it now?`)) {
                    await createRepository(authHeader, repoName);
                }
            } else {
                showStatus(
                    `❌ Repository ${repoOwner}/${repoName} not found.`,
                    "error",
                );
            }
        }
    } catch (error) {
        showStatus(`❌ Error: ${error.message}`, "error");
        console.error("Test failed:", error);
    }
}

// Create repository
async function createRepository(authHeader, repoName) {
    const isPrivate = document.getElementById("privateRepo").checked;

    try {
        const response = await fetch("https://api.github.com/user/repos", {
            method: "POST",
            headers: {
                Authorization: authHeader,
                Accept: "application/vnd.github.v3+json",
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                name: repoName,
                description: "My personal ideas notebook (GitHub Ideas Extension)",
                private: isPrivate,
                auto_init: true,
                has_issues: true,
            }),
        });

        if (response.ok) {
            showStatus("✅ Repository created successfully!", "success");
            saveSettings();
        } else {
            const error = await response.json();
            showStatus(`❌ Failed to create repository: ${error.message}`, "error");
        }
    } catch (error) {
        showStatus(`❌ Error creating repository: ${error.message}`, "error");
    }
}

// Toggle token visibility
function toggleTokenVisibility() {
    const tokenInput = document.getElementById("githubToken");
    const toggleBtn = document.getElementById("toggleToken");

    if (tokenInput.type === "password") {
        tokenInput.type = "text";
        toggleBtn.textContent = "Hide";
    } else {
        tokenInput.type = "password";
        toggleBtn.textContent = "Show";
    }
}

// Show status message
function showStatus(message, type) {
    const statusEl = document.getElementById("status");
    statusEl.textContent = message;
    statusEl.className = `status ${type}`;

    if (type === "success") {
        setTimeout(() => {
            statusEl.className = "status";
        }, 5000);
    }
}

// Debug functions
function testTokenDirectly() {
    const token = document.getElementById("githubToken").value.trim();
    if (!token) {
        document.getElementById("debugOutput").textContent = "No token entered";
        return;
    }

    const authHeader = token.startsWith("ghp_") ? `token ${token}` : `Bearer ${token}`;

    document.getElementById("debugOutput").textContent = "Testing token...";

    fetch("https://api.github.com/user", {
        headers: { Authorization: authHeader },
    })
        .then((r) => r.json())
        .then((data) => {
            document.getElementById("debugOutput").textContent = JSON.stringify(
                data,
                null,
                2,
            );
        })
        .catch((error) => {
            document.getElementById("debugOutput").textContent =
                `Error: ${error.message}`;
        });
}

function checkRateLimit() {
    const token = document.getElementById("githubToken").value.trim();
    if (!token) {
        document.getElementById("debugOutput").textContent = "No token entered";
        return;
    }

    const authHeader = token.startsWith("ghp_") ? `token ${token}` : `Bearer ${token}`;

    fetch("https://api.github.com/rate_limit", {
        headers: { Authorization: authHeader },
    })
        .then((r) => r.json())
        .then((data) => {
            document.getElementById("debugOutput").textContent = JSON.stringify(
                data,
                null,
                2,
            );
        });
}

function exportData() {
    chrome.storage.sync.get(null, (data) => {
        const safeData = { ...data };
        delete safeData.githubToken; // Remove sensitive data

        const blob = new Blob([JSON.stringify(safeData, null, 2)], {
            type: "application/json",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "github-ideas-backup.json";
        a.click();

        document.getElementById("debugOutput").textContent =
            "Data exported (token excluded for security)";
    });
}

function clearAllSettings() {
    if (confirm("⚠️ This will clear all settings and data. Are you sure?")) {
        chrome.storage.sync.clear(() => {
            document.getElementById("githubToken").value = "";
            document.getElementById("repoOwner").value = "";
            document.getElementById("repoName").value = "";
            document.getElementById("autoClose").checked = false;
            document.getElementById("privateRepo").checked = true;
            document.getElementById("defaultLabels").value = "";
            showStatus("All settings cleared", "info");
        });
    }
}
