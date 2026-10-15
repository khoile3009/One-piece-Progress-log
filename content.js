// Content script — auto-injected on bandai-tcg-plus.com
// Injects page_script.js to read the auth token from localStorage,
// then forwards it to the background service worker via messaging.

// Inject the page-context script
const script = document.createElement('script');
script.src = chrome.runtime.getURL('page_script.js');
script.onload = () => script.remove();
(document.head || document.documentElement).appendChild(script);

// Listen for the token from page_script.js
window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  if (event.data?.type === 'BANDAI_TCG_TOKEN') {
    chrome.runtime.sendMessage({
      type: 'BANDAI_TCG_TOKEN',
      token: event.data.token || null,
    });
  }
});

// Also re-extract token when the extension requests it
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'REQUEST_TOKEN') {
    // Re-inject page script to get a fresh token
    const s = document.createElement('script');
    s.src = chrome.runtime.getURL('page_script.js');
    s.onload = () => s.remove();
    (document.head || document.documentElement).appendChild(s);

    // Listen for the response (one-time)
    const handler = (event) => {
      if (event.source !== window) return;
      if (event.data?.type === 'BANDAI_TCG_TOKEN') {
        window.removeEventListener('message', handler);
        sendResponse({ token: event.data.token || null });
      }
    };
    window.addEventListener('message', handler);

    // Keep the message channel open for async response
    return true;
  }
});
