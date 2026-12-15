(function () {
  'use strict';
  if (window.direct_sources_ready) return;
  window.direct_sources_ready = true;

  const PLUGIN = 'direct_sources';
  const VERSION = '1.0.0';

  // CORS-прокси по умолчанию (можно заменить в настройках)
  const DEFAULT_PROXY = 'https://cors.kp556.workers.dev/';

  // ---------- НАСТРОЙКИ ----------
  function initSettings() {
    if (!Lampa.SettingsApi) return;

    Lampa.SettingsApi.addParam({
      component: PLUGIN,
      param: { name: 'proxy_url', type: 'input', default: DEFAULT_PROXY },
      field: {
        name: 'CORS-прокси',
        description: 'URL прокси для обхода CORS (например, свой Deno Worker)'
      }
    });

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

  function getProxy() {
    return (Lampa.Storage.field(PLUGIN + '_proxy_url') || DEFAULT_PROXY).trim();
  }

  function getRezkaMirror() {
    return (Lampa.Storage.field(PLUGIN + '_rezka_mirror') || 'https://rezka.ag').replace(/\/$/, '');
  }

  function getFilmixMirror() {
    return (Lampa.Storage.field(PLUGIN + '_filmix_mirror') || 'https://filmix.co').replace(/\/$/, '');
  }

  // ---------- ЗАПРОСЫ ЧЕРЕЗ ПРОКСИ ----------
  function proxyGet(url, onSuccess, onError) {
    const req = new Lampa.Reguest();
    req.timeout(20000);
    req.silent(getProxy() + url, function (data) {
      onSuccess(data);
    }, function () {
      onError && onError();
    });
  }

  function proxyPost(url, body, onSuccess, onError) {
    const req = new Lampa.Reguest();
    req.timeout(20000);
    req.silent(getProxy() + url, function (data) {
      try {
        onSuccess(typeof data === 'string' ? JSON.parse(data) : data);
      } catch (e) {
        onSuccess(data);
      }
    }, function () {
      onError && onError();
    }, false, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body
    });
  }

  // ---------- REZKA: ПОИСК ----------
  function searchRezka(query, callback) {
    const mirror = getRezkaMirror();
    const url = mirror + '/search/?do=search&subaction=search&q=' + encodeURIComponent(query);

    proxyGet(url, function (html) {
      const results = [];
      // Упрощённый парсинг: ищем ссылки на карточки фильмов
      const regex = /<a[^>]+href="([^"]+\.html)"[^>]*>([^<]+)<\/a>/g;
      let match;
      while ((match = regex.exec(html)) !== null) {
        const href = match[1];
        const title = match[2].replace(/<[^>]+>/g, '').trim();
        if (title && href.includes('/films/') || href.includes('/series/')) {
          results.push({
            source: 'rezka',
            title: title,
            url: mirror + href,
            info: 'Rezka'
          });
        }
      }
      callback(results);
    }, function () {
      callback([]);
    });
  }

  // ---------- REZKA: ДЕТАЛИ (ОЗВУЧКИ) ----------
  function getRezkaTranslations(movieUrl, callback) {
    proxyGet(movieUrl, function (html) {
      // Ищем переводы в HTML (упрощённо)
      const translations = [];
      const regex = /data-translator_id="(\d+)"[^>]*>([^<]+)<\/span>/g;
      let match;
      while ((match = regex.exec(html)) !== null) {
        translations.push({
          id: match[1],
          name: match[2].trim()
        });
      }
      callback(translations);
    }, function () {
      callback([]);
    });
  }

  // ---------- FILMIX: ПОИСК ----------
  function searchFilmix(query, callback) {
    const mirror = getFilmixMirror();
    const searchUrl = mirror + '/search?q=' + encodeURIComponent(query);

    proxyGet(searchUrl, function (html) {
      const results = [];
      // Ищем post_id в HTML
      const postIdMatch = html.match(/post_id["']?\s*[:=]\s*["']?(\d+)/i);
      if (postIdMatch) {
        const postId = postIdMatch[1];
        results.push({
          source: 'filmix',
          title: query,
          postId: postId,
          info: 'Filmix'
        });
      }
      callback(results);
    }, function () {
      callback([]);
    });
  }

  // ---------- FILMIX: ПОЛУЧЕНИЕ ПОТОКА ----------
  function getFilmixStream(postId, callback) {
    const mirror = getFilmixMirror();
    const body = 'post_id=' + postId + '&showfull=true';
    proxyPost(mirror + '/api/movies/player_data', body, function (json) {
      if (json && json.url) {
        callback(json.url);
      } else {
        callback(null);
      }
    }, function () {
      callback(null);
    });
  }

  // ---------- КОМПОНЕНТ ЭКРАНА ----------
  function DirectSourcesScreen(object) {
    const scroll = new Lampa.Scroll({ mask: true, over: true });
    const container = $('<div class="direct-sources"></div>');
    scroll.append(container);

    this.create = function () { return scroll.render(); };
    this.stop = function () {};
    this.destroy = function () { scroll.destroy(); };
    this.render = function () { return scroll.render(); };

    this.start = function () {
      const card = object.movie;
      const query = card.title || card.name;
      container.html('<div style="padding:1em">Поиск...</div>');

      let pending = 2;
      const allResults = [];

      searchRezka(query, function (rezkaResults) {
        allResults.push.apply(allResults, rezkaResults);
        if (--pending === 0) render(allResults, card);
      });

      searchFilmix(query, function (filmixResults) {
        allResults.push.apply(allResults, filmixResults);
        if (--pending === 0) render(allResults, card);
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
          '<div style="font-size:0.8em;opacity:0.7">' + item.info + '</div>' +
          '</div>');

        $el.on('hover:enter', function () {
          if (item.source === 'rezka') {
            getRezkaTranslations(item.url, function (translations) {
              if (translations.length) {
                Lampa.Select.show({
                  title: 'Озвучка',
                  items: translations.map(function (t) {
                    return { title: t.name, id: t.id };
                  }),
                  onSelect: function (sel) {
                    // Упрощённо: пробуем открыть страницу с выбранным переводом
                    const playUrl = item.url + '?translator=' + sel.id;
                    Lampa.Player.play({ title: item.title, url: playUrl });
                  }
                });
              } else {
                Lampa.Player.play({ title: item.title, url: item.url });
              }
            });
          } else if (item.source === 'filmix') {
            getFilmixStream(item.postId, function (streamUrl) {
              if (streamUrl) {
                Lampa.Player.play({ title: item.title, url: streamUrl });
              } else {
                Lampa.Noty.show('Не удалось получить поток Filmix');
              }
            });
          }
        });

        container.append($el);
      });
    }
  }

  // ---------- РЕГИСТРАЦИЯ ----------
  function init() {
    initSettings();

    Lampa.Component.add('direct_sources', DirectSourcesScreen);

    Lampa.Manifest.plugins = {
      type: 'video',
      version: VERSION,
      name: 'Прямые источники',
      description: 'Rezka и Filmix через CORS-прокси (без Lampac)',
      component: 'direct_sources',
      onContextMenu: function (card) {
        return {
          name: 'Прямые источники',
          description: 'Найти фильм в Rezka и Filmix'
        };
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

  if (window.appready) {
    init();
  } else {
    Lampa.Listener.follow('app', function (e) {
      if (e.type === 'ready') init();
    });
  }
})();