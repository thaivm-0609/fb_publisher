export default defineBackground(() => {
  chrome.runtime.onInstalled.addListener(() => {
    chrome.storage.local.get(["backendUrl"]).then((stored) => {
      if (!stored.backendUrl) {
        void chrome.storage.local.set({ backendUrl: "http://127.0.0.1:3789" });
      }
    });
  });
});