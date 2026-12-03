let ws = null;
let recorder = null;
let activeStream = null;
let currentStreamId = null;

function stopMedia() {
  if (recorder && recorder.state !== "inactive") {
    recorder.stop();
  }
  recorder = null;
  if (activeStream) {
    activeStream.getTracks().forEach((t) => t.stop());
    activeStream = null;
  }
}

async function startCapture() {
  if (!currentStreamId) return;
  stopMedia();
  activeStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: "tab",
        chromeMediaSourceId: currentStreamId,
      },
    },
    video: {
      mandatory: {
        chromeMediaSource: "tab",
        chromeMediaSourceId: currentStreamId,
        maxFrameRate: 60,
      },
    },
  });

  const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus")
    ? "video/webm;codecs=vp9,opus"
    : "video/webm;codecs=vp8,opus";

  recorder = new MediaRecorder(activeStream, {
    mimeType,
    videoBitsPerSecond: 8_000_000,
  });

  recorder.ondataavailable = async (ev) => {
    if (ev.data && ev.data.size > 0 && ws && ws.readyState === WebSocket.OPEN) {
      const buf = await ev.data.arrayBuffer();
      ws.send(buf);
    }
  };

  recorder.start(250);
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.target !== "offscreen") return;

  if (msg.type === "connect_tab") {
    currentStreamId = msg.streamId;
    if (ws) ws.close();
    ws = new WebSocket("ws://127.0.0.1:47821");
    ws.binaryType = "arraybuffer";
    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: "hello",
          tabTitle: msg.tabTitle,
          tabUrl: msg.tabUrl,
        })
      );
    };
    ws.onmessage = async (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === "start_capture") {
          await startCapture();
        } else if (data.type === "stop_capture") {
          stopMedia();
        }
      } catch (_) {}
    };
    ws.onclose = () => {
      stopMedia();
    };
  } else if (msg.type === "disconnect") {
    stopMedia();
    if (ws) {
      ws.close();
      ws = null;
    }
  }
});

