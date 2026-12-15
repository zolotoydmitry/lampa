(function () {
  'use strict';
  if (window.my_best_plugin) return;
  window.my_best_plugin = true;

  const PLUGIN = 'best_aggregator';
  const VERSION = '1.0.0';

  // ---------- НАСТРОЙКИ ----------
  function initSettings() {
    Lampa.SettingsApi.addParam({
      component: PLUGIN,
      param: { name: 'lampac_url', type: 'input', default: '' },
      field: { name: 'Lampac URL', description: 'Сервер Lampac (например, http://192.168.1.100:9118)' }
    });
    Lampa.SettingsApi.addParam({
      component: PLUGIN,
      param: { name: 'proxy_url', type: 'input', default: 'https://cors.kp556.workers.dev/' },
      field: { name: 'CORS-прокси', description: 'Для прямого режима (без Lampac)' }
    });
  }

  // ---------- ПОЛУЧЕНИЕ ИСТОЧНИКОВ ЧЕРЕЗ LAMPAC ----------
  function fetchSourcesFromLampac(lampacUrl, card, callback) {
    const req = new Lampa.Reguest();
    const params = [
      'id=' + encodeURIComponent(card.id || ''),
      'imdb_id=' + encodeURIComponent(card.imdb_id || ''),
      'kinopoisk_id=' + encodeURIComponent(card.kinopoisk_id || ''),
      'title=' + encodeURIComponent(card.title || card.name || ''),
      'serial=' + (card.media_type === 'tv' ? '1' : '0')
    ].join('&');

    req.timeout(20000);
    req.silent(lampacUrl.replace(/\/$/, '') + '/lite/events?' + params, function (json) {
      if (json && json.online && json.online.length) {
        callback(json.online);
      } else {
        callback([]);
      }
    }, function () {
      callback([]);
    });
  }

  // ---------- ПОЛУЧЕНИЕ ДЕТАЛЕЙ (ОЗВУЧКИ/СЕРИИ) ----------
  function fetchDetails(source, card, callback) {
    // source.url уже содержит параметры (например, /lite/rezka?id=1234)
    // Запрос к Lampac за деталями
    const req = new Lampa.Reguest();
    req.timeout(15000);
    req.silent(source.url, function (json) {
      // Lampac возвращает структуру с переводами и сериями
      // Пример: { translation: [...], seasons: [...] }
      callback(json);
    }, function () {
      callback(null);
    });
  }

  // ---------- КОМПОНЕНТ ЭКРАНА ИСТОЧНИКОВ ----------
  function SourcesScreen(object) {
    const scroll = new Lampa.Scroll({ mask: true, over: true });
    const container = $('<div class="best-sources"></div>');
    scroll.append(container);

    this.create = function () {
      return scroll.render();
    };

    this.start = function () {
      const card = object.movie;
      const lampacUrl = (Lampa.Storage.field(PLUGIN + '_lampac_url') || '').trim();

      container.html('<div class="loading">Загрузка источников...</div>');

      if (lampacUrl) {
        fetchSourcesFromLampac(lampacUrl, card, function (sources) {
          renderSources(sources, card);
        });
      } else {
        container.html('<div class="empty">Укажите Lampac URL в настройках плагина.</div>');
      }
    };

    this.stop = function () {};
    this.destroy = function () { scroll.destroy(); };
    this.render = function () { return scroll.render(); };

    function renderSources(sources, card) {
      container.empty();
      if (!sources.length) {
        container.html('<div class="empty">Источники не найдены.</div>');
        return;
      }
      sources.forEach(function (src) {
        const $item = $('<div class="source-item selector">' +
          '<div class="source-name">' + src.name + '</div>' +
          '<div class="source-plugin">' + (src.plugin || '') + '</div>' +
          '</div>');
        $item.on('hover:enter', function () {
          // При выборе источника запрашиваем детали (озвучки/серии)
          fetchDetails(src, card, function (details) {
            if (details) {
              showDetails(src, details, card);
            } else {
              Lampa.Noty.show('Не удалось получить детали источника');
            }
          });
        });
        container.append($item);
      });
    }

    function showDetails(source, details, card) {
      // details.translation — массив озвучек
      // details.seasons — массив сезонов/серий
      if (!details.translation || !details.translation.length) {
        // Если нет выбора озвучки, сразу запускаем
        playSource(source.url, card);
        return;
      }

      // Показываем выбор озвучки через Lampa.Select
      const items = details.translation.map(function (tr) {
        return { title: tr.name || tr, id: tr.id || tr };
      });

      Lampa.Select.show({
        title: 'Выберите озвучку',
        items: items,
        onSelect: function (item) {
          const selectedTr = item.id;
          // Если есть серии, показываем выбор серии
          if (details.seasons && details.seasons.length) {
            showSeasons(source, details, selectedTr, card);
          } else {
            playSource(source.url + '&translation=' + selectedTr, card);
          }
        },
        onBack: function () {
          // Возврат к списку источников
        }
      });
    }

    function showSeasons(source, details, translation, card) {
      const seasons = details.seasons.map(function (s) {
        return { title: 'Сезон ' + s.number, id: s.number };
      });

      Lampa.Select.show({
        title: 'Выберите сезон',
        items: seasons,
        onSelect: function (seasonItem) {
          const season = details.seasons.find(function (s) { return s.number === seasonItem.id; });
          const episodes = season.episodes.map(function (ep) {
            return { title: 'Серия ' + ep.number, id: ep.number };
          });

          Lampa.Select.show({
            title: 'Выберите серию',
            items: episodes,
            onSelect: function (epItem) {
              const url = source.url + '&translation=' + translation + '&season=' + seasonItem.id + '&episode=' + epItem.id;
              playSource(url, card);
            }
          });
        }
      });
    }

    function playSource(url, card) {
      // Lampac возвращает URL, который уже проксирует поток
      Lampa.Player.play({
        title: card.title || card.name,
        url: url
      });
    }
  }

  // ---------- РЕГИСТРАЦИЯ ----------
  function init() {
    if (!Lampa.Component.get('best_sources')) {
      Lampa.Component.add('best_sources', SourcesScreen);
    }

    Lampa.Manifest.plugins = {
      type: 'video',
      version: VERSION,
      name: 'Все источники (Lampac)',
      description: 'Агрегатор онлайн-источников через Lampac',
      onContextMenu: function (card) {
        return {
          title: 'Смотреть онлайн (все источники)',
          icon: 'online'
        };
      },
      onContextLauch: function (card) {
        Lampa.Activity.push({
          url: '',
          title: 'Источники: ' + (card.title || card.name),
          component: 'best_sources',
          movie: card,
          page: 1
        });
      }
    };

    initSettings();
  }

  if (window.appready) {
    init();
  } else {
    Lampa.Listener.follow('app', function (e) {
      if (e.type === 'ready') init();
    });
  }
})();