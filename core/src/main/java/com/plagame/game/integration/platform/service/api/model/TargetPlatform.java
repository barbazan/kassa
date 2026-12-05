package com.plagame.game.integration.platform.service.api.model;

public enum TargetPlatform {
    LOCAL,
    ANDROID_GOOGLE_PLAY,
    ANDROID_RUSTORE,
    ANDROID_XSOLLA,
    HTML_YANDEX,
    HTML_VK,
    HTML_OK,
    HTML_GAMEPUSH,
    HTML_PIKABU,
    ;

    public boolean usesHostedBilling() {
        return this == HTML_GAMEPUSH || this == HTML_PIKABU;
    }

    public static TargetPlatform from(String value) {
        if (value == null) {
            return LOCAL;
        }
        try {
            return TargetPlatform.valueOf(value);
        } catch (IllegalArgumentException e) {
            return LOCAL;
        }
    }

    public String getShortName() {
        switch (this) {
            case LOCAL: return "L";
            case ANDROID_GOOGLE_PLAY: return "G";
            case ANDROID_RUSTORE: return "R";
            case ANDROID_XSOLLA: return "X";
            case HTML_YANDEX: return "Y";
            case HTML_VK: return "VK";
            case HTML_OK: return "OK";
            case HTML_GAMEPUSH: return "GP";
            case HTML_PIKABU: return "PK";
        }
        return "_";
    }
}
