const statusEl = document.getElementById("status");

async function ensureOffscreen() {
  const existing = await chrome.offscreen.hasDocument();
  if (!existing) {
    await chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["USER_MEDIA", "BLOBS"],
      justification: "Maintain WebSocket connection and MediaRecorder stream to Linux Recorder desktop app",
    });
  }
}

document.getElementById("connectBtn").addEventListener("click", async () => {
  statusEl.textContent = "Requesting tab stream ID...";
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) {
      statusEl.textContent = "No active tab found.";
      return;
    }
    const streamId = await chrome.tabCapture.getMediaStreamId({
      targetTabId: tab.id,
    });
    await ensureOffscreen();
    chrome.runtime.sendMessage({
      target: "offscreen",
      type: "connect_tab",
      streamId,
      tabTitle: tab.title || "Browser Tab",
      tabUrl: tab.url || "",
    });
    statusEl.textContent = `Connected: ${tab.title}`;
  } catch (err) {
    statusEl.textContent = `Error: ${err.message || err}`;
  }
});

document.getElementById("disconnectBtn").addEventListener("click", () => {
  chrome.runtime.sendMessage({ target: "offscreen", type: "disconnect" });
  statusEl.textContent = "Disconnected";
});

