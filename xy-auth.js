/* 星羿工作台 · 无感云同步（2026-12-25 起）
 * ---------------------------------------------------------------
 * 工作台仅内部使用，已彻底移除「云授权」悬浮按钮、令牌输入框与令牌弹窗。
 * 页面不再需要任何 GitHub 令牌：所有 GitHub Contents 读写统一由
 * 后端代理（服务端持有有效令牌 + 来源校验）代持，打开即填即存。
 * 保留 XYGate 兼容接口，避免旧页面调用报错。
 */
(function () {
  var TK = 'xy_gh_token';
  var RL = 'xy_role';
  function get(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function set(k, v) { try { localStorage.setItem(k, v); } catch (e) { } }
  function del(k) { try { localStorage.removeItem(k); } catch (e) { } }

  // 清理旧版页面残留的授权 UI 与本机旧令牌
  ['xyAuthFab', 'xyAuthMask'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el && el.parentNode) el.parentNode.removeChild(el);
  });
  del(TK);

  window.XYGate = {
    ghToken: function () { return 'proxy'; },
    role: function () { return get(RL) || 'boss'; },
    setToken: function () {},
    setRole: function (r) { set(RL, r || 'boss'); },
    hasToken: function () { return true; },
    clearToken: function () { del(TK); },
    __proxied: true
  };
})();

// ============================================================
// 后端代理代持：全局拦截 GitHub Contents API 请求
// 所有命中 api.github.com/.../contents/ 的 fetch 自动改写走
// 后端代理（服务端持有令牌、加来源校验），并从请求头剥离令牌。
// ============================================================
(function () {
  var XY_PROXY = 'https://xy-gh-proxy-free.app.workbuddy.host';
  var PROXY_KEY = 'xy_p_06ce42d085eff1cbcc7cd90118a2ac47fbeb3ee6951b65f4';
  var GH_BASE = 'https://api.github.com/repos/xytyymq/xingyi-workbench/contents/';
  if (window.XYGate) window.XYGate.__proxied = true;
  var _fetch = window.fetch ? window.fetch.bind(window) : null;
  if (!_fetch) return; // 极端环境无 fetch，不拦截
  window.fetch = function (input, opts) {
    opts = opts || {};
    var url = (typeof input === 'string') ? input : (input && input.url) || '';
    if (typeof url === 'string' && url.indexOf(GH_BASE) === 0) {
      var rest = url.slice(GH_BASE.length);
      var q = rest.indexOf('?');
      var path = q >= 0 ? rest.slice(0, q) : rest;
      var method = (opts.method || 'GET').toUpperCase();
      if (method === 'GET') {
        return _fetch(XY_PROXY + '/github-read?path=' + encodeURIComponent(path) + '&key=' + encodeURIComponent(PROXY_KEY) + '&sharecode=KWDX375UCR', {
          method: 'GET',
          headers: { 'Accept': 'application/vnd.github+json' }
        });
      }
      if (method === 'PUT') {
        var body = opts.body ? (typeof opts.body === 'string' ? JSON.parse(opts.body) : opts.body) : {};
        var nb = JSON.stringify({
          path: path,
          message: body.message,
          content: body.content,
          sha: body.sha,
          branch: body.branch || 'main'
        });
        return _fetch(XY_PROXY + '/github-save?key=' + encodeURIComponent(PROXY_KEY) + '&sharecode=KWDX375UCR', {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain' },
          body: nb
        });
      }
    }
    return _fetch.apply(null, arguments);
  };
})();
