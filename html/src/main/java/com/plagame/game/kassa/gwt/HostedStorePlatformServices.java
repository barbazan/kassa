package com.plagame.game.kassa.gwt;

import com.badlogic.gdx.Gdx;
import com.badlogic.gdx.Preferences;
import com.google.gwt.core.client.JavaScriptObject;
import com.plagame.game.integration.platform.service.api.AdsService;
import com.plagame.game.integration.platform.service.api.BaseBillingService;
import com.plagame.game.integration.platform.service.api.BillingService;
import com.plagame.game.integration.platform.service.api.CloudSaveService;
import com.plagame.game.integration.platform.service.api.I18nService;
import com.plagame.game.integration.platform.service.api.LeaderboardService;
import com.plagame.game.integration.platform.service.api.PlatformServices;
import com.plagame.game.integration.platform.service.api.model.BillingCatalog;
import com.plagame.game.integration.platform.service.api.model.BillingProduct;
import com.plagame.game.integration.platform.service.api.model.PlatformCallback;
import com.plagame.game.integration.platform.service.api.model.PurchaseListener;
import com.plagame.game.integration.platform.service.api.model.TargetPlatform;
import com.plagame.game.integration.platform.service.local.LocalI18nService;
import com.plagame.game.kassa.beans.User;

import java.util.ArrayList;
import java.util.List;

import static com.plagame.game.integration.platform.service.api.model.BillingCatalog.PRODUCT_FULL_VERSION;

final class HostedStorePlatformServices implements PlatformServices {
    private final TargetPlatform platform;
    private final String profile;
    private final StoreBilling billing = new StoreBilling();
    private final ProfileSave cloud = new ProfileSave();
    private final LocalI18nService i18n = new LocalI18nService();

    HostedStorePlatformServices(TargetPlatform platform) {
        this.platform = platform;
        this.profile = profileId();
    }

    @Override public TargetPlatform getPlatform() { return platform; }
    @Override public BillingService billing() { return billing; }
    @Override public CloudSaveService cloud() { return cloud; }
    @Override public I18nService i18n() { return i18n; }
    @Override public LeaderboardService leaderboard() { return null; }
    @Override public AdsService ads() { return null; }
    @Override public boolean isLeaderboardAvailable() { return false; }
    @Override public boolean isAdsAvailable() { return false; }

    @Override
    public void init(PurchaseListener purchaseListener) {
        billing.setPurchaseListener(purchaseListener);
        billing.init();
    }

    @Override public native void notifyLoadingReady() /*-{ @com.plagame.game.kassa.gwt.HostedStorePlatformServices::bridge()().gameReady(); }-*/;
    @Override public native void alert(String message) /*-{ $wnd.alert(message); }-*/;
    @Override public native boolean isPaused() /*-{ return @com.plagame.game.kassa.gwt.HostedStorePlatformServices::bridge()().isPaused(); }-*/;
    @Override public native boolean isMusicMuted() /*-{ return @com.plagame.game.kassa.gwt.HostedStorePlatformServices::bridge()().isMusicMuted(); }-*/;
    @Override public native boolean isSoundMuted() /*-{ return @com.plagame.game.kassa.gwt.HostedStorePlatformServices::bridge()().isSoundMuted(); }-*/;
    @Override public native void gameplayActive(boolean active) /*-{ @com.plagame.game.kassa.gwt.HostedStorePlatformServices::bridge()().gameplayActive(active); }-*/;

    static native boolean isPikabu() /*-{ return !!$wnd.kassaPikabu; }-*/;
    static native boolean isGamePush() /*-{ return !!$wnd.kassaGamePush; }-*/;
    private static native JavaScriptObject bridge() /*-{ return $wnd.kassaPikabu || $wnd.kassaGamePush; }-*/;
    private static native String profileId() /*-{ return @com.plagame.game.kassa.gwt.HostedStorePlatformServices::bridge()().profileId(); }-*/;
    private static native boolean owns(String tag) /*-{ return @com.plagame.game.kassa.gwt.HostedStorePlatformServices::bridge()().owns(tag); }-*/;
    private static native String price(String tag) /*-{ return @com.plagame.game.kassa.gwt.HostedStorePlatformServices::bridge()().price(tag); }-*/;
    private static native String savedPikabuState() /*-{
        return $wnd.kassaPikabu ? $wnd.kassaPikabu.savedState() : null;
    }-*/;
    private static native void savePikabuState(String json) /*-{
        if ($wnd.kassaPikabu) $wnd.kassaPikabu.saveState(json);
    }-*/;

    private final class ProfileSave implements CloudSaveService {
        private Preferences preferences() {
            String prefix = platform == TargetPlatform.HTML_PIKABU ? "kassa_pikabu_" : "kassa_gamepush_";
            return Gdx.app.getPreferences(prefix + profile);
        }

        @Override public void init() {}
        @Override public String getLogin() { return profile; }
        @Override public boolean isAuthorized() { return !profile.isEmpty(); }
        @Override public boolean isConnected() { return false; }

        @Override
        public User loadInitialUser() {
            String saved = savedPikabuState();
            String json = saved == null ? preferences().getString("save", "") : saved;
            if (json.isEmpty()) return null;
            try {
                User user = User.fromJson(json);
                user.setFullVersionBuyed(owns(PRODUCT_FULL_VERSION));
                if (saved == null && platform == TargetPlatform.HTML_PIKABU) {
                    savePikabuState(user.toJson());
                }
                return user;
            } catch (RuntimeException error) {
                Gdx.app.error(platform.name(), "Failed to read local progress", error);
                return null;
            }
        }

        @Override
        public void loadUser(PlatformCallback<User> callback) {
            callback.onSuccess(loadInitialUser());
        }

        @Override
        public void saveUser(User user) {
            try {
                String json = user.toJson();
                preferences().putString("save", json).flush();
                savePikabuState(json);
            } catch (RuntimeException error) {
                Gdx.app.error(platform.name(), "Failed to save local progress", error);
            }
        }

        @Override
        public void doLogin(PlatformCallback<String> callback) {
            if (isAuthorized()) callback.onSuccess(profile);
            else callback.onError("Platform profile is unavailable");
        }
    }

    private final class StoreBilling extends BaseBillingService {
        @Override
        public void init() {
            products.put(PRODUCT_FULL_VERSION, BillingCatalog.get(PRODUCT_FULL_VERSION));
            catalogLoaded = !getFullVersionPrice().isEmpty();
            restorePurchases();
        }

        @Override public List<BillingProduct> getProducts() { return new ArrayList<>(products.values()); }
        @Override public String getFullVersionPrice() { return price(PRODUCT_FULL_VERSION); }
        @Override public void buyFullVersion() { purchase(PRODUCT_FULL_VERSION); }
        @Override public void buyHideAdv() {}

        @Override
        public void purchase(BillingProduct product) {
            if (PRODUCT_FULL_VERSION.equals(product.id)) {
                checkout(product.id, this::restorePurchases,
                    () -> alert("Покупка не завершена. Если деньги списались, перезагрузите игру для проверки покупки."));
            }
        }

        @Override
        public void restorePurchases() {
            if (owns(PRODUCT_FULL_VERSION) && !User.get().isFullVersionBuyed()) {
                purchaseListener.onPurchased(products.get(PRODUCT_FULL_VERSION));
            }
        }
    }

    private static native void checkout(String tag, Runnable confirmed, Runnable failed) /*-{
        @com.plagame.game.kassa.gwt.HostedStorePlatformServices::bridge()().purchase(tag).then($entry(function(granted) {
            if (granted) confirmed.@java.lang.Runnable::run()();
        }), $entry(function() {
            failed.@java.lang.Runnable::run()();
        }));
    }-*/;
}
