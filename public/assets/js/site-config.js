/* الملف العام للمنصة: عدّل القيم هنا فقط فتتغير في كل الصفحات */
window.TICO_CONFIG = {
  name: 'TicoCodeWeb',                 // الاسم الرسمي
  names: { ar: 'تيكو كود ويب', en: 'TicoCodeWeb' },
  version: '0.0.3',                    // رقم الإصدار
  stage: { key: 'alpha', ar: 'ألفا', en: 'Alpha' }, // مرحلة الإصدار
  company: { ar: 'تيكو عرب', en: 'Tico Arab' },
  supportEmail: 'code@ticoarab.com',
  logo: '/assets/logo.png',
  year: new Date().getFullYear()
};
(function (C) {
  'use strict';
  C.versionLabel = 'v' + C.version + ' ' + C.stage.ar;
  var rules = [
    [/تيكو ?كود(?: ويب)?/g, C.names.ar],
    [/Tico ?Code(?: ?Web)?(?![\w.])/gi, C.names.en],
    [/\b0\.0\.\d+\b/g, C.version],
    [/ألفا/g, C.stage.ar],
    [/\bAlpha\b/g, C.stage.en]
  ];
  function fix(s) { return rules.reduce(function (t, r) { return t.replace(r[0], r[1]); }, s); }
  function set(node, key, value) { var n = fix(value); if (n !== value) node[key] = n; }
  function walk(node) {
    if (node.nodeType === 3) return set(node, 'nodeValue', node.nodeValue);
    if (node.nodeType !== 1 || /^(SCRIPT|STYLE|PRE|CODE|TEXTAREA)$/.test(node.tagName)) return;
    ['alt', 'title', 'aria-label'].forEach(function (a) {
      var v = node.getAttribute(a);
      if (v && fix(v) !== v) node.setAttribute(a, fix(v));
    });
    /* للقيم المضافة يدوياً: <span data-tico="versionLabel"></span> */
    var key = node.getAttribute('data-tico');
    if (key) { node.textContent = key.split('.').reduce(function (o, k) { return o && o[k]; }, C); return; }
    for (var c = node.firstChild; c; c = c.nextSibling) walk(c);
  }
  document.addEventListener('DOMContentLoaded', function () {
    // لوحة التحكم: نملأ عناصر data-tico فقط حتى لا نغيّر أسماء مشاريع المستخدم
    if (document.documentElement.hasAttribute('data-tico-manual')) {
      document.querySelectorAll('[data-tico]').forEach(walk);
      return;
    }
    document.title = fix(document.title);
    walk(document.body);
    new MutationObserver(function (list) {
      list.forEach(function (m) { m.addedNodes.forEach(walk); });
    }).observe(document.body, { childList: true, subtree: true });
  });
})(window.TICO_CONFIG);
