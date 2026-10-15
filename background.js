// Open dashboard in a full tab when the extension icon is clicked
chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
});

// Listen for token from content script and store it
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type === 'BANDAI_TCG_TOKEN' && msg.token) {
    chrome.storage.session.set({ authToken: msg.token });
  }
});
