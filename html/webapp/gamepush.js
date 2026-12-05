(function (host, config) {
    'use strict';
    const sdkOrigins = [
        'https://s3.gamepush.com/files/gs/sdk/game-score.js',
        'https://s3-eu.gamepush.com/sdk/game-score.js',
        'https://gamepush.com/sdk/game-score.js'
    ];
    let gp, startup;
    let profile = '';
    let ready = false;
    let playing = false;
    let gameplayReported = false;
    let checkout = false;

    function loadSdk(url) {
        return new Promise((resolve, reject) => {
            const script = host.document.createElement('script');
            let finished = false;
            const finish = (error, instance) => {
                if (finished) return;
                finished = true;
                host.clearTimeout(timer);
                delete host[callback];
                if (error) {
                    script.remove();
                    reject(error);
                } else {
                    resolve(instance);
                }
            };
            const callback = 'kassaGPInit' + sdkOrigins.indexOf(url);
            const timer = host.setTimeout(() => finish(new Error('GamePush SDK timed out')), 5000);
            host[callback] = instance => Promise.resolve(instance.player.ready)
                .then(() => finish(null, instance), error => finish(error));
            const query = new URLSearchParams({
                projectId: config.projectId, publicToken: config.publicToken, callback
            });
            script.async = true;
            script.src = url + '?' + query;
            script.onerror = () => finish(new Error('GamePush SDK could not load'));
            host.document.head.appendChild(script);
        });
    }

    async function connect() {
        for (const url of sdkOrigins) {
            try {
                gp = await loadSdk(url);
                profile = currentProfile();
                ['load', 'login', 'logout'].forEach(event => gp.player.on(event, () => {
                    if (currentProfile() !== profile) host.location.reload();
                }));
                return;
            } catch (error) {
                host.console.warn(error.message);
            }
        }
    }

    function currentProfile() {
        const id = gp && gp.player && gp.player.id;
        return id ? String(id) : '';
    }

    function payments() {
        if (profile && currentProfile() === profile) return gp.payments;
    }

    function owns(tag) {
        const store = payments();
        return !!(store && store.has(tag));
    }

    function price(tag) {
        const store = payments();
        if (!store || !store.isAvailable) return '';
        const product = (store.products || []).find(item => item.tag === tag);
        if (!product || product.isSubscription || !Number.isFinite(product.price) ||
            product.price <= 0 || !product.currencySymbol) return '';
        // The game's bitmap font has Russian letters but no ruble sign.
        const currency = product.currencySymbol.replace(/₽/g, 'руб.').replace(/[\u00a0\u202f]/g, ' ');
        return product.price + ' ' + currency;
    }

    async function purchase(tag) {
        if (checkout) return false;
        if (owns(tag)) return true;
        if (!price(tag)) throw new Error('GamePush purchase unavailable');
        checkout = true;
        try {
            await payments().purchase({tag});
            if (!owns(tag)) throw new Error('GamePush purchase could not be confirmed');
            return true;
        } finally {
            checkout = false;
        }
    }

    function isPaused() {
        return host.document.hidden || !!(gp && gp.isPaused);
    }

    function updateGameplay() {
        if (!ready) return;
        const active = playing && !isPaused() && !checkout;
        if (active === gameplayReported) return;
        gameplayReported = active;
        Promise.resolve().then(() => active ? gp.gameplayStart() : gp.gameplayStop())
            .catch(error => host.console.warn('GamePush gameplay:', error));
    }

    host.document.addEventListener('visibilitychange', updateGameplay);
    host.kassaGamePush = {
        start: () => startup || (startup = connect()),
        profileId: () => profile,
        owns,
        price,
        purchase,
        isPaused,
        isMusicMuted: () => !!(gp && gp.sounds && gp.sounds.isMusicMuted),
        isSoundMuted: () => !!(gp && gp.sounds && gp.sounds.isSFXMuted),
        async gameReady() {
            if (!gp) return;
            try {
                await gp.gameStart();
                ready = true;
                updateGameplay();
            } catch (error) {
                host.console.warn('GamePush game start:', error);
            }
        },
        gameplayActive(active) {
            playing = active;
            updateGameplay();
        }
    };
})(window, window.KASSA_GAMEPUSH_CONFIG);
