// Runs in the PAGE context (not content script context)
// so it has access to the page's localStorage.
// Posts the auth token back to the content script via postMessage.

window.postMessage({
  type: 'BANDAI_TCG_TOKEN',
  token: localStorage.getItem('userToken')
}, 'https://www.bandai-tcg-plus.com');
