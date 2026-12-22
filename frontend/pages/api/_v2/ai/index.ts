//
import { api } from "@utils/rpc/server";

import { getIntent } from "./getIntent";

import { getWhisper } from "./getWhisper";

import { getScript } from "./getScript";

import { isWhitelisted } from "./whitelist";

import { avatarVoiceSession } from "./avatarVoice";

import {
    botKnowledge,
    deleteBot,
    myBots,
    myOpenAiKey,
    saveBot,
} from "./aiBots";

const AssetService = {
    cors: true,
    auth: true,
    //...
    getWhisper: getWhisper,
    getIntent,
    isWhitelisted: isWhitelisted,

    getScript: getScript,

    avatarVoiceSession,
    myOpenAiKey,
    myBots,
    saveBot,
    deleteBot,
    botKnowledge,
};

export default api(AssetService);
