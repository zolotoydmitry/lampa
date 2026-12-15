(function () {
  'use strict';
  if (window.direct_sources_ready) return;
  window.direct_sources_ready = true;

  const PLUGIN = 'direct_sources';
  const VERSION = '1.0.1';
  const PROXY_HTML_URL = 'https://nb557.github.io/plugins/proxy.html'; // iframe-прокси

  // ---------- НАСТРОЙКИ ----------
  function initSettings() {
    if (!Lampa.SettingsApi) return;
    Lampa.SettingsApi.addParam({
      component: PLUGIN,
      param: { name: 'rezka_mirror', type: 'input', default: 'https://rezka.ag' },
      field: { name: 'Зеркало Rezka' }
    });
    Lampa.SettingsApi.addParam({
      component: PLUGIN,
      param: { name: 'filmix_mirror', type: 'input', default: 'https://filmix.co' },
      field: { name: 'Зеркало Filmix' }
    });
  }

  function getRezkaMirror() {
    return (Lampa.Storage.field(PLUGIN + '_rezka_mirror') || 'https://rezka.ag').replace(/\/$/, '');
  }
  function getFilmixMirror() {
    return (Lampa.Storage.field(PLUGIN + '_filmix_mirror') || 'https://filmix.co').replace(/\/$/, '');
  }

  // ---------- IFRAME-ПРОКСИ (обход CORS) ----------
  let proxyFrame = null;
  let proxyReady = false;
  const pendingRequests = {};
  let requestId = 0;

  function initProxy() {
    if (proxyFrame) return;
    proxyFrame = $('<iframe>', {
      src: PROXY_HTML_URL,
      style: 'display:none;'
    }).appendTo('body');

    window.addEventListener('message', function (event) {
      const data = event.data;
      if (!data || data.message !== 'proxyResponse') return;
      const cb = pendingRequests[data.message_id];
      if (cb) {
        delete pendingRequests[data.message_id];
        if (data.status >= 200 && data.status < 300) {
          cb.success(data.responseText);
        } else {
          cb.error && cb.error(data.status);
        }
      }
    });

    proxyReady = true;
  }

  function proxyRequest(method, url, postData, success, error) {
    if (!proxyReady) initProxy();
    const id = 'req_' + (++requestId);
    pendingRequests[id] = { success, error };
    const message = {
      message: 'proxyMessage',
      message_id: id,
      method: method,
      url: url,
      timeout: 20000,
      withCredentials: false,
      post_data: postData || null
    };
    proxyFrame[0].contentWindow.postMessage(message, '*');
  }

  // ---------- REZKA: ПОИСК (упрощённый пример) ----------
  function searchRezka(query, callback) {
    const mirror = getRezkaMirror();
    const url = mirror + '/search/?do=search&subaction=search&q=' + encodeURIComponent(query);
    proxyRequest('GET', url, null, function (html) {
      const results = [];
      // Очень упрощённый парсинг — для демонстрации механики
      const regex = /<a[^>]+href="([^"]+\.html)"[^>]*>([^<]+)<\/a>/g;
      let match;
      while ((match = regex.exec(html)) !== null) {
        results.push({
          source: 'rezka',
          title: match[2].replace(/<[^>]+>/g, '').trim(),
          url: mirror + match[1],
          info: 'Rezka'
        });
      }
      callback(results);
    }, function () { callback([]); });
  }

  // ---------- FILMIX: ПОИСК (упрощённый пример) ----------
  function searchFilmix(query, callback) {
    const mirror = getFilmixMirror();
    const url = mirror + '/search?q=' + encodeURIComponent(query);
    proxyRequest('GET', url, null, function (html) {
      const results = [];
      const postIdMatch = html.match(/post_id["']?\s*[:=]\s*["']?(\d+)/i);
      if (postIdMatch) {
        results.push({
          source: 'filmix',
          title: query,
          postId: postIdMatch[1],
          info: 'Filmix'
        });
      }
      callback(results);
    }, function () { callback([]); });
  }

  // ---------- КОМПОНЕНТ ЭКРАНА ----------
  function DirectSourcesScreen(object) {
    const scroll = new Lampa.Scroll({ mask: true, over: true });
    const container = $('<div class="direct-sources"></div>');
    scroll.append(container);
    let inited = false;

    this.create = function () { inited = true; return scroll.render(); };
    this.stop = function () {};
    this.destroy = function () { inited = false; scroll.destroy(); };
    this.render = function () { return scroll.render(); };

    this.start = function () {
      const card = object.movie;
      const query = card.title || card.name;
      container.html('<div style="padding:1em">Поиск...</div>');
      let pending = 2;
      const all = [];

      searchRezka(query, function (r) {
        all.push.apply(all, r);
        if (--pending === 0 && inited) render(all, card);
      });
      searchFilmix(query, function (r) {
        all.push.apply(all, r);
        if (--pending === 0 && inited) render(all, card);
      });
    };

    function render(results, card) {
      container.empty();
      if (!results.length) {
        container.html('<div style="padding:1em">Ничего не найдено.</div>');
        return;
      }
      results.forEach(function (item) {
        const $el = $('<div class="selector" style="padding:0.7em 1em;border-bottom:1px solid #333">' +
          '<div>' + item.title + '</div>' +
          '<div style="font-size:0.8em;opacity:0.7">' + item.info + '</div></div>');
        $el.on('hover:enter', function () {
          // Упрощённо: открываем страницу источника или пытаемся получить поток
          if (item.source === 'filmix') {
            const mirror = getFilmixMirror();
            proxyRequest('POST', mirror + '/api/movies/player_data', 'post_id=' + item.postId + '&showfull=true',
              function (json) {
                try {
                  const data = JSON.parse(json);
                  if (data.url) Lampa.Player.play({ title: item.title, url: data.url });
                  else Lampa.Noty.show('Поток не найден');
                } catch (e) { Lampa.Noty.show('Ошибка парсинга'); }
              },
              function () { Lampa.Noty.show('Ошибка запроса'); }
            );
          } else {
            Lampa.Noty.show('Для Rezka нужен более глубокий парсер');
          }
        });
        container.append($el);
      });
    }
  }

  // ---------- РЕГИСТРАЦИЯ (выполняется один раз) ----------
  function init() {
    initSettings();
    Lampa.Component.add('direct_sources', DirectSourcesScreen);

    Lampa.Manifest.plugins = {
      type: 'video',
      version: VERSION,
      name: 'Прямые источники',
      description: 'Rezka и Filmix через iframe-прокси',
      onContextMenu: function (card) {
        return { title: 'Прямые источники' }; // ✅ правильное поле
      },
      onContextLauch: function (card) {
        Lampa.Activity.push({
          url: '',
          title: 'Прямые источники: ' + (card.title || card.name),
          component: 'direct_sources',
          movie: card,
          page: 1
        });
      }
    };
  }

  if (window.appready) init();
  else Lampa.Listener.follow('app', (e) => { if (e.type === 'ready') init(); });
})();