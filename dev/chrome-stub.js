// Minimal stand-in for chrome.storage so popup.html can run on a normal web page (testing/demo only).
(function () {
  const KEY = "df-stub";
  const read = () => JSON.parse(localStorage.getItem(KEY) || "{}");
  const listeners = [];
  window.chrome = {
    storage: {
      local: {
        async get(keys) {
          const all = read();
          const out = {};
          for (const k of [].concat(keys)) if (k in all) out[k] = all[k];
          return out;
        },
        async set(obj) {
          const all = read();
          const changes = {};
          for (const [k, v] of Object.entries(obj)) {
            changes[k] = { oldValue: all[k], newValue: JSON.parse(JSON.stringify(v)) };
            all[k] = v;
          }
          localStorage.setItem(KEY, JSON.stringify(all));
        },
      },
      onChanged: { addListener: (fn) => listeners.push(fn) },
    },
  };
})();
