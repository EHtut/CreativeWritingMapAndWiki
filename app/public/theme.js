// Applies the saved light or dark choice before the page draws, so it doesn't flash.
// With no saved choice, the page follows the computer's setting. app.js runs the button.
(function () {
  try {
    const t = localStorage.getItem('wpt-theme');
    if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  } catch (e) { /* storage blocked: follow the computer's setting */ }
})();
