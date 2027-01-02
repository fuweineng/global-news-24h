// 全球24h — 更多入口（静态链接页）
(function () {
  'use strict';
  const I18N = window.GN_I18N;
  const $langSwitch = document.getElementById('lang-switch');
  const $updateTime = document.getElementById('last-updated');
  let updatedIso = '';
  function t(k, v) { return I18N ? I18N.t(k, v) : k; }
  function lang() { return I18N ? I18N.currentLang() : 'zh'; }
  function apply() {
    document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.getAttribute('data-i18n')); });
    document.title = t('more.title') + ' — ' + t('site.name');
    if ($updateTime) $updateTime.textContent = updatedIso ? (I18N ? I18N.formatUpdated(updatedIso) : updatedIso) : '--:--';
    if ($langSwitch) {
      $langSwitch.querySelectorAll('.lang-btn').forEach(btn => {
        const active = btn.dataset.lang === lang();
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    }
  }
  if ($langSwitch && I18N) {
    $langSwitch.querySelectorAll('.lang-btn').forEach(btn => btn.addEventListener('click', () => I18N.setLang(btn.dataset.lang)));
  }
  window.addEventListener('gn-lang-change', apply);
  apply();
  fetch('/data/sources.json', { cache: 'no-cache' })
    .then(r => r.ok ? r.json() : null)
    .then(d => { if (d && d.news_updated) { updatedIso = d.news_updated; apply(); } })
    .catch(() => {});
})();
