/* فوتر صفحات الهبوط: ملف واحد لكل الصفحات */
(function () {
  'use strict';
  var C = window.TICO_CONFIG;
  var DEFAULT = {
    about: 'محرر HTML و CSS و JavaScript في المتصفح، مع معاينة مباشرة وتصدير إلى APK و EXE.',
    columns: [
      ['روابط سريعة', [['/', 'الرئيسية'], ['/#export', 'صيغ التصدير'], ['/pricing', 'الأسعار']]],
      ['الدعم والمساعدة', [['/help', 'دليل المساعدة'], ['/faq', 'الأسئلة الشائعة'], ['/contact', 'تواصل معنا']]],
      ['قانوني', [['/privacy', 'سياسة الخصوصية'], ['/terms', 'شروط الاستخدام']]]
    ],
    social: [
      ['https://www.youtube.com/@ticoarab', 'YouTube'], ['https://www.instagram.com/tico_arab', 'Instagram'],
      ['https://www.facebook.com/ticoarab', 'Facebook'], ['https://x.com/ticoarab', 'X'],
      ['https://tiktok.com/@ticoarab', 'TikTok'], ['https://linkedin.com/in/ticoarab', 'LinkedIn'],
      ['https://github.com/ticoarab', 'GitHub'], ['https://www.whatsapp.com/channel/0029VbC8onQFsn0fd9qvih3V', 'WhatsApp']
    ]
  };
  /* تخصيص صفحة باسم ملفها، مثال: terms: { social: [] } */
  var PAGES = { index: {}, pricing: {}, help: {}, faq: {}, contact: {}, terms: {}, privacy: {}, 'html-to-apk': {}, 'html-to-exe': {} };

  var file = location.pathname.replace(/\.html$/, '').replace(/^\/|\/$/g, '') || 'index';
  var cfg = Object.assign({}, DEFAULT, PAGES[file]);
  function link(l, external) {
    return '<a href="' + l[0] + '"' + (external ? ' target="_blank" rel="noopener"' : '') + '>' + l[1] + '</a>';
  }
  var foot = document.createElement('footer');
  foot.className = 'tl-footer';
  foot.innerHTML =
    '<div class="tl-cols"><div><b>' + C.names.ar + '</b><p>' + cfg.about + '</p>' +
    '<a href="mailto:' + C.supportEmail + '">' + C.supportEmail + '</a></div>' +
    cfg.columns.map(function (c) { return '<div><b>' + c[0] + '</b>' + c[1].map(function (l) { return link(l); }).join('') + '</div>'; }).join('') +
    '</div><div class="tl-social">' + cfg.social.map(function (l) { return link(l, true); }).join('') + '</div>' +
    '<div class="tl-copy">© ' + C.year + ' ' + C.company.ar + ' | ' + C.names.en + ' ' + C.versionLabel + '</div>';
  var me = document.currentScript;
  me.parentNode.insertBefore(foot, me);
})();
