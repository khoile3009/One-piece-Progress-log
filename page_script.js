// This runs in the PAGE context (not content script context)
// so it has access to the page's localStorage
const allKeys = {};
for (let i = 0; i < localStorage.length; i++) {
  const key = localStorage.key(i);
  const val = localStorage.getItem(key);
  allKeys[key] = val ? val.substring(0, 80) : val;
}
console.log('[BandaiTCG] localStorage keys:', JSON.stringify(allKeys, null, 2));

window.postMessage({
  type: 'BANDAI_TCG_TOKEN',
  token: localStorage.getItem('userToken')
}, '*');
