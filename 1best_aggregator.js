(function () {
  'use strict';
  if (window.best_aggregator_ready) return;
  window.best_aggregator_ready = true;

  const PLUGIN = 'best_aggregator';
  const VERSION = '1.1.0';

  // ---------- НАСТРОЙКИ ----------
  function initSettings() {
    if (!Lampa.SettingsApi) return;
    Lampa.SettingsApi.addParam({
      component: PLUGIN,
      param: { name: 'lampac_url', type: 'input', default: '' },
      field: { name: 'Lampac URL', description: 'Сервер Lampac (например, http://192.168.1.100:9118)' }
    });
  }

  // ---------- КОМПОНЕНТ ЭКРАНА ИСТОЧНИКОВ ----------
  function SourcesScreen(object) {
    const scroll = new Lampa.Scroll({ mask: true, over: true });
    const container = $('<div class="best-sources"></div>');
    scroll.append(container);

    this.create = function () { return scroll.render(); };
    this.stop = function () {};
    this.destroy = function () { scroll.destroy(); };
    this.render = function () { return scroll.render(); };

    this.start = function () {
      const card = object.movie;
      const lampacUrl = (Lampa.Storage.field(PLUGIN + '_lampac_url') || '').trim();

      container.html('<div style="padding:1em">Загрузка источников...</div>');

      if (!lampacUrl) {
        container.html('<div style="padding:1em">Укажите Lampac URL в настройках плагина.</div>');
        return;
      }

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
        const sources = (json && json.online) ? json.online : [];
        renderSources(sources, card, lampacUrl);
      }, function () {
        container.html('<div style="padding:1em">Ошибка подключения к Lampac.</div>');
      });
    };

    function renderSources(sources, card, lampacUrl) {
      container.empty();
      if (!sources.length) {
        container.html('<div style="padding:1em">Источники не найдены.</div>');
        return;
      }
      sources.forEach(function (src) {
        const $item = $('<div class="selector" style="padding:0.7em 1em;border-bottom:1px solid #333">' +
          '<div>' + (src.name || 'Источник') + '</div>' +
          '</div>');
        $item.on('hover:enter', function () {
          // Запрос деталей (озвучки/серии) через Lampac
          const req = new Lampa.Reguest();
          req.timeout(15000);
          req.silent(src.url, function (details) {
            if (details && details.translation && details.translation.length) {
              Lampa.Select.show({
                title: 'Выберите озвучку',
                items: details.translation.map(function (t) { return { title: t.name || String(t), id: t.id || t }; }),
                onSelect: function (sel) {
                  const url = src.url + '&translation=' + sel.id;
                  Lampa.Player.play({ title: card.title || card.name, url: url });
                }
              });
            } else {
              Lampa.Player.play({ title: card.title || card.name, url: src.url });
            }
          }, function () {
            Lampa.Noty.show('Не удалось получить детали');
          });
        });
        container.append($item);
      });
    }
  }

  // ---------- РЕГИСТРАЦИЯ ПЛАГИНА ----------
  function init() {
    // Регистрируем настройки
    initSettings();

    // Регистрируем манифест (правильный формат: name, description)
    Lampa.Manifest.plugins = {
      type: 'video',
      version: VERSION,
      name: 'Все источники (Lampac)',
      description: 'Агрегатор онлайн-источников через Lampac',
      component: 'best_sources',
      onContextMenu: function (card) {
        return {
          name: 'Смотреть онлайн (все источники)',
          description: 'Найти фильм или сериал во всех подключённых источниках'
        };
      },
      onContextLauch: function (card) {
        // Компонент добавляем прямо здесь — это безопасно
        Lampa.Component.add('best_sources', SourcesScreen);
        Lampa.Activity.push({
          url: '',
          title: 'Источники: ' + (card.title || card.name),
          component: 'best_sources',
          movie: card,
          page: 1
        });
      }
    };
  }

  // Безопасный запуск после app:ready
  if (window.appready) {
    init();
  } else {
    Lampa.Listener.follow('app', function (e) {
      if (e.type === 'ready') init();
    });
  }
})();