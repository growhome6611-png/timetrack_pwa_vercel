/* Device-local appearance preferences. Activity data and Drive payloads stay separate. */
(function (root) {
  'use strict';
  const STORAGE_KEY = 'timetrack_appearance_v1';
  const THEMES = ['system', 'light', 'dark'];
  const TABS = ['logs', 'planner', 'analytics'];
  const defaults = { theme: 'system', compactHeader: true, lastTab: 'logs' };
  const media = typeof root.matchMedia === 'function' ? root.matchMedia('(prefers-color-scheme: dark)') : null;
  let bridge = {};
  let initialized = false;
  let effectiveTheme = '';
  let previousFocus = null;

  function normalize(value) {
    const item = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    return {
      theme: THEMES.includes(item.theme) ? item.theme : defaults.theme,
      compactHeader: typeof item.compactHeader === 'boolean' ? item.compactHeader : defaults.compactHeader,
      lastTab: TABS.includes(item.lastTab) ? item.lastTab : defaults.lastTab,
    };
  }
  function read() {
    try { return normalize(JSON.parse(root.localStorage.getItem(STORAGE_KEY))); }
    catch (_) { return { ...defaults }; }
  }
  let preferences = read();

  function persist() {
    try { root.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences)); return true; }
    catch (_) {
      const message = document.getElementById('appearanceNotice');
      if (message) { message.textContent = 'Giao diện đã đổi. Thiết bị hiện chưa lưu được lựa chọn cho lần mở sau.'; message.hidden = false; }
      return false;
    }
  }
  function chosenTheme() {
    return preferences.theme === 'system' ? (media && media.matches ? 'dark' : 'light') : preferences.theme;
  }
  function updateControls() {
    document.querySelectorAll('[data-theme-choice]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.themeChoice === preferences.theme));
    });
    const compact = document.getElementById('compactHeaderToggle');
    if (compact) compact.checked = preferences.compactHeader;
    const quick = document.getElementById('themeQuickToggle');
    if (quick) {
      const dark = effectiveTheme === 'dark';
      quick.setAttribute('aria-pressed', String(dark));
      quick.title = dark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối';
      const icon = quick.querySelector('i');
      if (icon) icon.className = dark ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
    }
    const caption = document.getElementById('themeChoiceCaption');
    if (caption) caption.textContent = preferences.theme === 'system'
      ? 'Tự đổi theo giao diện của điện thoại hoặc máy tính.'
      : effectiveTheme === 'dark' ? 'Nền tối dịu mắt khi dùng vào buổi tối.' : 'Nền sáng rõ ràng khi dùng ban ngày.';
  }
  function apply(notify = true) {
    const before = effectiveTheme;
    effectiveTheme = chosenTheme();
    document.documentElement.dataset.theme = effectiveTheme;
    document.documentElement.dataset.themeMode = preferences.theme;
    document.documentElement.dataset.compactHeader = String(preferences.compactHeader);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = effectiveTheme === 'dark' ? '#1b1d25' : '#ffffff';
    updateControls();
    if (initialized && notify && before !== effectiveTheme && typeof bridge.onThemeChange === 'function') bridge.onThemeChange(effectiveTheme);
  }
  function setTheme(mode) {
    if (!THEMES.includes(mode)) return;
    preferences.theme = mode;
    persist();
    apply();
  }
  function toggleTheme() { setTheme(chosenTheme() === 'dark' ? 'light' : 'dark'); }
  function setCompactHeader(compact) {
    const section = document.getElementById('headerDetails');
    if (compact && section && section.contains(document.activeElement)) {
      const settings = document.getElementById('settingsButton');
      if (settings) settings.focus();
    }
    preferences.compactHeader = !!compact;
    persist();
    apply(false);
  }
  function rememberTab(tab) {
    if (!TABS.includes(tab) || preferences.lastTab === tab) return;
    preferences.lastTab = tab;
    persist();
  }
  function refreshAccount() {
    const account = typeof bridge.getAccount === 'function' ? bridge.getAccount() : {};
    const connected = !!account.connected && !!account.email;
    const email = document.getElementById('settingsDriveEmail');
    const status = document.getElementById('settingsDriveState');
    const label = connected ? account.status || 'Đã kết nối' : 'Lưu trên thiết bị';
    if (email) email.textContent = connected ? account.email : 'Chưa kết nối Google Drive';
    if (status) { status.textContent = label; status.dataset.state = connected && account.ok ? 'ready' : connected ? 'pending' : 'local'; }
    const login = document.getElementById('settingsDriveLogin');
    const controls = document.getElementById('settingsDriveConnected');
    if (login) login.hidden = connected;
    if (controls) controls.hidden = !connected;
    const indicator = document.getElementById('toolbarSyncIndicator');
    if (indicator) indicator.dataset.state = connected && account.ok ? 'ready' : connected ? 'pending' : 'local';
    const button = document.getElementById('settingsButton');
    if (button) button.title = 'Cài đặt · ' + label;
  }
  function openSettings() {
    const dialog = document.getElementById('settingsDialog');
    if (!dialog || dialog.open) return;
    previousFocus = document.activeElement;
    updateControls();
    refreshAccount();
    dialog.showModal();
    const selected = dialog.querySelector('[data-theme-choice][aria-pressed="true"]');
    if (selected) selected.focus({ preventScroll: true });
  }
  function closeSettings() {
    const dialog = document.getElementById('settingsDialog');
    if (dialog && dialog.open) dialog.close();
  }
  function init(options) {
    bridge = options || {};
    if (!initialized) {
      const dialog = document.getElementById('settingsDialog');
      if (dialog) {
        dialog.addEventListener('close', () => {
          const target = previousFocus && previousFocus.isConnected ? previousFocus : document.getElementById('settingsButton');
          if (target) target.focus({ preventScroll: true });
        });
        dialog.addEventListener('click', event => {
          if (event.target !== dialog) return;
          const box = dialog.getBoundingClientRect();
          if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) closeSettings();
        });
      }
    }
    initialized = true;
    apply(false);
    refreshAccount();
  }
  function chartColors() {
    const fallback = chosenTheme() === 'dark'
      ? { text: '#d7dfef', grid: '#354154', surface: '#192233', accent: '#a5b4fc' }
      : { text: '#475569', grid: '#e5e9f2', surface: '#ffffff', accent: '#4338ca' };
    const styles = root.getComputedStyle(document.documentElement);
    return { text:styles.getPropertyValue('--tt-text').trim() || fallback.text,
      grid:styles.getPropertyValue('--tt-border').trim() || fallback.grid,
      surface:styles.getPropertyValue('--tt-surface').trim() || fallback.surface,
      accent:styles.getPropertyValue('--tt-accent').trim() || fallback.accent };
  }

  root.TimeTrackAppearance = {
    init, setTheme, toggleTheme, setCompactHeader, rememberTab,
    openSettings, closeSettings, refreshAccount, chartColors,
    getPreferences: () => ({ ...preferences }),
  };
  // Apply before the page paints, including when opening the installed PWA.
  apply(false);
  if (media) {
    const changed = () => { if (preferences.theme === 'system') apply(); };
    if (typeof media.addEventListener === 'function') media.addEventListener('change', changed);
    else if (typeof media.addListener === 'function') media.addListener(changed);
  }
  root.addEventListener('storage', event => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    preferences = read();
    apply();
  });
})(window);
