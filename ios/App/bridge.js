// Injected at document start into coach-talya.vercel.app only. Gives the page the same objects the Android app does:
// CoachTalyaWidget.update(json) for the home-screen widget, and CoachTalyaNative.share(...) behind navigator.share and
// <a download> (a WKWebView does nothing with a blob: download). Tested in tests/widget.cjs.
(function () {
  if (location.host !== 'coach-talya.vercel.app' || window.__ctNative) return;
  var H = window.webkit && window.webkit.messageHandlers;
  if (!H || !H.widget || !H.share) return;
  window.__ctNative = true;
  window.CoachTalyaWidget = { update: function (j) { H.widget.postMessage(String(j)); } };
  var N = window.CoachTalyaNative = {
    share: function (title, text, name, mime, data) {
      H.share.postMessage({ title: title || '', text: text || '', name: name || '', mime: mime || '', data: data || '' });
    },
  };
  function b64(blob) {
    return new Promise(function (ok, no) {
      var r = new FileReader();
      r.onload = function () { ok(String(r.result).split(',')[1] || ''); };
      r.onerror = no;
      r.readAsDataURL(blob);
    });
  }
  if (!navigator.share) {
    navigator.share = function (d) {
      d = d || {};
      var f = (d.files || [])[0];
      var text = [d.text, d.url].filter(Boolean).join('\n');
      return (f ? b64(f) : Promise.resolve(null)).then(function (data) {
        N.share(d.title || '', text, f ? f.name : null, f ? f.type || 'application/octet-stream' : null, data);
      });
    };
    navigator.canShare = function (d) { return ((d && d.files) || []).length <= 1; };
  }
  var click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    var a = this;
    if (a.download && /^(blob|data):/.test(a.href)) {
      fetch(a.href).then(function (r) { return r.blob(); }).then(function (b) {
        return b64(b).then(function (data) { N.share('', '', a.download, b.type || 'application/octet-stream', data); });
      });
      return;
    }
    return click.call(a);
  };
})();
