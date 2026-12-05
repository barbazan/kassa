(function (host) {
    'use strict';
    const config = host.KASSA_PIKABU_CONFIG;
    if (!config) return;

    const platformOrigin = 'https://games.pikabu.ru';
    const productId = 'full_version';
    let sdk;
    let startup;
    let playerId = '';
    let authorized = false;
    let priceText = '';
    let granted = false;
    let checkout = false;
    let ready = false;
    let serverState = null;
    let revision = 0;
    let pendingState;
    let syncing = false;

    function currentPlayer() {
        return String(sdk.player.id || '');
    }

    function samePlayer() {
        return currentPlayer() === playerId && !!sdk.player.isAuthorized === authorized;
    }

    async function request(body) {
        const controller = new AbortController();
        const timer = host.setTimeout(() => controller.abort(), 8000);
        try {
            const response = await host.fetch(config.verifyUrl, {
                ...body && {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify(body)
                },
                signal: controller.signal
            });
            if (!response.ok) throw new Error('Pikabu storage returned HTTP ' + response.status);
            return await response.json();
        } finally {
            host.clearTimeout(timer);
        }
    }

    async function sync(fields = {}) {
        const signedPlayer = await sdk.player.getSignedData();
        return await request({signedPlayer, sandbox: config.sandbox, ...fields});
    }

    function journalKey() {
        return 'kassa_pikabu_sync_' + (config.sandbox ? 'test_' : '') + playerId;
    }

    function loadJournal() {
        try {
            const journal = JSON.parse(host.localStorage.getItem(journalKey()) || '{}');
            if (Number.isSafeInteger(journal.revision)) revision = journal.revision;
            if (typeof journal.pending === 'string') pendingState = journal.pending;
        } catch (error) {
            host.console.warn('Pikabu progress journal:', error);
        }
    }

    function saveJournal() {
        try {
            host.localStorage.setItem(journalKey(), JSON.stringify({revision, pending: pendingState}));
        } catch (error) {
            host.console.warn('Pikabu progress journal:', error);
        }
    }

    async function flushProgress() {
        if (syncing || !pendingState || !samePlayer()) return;
        syncing = true;
        try {
            while (pendingState && samePlayer()) {
                const state = pendingState;
                const result = await sync({state, revision});
                revision = result.revision;
                serverState = result.state;
                if (result.conflict || pendingState === state) pendingState = undefined;
                saveJournal();
                if (result.conflict && ready) host.location.reload();
            }
        } catch (error) {
            host.console.warn('Pikabu progress sync:', error);
        } finally {
            syncing = false;
        }
    }

    async function verify(purchase) {
        if (!purchase || purchase.productId !== productId || purchase.isConsumable !== false) return false;
        const signedPurchase = await purchase.getSignedData();
        if (!config.verifyUrl) {
            // Studio smoke tests can run before the server key is configured.
            const payload = signedPurchase.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
            const claims = JSON.parse(host.atob(payload));
            return config.sandbox && claims.isTestPurchase === true && claims.playerId === currentPlayer()
                && claims.productId === productId && claims.purchaseId === purchase.purchaseId;
        }
        return (await sync({signedPurchase})).owned === true;
    }

    async function restore() {
        if (!sdk.player.isAuthorized) return false;
        for (const purchase of await sdk.store.getPurchases()) {
            if (await verify(purchase)) return true;
        }
        return false;
    }

    function initializeSdk() {
        if (host.top === host) return Promise.reject(new Error('Open the game on Pikabu'));
        const testLaunch = new URLSearchParams(host.location.search).get('pikabuTest') === '1';
        if (config.sandbox !== testLaunch) {
            return Promise.reject(new Error('Open this build in the Pikabu Studio sandbox'));
        }
        return new Promise((resolve, reject) => {
            const script = host.document.createElement('script');
            const timer = host.setTimeout(() => reject(new Error('Pikabu SDK timed out')), 12000);
            function fail(error) {
                host.clearTimeout(timer);
                reject(error);
            }
            script.src = platformOrigin + '/sdk/sdk.js';
            script.onerror = () => fail(new Error('Pikabu SDK could not load'));
            script.onload = () => Promise.resolve().then(() => host.PkbSDK.init()).then(instance => {
                host.clearTimeout(timer);
                resolve(instance);
            }, fail);
            host.document.head.appendChild(script);
        });
    }

    async function connect() {
        sdk = await initializeSdk();
        playerId = currentPlayer();
        authorized = !!sdk.player.isAuthorized;
        sdk.on('userAuthorized', () => {
            if (!checkout && !samePlayer()) host.location.reload();
        });
        if (config.verifyUrl && authorized) loadJournal();
        const initializeProfile = async () => {
            if (config.verifyUrl && authorized) {
                const profile = await sync();
                serverState = profile.state;
                if (pendingState) await flushProgress();
                else {
                    revision = profile.revision;
                    saveJournal();
                }
                if (profile.owned) return true;
            }
            return await restore();
        };
        const [catalog, restored, verifier] = await Promise.allSettled([
            sdk.store.getProducts(), initializeProfile(),
            config.verifyUrl ? request().then(result => result.ready === true) : config.sandbox
        ]);
        if (restored.status === 'fulfilled') granted = restored.value;
        else host.console.warn('Pikabu purchase restore:', restored.reason);
        if (catalog.status !== 'fulfilled') {
            host.console.warn('Pikabu catalog:', catalog.reason);
            return;
        }
        if (verifier.status !== 'fulfilled' || !verifier.value
            || (config.verifyUrl && authorized && restored.status !== 'fulfilled')) return;
        const product = catalog.value.find(item => item.id === productId);
        if (product && product.currencyCode === 'RUB' && Number.isSafeInteger(product.price)
            && product.price > 0 && typeof product.formattedPrice === 'string') {
            priceText = product.formattedPrice.replace(/\s*₽/g, ' руб.').trim();
        }
    }

    async function purchase(tag) {
        if (checkout || tag !== productId || !priceText) return false;
        if (granted && currentPlayer() === playerId) return true;
        checkout = true;
        try {
            if (config.verifyUrl) {
                if (!sdk.player.isAuthorized) {
                    await sdk.auth.openAuthDialog();
                    if (!sdk.player.isAuthorized) return false;
                }
                const profile = await sync();
                if (profile.owned) {
                    granted = true;
                    return samePlayer();
                }
            }
            const result = await sdk.store.purchase({productId});
            if (!result.success) {
                if (result.reason === 'USER_CANCELLED' || result.reason === 'USER_UNAUTHORIZED') return false;
                if (result.reason !== 'NON_CONSUMABLE_ALREADY_OWNED') throw new Error(result.reason);
                granted = await restore();
            } else {
                granted = await verify(result.purchase) || await restore();
            }
            if (!granted) throw new Error('Pikabu purchase could not be verified');
            return samePlayer();
        } finally {
            checkout = false;
            if (!samePlayer()) host.location.reload();
        }
    }

    host.addEventListener('online', () => {
        if (sdk && config.verifyUrl && authorized) void flushProgress();
    });

    host.kassaPikabu = {
        start: () => startup || (startup = connect().catch(error => host.console.warn(error.message))),
        profileId: () => playerId && (config.sandbox ? 'test_' + playerId : playerId),
        owns: tag => tag === productId && granted && samePlayer(),
        savedState: () => pendingState || serverState,
        saveState(state) {
            if (!config.verifyUrl || !sdk || !authorized || !samePlayer()) return;
            pendingState = state;
            saveJournal();
            void flushProgress();
        },
        price: tag => tag === productId ? priceText : '',
        purchase,
        isPaused: () => host.document.hidden || checkout,
        isMusicMuted: () => false,
        isSoundMuted: () => false,
        gameReady() {
            if (!sdk || ready) return;
            ready = true;
            Promise.resolve().then(() => sdk.gameStarted())
                .catch(error => host.console.warn('Pikabu game start:', error));
        },
        gameplayActive() {}
    };
})(window);
