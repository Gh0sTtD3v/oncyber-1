//
import { api } from "@utils/rpc/server";

import { getIntent } from "./getIntent";

import { getWhisper } from "./getWhisper";

import { getScript } from "./getScript";

import { isWhitelisted } from "./whitelist";

import { avatarChat } from "./avatarChat";

import {
    avatarVoiceSecret,
    avatarVoiceSession,
    avatarVoiceUsage,
} from "./avatarVoice";

const AssetService = {
    cors: true,
    auth: true,
    //...
    getWhisper: getWhisper,
    getIntent,
    isWhitelisted: isWhitelisted,

    getScript: getScript,

    avatarChat,
    avatarVoiceSecret,
    avatarVoiceSession,
    avatarVoiceUsage,
};

export default api(AssetService);
