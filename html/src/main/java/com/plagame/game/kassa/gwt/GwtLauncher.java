package com.plagame.game.kassa.gwt;

import com.badlogic.gdx.ApplicationListener;
import com.github.czyzby.websocket.GwtWebSockets;
import com.badlogic.gdx.backends.gwt.GwtApplication;
import com.badlogic.gdx.backends.gwt.GwtApplicationConfiguration;
import com.plagame.game.kassa.GameApplication;
import com.plagame.game.kassa.GameConfig;
import com.plagame.game.integration.platform.service.api.PlatformServices;
import com.plagame.game.integration.platform.service.api.model.TargetPlatform;
import com.plagame.game.integration.platform.service.local.LocalPlatformServices;
import com.plagame.game.integration.platform.service.yandex.YandexPlatformServices;
import com.plagame.game.integration.platform.service.vk.VKPlatformServices;
import com.plagame.game.integration.vk.VKSDK;
import com.plagame.game.integration.ok.OKSDK;
import com.plagame.game.integration.platform.service.ok.OKPlatformServices;

/** Launches the GWT application. */
public class GwtLauncher extends GwtApplication {

    @Override
        public GwtApplicationConfiguration getConfig () {
            // Resizable application, uses available space in browser with no padding:
            GwtApplicationConfiguration cfg = new GwtApplicationConfiguration(true);
            cfg.padVertical = 0;
            cfg.padHorizontal = 0;
            return cfg;
            // If you want a fixed size application, comment out the above resizable section,
            // and uncomment below:
            //return new GwtApplicationConfiguration(640, 480);
        }

        @Override
        public ApplicationListener createApplicationListener() {
            GwtWebSockets.initiate();
            if (HostedStorePlatformServices.isPikabu()) {
                GameConfig.TARGET_PLATFORM = TargetPlatform.HTML_PIKABU;
            } else if (HostedStorePlatformServices.isGamePush()) {
                GameConfig.TARGET_PLATFORM = TargetPlatform.HTML_GAMEPUSH;
            } else if (OKSDK.isOKEnvironment()) {
                GameConfig.TARGET_PLATFORM = TargetPlatform.HTML_OK;
            } else if (VKSDK.isVKEnvironment()) {
                GameConfig.TARGET_PLATFORM = TargetPlatform.HTML_VK;
            }
            PlatformServices platformServices = createPlatformServices(GameConfig.TARGET_PLATFORM);
            return new GameApplication(platformServices);
        }

        private PlatformServices createPlatformServices(TargetPlatform targetPlatform) {
            switch (targetPlatform) {
                case HTML_GAMEPUSH:
                case HTML_PIKABU:
                    return new HostedStorePlatformServices(targetPlatform);
                case HTML_YANDEX:
                    return new YandexPlatformServices();
                case HTML_OK:
                    return new OKPlatformServices();
                case HTML_VK:
                    return new VKPlatformServices();
//                case HTML_XSOLLA:
//                    return new XsollaPlatformServices(this);
                case LOCAL:
                default:
                    return new LocalPlatformServices();
            }
        }

}
